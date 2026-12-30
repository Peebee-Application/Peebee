import { Hono } from "hono";
import { z } from "zod";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { requirePermission } from "../admin/permissions.js";
import { db, executeBatch, requireChangedRow, type DbStatement } from "../db/client.js";
import { hasTable } from "../lib/schema.js";
import { getCarSettings, getPlatformEnvironment } from "../lib/settings.js";
import { primaryWalletMovementStatements } from "../wallet/service.js";
import { retainedHire } from "./chauffeur.js";
import { MAX_HIRE_HOURS } from "./service.js";
import { supplyQuery, vipRequirementsSchema } from "./vip-fleet.js";

export const vipAdjustmentRoutes = new Hono();
vipAdjustmentRoutes.use("/orders/:id/vip-adjustments/*", requireAuth);
vipAdjustmentRoutes.use("/admin/car/vip-adjustments/*", requireAuth, requireRole("admin"));

async function activeHire(id: string, environment: string) {
  if (!(await hasTable("vip_hire_adjustments"))) return null;
  return (await db.execute({
    sql: `SELECT o.id, o.customer_id, o.rider_id, o.estimated_total, o.final_total, o.delivery_fee, o.stage,
          r.vehicle_id, r.reserve_from, r.reserve_until, r.assignment_id,
          q.tariff_json, q.requirements_json, q.starts_at, b.category_id
          FROM orders o JOIN vip_booking_quotes q ON q.order_id = o.id AND q.environment = o.environment
          JOIN vip_reservations r ON r.order_id = o.id AND r.environment = o.environment AND r.driver_id = o.rider_id
          JOIN car_bookings b ON b.order_id = o.id AND b.environment = o.environment
          WHERE o.id = ? AND o.environment = ? AND o.stage = 'PickedUp'`,
    args: [id, environment],
  })).rows[0] ?? null;
}

const noFinish = "NOT EXISTS (SELECT 1 FROM order_events e WHERE e.id = 'chauffeur-finish:' || o.id)";
const hasPending = "EXISTS (SELECT 1 FROM vip_hire_adjustments a WHERE a.order_id = o.id AND a.status IN ('proposed','review'))";
const race = (e: unknown) => e instanceof Error && /abort_atomic_write|bad JSON path|UNIQUE constraint/.test(e.message);

