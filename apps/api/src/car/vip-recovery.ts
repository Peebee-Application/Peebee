import { Hono } from "hono";
import { z } from "zod";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { db, executeBatch, requireChangedRow } from "../db/client.js";
import { hasTable } from "../lib/schema.js";
import { getCarSettings, getMatchingSettings, getPlatformEnvironment } from "../lib/settings.js";
import { toDbTime } from "./scheduled.js";
import { findVipSupply, quoteWindow, serviceWindow, vipRequirementsSchema } from "./vip-fleet.js";
import { cancelCustomerOrder } from "../orders/time-fees.js";
import { newId } from "../lib/ids.js";

export const vipRecoveryRoutes = new Hono();
vipRecoveryRoutes.use("/car/vip/recovery/*", requireAuth);

async function recoveryState(id: string, environment: string) {
  if (!(await hasTable("vip_replacement_offers"))) return null;
  return (await db.execute({
    sql: `SELECT o.*, b.category_id, b.scheduled_for, b.scheduled_notified_at, b.hire_hours,
          q.driver_id AS offered_driver, q.vehicle_id AS offered_vehicle, q.requirements_json, q.extras_json, q.tariff_json,
          EXISTS (SELECT 1 FROM order_rider_exclusions e WHERE e.order_id = o.id AND e.rider_id = q.driver_id) AS declined
          FROM orders o JOIN car_bookings b ON b.order_id = o.id
          JOIN vip_booking_quotes q ON q.order_id = o.id AND q.environment = o.environment
          WHERE o.id = ? AND o.environment = ?`,
    args: [id, environment],
  })).rows[0] ?? null;
}

async function recoverable(order: Record<string, unknown>) {
  if (order.stage === "Cancelled") return true;
  if (!["Create", "Match", "Shop", "Deliver", "Arrived"].includes(String(order.stage))) return false;
  if (order.declined || order.scheduled_notified_at) return true;
  if (order.scheduled_for) {
    const settings = await getCarSettings();
    return Date.parse(`${String(order.scheduled_for).replace(" ", "T")}Z`) + settings.scheduled.noSignalMinutes * 60_000 <= Date.now();
  }
  return !order.rider_id && Date.parse(`${String(order.created_at).replace(" ", "T")}Z`) + (await getMatchingSettings()).maxAssignmentMinutes * 60_000 <= Date.now();
}

vipRecoveryRoutes.get("/car/vip/recovery/:id", requireRole("customer"), async (c) => {
  const order = await recoveryState(c.req.param("id") as string, await getPlatformEnvironment());
  if (!order || order.customer_id !== c.get("user").sub) return c.json({ error: "not_found" }, 404);
  return c.json({ available: order.stage !== "Cancelled" && await recoverable(order) });
});

vipRecoveryRoutes.post("/car/vip/recovery/:id/decline", async (c) => {
  const actor = c.get("user").sub;
  const id = c.req.param("id") as string;
  const environment = await getPlatformEnvironment();
  const order = await recoveryState(id, environment);
  if (!order || order.offered_driver !== actor || (order.rider_id && order.rider_id !== actor)) return c.json({ error: "not_found" }, 404);
  if (!["Create", "Match", "Shop"].includes(String(order.stage))) return c.json({ error: "vip_recovery_required" }, 409);
  try {
    await executeBatch([
      {
        sql: `UPDATE orders SET rider_id = NULL, stage = CASE WHEN stage = 'Shop' THEN 'Match' ELSE stage END, updated_at = datetime('now')
              WHERE id = ? AND environment = ? AND rider_id IS ? AND stage IN ('Create','Match','Shop')
                AND EXISTS (SELECT 1 FROM vip_booking_quotes q WHERE q.order_id = orders.id AND q.driver_id = ?)`,
        args: [id, environment, order.rider_id ?? null, actor],
      }, requireChangedRow,
      { sql: "INSERT OR IGNORE INTO order_rider_exclusions (order_id, rider_id) VALUES (?, ?)", args: [id, actor] },
      { sql: "INSERT OR IGNORE INTO order_events (id, order_id, stage, note, actor_id) VALUES (?, ?, 'Match', 'Chauffeur declined; replacement or refund available', ?)",
        args: [`vip-decline:${id}:${actor}`, id, actor] },
      { sql: "UPDATE car_bookings SET driver_id = NULL, owner_id = NULL, vehicle_id = NULL WHERE order_id = ?",
        args: [id] },
    ]);
  } catch (err) {
    const fresh = await recoveryState(id, environment);
    if (fresh?.declined) return c.json({ ok: true });
    if (err instanceof Error && /abort_atomic_write|bad JSON path/.test(err.message)) return c.json({ error: "vip_recovery_required" }, 409);
    throw err;
  }
  return c.json({ ok: true });
});

