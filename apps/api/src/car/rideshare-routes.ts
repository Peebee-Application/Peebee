import {
  buildTripStops, carpoolDayBounds, kampalaCarpoolDate, resolveVerifiedTripStops, rideshareDeparture, rideshareRouteKey, rideshareScheduleLabel, rideshareUpcomingDays, rideshareWeekday,
  RIDESHARE_UPCOUNTRY_KM, type RideshareDriverTrip, type RideshareRouteSummary,
} from "@peebee/shared";
import { Hono } from "hono";
import { z } from "zod";
import { requireAuth } from "../auth/middleware.js";
import { db, executeBatch } from "../db/client.js";
import { haversineKm } from "../lib/geo.js";
import { newId } from "../lib/ids.js";
import { notifyUser } from "../lib/webpush.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { getCarSettings, getPlatformEnvironment } from "../lib/settings.js";
import {
  buildScheduleSlotStatements, effectiveVehicleSeatCapacity, eligibleTripSql, estimateTripDurationMinutes, hasTripScheduleConflict, isInsuranceValidAt, isPermitValidAt, parseRawStops, routeLiveSql, tripConflictDurationMinutes,
} from "./carpool.js";
import { toDbTime } from "./scheduled.js";

type Row = Record<string, unknown>;

/** How far ahead a live route is turned into bookable trips. */
export const RIDESHARE_ROUTE_HORIZON_DAYS = 14;

/** Rideshare by regular route: drivers publish repeating routes, passengers browse and follow them. */
export const rideshareRouteRoutes = new Hono();
rideshareRouteRoutes.use("/car/rideshare/*", requireAuth);
/** Migration 0293 adds regular routes and follows; until then browsing still works from the one-off carpool trips. */
async function routesReady() {
  return (await hasTable("rideshare_routes")) && (await hasTable("rideshare_route_follows")) && (await hasColumn("carpool_trips", "route_id"));
}
const BROWSE_PATHS = new Set(["/v1/car/rideshare/routes", "/v1/car/rideshare/route"]);
const RECOVERY_PATHS = new Set(["/v1/car/rideshare/my-routes", "/v1/car/rideshare/upcoming", "/v1/car/rideshare/driver-checks"]);
rideshareRouteRoutes.use("/car/rideshare/*", async (c, next) => {
  const browse = c.req.method === "GET" && BROWSE_PATHS.has(c.req.path);
  const recovery = c.req.method === "GET" && RECOVERY_PATHS.has(c.req.path);
  if (!(await hasTable("carpool_trips")) || (!browse && !(await routesReady()))) {
    return c.json({ error: "migration_pending", message: "Rideshare routes aren't ready yet." }, 503);
  }
  const settings = await getCarSettings();
  if (!settings.enabled || (!settings.carpool.enabled && !recovery)) {
    return c.json({ error: "carpool_disabled", message: "Rideshare isn't available right now." }, 403);
  }
  await next();
});

const fromDb = (ts: string) => new Date(`${ts.replace(" ", "T")}Z`);
export const daysToMask = (days: readonly number[]) => [...new Set(days)].reduce((m, d) => m | (1 << d), 0);
export const maskToDays = (mask: number) => [0, 1, 2, 3, 4, 5, 6].filter((d) => (mask & (1 << d)) !== 0);
const parseStops = (json: unknown): string[] => parseRawStops(json).map((item) => (typeof item === "string" ? item : item.label));

/** Convert HH:MM to minutes since midnight. */
function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

/** Check if two recurring HH:MM schedules on overlapping weekdays conflict within their travel+turnover windows (handling midnight wrap). */
function recurringTimesOverlap(timeA: string, durA: number, timeB: string, durB: number): boolean {
  const a = hhmmToMinutes(timeA);
  const b = hhmmToMinutes(timeB);
  const diff = Math.abs(a - b);
  const wrapDiff = 1440 - diff;
  const minGap = a <= b ? durA : durB;
  const wrapGap = a <= b ? durB : durA;
  return diff < minGap || wrapDiff < wrapGap;
}

/** The trips a live route should have in the horizon (Kampala dates, after the booking cutoff). */
export function routeTripTimes(route: { days_mask: number; depart_time: string }, now = new Date(), cutoffMinutes = 0, horizonDays = RIDESHARE_ROUTE_HORIZON_DAYS) {
  const days = maskToDays(Number(route.days_mask));
  return rideshareUpcomingDays(horizonDays, now)
    .filter((day) => days.includes(rideshareWeekday(day)))
    .map((day) => ({ day, at: rideshareDeparture(day, String(route.depart_time)) }))
    .filter((t): t is { day: string; at: Date } => !!t.at && t.at.getTime() > now.getTime() + cutoffMinutes * 60_000);
}

