import { carpoolDayBounds, kampalaCarpoolDate, type CarpoolSeatHold } from "@peebee/shared";
import { Hono } from "hono";
import { z } from "zod";
import { requireAuth } from "../auth/middleware.js";
import { db, executeBatch, requireChangedRow } from "../db/client.js";
import { haversineKm } from "../lib/geo.js";
import { newId } from "../lib/ids.js";
import { hasTable } from "../lib/schema.js";
import { getCarSettings, getPlatformEnvironment } from "../lib/settings.js";
import { createOrderFromInput } from "../orders/routes.js";
import { toDbTime } from "./scheduled.js";

type Row = Record<string, unknown>;

/** Carpool: a driver publishes a trip, passengers book seats. Closed until an admin switches it on. */
export const carpoolRoutes = new Hono();
carpoolRoutes.use("/car/carpool/*", requireAuth);
carpoolRoutes.use("/car/carpool/*", async (c, next) => {
  if (!(await hasTable("car_bookings")) || !(await hasTable("carpool_trips"))) return c.json({ error: "carpool_unavailable", message: "Carpool isn't ready yet." }, 503);
  const settings = await getCarSettings();
  if (!settings.enabled || !settings.carpool.enabled) return c.json({ error: "carpool_disabled", message: "Carpool isn't available right now." }, 403);
  await next();
});

const fromDb = (ts: string) => new Date(`${ts.replace(" ", "T")}Z`);

const DEMO_ROUTES = [
  { from: ["Entebbe City", 0.0612, 32.4637], to: ["Kampala", 0.3136, 32.5811], price: 15_000, driver: 1 },
  { from: ["Kampala", 0.3136, 32.5811], to: ["Entebbe City", 0.0612, 32.4637], price: 15_000, driver: 2 },
  { from: ["Kampala", 0.3136, 32.5811], to: ["Mukono", 0.3533, 32.7553], price: 10_000, driver: 4 },
  { from: ["Kampala", 0.3136, 32.5811], to: ["Jinja", 0.4244, 33.2042], price: 25_000, driver: 3 },
] as const;

const DEMO_NEARBY_DESTINATIONS = [
  { label: "City centre", lat: 0.05, lng: 0.02, price: 6_000, driver: 1 },
  { label: "Market district", lat: -0.04, lng: 0.06, price: 7_000, driver: 2 },
  { label: "Transit hub", lat: 0.07, lng: -0.03, price: 8_000, driver: 3 },
  { label: "Neighbouring town", lat: -0.06, lng: -0.06, price: 9_000, driver: 4 },
] as const;

const demoCoordinatePart = (value: number) => {
  const scaled = Math.round(value * 100);
  return `${scaled < 0 ? "n" : "p"}${String(Math.abs(scaled)).padStart(4, "0")}`;
};