vipAdjustmentRoutes.post("/orders/:id/vip-adjustments/propose", async (c) => {
  const id = c.req.param("id");
  const environment = await getPlatformEnvironment();
  const actor = c.get("user").sub;
  const order = await activeHire(id, environment);
  const parsed = z.object({
    kind: z.enum(["extension", "break", "early_end", "dispute"]),
    hours: z.number().int().min(1).max(MAX_HIRE_HOURS).optional(),
    minutes: z.number().int().min(1).max(MAX_HIRE_HOURS * 60).optional(),
    reason: z.string().trim().min(1).max(300),
  }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
  const { kind, hours, minutes, reason } = parsed.data;
  if (!order || (kind === "dispute" ? ![order.customer_id, order.rider_id].includes(actor) : order.rider_id !== actor)) {
    return c.json({ error: "not_found" }, 404);
  }
  if (kind !== "dispute" && environment === "live" && !(await getCarSettings()).vipLiveAdjustmentsEnabled) {
    return c.json({ error: "vip_adjustments_paused", message: "Contact Peebee support to review a live service change." }, 409);
  }
  const hire = await retainedHire(id, environment);
  if (!hire?.startedAt || !hire.endsAt || hire.driverConfirmedAt || hire.adjustment || (kind !== "dispute" && hire.pausedUntil)) return c.json({ error: "vip_adjustment_unavailable" }, 409);
  const now = Date.now();
  const end = Date.parse(hire.endsAt);
  if (kind !== "dispute" && end <= now) return c.json({ error: "vip_service_expired" }, 409);
  const tariff = JSON.parse(String(order.tariff_json));
  const hourly = Number(tariff.ratePerHour);
  const maxHours = Number(tariff.maxHireHours ?? MAX_HIRE_HOURS);
  const extensionMinutes = kind === "extension" ? (hours ?? 0) * 60 : kind === "break" ? minutes ?? 0 : 0;
  if (kind === "extension" && (!hours || hourly <= 0 || end + extensionMinutes * 60_000 - Date.parse(hire.startedAt) > maxHours * 3_600_000)) {
    return c.json({ error: "invalid_extension" }, 409);
  }
  if (kind === "break" && (!minutes || end + extensionMinutes * 60_000 - Date.parse(hire.startedAt) > MAX_HIRE_HOURS * 3_600_000)) return c.json({ error: "invalid_break" }, 409);
  const amount = kind === "extension" ? hourly * (hours ?? 0) : kind === "early_end"
    ? Math.floor(hourly * Math.min(end - now, hire.paidMinutes * 60_000) / 3_600_000)
    : 0;
  const proposedEnd = new Date(kind === "early_end" ? now : end + extensionMinutes * 60_000).toISOString();
  const adjustmentId = crypto.randomUUID();
  const result = await db.execute({
    sql: `INSERT OR IGNORE INTO vip_hire_adjustments (id, order_id, environment, kind, status, proposer_id, duration_minutes, amount, proposed_end_at, reason, created_at)
          SELECT ?, o.id, o.environment, ?, ?, ?, ?, ?, ?, ?, ? FROM orders o WHERE o.id = ? AND o.environment = ? AND o.stage = 'PickedUp'
          AND o.rider_id = ? AND ${noFinish} AND NOT ${hasPending}`,
    args: [adjustmentId, kind, kind === "dispute" ? "review" : "proposed", actor, extensionMinutes, amount, proposedEnd,
      reason, new Date(now).toISOString(), id, environment, String(order.rider_id)],
  });
  return result.rowsAffected ? c.json({ adjustmentId }, 201) : c.json({ error: "vip_adjustment_unavailable" }, 409);
});

vipAdjustmentRoutes.post("/orders/:id/vip-adjustments/:adjustmentId/decision", async (c) => {
  const id = c.req.param("id"), adjustmentId = c.req.param("adjustmentId");
  const environment = await getPlatformEnvironment();
  const actor = c.get("user").sub;
  const order = await activeHire(id, environment);
  if (!order || order.customer_id !== actor) return c.json({ error: "not_found" }, 404);
  const parsed = z.object({ approve: z.boolean(), amount: z.number().int().nonnegative() }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
  const adjustment = (await db.execute({
    sql: "SELECT * FROM vip_hire_adjustments WHERE id = ? AND order_id = ? AND environment = ? AND kind IN ('extension', 'break', 'early_end')",
    args: [adjustmentId, id, environment],
  })).rows[0];
  if (!adjustment || Number(adjustment.amount) !== parsed.data.amount) return c.json({ error: "vip_adjustment_changed" }, 409);
  if (adjustment.consented_by === actor && adjustment.status === "applied" && parsed.data.approve) return c.json({ status: "applied" });
  const reservesTime = (adjustment.kind === "extension" || adjustment.kind === "break") && parsed.data.approve;
  const status = !parsed.data.approve ? "declined" : reservesTime ? "applied" : "review";
  if (parsed.data.approve && environment === "live" && !(await getCarSettings()).vipLiveAdjustmentsEnabled) return c.json({ error: "vip_adjustments_paused" }, 409);
  const steps: DbStatement[] = [];
  if (reservesTime) {
    const hire = await retainedHire(id, environment);
    if (!hire?.endsAt || !hire.remainingSeconds || hire.driverConfirmedAt) return c.json({ error: "vip_service_expired" }, 409);
    const amount = Number(adjustment.amount);
    const buffer = (await getCarSettings()).vipTurnaroundMinutes! * 60_000;
    const next = new Date(Date.parse(String(adjustment.proposed_end_at)) + buffer).toISOString();
    const eligibility = await supplyQuery({
      environment, orderId: id, categoryId: String(order.category_id), customerId: actor,
      window: { startsAt: String(order.starts_at), endsAt: String(adjustment.proposed_end_at), reserveFrom: String(order.reserve_from), reserveUntil: next },
      requirements: vipRequirementsSchema.parse(JSON.parse(String(order.requirements_json))),
      immediate: false, freshnessMinutes: 0,
      selection: { vehicleId: String(order.vehicle_id), driverId: String(order.rider_id), assignmentId: String(order.assignment_id) },
    });
    const disbursement = amount > 0 ? await primaryWalletMovementStatements({
      userId: actor, amount, environment, type: "order_payment", orderId: id,
      note: "Approved chauffeur extension", idempotencyKey: `vip-extension:${adjustmentId}`,
    }) : [];
    if (!disbursement) return c.json({ error: "wallet_unavailable" }, 409);
    steps.push({
      sql: `UPDATE vip_reservations SET reserve_until = ? WHERE order_id = ? AND environment = ? AND reserve_until = ?
          AND EXISTS (SELECT 1 FROM (${eligibility.sql}) eligible)`,
      args: [next, id, environment, String(order.reserve_until), ...eligibility.args],
    }, requireChangedRow, ...disbursement);
    if (amount > 0) steps.push({
      sql: "INSERT INTO payments (id, order_id, type, provider, amount, currency, status) VALUES (?, ?, 'collection', 'wallet', ?, 'UGX', 'successful')",
      args: [`vip-extension:${adjustmentId}`, id, amount],
    }, {
      sql: "UPDATE orders SET final_total = COALESCE(final_total, estimated_total) + ?, delivery_fee = delivery_fee + ? WHERE id = ?",
      args: [amount, amount, id],
    });
  }
  try {
    await executeBatch([{
      sql: `UPDATE vip_hire_adjustments SET status = ?, consented_by = ?, decided_at = ? WHERE id = ? AND order_id = ? AND status = 'proposed'
        AND EXISTS (SELECT 1 FROM orders o WHERE o.id = ? AND o.customer_id = ? AND o.rider_id = vip_hire_adjustments.proposer_id AND o.environment = ?
          AND o.stage = 'PickedUp' AND ${noFinish})
        ${reservesTime ? "AND julianday('now') < julianday(proposed_end_at) - duration_minutes / 1440.0" : ""}`,
      args: [status, actor, new Date().toISOString(), adjustmentId, id, id, actor, environment],
    }, requireChangedRow, ...steps]);
  } catch (error) {
    if (!race(error)) throw error;
    const saved = (await db.execute({ sql: "SELECT status, consented_by FROM vip_hire_adjustments WHERE id = ?", args: [adjustmentId] })).rows[0];
    if (saved?.consented_by === actor && saved?.status === status) return c.json({ status });
    return c.json({ error: "vip_adjustment_unavailable", message: "The service window or wallet balance changed. No adjustment was applied." }, 409);
  }
  return c.json({ status });
});

vipAdjustmentRoutes.post("/admin/car/vip-adjustments/:adjustmentId/review", requirePermission("payments.manage"), async (c) => {
  const adjustmentId = c.req.param("adjustmentId") as string;
  const environment = await getPlatformEnvironment();
  if (!(await hasTable("vip_hire_adjustments"))) return c.json({ error: "vip_unavailable" }, 503);
  const actor = c.get("user").sub;
  const parsed = z.object({ approve: z.boolean(), reason: z.string().trim().min(1).max(500) }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
  const adjustment = (await db.execute({ sql: "SELECT * FROM vip_hire_adjustments WHERE id = ? AND environment = ?", args: [adjustmentId, environment] })).rows[0];
  if (!adjustment || [adjustment.proposer_id, adjustment.consented_by].includes(actor)) return c.json({ error: "not_found" }, 404);
  if (adjustment.status !== "review") return c.json({ status: adjustment.status });
  const id = String(adjustment.order_id);
  const order = await activeHire(id, environment);
  if (!order || (parsed.data.approve && adjustment.kind !== "early_end")) return c.json({ error: "vip_review_required" }, 409);
  const amount = Number(adjustment.amount);
  const refund = parsed.data.approve && amount > 0;
  const steps: DbStatement[] = [];
  if (refund) {
    if (environment === "live" && !(await getCarSettings()).vipLiveAdjustmentsEnabled) return c.json({ error: "vip_adjustments_paused" }, 409);
    const recipient = String(order.customer_id);
    // Principal from a sponsor, shared wallet, named wallet or promotional credit
    // needs its original funding rail reconciled by Finance.
    const movements = await primaryWalletMovementStatements({
      userId: recipient, amount, environment, type: "refund", orderId: id, actorId: actor,
      note: "Unused retained chauffeur service", idempotencyKey: `vip-refund:${adjustmentId}`,
    });
    if (!movements) return c.json({ error: "wallet_unavailable" }, 409);
    steps.push({
      sql: `INSERT INTO payments (id, order_id, type, provider, amount, currency, status)
            SELECT ?, ?, 'refund', 'wallet', ?, 'UGX', 'successful'
            WHERE (SELECT COALESCE(SUM(CASE type WHEN 'collection' THEN amount WHEN 'refund' THEN -amount ELSE 0 END),0) FROM payments WHERE order_id = ? AND status = 'successful') >= ?
            AND NOT EXISTS (SELECT 1 FROM payments WHERE order_id = ? AND (status IN ('pending','unknown') OR (type IN ('disbursement','refund') AND status = 'successful')))
            AND NOT EXISTS (SELECT 1 FROM payments WHERE order_id = ? AND type = 'collection' AND provider <> 'wallet' AND status = 'successful')
            AND NOT EXISTS (SELECT 1 FROM wallet_ledger WHERE order_id = ? AND environment = ? AND type = 'order_payment' AND (user_id <> ? OR wallet_id IS NOT NULL))
            AND NOT EXISTS (SELECT 1 FROM credit_ledger WHERE order_id = ? AND environment = ? AND type = 'spend')
            AND NOT EXISTS (SELECT 1 FROM travel_charges WHERE order_id = ?)`,
      args: [`vip-refund:${adjustmentId}`, id, amount, id, amount, id, id, id, environment, recipient, id, environment, id],
    }, requireChangedRow, ...movements, {
      sql: `UPDATE order_fees
            SET service_fee = CAST(ROUND(service_fee * MAX(0, COALESCE((SELECT final_total FROM orders WHERE id = ?), (SELECT estimated_total FROM orders WHERE id = ?)) - ?) / MAX(1, COALESCE((SELECT final_total FROM orders WHERE id = ?), (SELECT estimated_total FROM orders WHERE id = ?)))) AS INTEGER),
                processing_fee_customer = CAST(ROUND(processing_fee_customer * MAX(0, COALESCE((SELECT final_total FROM orders WHERE id = ?), (SELECT estimated_total FROM orders WHERE id = ?)) - ?) / MAX(1, COALESCE((SELECT final_total FROM orders WHERE id = ?), (SELECT estimated_total FROM orders WHERE id = ?)))) AS INTEGER),
                processing_fee_rider = CAST(ROUND(processing_fee_rider * MAX(0, COALESCE((SELECT final_total FROM orders WHERE id = ?), (SELECT estimated_total FROM orders WHERE id = ?)) - ?) / MAX(1, COALESCE((SELECT final_total FROM orders WHERE id = ?), (SELECT estimated_total FROM orders WHERE id = ?)))) AS INTEGER),
                delivery_commission = CAST(ROUND(delivery_commission * MAX(0, COALESCE((SELECT final_total FROM orders WHERE id = ?), (SELECT estimated_total FROM orders WHERE id = ?)) - ?) / MAX(1, COALESCE((SELECT final_total FROM orders WHERE id = ?), (SELECT estimated_total FROM orders WHERE id = ?)))) AS INTEGER)
            WHERE order_id = ?`,
      args: [
        id, id, amount, id, id,
        id, id, amount, id, id,
        id, id, amount, id, id,
        id, id, amount, id, id,
        id,
      ],
    }, {
      sql: "UPDATE orders SET final_total = MAX(0, COALESCE(final_total, estimated_total) - ?) WHERE id = ?",
      args: [amount, id],
    });
  }
  if (parsed.data.approve) steps.push({
    sql: "INSERT INTO order_events (id, order_id, stage, note, actor_id, created_at) VALUES (?, ?, 'PickedUp', 'Agreed early end reviewed by Finance', ?, ?)",
    args: [`chauffeur-finish:${id}`, id, actor, new Date().toISOString()],
  });
  const status = parsed.data.approve ? "applied" : "declined";
  try {
    await executeBatch([{
      sql: `UPDATE vip_hire_adjustments SET status = ?, reviewed_by = ?, decision_note = ?, decided_at = ? WHERE id = ? AND status = 'review'
        AND EXISTS (SELECT 1 FROM orders o WHERE o.id = vip_hire_adjustments.order_id AND o.environment = ? AND o.stage = 'PickedUp' AND ${noFinish})`,
      args: [status, actor, parsed.data.reason, new Date().toISOString(), adjustmentId, environment],
    }, requireChangedRow, ...steps]);
  } catch (error) {
    if (!race(error)) throw error;
    return c.json({ error: "vip_refund_review_required", message: "The booking, payment rail or funding state requires reconciliation." }, 409);
  }
  return c.json({ status, refundDestination: refund ? "primary_wallet" : null, refundAmount: refund ? amount : 0 });
});

export { classifyVipRefundDestination } from "./vip-refund-policy.js";