/** Turns live routes into carpool trips for the next two weeks. Revalidates route's frozen vehicle, actual capacity, permit, insurance & atomic schedule slot locks. */
export async function materializeRouteTrips(routeId?: string): Promise<number> {
  const { carpool, kyc } = await getCarSettings();
  const [hasAssignEnv, hasDur, hasStopsCol, hasVehicleSeatCap, hasVehicleIns, hasVehicleInsVerified, hasVehicleInsDoc, hasFrozenCap] = await Promise.all([
    hasColumn("vehicle_assignments", "environment"),
    hasColumn("carpool_trips", "estimated_duration_min"),
    hasColumn("carpool_trips", "stops_json"),
    hasColumn("vehicles", "seat_capacity"),
    hasColumn("vehicles", "insurance_expiry"),
    hasColumn("vehicles", "insurance_verified_at"),
    hasColumn("vehicles", "insurance_doc_key"),
    hasColumn("carpool_trips", "vehicle_seat_capacity"),
  ]);
  const routes = (await db.execute({
    sql: `SELECT r.*, p.driver_status, p.licence_expiry, v.status AS vehicle_status,
                 ${hasVehicleSeatCap ? "v.seat_capacity AS vehicle_seat_capacity" : "NULL AS vehicle_seat_capacity"},
                 ${hasVehicleIns ? "v.insurance_expiry" : "NULL AS insurance_expiry"},
                 ${hasVehicleInsVerified ? "v.insurance_verified_at" : "NULL AS insurance_verified_at"},
                 ${hasVehicleInsDoc ? "v.insurance_doc_key" : "NULL AS insurance_doc_key"},
                 cat.kind AS cat_kind, cat.seats AS cat_seats,
                 EXISTS(SELECT 1 FROM vehicle_assignments va WHERE va.driver_id = r.driver_id AND va.vehicle_id = r.vehicle_id AND va.status = 'active' ${hasAssignEnv ? "AND va.environment = r.environment" : ""}) AS assigned_ok
          FROM rideshare_routes r
          LEFT JOIN car_partners p ON p.user_id = r.driver_id
          LEFT JOIN vehicles v ON v.id = r.vehicle_id
          LEFT JOIN vehicle_categories cat ON cat.id = v.category_id
          WHERE r.status = 'live'${routeId ? " AND r.id = ?" : ""}`,
    args: routeId ? [routeId] : [],
  })).rows as Row[];

  let created = 0;
  for (const r of routes) {
    const actualCap = effectiveVehicleSeatCapacity(r.vehicle_seat_capacity, r.cat_seats);
    if (String(r.environment) === "live") {
      if (kyc.vehicleInsuranceRequired && (!hasVehicleIns || !hasVehicleInsVerified)) continue;
      if (r.driver_status !== "approved" || r.vehicle_status !== "approved" || Number(r.assigned_ok) !== 1) continue;
      if (r.cat_kind !== "passenger" || actualCap == null || Number(r.seats) > actualCap - 1) continue;
    }
    const distanceKm = haversineKm(Number(r.origin_lat), Number(r.origin_lng), Number(r.dest_lat), Number(r.dest_lng));
    const durationMin = estimateTripDurationMinutes(distanceKm);
    const stopsJson = String(r.stops_json ?? "[]");
    for (const { day, at } of routeTripTimes({ days_mask: Number(r.days_mask), depart_time: String(r.depart_time) }, new Date(), carpool.cutoffMinutes)) {
      if (String(r.environment) === "live") {
        if (!isPermitValidAt(r.licence_expiry, at.getTime(), kyc.driverLicenceRequired)) continue;
        if (!isInsuranceValidAt(r.insurance_expiry, at.getTime(), !!kyc.vehicleInsuranceRequired, hasVehicleInsVerified ? r.insurance_verified_at : null, hasVehicleInsDoc ? r.insurance_doc_key : undefined)) continue;
      }
      const tripId = `rst-${r.id}-${day}`;
      const existing = await db.execute({ sql: "SELECT 1 FROM carpool_trips WHERE id = ? LIMIT 1", args: [tripId] });
      if (existing.rows.length > 0) continue;
      if (await hasTripScheduleConflict({
        environment: String(r.environment),
        driverId: String(r.driver_id),
        vehicleId: String(r.vehicle_id),
        departAt: at,
        distanceKm,
        durationMin,
      })) continue;

      const extraCols = `${hasDur ? ", estimated_duration_min" : ""}${hasStopsCol ? ", stops_json" : ""}${hasFrozenCap ? ", vehicle_seat_capacity" : ""}`;
      const extraPlaceholders = `${hasDur ? ", ?" : ""}${hasStopsCol ? ", ?" : ""}${hasFrozenCap ? ", ?" : ""}`;
      const extraArgs = [...(hasDur ? [durationMin] : []), ...(hasStopsCol ? [stopsJson] : []), ...(hasFrozenCap ? [actualCap] : [])];
      const slotStmts = await buildScheduleSlotStatements({
        tripId,
        environment: String(r.environment),
        driverId: String(r.driver_id),
        vehicleId: String(r.vehicle_id),
        departAt: at,
        distanceKm,
        durationMin,
      });
      // RS2R-03: Atomically create each materialized occurrence WITH its exclusive driver+vehicle schedule slot locks.
      try {
        await executeBatch([
          {
            sql: `INSERT INTO carpool_trips (id, driver_id, vehicle_id, category_id, origin_label, origin_lat, origin_lng, dest_label, dest_lat, dest_lng,
                    distance_km, depart_at, seats_total, seat_price, environment, route_id${extraCols})
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${extraPlaceholders})`,
            args: [tripId, r.driver_id, r.vehicle_id, r.category_id, r.origin_label, r.origin_lat, r.origin_lng, r.dest_label, r.dest_lat, r.dest_lng,
              distanceKm, toDbTime(at), r.seats, r.seat_price, r.environment, r.id, ...extraArgs],
          },
          ...slotStmts,
        ]);
        created += 1;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes("UNIQUE") || msg.includes("PRIMARY KEY")) continue;
        throw err;
      }
    }
  }
  return created;
}

const tripFromRow = (t: Row): RideshareDriverTrip => {
  const departAt = fromDb(String(t.depart_at)).toISOString();
  const km = t.distance_km == null ? null : Number(t.distance_km);
  const rawStops = parseRawStops(t.trip_stops_json ?? t.route_stops_json ?? t.stops_json);
  const stops = buildTripStops({
    originLabel: String(t.origin_label),
    originLat: Number(t.origin_lat),
    originLng: Number(t.origin_lng),
    destLabel: String(t.dest_label),
    destLat: Number(t.dest_lat),
    destLng: Number(t.dest_lng),
    rawStops,
  });
  return {
    tripId: String(t.id), routeId: t.route_id ? String(t.route_id) : null, departAt,
    schedule: t.days_mask != null ? rideshareScheduleLabel(maskToDays(Number(t.days_mask))) : null,
    driverId: String(t.driver_id), driverName: String(t.driver_name ?? "Driver"), driverPhoto: null,
    rating: t.rating == null ? null : Math.round(Number(t.rating) * 10) / 10,
    vehicleName: [t.make, t.model].filter(Boolean).join(" ") || String(t.category_name ?? "Car"), vehiclePhoto: null,
    plate: t.plate ? String(t.plate) : null,
    seatsLeft: Math.max(0, Number(t.seats_total) - Number(t.seats_taken)), seatsTotal: Number(t.seats_total), seatPrice: Number(t.seat_price),
    pickup: String(t.origin_label), dropoff: String(t.dest_label),
    durationMin: km == null ? null : Math.max(15, Math.round((km / 45) * 60 / 5) * 5),
    stops,
  };
};

