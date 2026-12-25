import {
  carpoolDayBounds, kampalaCarpoolDate, rideshareDeparture, rideshareRouteKey, rideshareScheduleLabel, rideshareUpcomingDays, rideshareWeekday,
  RIDESHARE_UPCOUNTRY_KM, type RideshareDriverTrip, type RideshareRouteSummary,
} from "@peebee/shared";
import { Hono } from "hono";
import { z } from "zod";
import { requireAuth } from "../auth/middleware.js";
import { db, executeBatch } from "../db/client.js";
import { haversineKm } from "../lib/geo.js";
import { newId } from "../lib/ids.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { getCarSettings, getPlatformEnvironment } from "../lib/settings.js";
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
rideshareRouteRoutes.use("/car/rideshare/*", async (c, next) => {
  const browse = c.req.method === "GET" && BROWSE_PATHS.has(c.req.path);
  if (!(await hasTable("carpool_trips")) || (!browse && !(await routesReady()))) {
    return c.json({ error: "migration_pending", message: "Rideshare routes aren't ready yet." }, 503);
  }
  const settings = await getCarSettings();
  if (!settings.enabled || !settings.carpool.enabled) return c.json({ error: "carpool_disabled", message: "Rideshare isn't available right now." }, 403);
  await next();
});

const fromDb = (ts: string) => new Date(`${ts.replace(" ", "T")}Z`);
export const daysToMask = (days: readonly number[]) => [...new Set(days)].reduce((m, d) => m | (1 << d), 0);
export const maskToDays = (mask: number) => [0, 1, 2, 3, 4, 5, 6].filter((d) => (mask & (1 << d)) !== 0);
const parseStops = (json: unknown): string[] => { try { const v = JSON.parse(String(json ?? "[]")); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };

/** The trips a live route should have in the horizon (Kampala dates, after the booking cutoff). */
export function routeTripTimes(route: { days_mask: number; depart_time: string }, now = new Date(), cutoffMinutes = 0, horizonDays = RIDESHARE_ROUTE_HORIZON_DAYS) {
  const days = maskToDays(Number(route.days_mask));
  return rideshareUpcomingDays(horizonDays, now)
    .filter((day) => days.includes(rideshareWeekday(day)))
    .map((day) => ({ day, at: rideshareDeparture(day, String(route.depart_time)) }))
    .filter((t): t is { day: string; at: Date } => !!t.at && t.at.getTime() > now.getTime() + cutoffMinutes * 60_000);
}

/** Turns live routes into carpool trips for the next two weeks. Idempotent: each trip id is route + date. */
export async function materializeRouteTrips(routeId?: string): Promise<number> {
  const { carpool } = await getCarSettings();
  const routes = (await db.execute({
    sql: `SELECT * FROM rideshare_routes WHERE status = 'live'${routeId ? " AND id = ?" : ""}`,
    args: routeId ? [routeId] : [],
  })).rows as Row[];
  const statements = [];
  for (const r of routes) {
    for (const { day, at } of routeTripTimes({ days_mask: Number(r.days_mask), depart_time: String(r.depart_time) }, new Date(), carpool.cutoffMinutes)) {
      statements.push({
        sql: `INSERT OR IGNORE INTO carpool_trips (id, driver_id, vehicle_id, category_id, origin_label, origin_lat, origin_lng, dest_label, dest_lat, dest_lng,
                distance_km, depart_at, seats_total, seat_price, environment, route_id)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [`rst-${r.id}-${day}`, r.driver_id, r.vehicle_id, r.category_id, r.origin_label, r.origin_lat, r.origin_lng, r.dest_label, r.dest_lat, r.dest_lng,
          haversineKm(Number(r.origin_lat), Number(r.origin_lng), Number(r.dest_lat), Number(r.dest_lng)), toDbTime(at), r.seats, r.seat_price, r.environment, r.id],
      });
    }
  }
  if (statements.length) await executeBatch(statements);
  return statements.length;
}

const tripFromRow = (t: Row): RideshareDriverTrip => {
  const departAt = fromDb(String(t.depart_at)).toISOString();
  const km = t.distance_km == null ? null : Number(t.distance_km);
  return {
    tripId: String(t.id), routeId: t.route_id ? String(t.route_id) : null, departAt,
    schedule: t.days_mask != null ? rideshareScheduleLabel(maskToDays(Number(t.days_mask))) : null,
    driverId: String(t.driver_id), driverName: String(t.driver_name ?? "Driver"), driverPhoto: null,
    rating: t.rating == null ? null : Math.round(Number(t.rating) * 10) / 10,
    vehicleName: [t.make, t.model].filter(Boolean).join(" ") || String(t.category_name ?? "Car"), vehiclePhoto: null,
    plate: t.plate ? String(t.plate) : null,
    seatsLeft: Math.max(0, Number(t.seats_total) - Number(t.seats_taken)), seatsTotal: Number(t.seats_total), seatPrice: Number(t.seat_price),
    pickup: String(t.origin_label), dropoff: String(t.dest_label),
    // Average 45 km/h door to door; the driver's own estimate replaces this once captured.
    durationMin: km == null ? null : Math.max(15, Math.round((km / 45) * 60 / 5) * 5),
  };
};

const tripSelect = (ready: boolean) => `SELECT t.*, ${ready ? "r.days_mask" : "NULL AS days_mask"}, u.name AS driver_name, v.make, v.model, v.plate, cat.name AS category_name,
    (SELECT AVG(orr.rating) FROM order_ratings orr WHERE orr.rider_id = t.driver_id) AS rating
  FROM carpool_trips t JOIN users u ON u.id = t.driver_id JOIN vehicles v ON v.id = t.vehicle_id JOIN vehicle_categories cat ON cat.id = t.category_id
  ${ready ? "LEFT JOIN rideshare_routes r ON r.id = t.route_id" : ""}`;

/** Popular routes: every origin → destination pair with open trips in the next two weeks. */
rideshareRouteRoutes.get("/car/rideshare/routes", async (c) => {
  if (await routesReady()) await materializeRouteTrips().catch(() => 0);
  const environment = await getPlatformEnvironment();
  const rows = (await db.execute({
    sql: `SELECT origin_label, dest_label, AVG(origin_lat) AS olat, AVG(origin_lng) AS olng, AVG(dest_lat) AS dlat, AVG(dest_lng) AS dlng,
            MIN(seat_price) AS price, MIN(depart_at) AS next_at, COUNT(*) AS trips, COUNT(DISTINCT driver_id) AS drivers, AVG(distance_km) AS km
          FROM carpool_trips
          WHERE status = 'open' AND seats_taken < seats_total AND environment = ? AND depart_at >= datetime('now') AND depart_at < datetime('now', '+14 days')
          GROUP BY lower(origin_label), lower(dest_label) ORDER BY trips DESC LIMIT 40`,
    args: [environment],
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
  // Routes that start near the passenger come first.
  if (near) routes.sort((a, b) => haversineKm(lat, lng, a.fromLat, a.fromLng) - haversineKm(lat, lng, b.fromLat, b.fromLng));
  return c.json({ routes, nearLabel: near && routes[0] ? routes[0].from : null });
});

const routeQuery = z.object({ from: z.string().min(1).max(100), to: z.string().min(1).max(100), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() });

/** One route on one day: its regular drivers, pick-up and drop-off points, and the next trip when the day is empty. */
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
  const base = `${tripSelect(ready)} WHERE t.status = 'open' AND t.environment = ? AND lower(t.origin_label) = lower(?) AND lower(t.dest_label) = lower(?)`;
  const trips = ((await db.execute({
    sql: `${base} AND t.depart_at >= ? AND t.depart_at < ? AND t.depart_at >= datetime('now', ?) ORDER BY t.depart_at ASC LIMIT 40`,
    args: [environment, q.data.from, q.data.to, toDbTime(bounds.start), toDbTime(bounds.end), `+${carpool.cutoffMinutes} minutes`],
  })).rows as Row[]).map(tripFromRow);
  const next = trips.length ? null : ((await db.execute({
    sql: `${base} AND t.seats_taken < t.seats_total AND t.depart_at >= ? AND t.depart_at >= datetime('now', ?) ORDER BY t.depart_at ASC LIMIT 1`,
    args: [environment, q.data.from, q.data.to, toDbTime(bounds.end), `+${carpool.cutoffMinutes} minutes`],
  })).rows as Row[]).map(tripFromRow)[0] ?? null;
  const routes = ready ? (await db.execute({
    sql: "SELECT stops_json, driver_id FROM rideshare_routes WHERE status = 'live' AND environment = ? AND lower(origin_label) = lower(?) AND lower(dest_label) = lower(?)",
    args: [environment, q.data.from, q.data.to],
  })).rows as Row[] : [];
  const drivers = new Set([...routes.map((r) => String(r.driver_id)), ...trips.map((t) => t.driverId)]);
  const stops = [...new Set(routes.flatMap((r) => parseStops(r.stops_json)))];
  const follow = !ready ? undefined : (await db.execute({
    sql: "SELECT notify_on FROM rideshare_route_follows WHERE user_id = ? AND route_key = ?",
    args: [user.sub, rideshareRouteKey(q.data.from, q.data.to)],
  })).rows[0] as Row | undefined;
  return c.json({
    from: q.data.from, to: q.data.to, date, drivers: drivers.size, trips,
    pickups: [q.data.from, ...stops], dropoffs: [...stops.slice().reverse(), q.data.to].filter((s, i, a) => a.indexOf(s) === i),
    following: !!follow, notifyOn: follow?.notify_on ? String(follow.notify_on) : null, nextTrip: next,
  });
});

const followBody = z.object({ from: z.string().min(1).max(100), to: z.string().min(1).max(100), notifyOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() });
rideshareRouteRoutes.post("/car/rideshare/follows", async (c) => {
  const b = followBody.safeParse(await c.req.json().catch(() => ({})));
  if (!b.success) return c.json({ error: "invalid_body" }, 400);
  const user = c.get("user");
  await db.execute({
    sql: `INSERT INTO rideshare_route_follows (user_id, route_key, origin_label, dest_label, notify_on) VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(user_id, route_key) DO UPDATE SET notify_on = excluded.notify_on`,
    args: [user.sub, rideshareRouteKey(b.data.from, b.data.to), b.data.from, b.data.to, b.data.notifyOn ?? null],
  });
  return c.json({ ok: true });
});
rideshareRouteRoutes.delete("/car/rideshare/follows", async (c) => {
  const b = followBody.safeParse(c.req.query());
  if (!b.success) return c.json({ error: "invalid_query" }, 400);
  await db.execute({ sql: "DELETE FROM rideshare_route_follows WHERE user_id = ? AND route_key = ?", args: [c.get("user").sub, rideshareRouteKey(b.data.from, b.data.to)] });
  return c.json({ ok: true });
});

// ------------------------------------------------------------------ Driver side

async function driverCar(userId: string) {
  return (await db.execute({
    sql: `SELECT v.id AS vehicle_id, v.category_id, v.status AS vehicle_status, cat.kind, cat.seats, p.driver_status, p.licence_expiry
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
  const expiry = car?.licence_expiry ? String(car.licence_expiry) : null;
  const expired = expiry ? Date.parse(expiry) < Date.now() : false;
  const permit = !car || car.driver_status === "none" ? "missing" : car.driver_status === "approved" ? (expired ? "expired" : "verified") : "pending";
  const vehicle = !car?.vehicle_id ? "missing" : car.vehicle_status === "approved" ? "verified" : "pending";
  return c.json({
    permit: { status: permit, detail: expiry ? `Expires ${expiry.slice(0, 10)}` : null },
    vehicle: { status: vehicle, detail: "Logbook & insurance" },
    maxSeats: car?.seats != null ? Math.max(0, Number(car.seats) - 1) : null,
  });
});

rideshareRouteRoutes.get("/car/rideshare/my-routes", async (c) => {
  const user = c.get("user");
  const environment = await getPlatformEnvironment();
  const rows = (await db.execute({
    sql: "SELECT * FROM rideshare_routes WHERE driver_id = ? AND environment = ? AND status != 'deleted' ORDER BY status = 'live' DESC, created_at DESC LIMIT 30",
    args: [user.sub, environment],
  })).rows as Row[];
  const today = carpoolDayBounds(kampalaCarpoolDate())!;
  const routes = [];
  for (const r of rows) {
    const stat = (await db.execute({
      sql: `SELECT MIN(CASE WHEN depart_at >= datetime('now') AND status = 'open' THEN depart_at END) AS next_at,
              SUM(CASE WHEN depart_at >= ? AND depart_at < ? THEN seats_taken ELSE 0 END) AS today
            FROM carpool_trips WHERE route_id = ?`,
      args: [toDbTime(today.start), toDbTime(today.end), String(r.id)],
    })).rows[0] as Row | undefined;
    routes.push({
      id: String(r.id), from: String(r.origin_label), to: String(r.dest_label), stops: parseStops(r.stops_json), days: maskToDays(Number(r.days_mask)),
      departTime: String(r.depart_time), seats: Number(r.seats), seatPrice: Number(r.seat_price), status: r.status === "paused" ? "paused" : "live",
      bookedToday: Number(stat?.today ?? 0), nextDepartAt: stat?.next_at ? fromDb(String(stat.next_at)).toISOString() : null,
    });
  }
  const week = (await db.execute({
    sql: `SELECT COALESCE(SUM(cs.seats), 0) AS seats,
                 COALESCE(SUM(CASE WHEN EXISTS(SELECT 1 FROM payments p WHERE p.order_id = cs.order_id AND p.type = 'collection' AND p.status = 'successful') THEN cs.amount ELSE 0 END), 0) AS amount
          FROM carpool_seats cs JOIN carpool_trips t ON t.id = cs.trip_id
          WHERE t.driver_id = ? AND t.environment = ? AND cs.status = 'booked' AND t.depart_at >= datetime('now', '-7 days')`,
    args: [user.sub, environment],
  })).rows[0] as Row | undefined;
  return c.json({ routes, stats: { routes: routes.length, seatsBooked: Number(week?.seats ?? 0), earnedWeek: Number(week?.amount ?? 0) } });
});

const routeBody = z.object({
  originLabel: z.string().min(1).max(100), originLat: z.number().min(-90).max(90), originLng: z.number().min(-180).max(180),
  destLabel: z.string().min(1).max(100), destLat: z.number().min(-90).max(90), destLng: z.number().min(-180).max(180),
  stops: z.array(z.string().min(1).max(80)).max(8).default([]),
  days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  departTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  seats: z.number().int().min(1).max(60),
  seatPrice: z.number().int().min(500).max(10_000_000),
  insuranceConfirmed: z.literal(true),
  termsAccepted: z.literal(true),
});

/** Publish a regular route. The permit and vehicle papers are checked here, at publish, not before. */
rideshareRouteRoutes.post("/car/rideshare/my-routes", async (c) => {
  const user = c.get("user");
  const parsed = routeBody.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const d = parsed.data;
  const car = (await db.execute({
    sql: `SELECT v.id AS vehicle_id, v.category_id, cat.kind, cat.seats, p.licence_expiry FROM car_driver_state s
          JOIN car_partners p ON p.user_id = s.driver_id AND p.driver_status = 'approved'
          JOIN vehicles v ON v.id = s.vehicle_id AND v.status = 'approved'
          JOIN vehicle_categories cat ON cat.id = v.category_id
          JOIN vehicle_assignments a ON a.vehicle_id = v.id AND a.driver_id = s.driver_id AND a.status = 'active'
          WHERE s.driver_id = ?`,
    args: [user.sub],
  })).rows[0] as Row | undefined;
  if (!car) return c.json({ error: "no_vehicle", message: "Add your driving permit and an approved car to publish." }, 409);
  if (car.licence_expiry && Date.parse(`${String(car.licence_expiry).slice(0, 10)}T23:59:59Z`) < Date.now()) {
    return c.json({ error: "licence_expired", message: "Your driving permit has expired. Renew it before publishing a route." }, 403);
  }
  if (car.kind !== "passenger") return c.json({ error: "not_a_passenger_vehicle", message: "Rideshare needs a passenger car." }, 409);
  if (car.seats == null || !Number.isFinite(Number(car.seats)) || Number(car.seats) <= 1) {
    return c.json({ error: "unknown_capacity", message: "This vehicle's passenger capacity must be configured before offering seats." }, 400);
  }
  const maxSeats = Math.max(0, Number(car.seats) - 1);
  if (d.seats > maxSeats) return c.json({ error: "too_many_seats", message: `This car can offer up to ${maxSeats} seats.` }, 400);
  const environment = await getPlatformEnvironment();
  const mask = daysToMask(d.days);
  const conflict = await db.execute({
    sql: `SELECT id FROM rideshare_routes
          WHERE environment = ? AND status = 'live' AND (driver_id = ? OR vehicle_id = ?)
            AND depart_time = ? AND (days_mask & ?) != 0 LIMIT 1`,
    args: [environment, user.sub, String(car.vehicle_id), d.departTime, mask],
  });
  if (conflict.rows.length > 0) {
    return c.json({ error: "schedule_conflict", message: "You or this vehicle already have an overlapping live route at that departure time." }, 409);
  }
  const id = newId("rsr");
  await db.execute({
    sql: `INSERT INTO rideshare_routes (id, driver_id, vehicle_id, category_id, origin_label, origin_lat, origin_lng, dest_label, dest_lat, dest_lng,
            stops_json, days_mask, depart_time, seats, seat_price, status, insurance_confirmed_at, terms_accepted_at, environment)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'live', datetime('now'), datetime('now'), ?)`,
    args: [id, user.sub, String(car.vehicle_id), String(car.category_id), d.originLabel, d.originLat, d.originLng, d.destLabel, d.destLat, d.destLng,
      JSON.stringify(d.stops), mask, d.departTime, d.seats, d.seatPrice, environment],
  });
  const trips = await materializeRouteTrips(id);
  return c.json({ id, trips }, 201);
});

/** Pause a route (its future unbooked trips are withdrawn, and booked trips stop accepting new seats) or put it live again. */
rideshareRouteRoutes.post("/car/rideshare/my-routes/:id/status", async (c) => {
  const body = z.object({ status: z.enum(["live", "paused"]) }).safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: "invalid_body" }, 400);
  const id = c.req.param("id");
  const environment = await getPlatformEnvironment();
  const res = await db.execute({
    sql: "UPDATE rideshare_routes SET status = ?, updated_at = datetime('now') WHERE id = ? AND driver_id = ? AND environment = ? AND status != 'deleted'",
    args: [body.data.status, id, c.get("user").sub, environment],
  });
  if (!res.rowsAffected) return c.json({ error: "not_found" }, 404);
  if (body.data.status === "paused") {
    await db.execute({ sql: "UPDATE carpool_trips SET status = 'cancelled', updated_at = datetime('now') WHERE route_id = ? AND environment = ? AND status = 'open' AND seats_taken = 0 AND depart_at > datetime('now')", args: [id, environment] });
  } else {
    // Reopen future empty trips that were withdrawn when pausing, then materialize any new dates in the horizon.
    await db.execute({ sql: "UPDATE carpool_trips SET status = 'open', updated_at = datetime('now') WHERE route_id = ? AND environment = ? AND status = 'cancelled' AND seats_taken = 0 AND depart_at > datetime('now')", args: [id, environment] });
    await materializeRouteTrips(id);
  }
  return c.json({ ok: true });
});

/** The driver's next route trip with everyone booked on it. */
rideshareRouteRoutes.get("/car/rideshare/upcoming", async (c) => {
  const user = c.get("user");
  const environment = await getPlatformEnvironment();
  const t = (await db.execute({
    sql: `SELECT t.*, r.stops_json FROM carpool_trips t LEFT JOIN rideshare_routes r ON r.id = t.route_id
          WHERE t.driver_id = ? AND t.environment = ? AND t.status IN ('open', 'full', 'departed') AND t.depart_at >= datetime('now', '-2 hours')
          ORDER BY t.depart_at ASC LIMIT 1`,
    args: [user.sub, environment],
  })).rows[0] as Row | undefined;
  if (!t) return c.json({ trip: null });
  const seats = (await db.execute({
    sql: `SELECT cs.passenger_id, cs.seats, cs.amount, u.name, o.pickup_address FROM carpool_seats cs JOIN users u ON u.id = cs.passenger_id JOIN orders o ON o.id = cs.order_id
          WHERE cs.trip_id = ? AND cs.status = 'booked'`,
    args: [String(t.id)],
  })).rows as Row[];
  const depart = fromDb(String(t.depart_at));
  const km = Number(t.distance_km ?? 0);
  return c.json({ trip: {
    tripId: String(t.id), from: String(t.origin_label), to: String(t.dest_label), departAt: depart.toISOString(),
    arriveAt: km ? new Date(depart.getTime() + Math.round((km / 45) * 60) * 60_000).toISOString() : null,
    seatsTotal: Number(t.seats_total), seatsTaken: Number(t.seats_taken), earned: seats.reduce((n, s) => n + Number(s.amount ?? 0), 0),
    stops: parseStops(t.stops_json), start: String(t.origin_label), end: String(t.dest_label),
    passengers: seats.map((s) => ({ id: String(s.passenger_id), name: String(s.name ?? "Passenger"), photo: null, pickup: String(s.pickup_address ?? t.origin_label), seats: Number(s.seats) })),
  } });
});