/** Refresh shared, bookable sandbox trips without ever creating live listings. */
async function ensureDemoTrips(date: string | undefined, cutoffMinutes: number, near?: { lat: number; lng: number }): Promise<void> {
  const ready = (await db.execute({ sql: "SELECT 1 FROM vehicles WHERE id = 'demo-rideshare-car-1' LIMIT 1", args: [] })).rows.length > 0;
  if (!ready) return; // Migration 0088 can land after the code.
  const today = kampalaCarpoolDate();
  const days = date ? [date] : [today, kampalaCarpoolDate(new Date(Date.now() + 86_400_000)), kampalaCarpoolDate(new Date(Date.now() + 2 * 86_400_000))];
  const existing = new Set((await db.execute({
    sql: "SELECT id FROM carpool_trips WHERE id LIKE 'demo-rideshare-%' AND depart_at >= ? AND depart_at < ?",
    args: [toDbTime(carpoolDayBounds(days[0]!)!.start), toDbTime(carpoolDayBounds(days.at(-1)!)!.end)],
  })).rows.map((row) => String(row.id)));
  const statements = [];
  for (const day of days) {
    const dayTime = carpoolDayBounds(day)?.start.getTime() ?? NaN;
    if (!Number.isFinite(dayTime) || dayTime < Date.now() - 86_400_000 || dayTime > Date.now() + 14 * 86_400_000) continue;
    for (const route of DEMO_ROUTES) for (const hour of [6, 9, 13, 16]) {
      const departure = new Date(dayTime + hour * 3_600_000);
      if (departure.getTime() <= Date.now() + cutoffMinutes * 60_000) continue;
      const n = route.driver;
      const id = `demo-rideshare-${day}-${n}-${hour}`;
      if (existing.has(id)) continue;
      statements.push({
        sql: `INSERT OR IGNORE INTO carpool_trips
          (id, driver_id, vehicle_id, category_id, origin_label, origin_lat, origin_lng, dest_label, dest_lat, dest_lng, distance_km, depart_at, seats_total, seat_price, environment)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 3, ?, 'sandbox')`,
        args: [id, `demo-rideshare-driver-${n}`, `demo-rideshare-car-${n}`, n === 3 ? "peebee-car-large" : "peebee-car-normal",
          route.from[0], route.from[1], route.from[2], route.to[0], route.to[1], route.to[2],
          haversineKm(route.from[1], route.from[2], route.to[1], route.to[2]), toDbTime(departure), route.price],
      });
    }
    if (near) {
      const originLat = Math.round(near.lat * 100) / 100;
      const originLng = Math.round(near.lng * 100) / 100;
      const locationKey = `${demoCoordinatePart(near.lat)}-${demoCoordinatePart(near.lng)}`;
      for (const [index, route] of DEMO_NEARBY_DESTINATIONS.entries()) for (const hour of [6, 9, 13, 16]) {
        const departure = new Date(dayTime + hour * 3_600_000);
        if (departure.getTime() <= Date.now() + cutoffMinutes * 60_000) continue;
        const id = `demo-rideshare-near-${day}-${locationKey}-${index}-${hour}`;
        if (existing.has(id)) continue;
        const destLat = originLat + route.lat;
        const destLng = originLng + route.lng;
        statements.push({
          sql: `INSERT OR IGNORE INTO carpool_trips
            (id, driver_id, vehicle_id, category_id, origin_label, origin_lat, origin_lng, dest_label, dest_lat, dest_lng, distance_km, depart_at, seats_total, seat_price, environment)
            VALUES (?, ?, ?, ?, 'Nearby area', ?, ?, ?, ?, ?, ?, ?, 3, ?, 'sandbox')`,
          args: [id, `demo-rideshare-driver-${route.driver}`, `demo-rideshare-car-${route.driver}`, route.driver === 3 ? "peebee-car-large" : "peebee-car-normal",
            originLat, originLng, route.label, destLat, destLng, haversineKm(originLat, originLng, destLat, destLng), toDbTime(departure), route.price],
        });
      }
    }
  }
  if (statements.length) await executeBatch(statements);
}

/**
 * Gives back seats held by bookings that were cancelled, or never paid in
 * time. Run before listing and from the scheduled sweep, so seat counts stay
 * right without touching the order cancellation code.
 */
export async function releaseStaleSeats(): Promise<number> {
  if (!(await hasTable("carpool_trips"))) return 0;
  const { carpool } = await getCarSettings();
  // Unpaid and past the pay window: cancel the order (nothing was collected).
  const unpaid = await db.execute({
    sql: `SELECT cs.order_id FROM carpool_seats cs JOIN orders o ON o.id = cs.order_id
          JOIN carpool_trips t ON t.id = cs.trip_id
          WHERE cs.status = 'booked' AND o.stage = 'Match'
            AND (cs.created_at <= datetime('now', ?) OR t.depart_at <= datetime('now'))
            AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.status IN ('pending','unknown','successful'))`,
    args: [`-${carpool.payWithinMinutes} minutes`],
  });
  for (const row of unpaid.rows as Row[]) {
    try {
      await executeBatch([
        { sql: "UPDATE orders SET stage = 'Cancelled', updated_at = datetime('now') WHERE id = ? AND stage = 'Match' AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id = orders.id AND p.status IN ('pending','unknown','successful'))", args: [String(row.order_id)] },
        requireChangedRow,
        { sql: "INSERT INTO order_events (id, order_id, stage, note) VALUES (?, ?, 'Cancelled', 'Seat released: not paid in time')", args: [newId("evt"), String(row.order_id)] },
      ]);
    } catch (error) {
      const stillUnpaid = (await db.execute({sql:"SELECT 1 FROM orders WHERE id=? AND stage='Match' AND NOT EXISTS(SELECT 1 FROM payments p WHERE p.order_id=orders.id AND p.status IN ('pending','unknown','successful'))",args:[String(row.order_id)]})).rows.length;
      if (stillUnpaid) throw error;
    }
  }
  const stale = await db.execute({
    sql: `SELECT cs.id, cs.trip_id, cs.seats FROM carpool_seats cs JOIN orders o ON o.id = cs.order_id
          WHERE cs.status = 'booked' AND o.stage = 'Cancelled'
            AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.status IN ('pending','unknown'))`,
    args: [],
  });
  let released = 0;
  for (const row of stale.rows as Row[]) {
    // Only the request that flips booked -> cancelled returns the seats.
    try {
      await executeBatch([
        {sql:"UPDATE carpool_seats SET status='cancelled' WHERE id=? AND status='booked' AND EXISTS(SELECT 1 FROM orders o WHERE o.id=carpool_seats.order_id AND o.stage='Cancelled' AND NOT EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.status IN ('pending','unknown')))",args:[String(row.id)]},
        requireChangedRow,
        {sql:`UPDATE carpool_trips SET seats_taken=MAX(0,seats_taken-?),status=CASE WHEN status='full' THEN 'open' ELSE status END,updated_at=datetime('now') WHERE id=?`,args:[Number(row.seats),String(row.trip_id)]},
        requireChangedRow,
      ]);
      released += Number(row.seats);
    } catch(error) {
      const stillReleasable=(await db.execute({sql:"SELECT 1 FROM carpool_seats cs JOIN orders o ON o.id=cs.order_id WHERE cs.id=? AND cs.status='booked' AND o.stage='Cancelled' AND NOT EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.status IN ('pending','unknown'))",args:[String(row.id)]})).rows.length;
      if(stillReleasable)throw error;
    }
  }
  return released;
}