const tripSelect = (ready: boolean, hasTripStops: boolean) => `SELECT t.*, ${ready ? "r.days_mask, r.stops_json AS route_stops_json" : "NULL AS days_mask, '[]' AS route_stops_json"}, ${hasTripStops ? "t.stops_json AS trip_stops_json" : "'[]' AS trip_stops_json"}, u.name AS driver_name, v.make, v.model, v.plate, cat.name AS category_name,
    (SELECT AVG(orr.rating) FROM order_ratings orr WHERE orr.rider_id = t.driver_id) AS rating
  FROM carpool_trips t JOIN users u ON u.id = t.driver_id JOIN vehicles v ON v.id = t.vehicle_id JOIN vehicle_categories cat ON cat.id = t.category_id
  ${ready ? "LEFT JOIN rideshare_routes r ON r.id = t.route_id" : ""}`;

/** Popular routes: every origin → destination pair with genuinely bookable, eligible open trips in the next two weeks. */
rideshareRouteRoutes.get("/car/rideshare/routes", async (c) => {
  if (await routesReady()) await materializeRouteTrips().catch(() => 0);
  const environment = await getPlatformEnvironment();
  const { carpool } = await getCarSettings();
  const [eligibleSql, liveRouteClause] = await Promise.all([eligibleTripSql("t"), routeLiveSql("t")]);
  const rows = (await db.execute({
    sql: `SELECT t.origin_label, t.dest_label, AVG(t.origin_lat) AS olat, AVG(t.origin_lng) AS olng, AVG(t.dest_lat) AS dlat, AVG(t.dest_lng) AS dlng,
            MIN(t.seat_price) AS price, MIN(t.depart_at) AS next_at, COUNT(*) AS trips, COUNT(DISTINCT t.driver_id) AS drivers, AVG(t.distance_km) AS km
          FROM carpool_trips t
          WHERE t.status = 'open' AND t.seats_taken < t.seats_total AND t.environment = ?
            AND t.depart_at >= datetime('now', ?) AND t.depart_at < datetime('now', '+14 days')
            AND ${eligibleSql} AND ${liveRouteClause}
          GROUP BY lower(t.origin_label), lower(t.dest_label) ORDER BY trips DESC LIMIT 40`,
    args: [environment, `+${carpool.cutoffMinutes} minutes`],
  })).rows as Row[];
  const lat = Number(c.req.query("lat")), lng = Number(c.req.query("lng"));
  const near = Number.isFinite(lat) && Number.isFinite(lng);
  const routes: RideshareRouteSummary[] = rows.map((r) => {
    const km = r.km == null ? null : Math.round(Number(r.km));
    return {
      key: rideshareRouteKey(String(r.origin_label), String(r.dest_label)), from: String(r.origin_label), to: String(r.dest_label),
      fromLat: Number(r.olat), fromLng: Number(r.olng), toLat: Number(r.dlat), toLng: Number(r.dlng),
      price: Number(r.price), nextDepartAt: r.next_at ? fromDb(String(r.next_at)).toISOString() : null,
      tripsPerWeek: Math.round(Number(r.trips) / 2), drivers: Number(r.drivers), distanceKm: km, upcountry: (km ?? 0) >= RIDESHARE_UPCOUNTRY_KM,
    };
  });
  if (near) routes.sort((a, b) => haversineKm(lat, lng, a.fromLat, a.fromLng) - haversineKm(lat, lng, b.fromLat, b.fromLng));
  return c.json({ routes, nearLabel: near && routes[0] ? routes[0].from : null });
});

const routeQuery = z.object({ from: z.string().min(1).max(100), to: z.string().min(1).max(100), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() });

/** One route on one day: its eligible regular drivers, trip-specific stops, and the next trip when the day is empty. */
rideshareRouteRoutes.get("/car/rideshare/route", async (c) => {
  const q = routeQuery.safeParse(c.req.query());
  if (!q.success) return c.json({ error: "invalid_query" }, 400);
  const user = c.get("user");
  const environment = await getPlatformEnvironment();
  const date = q.data.date ?? kampalaCarpoolDate();
  const bounds = carpoolDayBounds(date);
  if (!bounds) return c.json({ error: "invalid_date" }, 400);
  const { carpool } = await getCarSettings();
  const ready = await routesReady();
  const hasTripStops = await hasColumn("carpool_trips", "stops_json");
  const hasFollowEnv = ready && (await hasColumn("rideshare_route_follows", "environment"));
  const [eligibleSql, liveRouteClause] = await Promise.all([eligibleTripSql("t"), routeLiveSql("t")]);

  // Match trips serving the requested from -> to segment (either full origin->dest OR ordered intermediate stops!).
  const fromNorm = q.data.from.trim().toLowerCase();
  const toNorm = q.data.to.trim().toLowerCase();
  const matchesSegment = (trip: RideshareDriverTrip): boolean => {
    const stops = trip.stops ?? [];
    const fromStop = stops.find((s) => s.label.toLowerCase() === fromNorm);
    const toStop = stops.find((s) => s.label.toLowerCase() === toNorm);
    return !!fromStop && !!toStop && fromStop.order < toStop.order;
  };

  const base = `${tripSelect(ready, hasTripStops)} WHERE t.status = 'open' AND t.seats_taken < t.seats_total AND t.environment = ? AND ${eligibleSql} AND ${liveRouteClause}`;
  const dayCandidates = ((await db.execute({
    sql: `${base} AND t.depart_at >= ? AND t.depart_at < ? AND t.depart_at >= datetime('now', ?) ORDER BY t.depart_at ASC LIMIT 120`,
    args: [environment, toDbTime(bounds.start), toDbTime(bounds.end), `+${carpool.cutoffMinutes} minutes`],
  })).rows as Row[]).map(tripFromRow);
  const trips = dayCandidates.filter(matchesSegment).slice(0, 40);

  const next = trips.length ? null : (((await db.execute({
    sql: `${base} AND t.depart_at >= ? AND t.depart_at >= datetime('now', ?) ORDER BY t.depart_at ASC LIMIT 120`,
    args: [environment, toDbTime(bounds.end), `+${carpool.cutoffMinutes} minutes`],
  })).rows as Row[]).map(tripFromRow).find(matchesSegment) ?? null);

  const drivers = new Set(trips.map((t) => t.driverId));
  // Legacy summary pickup/dropoff lists derived from the actual eligible trips shown (or origin/dest if none).
  const firstTripStops = trips[0]?.stops ?? [];
  const pickups = firstTripStops.length > 1
    ? firstTripStops.slice(0, -1).map((s) => s.label)
    : [q.data.from];
  const dropoffs = firstTripStops.length > 1
    ? firstTripStops.slice(1).map((s) => s.label).reverse()
    : [q.data.to];

  const follow = !ready ? undefined : (await db.execute({
    sql: hasFollowEnv
      ? "SELECT notify_on FROM rideshare_route_follows WHERE user_id = ? AND route_key = ? AND environment = ?"
      : "SELECT notify_on FROM rideshare_route_follows WHERE user_id = ? AND route_key = ?",
    args: hasFollowEnv
      ? [user.sub, rideshareRouteKey(q.data.from, q.data.to), environment]
      : [user.sub, rideshareRouteKey(q.data.from, q.data.to)],
  })).rows[0] as Row | undefined;

  return c.json({
    from: q.data.from, to: q.data.to, date, drivers: drivers.size, trips,
    pickups, dropoffs,
    following: !!follow, notifyOn: follow?.notify_on ? String(follow.notify_on) : null, nextTrip: next,
    maxSeatsPerBooking: carpool.maxSeatsPerBooking,
  });
});