vipRecoveryRoutes.post("/car/vip/recovery/:id/offer", requireRole("customer"), async (c) => {
  const actor = c.get("user").sub;
  const id = c.req.param("id") as string;
  const environment = await getPlatformEnvironment();
  const order = await recoveryState(id, environment);
  if (!order || order.customer_id !== actor) return c.json({ error: "not_found" }, 404);
  if (order.stage === "Cancelled" || !await recoverable(order)) return c.json({ error: "vip_recovery_unavailable" }, 409);
  const settings = await getCarSettings();
  const scheduledTime = order.scheduled_for ? Date.parse(`${String(order.scheduled_for).replace(" ", "T")}Z`) : 0;
  const immediate = scheduledTime <= Date.now();
  const tariff = JSON.parse(String(order.tariff_json));
  const window = serviceWindow(new Date(Math.max(scheduledTime, Date.now())), Number(order.distance_km), Number(order.hire_hours ?? 0),
    Number(tariff.avgSpeedKmh), Number(tariff.turnaroundMinutes));
  const supply = await findVipSupply({
    environment, orderId: id, categoryId: String(order.category_id), window,
    requirements: vipRequirementsSchema.parse(JSON.parse(String(order.requirements_json))),
    customerId: actor, immediate, freshnessMinutes: settings.scheduled.noSignalMinutes,
    pickupLat: Number(order.pickup_lat), pickupLng: Number(order.pickup_lng), maxPickupKm: settings.maxPickupKm,
    exclude: { vehicleId: String(order.offered_vehicle), driverId: String(order.offered_driver) },
    exactExtras: String(order.extras_json),
  });
  if (!supply) return c.json({ error: "vip_replacement_unavailable", message: "No verified replacement can provide the same class and equipment at the agreed price. You can request a refund." }, 409);
  const offerId = crypto.randomUUID();
  await db.execute({
    sql: `INSERT INTO vip_replacement_offers (id, order_id, environment, previous_vehicle_id, previous_driver_id, vehicle_id, driver_id,
          assignment_id, starts_at, ends_at, reserve_from, reserve_until, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [offerId, id, environment, String(order.offered_vehicle), String(order.offered_driver), String(supply.row.vehicle_id), String(supply.row.driver_id),
      String(supply.row.assignment_id), window.startsAt, window.endsAt, window.reserveFrom, window.reserveUntil,
      new Date(Date.now() + settings.vipQuoteMinutes! * 60_000).toISOString()],
  });
  return c.json({ offerId, startsAt: immediate ? null : window.startsAt, estimatedEndAt: window.endsAt });
});

vipRecoveryRoutes.post("/car/vip/recovery/:id/approve", requireRole("customer"), async (c) => {
  const actor = c.get("user").sub;
  const id = c.req.param("id") as string;
  const environment = await getPlatformEnvironment();
  const order = await recoveryState(id, environment);
  if (!order || order.customer_id !== actor) return c.json({ error: "not_found" }, 404);
  const parsed = z.object({ offerId: z.string().uuid() }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
  const offer = (await db.execute({
    sql: "SELECT * FROM vip_replacement_offers WHERE id = ? AND order_id = ? AND environment = ?",
    args: [parsed.data.offerId, id, environment],
  })).rows[0];
  if (offer?.approved_at) return c.json({ ok: true });
  if (!offer || !await recoverable(order)) return c.json({ error: "vip_replacement_unavailable" }, 409);
  const window = quoteWindow(offer);
  const scheduled = Date.parse(window.startsAt) > Date.now() ? toDbTime(new Date(window.startsAt)) : null;
  try {
    await executeBatch([
      { sql: `UPDATE vip_replacement_offers SET approved_at = datetime('now') WHERE id = ? AND approved_at IS NULL AND julianday(expires_at) > julianday('now')`, args: [parsed.data.offerId] }, requireChangedRow,
      { sql: `UPDATE vip_booking_quotes SET vehicle_id = ?, driver_id = ?, assignment_id = ?, starts_at = ?, ends_at = ?, reserve_from = ?, reserve_until = ?
        WHERE order_id = ? AND environment = ? AND vehicle_id = ? AND driver_id = ?`,
        args: [String(offer.vehicle_id), String(offer.driver_id), String(offer.assignment_id), window.startsAt, window.endsAt, window.reserveFrom, window.reserveUntil,
          id, environment, String(offer.previous_vehicle_id), String(offer.previous_driver_id)] }, requireChangedRow,
      { sql: `UPDATE orders SET rider_id = NULL, stage = CASE WHEN EXISTS (SELECT 1 FROM payments WHERE order_id = orders.id AND type = 'collection' AND status = 'successful') THEN 'Match' ELSE 'Create' END,
        rider_departed_at = NULL, rider_arrived_at = NULL, rider_lat = NULL, rider_lng = NULL, pin_code = NULL, updated_at = datetime('now')
        WHERE id = ? AND customer_id = ? AND environment = ? AND stage IN ('Create','Match','Shop','Deliver','Arrived')
        AND NOT EXISTS (SELECT 1 FROM payments WHERE order_id = orders.id AND status IN ('pending','unknown'))`, args: [id, actor, environment] }, requireChangedRow,
      { sql: "UPDATE car_bookings SET scheduled_for = ?, scheduled_notified_at = NULL, vehicle_id = NULL, driver_id = NULL, owner_id = NULL WHERE order_id = ?", args: [scheduled, id] },
      { sql: "INSERT OR IGNORE INTO order_rider_exclusions (order_id, rider_id) VALUES (?, ?)", args: [id, String(offer.previous_driver_id)] },
      { sql: "INSERT INTO order_events (id, order_id, stage, note, actor_id) VALUES (?, ?, 'Match', 'Customer approved equivalent replacement; chauffeur acceptance pending', ?)",
        args: [newId("evt"), id, actor] },
    ]);
  } catch (err) {
    if (err instanceof Error && /abort_atomic_write|bad JSON path/.test(err.message)) return c.json({ error: "vip_replacement_unavailable" }, 409);
    throw err;
  }
  return c.json({ ok: true });
});

vipRecoveryRoutes.post("/car/vip/recovery/:id/refund", requireRole("customer"), async (c) => {
  const actor = c.get("user").sub;
  const id = c.req.param("id") as string;
  const environment = await getPlatformEnvironment();
  const order = await recoveryState(id, environment);
  if (!order || order.customer_id !== actor) return c.json({ error: "not_found" }, 404);
  if (!await recoverable(order)) return c.json({ error: "vip_recovery_unavailable" }, 409);
  const result = await cancelCustomerOrder(order, actor, 0, { customerInitiated: true, waiveFee: true, eventNote: "VIP chauffeur unavailable; booking cancelled under the recovery policy" });
  return result.error ? c.json({ error: "vip_refund_review_required", message: result.error }, 409) : c.json({ ok: true });
});