// ---- Driver: publish and manage trips ---------------------------------------

const placeSchema = { label: z.string().trim().min(2).max(160), lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) };
const publishSchema = z.object({
  originLabel: placeSchema.label,
  originLat: placeSchema.lat,
  originLng: placeSchema.lng,
  destLabel: placeSchema.label,
  destLat: placeSchema.lat,
  destLng: placeSchema.lng,
  departAt: z.string().max(40),
  seats: z.number().int().min(1).max(60),
  seatPrice: z.number().int().min(1).max(10_000_000),
  repeatWeeks: z.number().int().min(0).max(52).optional(),
});

carpoolRoutes.post("/car/carpool/trips", async (c) => {
  const user = c.get("user");
  const parsed = publishSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const d = parsed.data;
  const { carpool } = await getCarSettings();

  const car = (
    await db.execute({
      sql: `SELECT v.id AS vehicle_id, v.category_id, cat.kind, cat.seats, p.licence_expiry FROM car_driver_state s
            JOIN car_partners p ON p.user_id = s.driver_id AND p.driver_status = 'approved'
            JOIN vehicles v ON v.id = s.vehicle_id AND v.status = 'approved'
            JOIN vehicle_categories cat ON cat.id = v.category_id
            JOIN vehicle_assignments a ON a.vehicle_id = v.id AND a.driver_id = s.driver_id AND a.status = 'active'
            WHERE s.driver_id = ?`,
      args: [user.sub],
    })
  ).rows[0] as Row | undefined;
  if (!car) return c.json({ error: "no_vehicle", message: "You need an approved driver account with an assigned vehicle." }, 409);
  if (car.licence_expiry && Date.parse(`${String(car.licence_expiry).slice(0, 10)}T23:59:59Z`) < Date.now()) {
    return c.json({ error: "licence_expired", message: "Your driving permit has expired. Renew it before publishing trips." }, 403);
  }
  if (car.kind !== "passenger") return c.json({ error: "not_a_passenger_vehicle", message: "Carpool needs a passenger car." }, 409);
  // Never default unknown capacity to 60 — require an approved passenger seat count.
  if (car.seats == null || !Number.isFinite(Number(car.seats)) || Number(car.seats) <= 1) {
    return c.json({ error: "unknown_capacity", message: "This vehicle's passenger capacity must be configured before offering seats." }, 400);
  }
  const maxSeats = Math.max(0, Number(car.seats) - 1);
  if (d.seats > maxSeats) return c.json({ error: "too_many_seats", message: `This vehicle can offer up to ${maxSeats} seats.` }, 400);

  const first = new Date(d.departAt);
  if (Number.isNaN(first.getTime())) return c.json({ error: "invalid_time", message: "That departure time isn't valid." }, 400);
  if (first.getTime() < Date.now() + carpool.cutoffMinutes * 60000) return c.json({ error: "invalid_time", message: "Pick a departure time further ahead." }, 400);
  const repeat = d.repeatWeeks ?? 0;
  if (repeat > carpool.maxRepeatWeeks) return c.json({ error: "repeat_not_allowed", message: carpool.maxRepeatWeeks === 0 ? "Repeating trips isn't available." : `You can repeat a trip for up to ${carpool.maxRepeatWeeks} weeks.` }, 400);

  const distanceKm = haversineKm(d.originLat, d.originLng, d.destLat, d.destLng);
  const environment = await getPlatformEnvironment();

  for (let week = 0; week <= repeat; week += 1) {
    const dep = new Date(first.getTime() + week * 7 * 86400000);
    const conflict = await db.execute({
      sql: `SELECT id FROM carpool_trips
            WHERE environment = ? AND (driver_id = ? OR vehicle_id = ?) AND status IN ('open', 'full', 'departed')
              AND depart_at >= ? AND depart_at <= ? LIMIT 1`,
      args: [environment, user.sub, String(car.vehicle_id), toDbTime(new Date(dep.getTime() - 2 * 3_600_000)), toDbTime(new Date(dep.getTime() + 2 * 3_600_000))],
    });
    if (conflict.rows.length > 0) {
      return c.json({ error: "schedule_conflict", message: "You or this vehicle already have another trip scheduled near that time." }, 409);
    }
  }

  const ids: string[] = [];
  for (let week = 0; week <= repeat; week += 1) {
    const id = newId("cpt");
    ids.push(id);
    await db.execute({
      sql: `INSERT INTO carpool_trips (id, driver_id, vehicle_id, category_id, origin_label, origin_lat, origin_lng, dest_label, dest_lat, dest_lng,
              distance_km, depart_at, seats_total, seat_price, environment)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [id, user.sub, String(car.vehicle_id), String(car.category_id), d.originLabel, d.originLat, d.originLng, d.destLabel, d.destLat, d.destLng,
        distanceKm, toDbTime(new Date(first.getTime() + week * 7 * 86400000)), d.seats, d.seatPrice, environment],
    });
  }
  return c.json({ ids }, 201);
});

/** The driver's upcoming trips with who booked each. */
carpoolRoutes.get("/car/carpool/my-trips", async (c) => {
  const user = c.get("user");
  await releaseStaleSeats();
  const environment=await getPlatformEnvironment();
  const trips = (await db.execute({
    sql: `SELECT * FROM carpool_trips
          WHERE driver_id = ? AND environment = ? AND (status IN ('open', 'full', 'departed') OR depart_at >= datetime('now', '-2 days'))
          ORDER BY CASE WHEN depart_at >= datetime('now') THEN 0 ELSE 1 END,
                   CASE WHEN depart_at >= datetime('now') THEN depart_at END ASC,
                   depart_at DESC, id ASC LIMIT 60`,
    args: [user.sub,environment],
  })).rows as Row[];
  const out = [];
  for (const t of trips) {
    const seats = (await db.execute({
      sql: `SELECT cs.order_id, cs.seats, cs.amount, u.name, o.stage, o.pickup_lat, o.pickup_lng, o.destination_lat, o.destination_lng,
                   o.pickup_address, o.destination_address, o.estimated_total,
                   CASE WHEN EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.status IN ('pending','unknown')) THEN 'pending'
                        WHEN EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.type='collection' AND p.status='successful') THEN 'paid'
                        ELSE 'unpaid' END AS payment_status
            FROM carpool_seats cs JOIN users u ON u.id = cs.passenger_id JOIN orders o ON o.id = cs.order_id
            WHERE cs.trip_id = ? AND cs.status = 'booked' AND o.environment = ? AND o.rider_id = ?`,
      args: [String(t.id),environment,user.sub],
    })).rows;
    out.push({ ...t, depart_at: fromDb(String(t.depart_at)).toISOString(), passengers: seats });
  }
  return c.json({ trips: out });
});

carpoolRoutes.post("/car/carpool/trips/:id/status", async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const parsed = z.object({ status: z.enum(["departed", "completed", "cancelled"]) }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
  const environment=await getPlatformEnvironment();
  await releaseStaleSeats();
  const trip = (await db.execute({ sql: "SELECT * FROM carpool_trips WHERE id = ? AND driver_id = ? AND environment = ?", args: [id, user.sub,environment] })).rows[0] as Row | undefined;
  if (!trip) return c.json({ error: "not_found" }, 404);
  const next = parsed.data.status;
  const allowed: Record<string, string[]> = { open: ["departed", "cancelled"], full: ["departed", "cancelled"], departed: ["completed"] };
  if (!(allowed[String(trip.status)] ?? []).includes(next)) return c.json({ error: "invalid_status", message: `A ${trip.status} trip can't be marked ${next}.` }, 409);
  if (next === "cancelled" && Number(trip.seats_taken) > 0) return c.json({ error: "has_passengers", message: "Passengers have booked this trip — please contact Peebee support to cancel it." }, 409);
  // Do not allow departing far ahead of the scheduled departure time (e.g. departing tomorrow's trip today).
  if (next === "departed" && fromDb(String(trip.depart_at)).getTime() - Date.now() > 3 * 60 * 60_000) {
    return c.json({ error: "too_early", message: "You can only mark this trip departed closer to its scheduled departure time." }, 409);
  }
  // Keep trip and individual booking states separate. No transition can race a new reservation or an unresolved payment.
  const pendingPayment="EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.status IN ('pending','unknown'))";
  const departureGate=`NOT EXISTS(SELECT 1 FROM carpool_seats cs JOIN orders o ON o.id=cs.order_id WHERE cs.trip_id=carpool_trips.id AND (${pendingPayment} OR (cs.status='booked' AND o.stage IN ('Create','Match','Fund') AND NOT EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.type='collection' AND p.status='successful'))))`;
  const completeGate=`NOT EXISTS(SELECT 1 FROM carpool_seats cs JOIN orders o ON o.id=cs.order_id WHERE cs.trip_id=carpool_trips.id AND (${pendingPayment} OR (cs.status='booked' AND o.stage NOT IN ('Settle','Cancelled'))))`;
  const gate=next==="cancelled"?"seats_taken=0":next==="departed"?departureGate:completeGate;
  const updated=await db.execute({sql:`UPDATE carpool_trips SET status=?,updated_at=datetime('now') WHERE id=? AND driver_id=? AND environment=? AND status=? AND ${gate}`,args:[next,id,user.sub,environment,String(trip.status)]});
  if(!updated.rowsAffected)return c.json({error:"trip_unresolved",message:next==="completed"?"Finish or resolve each passenger booking and payment before closing the trip.":next==="departed"?"Resolve unpaid or pending passenger bookings before departing. Refresh the trip to see their status.":"The trip changed. Refresh and try again."},409);
  return c.json({ ok: true });
});

// ---- Passenger: search and book ---------------------------------------------------

carpoolRoutes.get("/car/carpool/trips", async (c) => {
  const q = z.object({
    nearLat: z.coerce.number().min(-90).max(90).optional(),
    nearLng: z.coerce.number().min(-180).max(180).optional(),
    nearLabel: z.string().trim().max(120).optional(),
    fromLat: z.coerce.number().min(-90).max(90).optional(),
    fromLng: z.coerce.number().min(-180).max(180).optional(),
    toLat: z.coerce.number().min(-90).max(90).optional(),
    toLng: z.coerce.number().min(-180).max(180).optional(),
    date: z.string().max(10).optional(),
  }).refine((data) => (data.nearLat === undefined) === (data.nearLng === undefined), { path: ["nearLat"] })
    .refine((data) => (data.fromLat === undefined) === (data.fromLng === undefined), { path: ["fromLat"] })
    .refine((data) => (data.toLat === undefined) === (data.toLng === undefined), { path: ["toLat"] })
    .refine((data) => data.nearLat !== undefined || (data.fromLat !== undefined && data.toLat !== undefined), { path: ["nearLat"] })
    .refine((data) => data.nearLat !== undefined || (data.fromLat !== undefined && data.fromLng !== undefined && data.toLat !== undefined && data.toLng !== undefined), { path: ["fromLat"] })
    .safeParse(c.req.query());
  if (!q.success) return c.json({ error: "invalid_query" }, 400);
  const { carpool } = await getCarSettings();
  await releaseStaleSeats();
  const environment = await getPlatformEnvironment();
  const bounds = q.data.date ? carpoolDayBounds(q.data.date) : null;
  if (q.data.date && !bounds) return c.json({ error: "invalid_date" }, 400);
  const nearbySearch = q.data.nearLat !== undefined && q.data.nearLng !== undefined;
  if (environment === "sandbox") await ensureDemoTrips(q.data.date, carpool.cutoffMinutes, nearbySearch ? { lat: q.data.nearLat!, lng: q.data.nearLng! } : undefined);

  // Half-open Uganda service day; label and query use the same timezone.
  const from = bounds ? toDbTime(bounds.start) : toDbTime(new Date(Date.now() + carpool.cutoffMinutes * 60000));
  const to = bounds ? toDbTime(bounds.end) : "9999-12-31 00:00:00";
  // Narrow the database candidates before LIMIT; the precise distance check below
  // still uses Haversine. This avoids unrelated cities crowding out a nearby trip.
  const originLat=q.data.nearLat??q.data.fromLat!,originLng=q.data.nearLng??q.data.fromLng!;
  const latitudeSpan=carpool.matchRadiusKm/110;
  const longitudeSpan=(lat:number)=>Math.min(180,latitudeSpan/Math.max(.000001,Math.cos(Math.min(90,Math.abs(lat)+latitudeSpan)*Math.PI/180)));
  const boundsSql=(latCol:string,lngCol:string)=>`ABS(${latCol}-?)<=? AND (ABS(${lngCol}-?)<=? OR ABS(${lngCol}-?)>=360-?)`;
  const boundingArgs=(lat:number,lng:number)=>[lat,latitudeSpan,lng,longitudeSpan(lat),lng,longitudeSpan(lat)];
  const destinationFilter=q.data.toLat!==undefined&&q.data.toLng!==undefined;
  const rows = (await db.execute({
    sql: `SELECT t.*, u.name AS driver_name, v.make, v.model, v.colour, cat.name AS category_name
          FROM carpool_trips t JOIN users u ON u.id = t.driver_id JOIN vehicles v ON v.id = t.vehicle_id JOIN vehicle_categories cat ON cat.id = t.category_id
          WHERE t.status = 'open' AND t.seats_taken < t.seats_total AND t.environment = ?
            AND t.depart_at >= datetime('now', ?) AND t.depart_at >= ? AND t.depart_at < ?
            AND (t.environment='sandbox' OR (v.status='approved' AND EXISTS(SELECT 1 FROM car_partners cp JOIN vehicle_assignments va ON va.driver_id=cp.user_id AND va.vehicle_id=t.vehicle_id AND va.status='active' WHERE cp.user_id=t.driver_id AND cp.driver_status='approved')))
            AND ${boundsSql("t.origin_lat","t.origin_lng")}
            ${destinationFilter?"AND "+boundsSql("t.dest_lat","t.dest_lng"):""}
          ORDER BY t.depart_at ASC LIMIT 300`,
    args: [environment, `+${carpool.cutoffMinutes} minutes`, from, to,...boundingArgs(originLat,originLng),...(destinationFilter?boundingArgs(q.data.toLat!,q.data.toLng!):[])],
  })).rows as Row[];
  const trips = rows
    .filter((t) => {
      const nearOrigin = nearbySearch
        ? haversineKm(q.data.nearLat!, q.data.nearLng!, Number(t.origin_lat), Number(t.origin_lng)) <= carpool.matchRadiusKm
        : haversineKm(q.data.fromLat!, q.data.fromLng!, Number(t.origin_lat), Number(t.origin_lng)) <= carpool.matchRadiusKm;
      const nearDestination = q.data.toLat === undefined || q.data.toLng === undefined ||
        haversineKm(q.data.toLat, q.data.toLng, Number(t.dest_lat), Number(t.dest_lng)) <= carpool.matchRadiusKm;
      return nearOrigin && nearDestination;
    })
    .map((t) => ({
      id: t.id,
      driverName: String(t.driver_name).replace(/\s*\(Demo\)$/i, ""),
      vehicle: [t.colour, t.make, t.model].filter(Boolean).join(" ") || t.category_name,
      originLabel: String(t.id).startsWith("demo-rideshare-near-") && q.data.nearLabel ? `Near ${q.data.nearLabel.replace(/[\u0000-\u001f]/g, " ").slice(0, 100)}` : t.origin_label,
      destLabel: t.dest_label,
      departAt: fromDb(String(t.depart_at)).toISOString(),
      seatsLeft: Number(t.seats_total) - Number(t.seats_taken),
      seatPrice: Number(t.seat_price),
    }));
  return c.json({ trips, maxSeatsPerBooking: carpool.maxSeatsPerBooking });
});

carpoolRoutes.get("/car/carpool/my-seats", async (c) => {
  const user = c.get("user");
  const orderId = c.req.query("orderId");
  const { carpool } = await getCarSettings();
  await releaseStaleSeats();
  const rows = (await db.execute({
    sql: `SELECT cs.order_id, cs.trip_id, cs.seats, cs.amount, cs.created_at,
                 o.stage, o.pickup_address, t.origin_label, t.dest_label, t.depart_at,
                 EXISTS(SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.status IN ('pending','unknown')) AS payment_pending,
                 EXISTS(SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.type='collection' AND p.status = 'successful') AS payment_paid
          FROM carpool_seats cs JOIN orders o ON o.id = cs.order_id JOIN carpool_trips t ON t.id = cs.trip_id
          WHERE cs.passenger_id = ? AND o.customer_id = ? AND t.environment = ? AND o.environment=t.environment
            ${orderId ? "AND cs.order_id = ?" : "AND cs.status='booked' AND o.stage NOT IN ('Cancelled','Settle')"}
          ORDER BY cs.created_at DESC LIMIT 12`,
    args: [user.sub, user.sub, await getPlatformEnvironment(), ...(orderId ? [orderId] : [])],
  })).rows as Row[];
  const holds: CarpoolSeatHold[] = rows.map((row) => ({
    orderId: String(row.order_id), tripId: String(row.trip_id), seats: Number(row.seats), amount: Number(row.amount),
    seatPrice: Math.round(Number(row.amount) / Number(row.seats)),
    originLabel: String(row.pickup_address || row.origin_label), destLabel: String(row.dest_label),
    departAt: fromDb(String(row.depart_at)).toISOString(),
    payBy: new Date(Math.min(fromDb(String(row.created_at)).getTime() + carpool.payWithinMinutes * 60_000,
      fromDb(String(row.depart_at)).getTime())).toISOString(),
    status: row.stage === "Cancelled" ? "cancelled" : Number(row.payment_paid) === 1 ? "paid"
      : Number(row.payment_pending) === 1 || row.stage === "Fund" ? "payment_pending"
      : "awaiting_payment",
  }));
  return c.json({ holds });
});

carpoolRoutes.post("/car/carpool/trips/:id/seats", async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const parsed = z.object({
    seats: z.number().int().min(1).max(20),
    nearLabel: z.string().trim().max(100).optional(),
    pickupLabel: z.string().trim().max(100).optional(),
    dropoffLabel: z.string().trim().max(100).optional(),
    expectedSeatPrice: z.number().int().positive().optional(),
  }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
  const { seats } = parsed.data;
  const { carpool } = await getCarSettings();
  if (seats > carpool.maxSeatsPerBooking) return c.json({ error: "too_many_seats", message: `You can book up to ${carpool.maxSeatsPerBooking} seats at a time.` }, 400);

  const trip = (await db.execute({ sql: "SELECT * FROM carpool_trips WHERE id = ?", args: [id] })).rows[0] as Row | undefined;
  if (!trip) return c.json({ error: "not_found" }, 404);
  if (trip.environment !== await getPlatformEnvironment()) return c.json({ error: "not_available" }, 404);
  if (trip.driver_id === user.sub) return c.json({ error: "own_trip", message: "You can't book a seat on your own trip." }, 409);

  await releaseStaleSeats();
  const activeHold=async()=>{
    const previous=(await db.execute({sql:`SELECT o.*,cs.seats AS held_seats FROM carpool_seats cs JOIN orders o ON o.id=cs.order_id
      WHERE cs.trip_id=? AND cs.passenger_id=? AND cs.status='booked' AND o.environment=? AND o.stage NOT IN ('Cancelled','Settle')
      ORDER BY cs.created_at DESC LIMIT 1`,args:[id,user.sub,String(trip.environment)]})).rows[0] as Row|undefined;
    if(!previous)return null;
    if(Number(previous.held_seats)!==seats)return c.json({error:"seats_already_held",message:"Resume or cancel your current seat hold before changing the number of seats."},409);
    const {held_seats:_heldSeats,...order}=previous;
    return c.json({order,repeated:true});
  };
  const previous=await activeHold();
  if(previous)return previous;
  if(parsed.data.expectedSeatPrice!=null&&parsed.data.expectedSeatPrice!==Number(trip.seat_price))return c.json({error:"fare_changed",message:"The fare changed. Review the new price before booking."},409);
  const chosenPickup = (parsed.data.pickupLabel || parsed.data.nearLabel)?.replace(/[\u0000-\u001f]/g, " ").trim();
  const chosenDropoff = parsed.data.dropoffLabel?.replace(/[\u0000-\u001f]/g, " ").trim();
  const originLabel = trip.environment === "sandbox" && id.startsWith("demo-rideshare-near-") && chosenPickup
    ? `Near ${chosenPickup}`
    : chosenPickup || String(trip.origin_label);
  const destLabel = chosenDropoff || String(trip.dest_label);
  const environment=trip.environment==="sandbox"?"sandbox":"live";
  const amount=Number(trip.seat_price)*seats;
  const hasRoutesTable = await hasTable("rideshare_routes");
  const routeLiveGate = hasRoutesTable && trip.route_id
    ? "AND EXISTS(SELECT 1 FROM rideshare_routes rr WHERE rr.id=carpool_trips.route_id AND rr.status='live')"
    : "";
  const eligibleTrip=`(environment='sandbox' OR EXISTS(SELECT 1 FROM car_partners cp JOIN vehicles v ON v.id=carpool_trips.vehicle_id AND v.status='approved' JOIN vehicle_assignments va ON va.driver_id=cp.user_id AND va.vehicle_id=v.id AND va.status='active' WHERE cp.user_id=carpool_trips.driver_id AND cp.driver_status='approved'))`;
  const available=()=>db.execute({sql:`SELECT id FROM carpool_trips WHERE id=? AND environment=? AND status='open' AND seats_taken+?<=seats_total AND depart_at>datetime('now',?) AND seat_price=? AND ${eligibleTrip} ${routeLiveGate}`,args:[id,environment,seats,`+${carpool.cutoffMinutes} minutes`,Number(trip.seat_price)]});
  if(!(await available()).rows.length)return c.json({error:"not_available",message:"Those seats aren't available any more."},409);
  // A deterministic per-passenger/trip list is the durable reservation claim. createOrderFromInput's
  // conditional INSERT permits only one active order per list, across Workers/isolates. A deferred
  // order cannot enter matching or checkout until its car booking and seat hold commit together.
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify([environment,id,user.sub]))))).map(n=>n.toString(16).padStart(2,"0")).join("");
  const listId="list_carpool_"+hash;
  let orderId:string|undefined;
  const cancelUnattached=async(staleOnly:boolean)=>{
    const condition=staleOnly?"AND created_at<=datetime('now','-2 minutes')":"AND id=?";
    await db.execute({sql:`UPDATE orders SET stage='Cancelled',updated_at=datetime('now') WHERE list_id=? AND customer_id=? AND environment=? AND stage='Scheduled' ${condition} AND NOT EXISTS(SELECT 1 FROM carpool_seats cs WHERE cs.order_id=orders.id) AND NOT EXISTS(SELECT 1 FROM payments p WHERE p.order_id=orders.id AND p.status IN ('pending','unknown','successful'))`,args:[listId,user.sub,environment,...(staleOnly?[]:[orderId!])]});
  };
  try {
    await db.execute({sql:"INSERT OR IGNORE INTO lists(id,customer_id,title,status,environment) VALUES(?,?,?,'draft',?)",args:[listId,user.sub,`Carpool: ${originLabel} → ${String(trip.dest_label)}`,environment]});
    // A crashed pre-reservation attempt can expire; a running request which loses that claim cannot
    // confirm its order because the final batch requires the deferred order still be Scheduled.
    await cancelUnattached(true);
    const afterClaim=await activeHold();
    if(afterClaim)return afterClaim;
    const response=await createOrderFromInput(c,{listId,type:"parcel",isRide:true,pickupAddress:originLabel,pickupLat:Number(trip.origin_lat),pickupLng:Number(trip.origin_lng),destinationAddress:destLabel,destinationLat:Number(trip.dest_lat),destinationLng:Number(trip.dest_lng),paymentRail:"escrow"},{fare:amount,matchingMode:"first_to_claim",allowConcurrent:true,deferredMatching:true});
    if(response.status!==201){
      const repeated=await activeHold();
      if(repeated)return repeated;
      if(response.status===409){const body=await response.clone().json().catch(()=>({})) as {error?:string};if(body.error==="active_order")return c.json({error:"booking_in_progress",message:"Your seat reservation is being prepared. Please retry in a moment."},409);}
      return response;
    }
    const order=((await response.clone().json()) as {order:Row}).order;
    orderId=String(order.id);
    const vehicle=(await db.execute({sql:"SELECT owner_id FROM vehicles WHERE id=?",args:[String(trip.vehicle_id)]})).rows[0] as Row|undefined;
    await executeBatch([
      {sql:`UPDATE carpool_trips SET seats_taken=seats_taken+?,status=CASE WHEN seats_taken+?>=seats_total THEN 'full' ELSE status END,updated_at=datetime('now') WHERE id=? AND environment=? AND status='open' AND seats_taken+?<=seats_total AND depart_at>datetime('now',?) AND seat_price=? AND ${eligibleTrip} ${routeLiveGate} AND NOT EXISTS(SELECT 1 FROM carpool_seats cs JOIN orders o ON o.id=cs.order_id WHERE cs.trip_id=carpool_trips.id AND cs.passenger_id=? AND cs.status='booked' AND o.stage NOT IN ('Cancelled','Settle'))`,args:[seats,seats,id,environment,seats,`+${carpool.cutoffMinutes} minutes`,Number(trip.seat_price),user.sub]},
      requireChangedRow,
      {sql:"UPDATE orders SET rider_id=?,stage='Match',updated_at=datetime('now') WHERE id=? AND list_id=? AND environment=? AND customer_id=? AND stage='Scheduled' AND rider_id IS NULL",args:[String(trip.driver_id),orderId,listId,environment,user.sub]},
      requireChangedRow,
      {sql:"INSERT INTO car_bookings(id,order_id,customer_id,category_id,vehicle_id,owner_id,driver_id,environment) VALUES(?,?,?,?,?,?,?,?)",args:[newId("cbk"),orderId,user.sub,String(trip.category_id),String(trip.vehicle_id),(vehicle?.owner_id as string|undefined)??null,String(trip.driver_id),environment]},
      {sql:"INSERT INTO carpool_seats(id,trip_id,order_id,passenger_id,seats,amount) VALUES(?,?,?,?,?,?)",args:[newId("cps"),id,orderId,user.sub,seats,amount]},
      {sql:"UPDATE chat_messages SET rider_id=? WHERE order_id=? AND rider_id IS NULL",args:[String(trip.driver_id),orderId]},
      {sql:"INSERT INTO order_events(id,order_id,stage,note,actor_id) VALUES(?,?,'Match',?,?)",args:[newId("evt"),orderId,`Booked ${seats} seat${seats===1?"":"s"} on a carpool trip`,user.sub]},
    ]);
    return c.json({order:{...order,rider_id:trip.driver_id,stage:"Match"}},201);
  }catch(error){
    const repeated=await activeHold();if(repeated)return repeated;
    if(orderId)await cancelUnattached(false);
    if(!(await available()).rows.length)return c.json({error:"not_available",message:"Those seats aren't available any more."},409);
    console.error("Carpool booking failed:",error);
    return c.json({error:"booking_failed",message:"Couldn't book those seats. Please try again."},500);
  }
});