const followBody = z.object({ from: z.string().min(1).max(100), to: z.string().min(1).max(100), notifyOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() });
rideshareRouteRoutes.post("/car/rideshare/follows", async (c) => {
  const b = followBody.safeParse(await c.req.json().catch(() => ({})));
  if (!b.success) return c.json({ error: "invalid_body" }, 400);
  const user = c.get("user");
  const environment = await getPlatformEnvironment();
  const hasFollowEnv = await hasColumn("rideshare_route_follows", "environment");
  if (hasFollowEnv) {
    await db.execute({
      sql: `INSERT INTO rideshare_route_follows (user_id, route_key, environment, origin_label, dest_label, notify_on) VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id, route_key, environment) DO UPDATE SET notify_on = excluded.notify_on`,
      args: [user.sub, rideshareRouteKey(b.data.from, b.data.to), environment, b.data.from, b.data.to, b.data.notifyOn ?? null],
    });
  } else {
    await db.execute({
      sql: `INSERT INTO rideshare_route_follows (user_id, route_key, origin_label, dest_label, notify_on) VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(user_id, route_key) DO UPDATE SET notify_on = excluded.notify_on`,
      args: [user.sub, rideshareRouteKey(b.data.from, b.data.to), b.data.from, b.data.to, b.data.notifyOn ?? null],
    });
  }
  return c.json({ ok: true });
});
rideshareRouteRoutes.delete("/car/rideshare/follows", async (c) => {
  const b = followBody.safeParse(c.req.query());
  if (!b.success) return c.json({ error: "invalid_query" }, 400);
  const environment = await getPlatformEnvironment();
  const hasFollowEnv = await hasColumn("rideshare_route_follows", "environment");
  await db.execute({
    sql: hasFollowEnv
      ? "DELETE FROM rideshare_route_follows WHERE user_id = ? AND route_key = ? AND environment = ?"
      : "DELETE FROM rideshare_route_follows WHERE user_id = ? AND route_key = ?",
    args: hasFollowEnv
      ? [c.get("user").sub, rideshareRouteKey(b.data.from, b.data.to), environment]
      : [c.get("user").sub, rideshareRouteKey(b.data.from, b.data.to)],
  });
  return c.json({ ok: true });
});

// ------------------------------------------------------------------ Driver side

async function driverCar(userId: string) {
  const [hasSeatCap, hasIns, hasInsVerified, hasInsDoc] = await Promise.all([
    hasColumn("vehicles", "seat_capacity"),
    hasColumn("vehicles", "insurance_expiry"),
    hasColumn("vehicles", "insurance_verified_at"),
    hasColumn("vehicles", "insurance_doc_key"),
  ]);
  return (await db.execute({
    sql: `SELECT v.id AS vehicle_id, v.category_id, v.status AS vehicle_status,
                 ${hasSeatCap ? "v.seat_capacity" : "NULL AS seat_capacity"},
                 ${hasIns ? "v.insurance_expiry" : "NULL AS insurance_expiry"},
                 ${hasInsVerified ? "v.insurance_verified_at" : "NULL AS insurance_verified_at"},
                 ${hasInsDoc ? "v.insurance_doc_key" : "NULL AS insurance_doc_key"},
                 cat.kind, cat.seats, p.driver_status, p.licence_expiry
          FROM car_partners p
          LEFT JOIN car_driver_state s ON s.driver_id = p.user_id
          LEFT JOIN vehicles v ON v.id = s.vehicle_id
          LEFT JOIN vehicle_categories cat ON cat.id = v.category_id
          WHERE p.user_id = ?`,
    args: [userId],
  })).rows[0] as Row | undefined;
}

/** What "Before you publish" shows: the permit and vehicle papers Peebee already holds. */
rideshareRouteRoutes.get("/car/rideshare/driver-checks", async (c) => {
  const car = await driverCar(c.get("user").sub).catch(() => undefined);
  const { kyc } = await getCarSettings();
  const expiry = car?.licence_expiry ? String(car.licence_expiry) : null;
  const validPermit = isPermitValidAt(expiry, Date.now(), kyc.driverLicenceRequired);
  const permit = !car || car.driver_status === "none" ? "missing" : car.driver_status === "approved" ? (validPermit ? "verified" : "expired") : "pending";
  const insExpiry = car?.insurance_expiry ? String(car.insurance_expiry) : null;
  const [hasInsVerified, hasInsDoc] = await Promise.all([
    hasColumn("vehicles", "insurance_verified_at"),
    hasColumn("vehicles", "insurance_doc_key"),
  ]);
  const validIns = isInsuranceValidAt(insExpiry, Date.now(), !!kyc.vehicleInsuranceRequired, hasInsVerified ? car?.insurance_verified_at : null, hasInsDoc ? car?.insurance_doc_key : undefined);
  const vehicle = !car?.vehicle_id ? "missing" : car.vehicle_status === "approved" ? (validIns ? "verified" : "expired") : "pending";
  const actualCap = car ? effectiveVehicleSeatCapacity(car.seat_capacity, car.seats) : null;
  return c.json({
    permit: { status: permit, detail: expiry ? `Expires ${expiry.slice(0, 10)}` : null },
    vehicle: { status: vehicle, detail: insExpiry ? `Insurance expires ${insExpiry.slice(0, 10)}` : "Logbook & insurance" },
    maxSeats: actualCap != null ? Math.max(0, actualCap - 1) : null,
  });
});

