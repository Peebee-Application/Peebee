import { carpoolDayBounds, kampalaCarpoolDate, type CarpoolSeatHold } from "@peebee/shared";
import { Hono } from "hono";
import { z } from "zod";
import { requireAuth } from "../auth/middleware.js";
import { db, executeBatch, requireChangedRow } from "../db/client.js";
import { haversineKm } from "../lib/geo.js";
import { newId } from "../lib/ids.js";
import { hasColumn, hasTable } from "../lib/schema.js";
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

// Both discovery and the final conditional write use the same eligibility check.
async function eligibleTrip() {
  const capacity = await hasColumn("vehicles", "seat_capacity") ? "COALESCE(ev.seat_capacity, ec.seats)" : "ec.seats";
  return `EXISTS (
  SELECT 1 FROM vehicles ev JOIN vehicle_categories ec ON ec.id = ev.category_id
  WHERE ev.id = t.vehicle_id AND ev.status = 'approved' AND ev.category_id = t.category_id
    AND ec.kind = 'passenger' AND (
      (t.environment = 'sandbox' AND (t.id LIKE 'demo-rideshare-%' OR substr(t.id,1,5) = 'prac_'))
      OR (t.driver_id NOT LIKE 'demo-rideshare-%' AND substr(t.driver_id,1,5) <> 'prac_'
        AND ${capacity} > t.seats_total AND EXISTS (
          SELECT 1 FROM vehicle_assignments a JOIN car_partners p ON p.user_id = a.driver_id
          JOIN car_driver_state ds ON ds.driver_id = a.driver_id AND ds.vehicle_id = a.vehicle_id
          WHERE a.driver_id = t.driver_id AND a.vehicle_id = ev.id
            AND a.status = 'active' AND p.driver_status = 'approved'
        ))
    )
)`;
}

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
  const environment = await getPlatformEnvironment();
  const unpaid = await db.execute({
    sql: `SELECT cs.order_id FROM carpool_seats cs JOIN orders o ON o.id = cs.order_id
          JOIN carpool_trips t ON t.id = cs.trip_id
          WHERE t.environment = ? AND o.environment = t.environment AND cs.status = 'booked' AND o.stage = 'Match'
            AND (cs.created_at <= datetime('now', ?) OR t.depart_at <= datetime('now'))
            AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.status IN ('pending','unknown','successful'))`,
    args: [environment, `-${carpool.payWithinMinutes} minutes`],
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
          JOIN carpool_trips t ON t.id = cs.trip_id WHERE t.environment = ? AND o.environment = t.environment AND cs.status = 'booked' AND o.stage = 'Cancelled'
            AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.status IN ('pending','unknown'))
            AND (NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.type='collection' AND p.status='successful')
              OR EXISTS (SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.type='refund' AND p.status='successful'))`,
    args: [environment],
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
        { sql: `UPDATE car_bookings SET status='cancelled', updated_at=datetime('now')
              WHERE order_id=(SELECT order_id FROM carpool_seats WHERE id=? AND status='cancelled')
                AND environment=? AND status='requested'`, args: [String(row.id), environment] },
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
      sql: `SELECT v.id AS vehicle_id, v.category_id, cat.kind, ${await hasColumn("vehicles", "seat_capacity") ? "COALESCE(v.seat_capacity, cat.seats)" : "cat.seats"} AS seats FROM car_driver_state s
            JOIN car_partners p ON p.user_id = s.driver_id AND p.driver_status = 'approved'
            JOIN vehicles v ON v.id = s.vehicle_id AND v.status = 'approved'
            JOIN vehicle_categories cat ON cat.id = v.category_id
            JOIN vehicle_assignments a ON a.vehicle_id = v.id AND a.driver_id = s.driver_id AND a.status = 'active'
            WHERE s.driver_id = ?`,
      args: [user.sub],
    })
  ).rows[0] as Row | undefined;
  if (!car) return c.json({ error: "no_vehicle", message: "You need an approved driver account with an assigned vehicle." }, 409);
  if (car.kind !== "passenger") return c.json({ error: "not_a_passenger_vehicle", message: "Carpool needs a passenger car." }, 409);
  // The driver takes a seat: never offer more than the car holds minus one when its size is known.
  const maxSeats = Math.max(0, Number(car.seats ?? 0) - 1);
  if (d.seats > maxSeats) return c.json({ error: "too_many_seats", message: `This vehicle can offer up to ${maxSeats} seats.` }, 400);

  const first = new Date(d.departAt);
  if (Number.isNaN(first.getTime())) return c.json({ error: "invalid_time", message: "That departure time isn't valid." }, 400);
  if (first.getTime() < Date.now() + carpool.cutoffMinutes * 60000) return c.json({ error: "invalid_time", message: "Pick a departure time further ahead." }, 400);
  const repeat = d.repeatWeeks ?? 0;
  if (repeat > carpool.maxRepeatWeeks) return c.json({ error: "repeat_not_allowed", message: carpool.maxRepeatWeeks === 0 ? "Repeating trips isn't available." : `You can repeat a trip for up to ${carpool.maxRepeatWeeks} weeks.` }, 400);

  const distanceKm = haversineKm(d.originLat, d.originLng, d.destLat, d.destLng);
  const environment = await getPlatformEnvironment();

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
  const trips = (await db.execute({
    sql: `SELECT * FROM carpool_trips
          WHERE driver_id = ? AND environment = ? AND (status IN ('open', 'full', 'departed') OR depart_at >= datetime('now', '-2 days'))
          ORDER BY CASE WHEN depart_at >= datetime('now') THEN 0 ELSE 1 END,
                   CASE WHEN depart_at >= datetime('now') THEN depart_at END ASC,
                   depart_at DESC, id ASC LIMIT 60`,
    args: [user.sub, await getPlatformEnvironment()],
  })).rows as Row[];
  const out = [];
  for (const t of trips) {
    const seats = (await db.execute({
      sql: `SELECT cs.order_id, cs.seats, cs.amount, u.name, o.stage, b.driver_amount,
                   CASE WHEN o.stage = 'Arrived' AND EXISTS (SELECT 1 FROM order_events e WHERE e.id='carpool-no-show:' || o.id) THEN 'No-show reported'
                        WHEN o.stage = 'Settle' AND b.settled_at IS NOT NULL THEN 'Settled'
                        WHEN o.stage = 'PickedUp' THEN 'Boarded'
                        WHEN o.stage = 'Handover' THEN 'At destination'
                        WHEN o.stage = 'Arrived' THEN 'At pickup'
                        WHEN EXISTS (SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.type='collection' AND p.status='successful') THEN 'Paid'
                        WHEN o.stage = 'Fund' OR EXISTS (SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.status IN ('pending','unknown')) THEN 'Payment pending'
                        WHEN o.stage = 'Match' THEN 'Held' ELSE o.stage END AS booking_status, o.pickup_lat, o.pickup_lng, o.destination_lat, o.destination_lng,
                   o.pickup_address, o.destination_address, o.estimated_total,
                   CASE WHEN EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.status IN ('pending','unknown')) THEN 'pending'
                        WHEN EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.type='collection' AND p.status='successful') THEN 'paid'
                        ELSE 'unpaid' END AS payment_status
            FROM carpool_seats cs JOIN users u ON u.id = cs.passenger_id JOIN orders o ON o.id = cs.order_id
            JOIN car_bookings b ON b.order_id = o.id AND b.environment = o.environment AND b.customer_id = cs.passenger_id
            WHERE cs.trip_id = ? AND cs.status = 'booked' AND o.environment = ? AND o.customer_id = cs.passenger_id
              AND b.driver_id = ? AND o.rider_id = b.driver_id AND b.vehicle_id = ?`,
      args: [String(t.id), String(t.environment), user.sub, String(t.vehicle_id)],
    })).rows;
    out.push({ ...t, depart_at: fromDb(String(t.depart_at)).toISOString(), passengers: seats });
  }
  return c.json({ trips: out });
});

// A report records evidence only. The passenger can still board or use
// the existing cancellation/support process. No automatic fee or settlement.
carpoolRoutes.post("/car/carpool/trips/:id/seats/:orderId/no-show", async (c) => {
  const actor = c.get("user").sub;
  const { id, orderId } = c.req.param();
  const environment = await getPlatformEnvironment();
  const event = `carpool-no-show:${orderId}`;
  const result = await db.execute({
    sql: `INSERT OR IGNORE INTO order_events (id, order_id, stage, note, actor_id)
          SELECT ?, o.id, o.stage, 'Driver reported a no-show. Contact support to review this booking. No fee or refund has been applied by this report.', ?
          FROM carpool_trips t JOIN carpool_seats cs ON cs.trip_id=t.id
          JOIN orders o ON o.id=cs.order_id JOIN car_bookings b ON b.order_id=o.id
          WHERE t.id=? AND o.id=? AND t.driver_id=? AND t.environment=?
            AND o.environment=t.environment AND b.environment=t.environment
            AND o.customer_id=cs.passenger_id AND b.customer_id=o.customer_id
            AND o.rider_id=t.driver_id AND b.driver_id=t.driver_id AND b.vehicle_id=t.vehicle_id
            AND cs.status='booked' AND o.stage='Arrived' AND t.status IN ('open','full')
            AND t.depart_at <= datetime('now') AND datetime(o.rider_arrived_at,
              '+' || json_extract(o.time_fee_policy,'$.freeWaitingMinutes') || ' minutes') <= datetime('now')`,
    args: [event, actor, id, orderId, actor, environment],
  });
  if (!result.rowsAffected) return c.json({ error: "report_unavailable", message: "Refresh the manifest. Report a missing passenger once departure and the pickup waiting period have passed." }, 409);
  return c.json({ ok: true });
});

carpoolRoutes.post("/car/carpool/trips/:id/status", async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const parsed = z.object({ status: z.enum(["departed", "completed", "cancelled"]) }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
  const environment = await getPlatformEnvironment();
  await releaseStaleSeats();
  const trip = (await db.execute({ sql: "SELECT * FROM carpool_trips WHERE id = ? AND driver_id = ? AND environment = ?", args: [id, user.sub, environment] })).rows[0] as Row | undefined;
  if (!trip) return c.json({ error: "not_found" }, 404);
  const next = parsed.data.status;
  const allowed: Record<string, string[]> = { open: ["departed", "cancelled"], full: ["departed", "cancelled"], departed: ["completed"] };
  if (!(allowed[String(trip.status)] ?? []).includes(next)) return c.json({ error: "invalid_status", message: `A ${trip.status} trip can't be marked ${next}.` }, 409);
  if (next === "cancelled" && Number(trip.seats_taken) > 0) {
    return c.json({ error: "has_passengers", message: "Passengers have booked this trip — please contact Peebee support to cancel it." }, 409);
  }
  // The settlement claim precedes the two wallet writes. A claim alone
  // cannot prove that both providers received the recorded shares.
  const settled = `o.stage='Settle' AND b.status='completed' AND b.settled_at IS NOT NULL
    AND b.owner_amount + b.driver_amount + b.platform_amount = b.pool_amount
    AND ${await hasTable("provider_wallet_ledger") ? ["driver", "owner"].map(role => `
      (b.${role}_amount=0 OR EXISTS (
        SELECT 1 FROM provider_wallet_ledger l WHERE l.environment=b.environment
          AND l.provider_type='car' AND l.provider_id=b.${role}_id AND l.kind='earning'
          AND l.amount=b.${role}_amount AND l.reference_id=b.order_id
          AND l.idempotency_key='car-settlement:' || b.order_id || ':${role}'
      ))`).join(" AND ") : "0"}`;
  const guard = next === "cancelled" ? "seats_taken = 0 AND NOT EXISTS (SELECT 1 FROM carpool_seats cs WHERE cs.trip_id=t.id AND cs.status='booked')" : `
    ${next === "departed" ? await eligibleTrip() : "1"}
    AND seats_taken = (SELECT COALESCE(SUM(seats),0) FROM carpool_seats WHERE trip_id=t.id AND status='booked')
    AND NOT EXISTS (
      SELECT 1 FROM carpool_seats cs WHERE cs.trip_id=t.id AND cs.status='booked'
        AND NOT EXISTS (
          SELECT 1 FROM orders o JOIN car_bookings b ON b.order_id=o.id
          WHERE o.id=cs.order_id AND o.customer_id=cs.passenger_id AND b.customer_id=o.customer_id
            AND o.environment=t.environment AND b.environment=t.environment
            AND b.driver_id=t.driver_id AND o.rider_id=t.driver_id AND b.vehicle_id=t.vehicle_id
            AND ${next === "completed" ? settled : "o.stage='PickedUp'"}
            AND (o.payment_rail='float' OR EXISTS (SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.type='collection' AND p.status='successful'))
            AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.status IN ('pending','unknown'))
        )
    )`;
  const result = await db.execute({
    sql: `UPDATE carpool_trips AS t SET status = ?, updated_at = datetime('now')
          WHERE id = ? AND driver_id = ? AND environment = ? AND status = ? AND ${guard}`,
    args: [next, id, user.sub, environment, String(trip.status)],
  });
  if (!result.rowsAffected) return c.json({ error: "trip_unresolved", message: next === "departed"
    ? "Refresh the trip, check your vehicle and board each passenger. Contact support for missing passengers or unresolved payments."
    : "Refresh the trip and resolve every passenger booking and settlement before closing. Contact support for exceptions." }, 409);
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
  const originLat=q.data.nearLat??q.data.fromLat!,originLng=q.data.nearLng??q.data.fromLng!;
  const latitudeSpan=carpool.matchRadiusKm/110;
  const longitudeSpan=(lat:number)=>Math.min(180,latitudeSpan/Math.max(.000001,Math.cos(Math.min(90,Math.abs(lat)+latitudeSpan)*Math.PI/180)));
  const boundsSql=(latCol:string,lngCol:string)=>`ABS(${latCol}-?)<=? AND (ABS(${lngCol}-?)<=? OR ABS(${lngCol}-?)>=360-?)`;
  const boundingArgs=(lat:number,lng:number)=>[lat,latitudeSpan,lng,longitudeSpan(lat),lng,longitudeSpan(lat)];
  const destinationFilter=q.data.toLat!==undefined&&q.data.toLng!==undefined;
  const rows = (await db.execute({
    sql: `SELECT t.*, u.name AS driver_name, v.make, v.model, v.colour, cat.name AS category_name
          FROM carpool_trips t JOIN users u ON u.id = t.driver_id JOIN vehicles v ON v.id = t.vehicle_id JOIN vehicle_categories cat ON cat.id = t.category_id
          WHERE ${await eligibleTrip()} AND t.status = 'open' AND t.seats_taken < t.seats_total AND t.environment = ?
            AND t.depart_at > datetime('now', ?) AND t.depart_at >= ? AND t.depart_at < ?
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
                 o.stage, o.payment_rail, cs.status AS seat_status, o.pickup_address, t.origin_label, t.dest_label, t.depart_at,
                 EXISTS(SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.status IN ('pending','unknown')) AS payment_pending,
                 EXISTS(SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.type = 'collection' AND p.status = 'successful') AS payment_paid
          FROM carpool_seats cs JOIN orders o ON o.id = cs.order_id JOIN carpool_trips t ON t.id = cs.trip_id
          WHERE cs.passenger_id = ? AND o.customer_id = ? AND o.environment=t.environment AND t.environment = ?
            ${orderId ? "AND cs.order_id = ?" : "AND cs.status = 'booked' AND o.stage NOT IN ('Settle','Cancelled')"}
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
    status: row.stage === "Cancelled" || row.seat_status === "cancelled" ? "cancelled" : Number(row.payment_paid) === 1 ? "paid"
      : Number(row.payment_pending) === 1 || row.stage === "Fund" ? "payment_pending"
      : row.stage === "Match" ? "awaiting_payment" : row.payment_rail === "float" ? "cash_confirmed" : "payment_pending",
  }));
  return c.json({ holds });
});

carpoolRoutes.post("/car/carpool/trips/:id/seats", async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const parsed = z.object({ seats: z.number().int().min(1).max(20), nearLabel: z.string().trim().max(100).optional(), expectedSeatPrice: z.number().int().positive().optional() }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
  const { seats } = parsed.data;
  const { carpool } = await getCarSettings();
  if (seats > carpool.maxSeatsPerBooking) return c.json({ error: "too_many_seats", message: `You can book up to ${carpool.maxSeatsPerBooking} seats at a time.` }, 400);

  const trip = (await db.execute({ sql: "SELECT * FROM carpool_trips WHERE id = ?", args: [id] })).rows[0] as Row | undefined;
  if (!trip) return c.json({ error: "not_found" }, 404);
  if (trip.environment !== await getPlatformEnvironment()) return c.json({ error: "not_available" }, 404);
  if (trip.driver_id === user.sub) return c.json({ error: "own_trip", message: "You can't book a seat on your own trip." }, 409);

  await releaseStaleSeats();
  const replay = async () => {
    const previous = (await db.execute({
      sql: `SELECT o.*, cs.seats AS held_seats FROM carpool_seats cs JOIN orders o ON o.id = cs.order_id
          WHERE cs.trip_id = ? AND cs.passenger_id = ? AND cs.status = 'booked' AND o.customer_id = cs.passenger_id AND o.environment = ?
          ORDER BY cs.created_at DESC LIMIT 1`,
      args: [id, user.sub, String(trip.environment)],
    })).rows[0] as Row | undefined;
    if (!previous) return null;
    if (Number(previous.held_seats) !== seats) return c.json({ error: "seats_already_held", message: "Resume or cancel your current seat hold before changing the number of seats." }, 409);
    const { held_seats: _heldSeats, ...order } = previous;
    return c.json({ order, repeated: true });
  };
  const existing = await replay();
  if (existing) return existing;
  if (parsed.data.expectedSeatPrice != null && parsed.data.expectedSeatPrice !== Number(trip.seat_price)) {
    return c.json({ error: "fare_changed", message: "The fare changed. Review the new price before booking." }, 409);
  }
  const originLabel = trip.environment === "sandbox" && id.startsWith("demo-rideshare-near-") && parsed.data.nearLabel
    ? `Near ${parsed.data.nearLabel.replace(/[\u0000-\u001f]/g, " ")}` : String(trip.origin_label);

  const environment = trip.environment === "sandbox" ? "sandbox" : "live";
  const amount = Number(trip.seat_price) * seats;
  const vehicle = (await db.execute({ sql: "SELECT owner_id FROM vehicles WHERE id = ?", args: [String(trip.vehicle_id)] })).rows[0] as Row | undefined;
  const eligibility = await eligibleTrip();
  // A deterministic per-passenger/trip list is the durable reservation claim. createOrderFromInput's
  // conditional INSERT permits only one active order per list, across Workers/isolates. A deferred
  // order cannot enter matching or checkout until its car booking and seat hold commit together.
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify([environment,id,user.sub]))))).map(n=>n.toString(16).padStart(2,"0")).join("");
  const listId="list_carpool_"+hash;
  try {
    await db.execute({
      sql: "INSERT OR IGNORE INTO lists (id, customer_id, title, status, environment) VALUES (?, ?, ?, 'draft', ?)",
      args: [listId, user.sub, `Carpool: ${originLabel} → ${String(trip.dest_label)}`, environment],
    });
    // Recover abandoned deferred claims written by older workers.
    await db.execute({
      sql: `UPDATE orders SET stage='Cancelled', updated_at=datetime('now')
            WHERE list_id=? AND customer_id=? AND environment=? AND stage='Scheduled'
              AND created_at<=datetime('now','-2 minutes')
              AND NOT EXISTS (SELECT 1 FROM carpool_seats cs WHERE cs.order_id=orders.id)
              AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id=orders.id AND p.status IN ('pending','unknown','successful'))`,
      args: [listId, user.sub, environment],
    });
    const response = await createOrderFromInput(
      c,
      {
        listId,
        type: "parcel",
        isRide: true,
        pickupAddress: originLabel,
        pickupLat: Number(trip.origin_lat),
        pickupLng: Number(trip.origin_lng),
        destinationAddress: String(trip.dest_label),
        destinationLat: Number(trip.dest_lat),
        destinationLng: Number(trip.dest_lng),
        paymentRail: "escrow",
      },
      {
        fare: amount, matchingMode: "first_to_claim", allowConcurrent: true, deferredMatching: true,
        reserveSeats: (orderId) => [
          {
            sql: `UPDATE carpool_trips AS t SET seats_taken = seats_taken + ?,
                    status = CASE WHEN seats_taken + ? >= seats_total THEN 'full' ELSE status END, updated_at = datetime('now')
                  WHERE id = ? AND environment = ? AND status = 'open' AND seats_taken + ? <= seats_total
                    AND depart_at > datetime('now', ?) AND seat_price = ? AND driver_id = ? AND vehicle_id = ?
                    AND ${eligibility}
                    AND NOT EXISTS (SELECT 1 FROM carpool_seats WHERE trip_id=t.id AND passenger_id=? AND status='booked')`,
            args: [seats, seats, id, environment, seats, `+${carpool.cutoffMinutes} minutes`, trip.seat_price, trip.driver_id, trip.vehicle_id, user.sub],
          },
          requireChangedRow,
          {
            sql: "INSERT INTO car_bookings (id, order_id, customer_id, category_id, vehicle_id, owner_id, driver_id, environment) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            args: [newId("cbk"), orderId, user.sub, trip.category_id, trip.vehicle_id, vehicle?.owner_id ?? null, trip.driver_id, environment],
          },
          {
            sql: "INSERT INTO carpool_seats (id, trip_id, order_id, passenger_id, seats, amount) VALUES (?, ?, ?, ?, ?, ?)",
            args: [newId("cps"), id, orderId, user.sub, seats, amount],
          },
          { sql: "UPDATE orders SET rider_id = ?, stage = 'Match' WHERE id = ? AND environment = ?", args: [trip.driver_id, orderId, environment] },
          requireChangedRow,
          { sql: "UPDATE chat_messages SET rider_id=? WHERE order_id=? AND rider_id IS NULL", args: [trip.driver_id, orderId] },
          { sql: "INSERT INTO order_events (id, order_id, stage, note, actor_id) VALUES (?, ?, 'Match', ?, ?)",
            args: [newId("evt"), orderId, `Booked ${seats} seat${seats === 1 ? "" : "s"} on a carpool trip`, user.sub] },
        ],
      },
    );
    if (response.status === 409) return (await replay()) ?? response;
    return response;
  } catch (err) {
    const existing = await replay();
    if (existing) return existing;
    if (String(err).includes("JSON path") || String(err).includes("abort_atomic_write")) {
      return c.json({ error: "not_available", message: "Those seats are no longer available. Search again." }, 409);
    }
    console.error("Carpool booking failed:", err);
    return c.json({ error: "booking_failed", message: "Couldn't book those seats. Please try again." }, 500);
  }
});