rideshareRouteRoutes.get("/car/rideshare/my-routes", async (c) => {
  const user = c.get("user");
  const environment = await getPlatformEnvironment();
  const rows = (await db.execute({
    sql: "SELECT * FROM rideshare_routes WHERE driver_id = ? AND environment = ? AND status != 'deleted' ORDER BY status = 'live' DESC, created_at DESC LIMIT 30",
    args: [user.sub, environment],
  })).rows as Row[];
  const kampalaDate = kampalaCarpoolDate();
  const today = carpoolDayBounds(kampalaDate)!;
  const routes = [];
  for (const r of rows) {
    const stat = (await db.execute({
      sql: `SELECT MIN(CASE WHEN depart_at >= datetime('now') AND status = 'open' THEN depart_at END) AS next_at,
              SUM(CASE WHEN depart_at >= ? AND depart_at < ? THEN seats_taken ELSE 0 END) AS today
            FROM carpool_trips WHERE route_id = ?`,
      args: [toDbTime(today.start), toDbTime(today.end), String(r.id)],
    })).rows[0] as Row | undefined;
    const departingTodaySeats = Number(stat?.today ?? 0);
    routes.push({
      id: String(r.id), from: String(r.origin_label), to: String(r.dest_label), stops: parseStops(r.stops_json), days: maskToDays(Number(r.days_mask)),
      departTime: String(r.depart_time), seats: Number(r.seats), seatPrice: Number(r.seat_price), status: r.status === "paused" ? "paused" : "live",
      bookedToday: departingTodaySeats, departingTodaySeats,
      nextDepartAt: stat?.next_at ? fromDb(String(stat.next_at)).toISOString() : null,
    });
  }

  // Truthful financial metrics (RS-DA04):
  // - currentCommitments (unbounded by booking age): all active unsettled seats and held escrow, so seats booked >7d ago for upcoming trips stay visible
  // - cohortWeek (bounded to [now - 7 days, now] by booking creation): seats booked and gross collected in the rolling 7-day window
  // - earnedWeek (bounded to [now - 7 days, now] by settlement timestamp): actual settled driver wallet credits
  const currentCommitments = (await db.execute({
    sql: `SELECT COALESCE(SUM(cs.seats), 0) AS seats,
                 COALESCE(SUM(CASE WHEN EXISTS(SELECT 1 FROM payments p WHERE p.order_id = cs.order_id AND p.type = 'collection' AND p.status = 'successful') THEN cs.amount ELSE 0 END), 0) AS held
          FROM carpool_seats cs
          JOIN carpool_trips t ON t.id = cs.trip_id
          JOIN orders o ON o.id = cs.order_id
          WHERE t.driver_id = ? AND t.environment = ? AND cs.status = 'booked'
            AND o.stage NOT IN ('Settle', 'Cancelled') AND o.rider_id = t.driver_id`,
    args: [user.sub, environment],
  })).rows[0] as Row | undefined;

  const cohortWeek = (await db.execute({
    sql: `SELECT COALESCE(SUM(cs.seats), 0) AS seats,
                 COALESCE(SUM(CASE WHEN EXISTS(SELECT 1 FROM payments p WHERE p.order_id = cs.order_id AND p.type = 'collection' AND p.status = 'successful') THEN cs.amount ELSE 0 END), 0) AS gross
          FROM carpool_seats cs
          JOIN carpool_trips t ON t.id = cs.trip_id
          JOIN orders o ON o.id = cs.order_id
          WHERE t.driver_id = ? AND t.environment = ? AND cs.status = 'booked'
            AND o.stage != 'Cancelled' AND o.rider_id = t.driver_id
            AND cs.created_at >= datetime('now', '-7 days') AND cs.created_at <= datetime('now')`,
    args: [user.sub, environment],
  })).rows[0] as Row | undefined;

  const settledStats = (await db.execute({
    sql: `SELECT COALESCE(SUM(cb.driver_amount), 0) AS settled
          FROM car_bookings cb
          JOIN carpool_seats cs ON cs.order_id = cb.order_id
          JOIN carpool_trips t ON t.id = cs.trip_id
          WHERE cb.driver_id = ? AND cb.environment = ? AND cb.status = 'completed'
            AND t.driver_id = ? AND t.environment = ?
            AND cb.settled_at >= datetime('now', '-7 days') AND cb.settled_at <= datetime('now')`,
    args: [user.sub, environment, user.sub, environment],
  })).rows[0] as Row | undefined;

  const activeSeats = Number(currentCommitments?.seats ?? 0);
  const heldActive = Number(currentCommitments?.held ?? 0);
  return c.json({
    routes,
    stats: {
      routes: routes.length,
      seatsBooked: Number(cohortWeek?.seats ?? 0),
      activeSeats,
      bookedSeatsWeek: Number(cohortWeek?.seats ?? 0),
      earnedWeek: Number(settledStats?.settled ?? 0),
      heldWeek: heldActive,
      heldActive,
      grossWeek: Number(cohortWeek?.gross ?? 0),
      reportedAt: new Date().toISOString(),
      kampalaDate,
    },
  });
});

const routeBody = z.object({
  originLabel: z.string().min(1).max(100), originLat: z.number().min(-90).max(90), originLng: z.number().min(-180).max(180),
  destLabel: z.string().min(1).max(100), destLat: z.number().min(-90).max(90), destLng: z.number().min(-180).max(180),
  stops: z.array(z.union([
    z.string().min(1).max(80),
    z.object({ label: z.string().min(1).max(80), lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }),
  ])).max(8).default([]),
  days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  departTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  seats: z.number().int().min(1).max(60),
  seatPrice: z.number().int().min(500).max(10_000_000),
  insuranceConfirmed: z.literal(true),
  termsAccepted: z.literal(true),
});

/** Check whether a recurring route conflicts with any existing live route or scheduled trip for the same driver or vehicle. */
async function hasRecurringRouteConflict(input: {
  environment: string;
  driverId: string;
  vehicleId: string;
  daysMask: number;
  departTime: string;
  distanceKm: number;
  excludeRouteId?: string;
}): Promise<boolean> {
  const myConflictMin = tripConflictDurationMinutes(input.distanceKm);
  const existingRoutes = (await db.execute({
    sql: `SELECT id, origin_lat, origin_lng, dest_lat, dest_lng, days_mask, depart_time
          FROM rideshare_routes
          WHERE environment = ? AND status = 'live' AND (driver_id = ? OR vehicle_id = ?)
            ${input.excludeRouteId ? "AND id != ?" : ""}`,
    args: [input.environment, input.driverId, input.vehicleId, ...(input.excludeRouteId ? [input.excludeRouteId] : [])],
  })).rows as Row[];

  for (const r of existingRoutes) {
    if ((Number(r.days_mask) & input.daysMask) === 0) continue;
    const otherKm = haversineKm(Number(r.origin_lat), Number(r.origin_lng), Number(r.dest_lat), Number(r.dest_lng));
    const otherConflictMin = tripConflictDurationMinutes(otherKm);
    if (recurringTimesOverlap(input.departTime, myConflictMin, String(r.depart_time), otherConflictMin)) {
      return true;
    }
  }

  // Also check against any existing materialized/one-off trips in the horizon.
  const { carpool } = await getCarSettings();
  const durationMin = estimateTripDurationMinutes(input.distanceKm);
  for (const { at } of routeTripTimes({ days_mask: input.daysMask, depart_time: input.departTime }, new Date(), carpool.cutoffMinutes)) {
    if (await hasTripScheduleConflict({
      environment: input.environment,
      driverId: input.driverId,
      vehicleId: input.vehicleId,
      departAt: at,
      distanceKm: input.distanceKm,
      durationMin,
      excludeRouteId: input.excludeRouteId,
    })) return true;
  }
  return false;
}

/** Publish a regular route. Validates permit, vehicle, capacity, and unified travel/time conflicts. */
rideshareRouteRoutes.post("/car/rideshare/my-routes", async (c) => {
  const user = c.get("user");
  const parsed = routeBody.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const d = parsed.data;
  const environment = await getPlatformEnvironment();
  const { kyc } = await getCarSettings();
  const [hasAssignEnv, hasVehicleSeatCap, hasVehicleIns, hasVehicleInsVerified, hasVehicleInsDoc] = await Promise.all([
    hasColumn("vehicle_assignments", "environment"),
    hasColumn("vehicles", "seat_capacity"),
    hasColumn("vehicles", "insurance_expiry"),
    hasColumn("vehicles", "insurance_verified_at"),
    hasColumn("vehicles", "insurance_doc_key"),
  ]);
  if (environment === "live" && kyc.vehicleInsuranceRequired && (!hasVehicleIns || !hasVehicleInsVerified)) {
    return c.json({ error: "migration_pending", message: "Vehicle insurance verification schema is not ready for live routes." }, 503);
  }

  const car = (await db.execute({
    sql: `SELECT v.id AS vehicle_id, v.category_id,
                 ${hasVehicleSeatCap ? "v.seat_capacity" : "NULL AS seat_capacity"},
                 ${hasVehicleIns ? "v.insurance_expiry" : "NULL AS insurance_expiry"},
                 ${hasVehicleInsVerified ? "v.insurance_verified_at" : "NULL AS insurance_verified_at"},
                 ${hasVehicleInsDoc ? "v.insurance_doc_key" : "NULL AS insurance_doc_key"},
                 cat.kind, cat.seats, p.licence_expiry FROM car_driver_state s
          JOIN car_partners p ON p.user_id = s.driver_id AND p.driver_status = 'approved'
          JOIN vehicles v ON v.id = s.vehicle_id AND v.status = 'approved'
          JOIN vehicle_categories cat ON cat.id = v.category_id
          JOIN vehicle_assignments a ON a.vehicle_id = v.id AND a.driver_id = s.driver_id AND a.status = 'active' ${hasAssignEnv ? "AND a.environment = ?" : ""}
          WHERE s.driver_id = ?`,
    args: hasAssignEnv ? [environment, user.sub] : [user.sub],
  })).rows[0] as Row | undefined;
  if (!car) return c.json({ error: "no_vehicle", message: "Add your driving permit and an approved car to publish." }, 409);
  if (!isPermitValidAt(car.licence_expiry, Date.now(), kyc.driverLicenceRequired)) {
    return c.json({ error: "licence_expired", message: "Your driving permit has expired. Renew it before publishing a route." }, 403);
  }
  if (!isInsuranceValidAt(car.insurance_expiry, Date.now(), !!kyc.vehicleInsuranceRequired, hasVehicleInsVerified ? car.insurance_verified_at : null, hasVehicleInsDoc ? car.insurance_doc_key : undefined)) {
    return c.json({ error: "insurance_expired", message: "This vehicle's independently verified insurance is missing or expired." }, 403);
  }
  if (car.kind !== "passenger") return c.json({ error: "not_a_passenger_vehicle", message: "Rideshare needs a passenger car." }, 409);
  const actualCap = effectiveVehicleSeatCapacity(car.seat_capacity, car.seats);
  if (actualCap == null) {
    return c.json({ error: "unknown_capacity", message: "This vehicle's passenger capacity must be configured before offering seats." }, 400);
  }
  const maxSeats = Math.max(0, actualCap - 1);
  if (d.seats > maxSeats) return c.json({ error: "too_many_seats", message: `This car can offer up to ${maxSeats} seats (driver seat reserved).` }, 400);

  // Reject unverified text-only stops without coordinates (no straight-line fabricated pins).
  const verifiedStops = resolveVerifiedTripStops({
    originLabel: d.originLabel, originLat: d.originLat, originLng: d.originLng,
    destLabel: d.destLabel, destLat: d.destLat, destLng: d.destLng,
    rawStops: d.stops,
  });
  if (verifiedStops.invalidStops.length > 0) {
    return c.json({
      error: "unverified_stop_location",
      message: `Unverified stop location(s): ${verifiedStops.invalidStops.join(", ")}. Select a verified stop or provide exact coordinates.`,
    }, 400);
  }

  const mask = daysToMask(d.days);
  const distanceKm = haversineKm(d.originLat, d.originLng, d.destLat, d.destLng);
  if (await hasRecurringRouteConflict({
    environment,
    driverId: user.sub,
    vehicleId: String(car.vehicle_id),
    daysMask: mask,
    departTime: d.departTime,
    distanceKm,
  })) {
    return c.json({ error: "schedule_conflict", message: "You or this vehicle already have an overlapping live route or scheduled trip near that time." }, 409);
  }

  const frozenStops = JSON.stringify(verifiedStops.stops.slice(1, -1).map((s) => ({ id: s.id, label: s.label, lat: s.lat, lng: s.lng })));
  const id = newId("rsr");
  await db.execute({
    sql: `INSERT INTO rideshare_routes (id, driver_id, vehicle_id, category_id, origin_label, origin_lat, origin_lng, dest_label, dest_lat, dest_lng,
            stops_json, days_mask, depart_time, seats, seat_price, status, insurance_confirmed_at, terms_accepted_at, environment)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'live', datetime('now'), datetime('now'), ?)`,
    args: [id, user.sub, String(car.vehicle_id), String(car.category_id), d.originLabel, d.originLat, d.originLng, d.destLabel, d.destLat, d.destLng,
      frozenStops, mask, d.departTime, d.seats, d.seatPrice, environment],
  });
  const trips = await materializeRouteTrips(id);

  // Notify followers in the SAME environment about newly posted trips on this route.
  if (trips > 0) {
    const hasFollowEnv = await hasColumn("rideshare_route_follows", "environment");
    const routeKey = rideshareRouteKey(d.originLabel, d.destLabel);
    const followers = (await db.execute({
      sql: hasFollowEnv
        ? "SELECT user_id, notify_on FROM rideshare_route_follows WHERE route_key = ? AND environment = ? AND user_id != ? LIMIT 100"
        : "SELECT user_id, notify_on FROM rideshare_route_follows WHERE route_key = ? AND user_id != ? LIMIT 100",
      args: hasFollowEnv ? [routeKey, environment, user.sub] : [routeKey, user.sub],
    })).rows as Row[];
    for (const f of followers) {
      notifyUser(String(f.user_id), {
        title: `New RideShare trips: ${d.originLabel} → ${d.destLabel}`,
        body: `Seats are now open at UGX ${d.seatPrice.toLocaleString("en-UG")} per seat.`,
        url: "/carpool",
        tag: `rideshare-route-${id}`,
      }).catch(() => undefined);
    }
  }

  return c.json({ id, trips }, 201);
});

/** Pause a route (future unbooked trips marked route_paused) or resume it (revalidating eligibility & conflicts, never reviving deliberately cancelled trips). */
rideshareRouteRoutes.post("/car/rideshare/my-routes/:id/status", async (c) => {
  const body = z.object({ status: z.enum(["live", "paused"]) }).safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: "invalid_body" }, 400);
  const id = c.req.param("id");
  const user = c.get("user");
  const environment = await getPlatformEnvironment();
  const route = (await db.execute({
    sql: "SELECT * FROM rideshare_routes WHERE id = ? AND driver_id = ? AND environment = ? AND status != 'deleted'",
    args: [id, user.sub, environment],
  })).rows[0] as Row | undefined;
  if (!route) return c.json({ error: "not_found" }, 404);

  const hasCancelReason = await hasColumn("carpool_trips", "cancel_reason");

  if (body.data.status === "live") {
    const { kyc } = await getCarSettings();
    const [hasAssignEnv, hasVehicleSeatCap, hasVehicleIns, hasVehicleInsVerified, hasVehicleInsDoc] = await Promise.all([
      hasColumn("vehicle_assignments", "environment"),
      hasColumn("vehicles", "seat_capacity"),
      hasColumn("vehicles", "insurance_expiry"),
      hasColumn("vehicles", "insurance_verified_at"),
      hasColumn("vehicles", "insurance_doc_key"),
    ]);
    if (environment === "live" && kyc.vehicleInsuranceRequired && (!hasVehicleIns || !hasVehicleInsVerified)) {
      return c.json({ error: "migration_pending", message: "Vehicle insurance verification schema is not ready for live routes." }, 503);
    }
    // Revalidate the ROUTE's own vehicle_id, assignment, actual capacity, permit & verified insurance (not car_driver_state).
    const routeCar = (await db.execute({
      sql: `SELECT p.driver_status, p.licence_expiry, v.status AS vehicle_status,
                   ${hasVehicleSeatCap ? "v.seat_capacity" : "NULL AS seat_capacity"},
                   ${hasVehicleIns ? "v.insurance_expiry" : "NULL AS insurance_expiry"},
                   ${hasVehicleInsVerified ? "v.insurance_verified_at" : "NULL AS insurance_verified_at"},
                   ${hasVehicleInsDoc ? "v.insurance_doc_key" : "NULL AS insurance_doc_key"},
                   cat.kind, cat.seats,
                   EXISTS(SELECT 1 FROM vehicle_assignments va WHERE va.driver_id = ? AND va.vehicle_id = v.id AND va.status = 'active' ${hasAssignEnv ? "AND va.environment = ?" : ""}) AS assigned_ok
            FROM car_partners p
            JOIN vehicles v ON v.id = ?
            JOIN vehicle_categories cat ON cat.id = v.category_id
            WHERE p.user_id = ?`,
      args: hasAssignEnv ? [user.sub, environment, String(route.vehicle_id), user.sub] : [user.sub, String(route.vehicle_id), user.sub],
    })).rows[0] as Row | undefined;
    const actualCap = routeCar ? effectiveVehicleSeatCapacity(routeCar.seat_capacity, routeCar.seats) : null;
    if (
      !routeCar ||
      routeCar.driver_status !== "approved" ||
      routeCar.vehicle_status !== "approved" ||
      Number(routeCar.assigned_ok) !== 1 ||
      routeCar.kind !== "passenger" ||
      !isPermitValidAt(routeCar.licence_expiry, Date.now(), kyc.driverLicenceRequired) ||
      !isInsuranceValidAt(routeCar.insurance_expiry, Date.now(), !!kyc.vehicleInsuranceRequired, hasVehicleInsVerified ? routeCar.insurance_verified_at : null, hasVehicleInsDoc ? routeCar.insurance_doc_key : undefined)
    ) {
      return c.json({ error: "driver_not_eligible", message: "Your driving permit, vehicle approval, insurance, or active assignment for this route's vehicle must be valid before resuming." }, 403);
    }
    if (actualCap == null || Number(route.seats) > actualCap - 1) {
      return c.json({ error: "capacity_exceeded", message: `This route offers ${route.seats} seats, which exceeds the vehicle's current passenger capacity (${actualCap ? actualCap - 1 : 0}).` }, 409);
    }
    const distanceKm = haversineKm(Number(route.origin_lat), Number(route.origin_lng), Number(route.dest_lat), Number(route.dest_lng));
    if (await hasRecurringRouteConflict({
      environment,
      driverId: user.sub,
      vehicleId: String(route.vehicle_id),
      daysMask: Number(route.days_mask),
      departTime: String(route.depart_time),
      distanceKm,
      excludeRouteId: id,
    })) {
      return c.json({ error: "schedule_conflict", message: "Cannot resume: you or this vehicle now have an overlapping route or trip." }, 409);
    }
  }

  await db.execute({
    sql: "UPDATE rideshare_routes SET status = ?, updated_at = datetime('now') WHERE id = ? AND driver_id = ? AND environment = ? AND status != 'deleted'",
    args: [body.data.status, id, user.sub, environment],
  });

  if (body.data.status === "paused") {
    await db.execute({
      sql: `UPDATE carpool_trips SET status = 'cancelled'${hasCancelReason ? ", cancel_reason = 'route_paused'" : ""}, updated_at = datetime('now')
            WHERE route_id = ? AND environment = ? AND status = 'open' AND seats_taken = 0 AND depart_at > datetime('now')`,
      args: [id, environment],
    });
    // RS2R-03: Release schedule slot locks for all paused/cancelled occurrences so no orphan locks remain.
    if (await hasTable("carpool_schedule_slots")) {
      await db.execute({
        sql: "DELETE FROM carpool_schedule_slots WHERE trip_id IN (SELECT id FROM carpool_trips WHERE route_id = ? AND environment = ? AND status = 'cancelled')",
        args: [id, environment],
      }).catch(() => undefined);
    }
  } else {
    // Only reopen future empty trips that were withdrawn by pausing — never resurrect deliberately cancelled trips.
    // RS2R-03: Atomically re-acquire schedule slot locks for each reopened trip.
    const pausedTrips = (await db.execute({
      sql: `SELECT id, depart_at, distance_km FROM carpool_trips
            WHERE route_id = ? AND environment = ? AND status = 'cancelled' AND seats_taken = 0 AND depart_at > datetime('now')
              ${hasCancelReason ? "AND cancel_reason = 'route_paused'" : ""}`,
      args: [id, environment],
    })).rows as Row[];
    for (const pt of pausedTrips) {
      const slotStmts = await buildScheduleSlotStatements({
        tripId: String(pt.id),
        environment,
        driverId: user.sub,
        vehicleId: String(route.vehicle_id),
        departAt: fromDb(String(pt.depart_at)),
        distanceKm: Number(pt.distance_km ?? 0),
      });
      try {
        await executeBatch([
          {
            sql: `UPDATE carpool_trips SET status = 'open'${hasCancelReason ? ", cancel_reason = NULL" : ""}, updated_at = datetime('now')
                  WHERE id = ? AND status = 'cancelled' AND seats_taken = 0`,
            args: [String(pt.id)],
          },
          ...slotStmts,
        ]);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes("UNIQUE") || msg.includes("PRIMARY KEY")) continue;
        throw err;
      }
    }
    await materializeRouteTrips(id);
  }
  return c.json({ ok: true });
});

/** The driver's next route trip with everyone booked on it. */
rideshareRouteRoutes.get("/car/rideshare/upcoming", async (c) => {
  const user = c.get("user");
  const environment = await getPlatformEnvironment();
  const t = (await db.execute({
    sql: `SELECT t.*, r.stops_json AS route_stops_json FROM carpool_trips t LEFT JOIN rideshare_routes r ON r.id = t.route_id
          WHERE t.driver_id = ? AND t.environment = ? AND t.status IN ('open', 'full', 'departed') AND t.depart_at >= datetime('now', '-2 hours')
          ORDER BY t.depart_at ASC LIMIT 1`,
    args: [user.sub, environment],
  })).rows[0] as Row | undefined;
  if (!t) return c.json({ trip: null });
  const seats = (await db.execute({
    sql: `SELECT cs.passenger_id, cs.seats, cs.amount, u.name, o.pickup_address, o.stage
          FROM carpool_seats cs JOIN users u ON u.id = cs.passenger_id JOIN orders o ON o.id = cs.order_id
          WHERE cs.trip_id = ? AND cs.status = 'booked' AND o.stage != 'Cancelled' AND o.environment = ?`,
    args: [String(t.id), environment],
  })).rows as Row[];
  const depart = fromDb(String(t.depart_at));
  const km = Number(t.distance_km ?? 0);
  return c.json({
    trip: {
      tripId: String(t.id), from: String(t.origin_label), to: String(t.dest_label), departAt: depart.toISOString(),
      arriveAt: km ? new Date(depart.getTime() + Math.round((km / 45) * 60) * 60_000).toISOString() : null,
      seatsTotal: Number(t.seats_total), seatsTaken: Number(t.seats_taken), earned: seats.reduce((n, s) => n + Number(s.amount ?? 0), 0),
      stops: parseStops(t.route_stops_json ?? t.stops_json), start: String(t.origin_label), end: String(t.dest_label),
      passengers: seats.map((s) => ({ id: String(s.passenger_id), name: String(s.name ?? "Passenger"), photo: null, pickup: String(s.pickup_address ?? t.origin_label), seats: Number(s.seats) })),
    },
  });
});
