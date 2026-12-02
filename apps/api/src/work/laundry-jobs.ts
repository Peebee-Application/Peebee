import { Hono } from "hono";
import { z } from "zod";
import { db, executeBatch } from "../db/client.js";
import { hasColumn } from "../lib/schema.js";
import { notifyUser } from "../lib/webpush.js";
import { customerActions, getJob, getProvider, jobView, settleJob } from "./jobs.js";
import { confirmLaundryPickupHandover, createLaundryRiderLeg, isLaundryJob, laundryCustomerPoints, laundryOrderFor, payLaundryRiderForLeg } from "./laundry-orders.js";
import {
  applyMoney, canWork, chargeCustomer, dropUnpaidHold, logEvent, notifyCustomer, providerFor, toDb, transition, type Row,
} from "./service.js";
import { getWorkSettings } from "./settings.js";

/**
 * Laundry after booking. Like food, the customer and the laundry never meet. The customer packs their own reusable
 * Peebee bag(s); rider leg 1 (created when the laundry is assigned) brings them to the laundry, which confirms it received
 * them. Whatever fits in a bag is that bag's price, within the bag policy: items that break it are flagged with a photo and
 * charged per item once the customer approves (or come back as they are). The laundry washes, packs the clean clothes back
 * into the same bags and requests delivery. That creates rider leg 2; the customer's handover PIN on that leg marks it
 * delivered and releases the escrow. Mounted under /v1/work. Needs migration 0182.
 */
export const LAUNDRY_STAGES = ["booked", "received", "washing", "ready", "delivery_requested", "out_for_delivery", "delivered"] as const;
export type LaundryStage = (typeof LAUNDRY_STAGES)[number];

export const laundryJobRoutes = new Hono();

const pending = { error: "laundry_upgrade_pending", message: "Laundry tracking is being set up. Try again shortly." } as const;
const NOT_PROVIDER = { error: "not_a_provider", message: "Register as a provider first." } as const;
const env = (job: Row) => (job.environment === "sandbox" ? "sandbox" : "live") as "sandbox" | "live";
const ugx = (n: number) => `UGX ${n.toLocaleString("en-UG")}`;

function notifyLaundryProvider(job: Row, title: string, body: string) {
  void getProvider(job.provider_id).then((provider) => {
    if (provider?.user_id) {
      return notifyUser(String(provider.user_id), { title, body, url: `/jobs/${job.id}`, tag: `laundry-${job.id}` });
    }
  }).catch((err) => console.error("[laundry] provider notify failed:", err));
}


export const laundryStagesReady = () => hasColumn("laundry_orders", "policy_status");

type ManualStage = "received" | "washing" | "ready" | "delivery_requested" | "out_for_delivery" | "delivered";
/** Stages the laundry sets by hand, and the stage each must follow. */
const NEXT_FROM: Record<ManualStage, LaundryStage[]> = {
  received: ["booked"],
  washing: ["received"],
  // "received" only when the customer chose to have an unapproved bag returned unwashed (see the counter price).
  ready: ["washing", "received"],
  delivery_requested: ["ready"],
  // "Handed to rider" once the leg 2 rider collects the bags.
  out_for_delivery: ["delivery_requested"],
  // Only when there is no rider leg (no return fee); otherwise the customer's handover PIN does it.
  delivered: ["out_for_delivery"],
};

async function providerJob(c: { get: (k: "user") => { sub: string }; req: { param: (k: string) => string | undefined } }) {
  const userId = c.get("user").sub;
  const ctx = await providerFor(userId);
  if (!ctx) return { error: NOT_PROVIDER, status: 404 as const };
  const settings = await getWorkSettings();
  if (!canWork(ctx.provider, settings)) return { error: { error: "not_approved", message: "Your account isn't approved to take jobs yet." }, status: 403 as const };
  const job = await getJob(c.req.param("id") as string);
  if (!job || job.provider_id !== ctx.provider.id || (ctx.role === "staff" && job.worker_id !== userId) || !isLaundryJob(job)) {
    return { error: { error: "not_found", message: "Job not found." }, status: 404 as const };
  }
  if (!(await laundryStagesReady())) return { error: pending, status: 503 as const };
  const order = await laundryOrderFor(String(job.id));
  if (!order) return { error: { error: "not_found", message: "Job not found." }, status: 404 as const };
  return { ctx, settings, job, order, userId, actor: { id: userId, kind: (ctx.role === "owner" ? "provider" : "worker") as "provider" | "worker" } };
}

/** Completes the job and releases the escrow to the laundry, as food does on delivery. */
async function completeDelivered(job: Row, actor: { id: string | null; kind: "provider" | "worker" | "customer" | "system" }): Promise<boolean> {
  const now = toDb();
  const ok = await transition({
    jobId: String(job.id), from: ["in_progress"], to: "completed", set: { completed_at: now, confirm_by: now },
    environment: env(job), actor: actor as never, action: "completed",
  });
  if (!ok) return false;
  const fresh = await getJob(String(job.id));
  if (fresh) await settleJob(fresh, { from: ["completed"], to: "settled", refundUgx: 0, actor: actor as never, action: "delivered" }).catch((err) => console.error("[laundry] settle after delivery failed:", err));
  return true;
}

/**
 * Called after a customer confirms the handover PIN on a parcel order. When that order is a laundry's
 * return leg, the laundry is delivered: the job completes and the escrow is released.
 */
export async function onLaundryLegHandover(orderId: string): Promise<void> {
  if (!(await laundryStagesReady())) return;
  const order = (await db.execute({ sql: "SELECT job_id, stage FROM laundry_orders WHERE delivery_order_id = ?", args: [orderId] })).rows[0] as Row | undefined;
  if (!order) return;
  const job = await getJob(String(order.job_id));
  if (!job || String(job.status) !== "in_progress" || !["delivery_requested", "out_for_delivery"].includes(String(order.stage))) return;
  const now = toDb();
  const moved = await db.execute({ sql: "UPDATE laundry_orders SET stage = 'delivered', stage_at = ? WHERE job_id = ? AND stage IN ('delivery_requested', 'out_for_delivery')", args: [now, job.id] });
  if ((moved.rowsAffected ?? 0) !== 1) return;
  await logEvent(String(job.id), String(job.customer_id), "customer", "laundry_delivered", { orderId });
  await payLaundryRiderForLeg(String(job.id), "delivery", env(job));
  await completeDelivered(job, { id: String(job.customer_id), kind: "customer" });
}

// ---------------------------------------------------------------------------
// Provider: stage updates
// ---------------------------------------------------------------------------

laundryJobRoutes.post("/provider/jobs/:id/laundry/stage", async (c) => {
  const w = await providerJob(c);
  if ("error" in w) return c.json(w.error, w.status);
  const parsed = z.object({ stage: z.enum(["received", "washing", "ready", "delivery_requested", "out_for_delivery", "delivered"]), pin: z.string().length(4).optional() }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", message: "Choose a stage." }, 400);
  const { job, order } = w;
  const stage = parsed.data.stage;
  const current = String(order.stage ?? "booked") as LaundryStage;
  if (current === stage) return c.json({ job: await jobView(job, "provider"), repeated: true });
  if (!NEXT_FROM[stage].includes(current)) return c.json({ error: "wrong_stage", message: "Do the earlier steps first." }, 409);
  // A bag-policy question waits for the customer before washing starts.
  if (stage === "washing" && order.policy_status === "awaiting_approval") {
    return c.json({ error: "awaiting_approval", message: "Wait for the customer to answer first." }, 409);
  }
  if (stage === "washing" && order.policy_kind === "counter" && order.policy_status === "return_as_is") {
    return c.json({ error: "return_as_is", message: "The customer asked for these bags back unwashed. Mark them ready and request delivery." }, 409);
  }
  if (stage === "ready" && current === "received" && !(order.policy_kind === "counter" && order.policy_status === "return_as_is")) {
    return c.json({ error: "wrong_stage", message: "Start washing first." }, 409);
  }
  if (stage === "delivered" && order.delivery_order_id) {
    return c.json({ error: "rider_delivers", message: "The rider's handover with the customer marks this delivered." }, 409);
  }

  // Bags received: the laundry enters the rider's 4-digit code (or confirms a completed pickup).
  if (stage === "received" && order.pickup_order_id) {
    if (!parsed.data.pin) return c.json({ error: "pin_required", message: "Enter the 4-digit code from the rider to confirm the bags arrived." }, 400);
    const received = await confirmLaundryPickupHandover(String(job.id), parsed.data.pin, env(job));
    if (!received.ok) return c.json({ error: received.error, message: received.message }, received.status);
  }

  // Request delivery: create the return rider job first so a failure stays on "ready" and can be retried.
  if (stage === "delivery_requested" && Number(order.delivery_ride_ugx) > 0 && !order.delivery_order_id) {
    const points = laundryCustomerPoints(job, order);
    const p = w.ctx.provider;
    try {
      await createLaundryRiderLeg({
        jobId: String(job.id), leg: "delivery", customerId: String(job.customer_id),
        provider: { id: String(p.id), name: String(p.display_name), address: p.address ?? undefined, lat: p.lat ?? undefined, lng: p.lng ?? undefined },
        customerAddress: points.pickup.address, customerArea: points.pickup.area, customerLat: points.pickup.lat, customerLng: points.pickup.lng,
        returnAddress: points.return.address, returnArea: points.return.area, returnLat: points.return.lat, returnLng: points.return.lng,
        rideFeeUgx: Number(order.delivery_ride_ugx),
      });
    } catch (err) {
      return c.json({ error: "rider_dispatch_failed", message: err instanceof Error ? err.message : "We couldn't send a return rider. Try again." }, 409);
    }
  }

  const status = String(job.status);
  const now = toDb();
  if (stage === "received") {
    if (status === "booked") {
      const ok = await transition({ jobId: String(job.id), from: ["booked"], to: "in_progress", set: { started_at: now }, environment: env(job), actor: w.actor, action: "started" });
      if (!ok) return c.json({ error: "wrong_state", message: "This job just changed. Refresh and try again." }, 409);
    } else if (status !== "in_progress") {
      return c.json({ error: "wrong_state", message: "This job isn't ready yet." }, 409);
    }
  } else if (status !== "in_progress") {
    return c.json({ error: "wrong_state", message: "This job isn't in progress." }, 409);
  }

  const moved = await db.execute({ sql: "UPDATE laundry_orders SET stage = ?, stage_at = ? WHERE job_id = ? AND stage = ?", args: [stage, now, job.id, current] });
  if ((moved.rowsAffected ?? 0) !== 1) return c.json({ error: "wrong_stage", message: "This order just changed. Refresh and try again." }, 409);
  await logEvent(String(job.id), w.userId, w.actor.kind, `laundry_${stage}`);

  if (stage === "delivered" && !(await completeDelivered(job, w.actor))) return c.json({ error: "wrong_state", message: "This job isn't in progress." }, 409);
  const titles: Record<ManualStage, string> = {
    received: "Your bags reached the laundry", washing: "Your laundry is washing", ready: "Your laundry is clean and packed back in your bag",
    delivery_requested: "A rider is being assigned to bring your laundry", out_for_delivery: "Your laundry is on its way", delivered: "Your laundry was delivered",
  };
  notifyCustomer(job, titles[stage], String(job.service_name));
  return c.json({ job: await jobView((await getJob(String(job.id))) as Row, "provider") });
});

// ---------------------------------------------------------------------------
// Provider: flag items that don't fit the bag policy (with a photo)
// ---------------------------------------------------------------------------

const flagSchema = z.object({
  items: z.array(z.object({ itemId: z.string().min(1).max(64), count: z.number().int().min(1).max(100) })).min(1).max(30),
  note: z.string().trim().max(300).optional(),
  photoId: z.string().min(1).max(64),
});

laundryJobRoutes.post("/provider/jobs/:id/laundry/policy-flag", async (c) => {
  const w = await providerJob(c);
  if ("error" in w) return c.json(w.error, w.status);
  const parsed = flagSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", message: "Pick the items and add a photo." }, 400);
  const { job, order } = w;
  if (String(job.status) !== "in_progress" || String(order.stage) !== "received") {
    return c.json({ error: "wrong_stage", message: "Check the bags after you receive them and before washing." }, 409);
  }
  if (order.policy_status !== "none") return c.json({ error: "already_flagged", message: "This order was already checked." }, 409);
  const photo = (await db.execute({ sql: "SELECT id FROM work_job_photos WHERE id = ? AND job_id = ?", args: [parsed.data.photoId, job.id] }).catch(() => ({ rows: [] }))).rows[0];
  if (!photo) return c.json({ error: "photo_required", message: "Add a photo of the items first." }, 400);
  // Each item is charged at its standard per-item price from the admin price list (wash, else dry clean).
  const ids = [...new Set(parsed.data.items.map((i) => i.itemId))];
  const rows = (await db.execute({ sql: `SELECT id, name, wash_price_ugx, dry_clean_price_ugx FROM laundry_items WHERE id IN (${ids.map(() => "?").join(",")})`, args: ids })).rows as Row[];
  const byId = new Map(rows.map((r) => [String(r.id), r]));
  const items: { itemId: string; name: string; count: number; unitUgx: number }[] = [];
  for (const i of parsed.data.items) {
    const r = byId.get(i.itemId);
    const unit = r ? Number(r.wash_price_ugx ?? r.dry_clean_price_ugx ?? 0) : 0;
    if (!r || unit <= 0) return c.json({ error: "invalid_item", message: "One of those items has no price yet. Ask Peebee to price it." }, 400);
    items.push({ itemId: i.itemId, name: String(r.name), count: i.count, unitUgx: unit });
  }
  const extra = items.reduce((sum, i) => sum + i.unitUgx * i.count, 0);
  const now = toDb();
  const res = await db.execute({
    sql: `UPDATE laundry_orders SET policy_status = 'awaiting_approval', policy_extra_ugx = ?, policy_items = ?, policy_note = ?, policy_photo_id = ?, policy_flagged_at = ?
          WHERE job_id = ? AND policy_status = 'none' AND stage = 'received'`,
    args: [extra, JSON.stringify(items), parsed.data.note ?? null, parsed.data.photoId, now, job.id],
  });
  if ((res.rowsAffected ?? 0) !== 1) return c.json({ error: "wrong_stage", message: "This order just changed. Refresh and try again." }, 409);
  await logEvent(String(job.id), w.userId, w.actor.kind, "laundry_policy_flagged", { extraUgx: extra, items: items.length });
  notifyCustomer(job, "Some items don't fit the bag policy", `Approve ${ugx(extra)} for them, or have them returned as they are.`);
  return c.json({ job: await jobView((await getJob(String(job.id))) as Row, "provider") });
});

// ---------------------------------------------------------------------------
// Provider: counter the price of an order sent without approved Peebee bags
// ---------------------------------------------------------------------------

const counterSchema = z.object({
  totalUgx: z.number().int().min(0).max(100_000_000),
  reason: z.string().trim().min(3).max(300),
  photoId: z.string().min(1).max(64).optional(),
});

laundryJobRoutes.post("/provider/jobs/:id/laundry/counter", async (c) => {
  const w = await providerJob(c);
  if ("error" in w) return c.json(w.error, w.status);
  const parsed = counterSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", message: "Enter the new price and a short reason." }, 400);
  const { job, order } = w;
  if (Number(order.has_approved_bag) !== 0 || order.has_approved_bag == null) {
    return c.json({ error: "approved_bag", message: "This order came in approved Peebee bags, so its price is fixed." }, 409);
  }
  if (String(job.status) !== "in_progress" || String(order.stage) !== "received") {
    return c.json({ error: "wrong_stage", message: "Send a counter price after you receive the laundry and before washing." }, 409);
  }
  if (order.policy_status !== "none") return c.json({ error: "already_flagged", message: "This order was already checked." }, 409);
  if (parsed.data.photoId) {
    const photo = (await db.execute({ sql: "SELECT id FROM work_job_photos WHERE id = ? AND job_id = ?", args: [parsed.data.photoId, job.id] }).catch(() => ({ rows: [] }))).rows[0];
    if (!photo) return c.json({ error: "photo_missing", message: "That photo wasn't found. Add it again." }, 400);
  }
  const diff = parsed.data.totalUgx - Number(order.goods_ugx);
  if (diff === 0) return c.json({ error: "same_price", message: "That's the current price. Nothing to send." }, 400);
  const now = toDb();
  const res = await db.execute({
    sql: `UPDATE laundry_orders SET policy_status = 'awaiting_approval', policy_kind = 'counter', policy_extra_ugx = ?, policy_items = '[]', policy_note = ?, policy_photo_id = ?, policy_flagged_at = ?
          WHERE job_id = ? AND policy_status = 'none' AND stage = 'received' AND goods_ugx = ?`,
    args: [diff, parsed.data.reason, parsed.data.photoId ?? null, now, job.id, Number(order.goods_ugx)],
  });
  if ((res.rowsAffected ?? 0) !== 1) return c.json({ error: "wrong_stage", message: "This order just changed. Refresh and try again." }, 409);
  await logEvent(String(job.id), w.userId, w.actor.kind, "laundry_counter_sent", { totalUgx: parsed.data.totalUgx, diffUgx: diff });
  notifyCustomer(job, "The laundry sent a new price", `New total ${ugx(parsed.data.totalUgx)}. Approve it, or have your laundry returned as it is.`);
  return c.json({ job: await jobView((await getJob(String(job.id))) as Row, "provider") });
});

// ---------------------------------------------------------------------------
// Customer: answer a bag policy flag. Approve holds the per-item charge from the wallet; return-as-is costs nothing.
// ---------------------------------------------------------------------------

laundryJobRoutes.post("/jobs/:id/laundry/policy", async (c) => {
  const user = c.get("user");
  const job = await getJob(c.req.param("id") as string);
  if (!job || job.customer_id !== user.sub || job.status === "pending_payment" || !isLaundryJob(job)) return c.json({ error: "not_found", message: "Job not found." }, 404);
  if (!(await laundryStagesReady())) return c.json(pending, 503);
  const parsed = z.object({ decision: z.enum(["approve", "return"]) }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", message: "Approve or return the items." }, 400);
  const order = await laundryOrderFor(String(job.id));
  if (!order || order.policy_status !== "awaiting_approval") return c.json({ error: "nothing_to_approve", message: "Nothing is waiting for you." }, 409);
  if (String(job.status) !== "in_progress") return c.json({ error: "wrong_state", message: "This order just changed. Refresh and try again." }, 409);
  const extra = Number(order.policy_extra_ugx);
  const now = toDb();
  const work = await getWorkSettings();

  const counter = order.policy_kind === "counter";
  const stamp = String(order.policy_flagged_at ?? "").replace(/\D/g, "");
  /** Gives part of the escrow back: the order, the job and the refund move together or not at all. */
  const refundPart = async (amount: number, status: "approved" | "return_as_is", note: string) => {
    const refundId = `refund:${job.id}:policy:${stamp}`;
    await executeBatch([
      {
        sql: `UPDATE laundry_orders SET policy_status = ?, policy_resolved_at = ?, goods_ugx = goods_ugx - ? WHERE job_id = ? AND policy_status = 'awaiting_approval' AND goods_ugx >= ?`,
        args: [status, now, amount, job.id, amount],
      },
      { sql: "UPDATE work_jobs SET held_ugx = held_ugx - ?, price_ugx = price_ugx - ?, unit_price_ugx = unit_price_ugx - ?, updated_at = datetime('now') WHERE id = ? AND changes() > 0", args: [amount, amount, amount, job.id] },
      {
        sql: `INSERT OR IGNORE INTO work_money (id, job_id, user_id, kind, amount_ugx, status, note, environment) SELECT ?, ?, ?, 'refund', ?, 'pending', ?, ? WHERE changes() > 0`,
        args: [refundId, job.id, user.sub, amount, note, env(job)],
      },
    ]);
    await applyMoney(refundId);
  };

  if (parsed.data.decision === "return" && counter) {
    // Returned unwashed: the laundry's service is refunded; the rider legs are still paid.
    const goods = Number(order.goods_ugx);
    if (goods > 0) await refundPart(goods, "return_as_is", `Peebee Work refund — ${job.service_name} (returned unwashed)`);
    else await db.execute({ sql: "UPDATE laundry_orders SET policy_status = 'return_as_is', policy_resolved_at = ? WHERE job_id = ? AND policy_status = 'awaiting_approval'", args: [now, job.id] });
    await logEvent(String(job.id), user.sub, "customer", "laundry_counter_returned", { refundUgx: goods });
  } else if (parsed.data.decision === "approve" && extra < 0) {
    // A lower counter price: the difference comes back from the escrow.
    await refundPart(-extra, "approved", `Peebee Work refund — ${job.service_name} (new price)`);
    await logEvent(String(job.id), user.sub, "customer", "laundry_counter_approved", { diffUgx: extra });
  } else if (parsed.data.decision === "return" || extra === 0) {
    const res = await db.execute({
      sql: "UPDATE laundry_orders SET policy_status = 'return_as_is', policy_resolved_at = ? WHERE job_id = ? AND policy_status = 'awaiting_approval'",
      args: [now, job.id],
    });
    if ((res.rowsAffected ?? 0) !== 1) return c.json({ error: "wrong_state", message: "This order just changed. Refresh and try again." }, 409);
    await logEvent(String(job.id), user.sub, "customer", "laundry_policy_returned");
  } else {
    // One charge per flag: a repeat of the same slide finds it already paid and changes nothing.
    const key = `policy:${String(order.policy_flagged_at ?? "").replace(/\D/g, "")}`;
    const result = await chargeCustomer({
      jobId: String(job.id), key, customerId: user.sub, amount: extra, environment: env(job), note: `Peebee Work — ${job.service_name} (${counter ? "new price" : "items outside the bag policy"})`,
      then: {
        sql: `UPDATE laundry_orders SET policy_status = 'approved', policy_resolved_at = ?, goods_ugx = goods_ugx + ? WHERE job_id = ? AND policy_status = 'awaiting_approval' AND policy_extra_ugx = ?`,
        args: [now, extra, job.id, extra],
      },
      after: { sql: "UPDATE work_jobs SET held_ugx = held_ugx + ?, price_ugx = price_ugx + ?, unit_price_ugx = unit_price_ugx + ?, updated_at = datetime('now') WHERE id = ?", args: [extra, extra, extra, job.id] },
    });
    if (!result.charged) {
      await dropUnpaidHold(String(job.id), key);
      return c.json({ error: "insufficient_wallet", message: `Add ${ugx(extra)} to your wallet to approve.`, neededUgx: extra }, 402);
    }
    if (!result.applied && result.debited) {
      // Only the request that took the money gives it back.
      const backId = `refund:${job.id}:${key}`;
      await db.execute({
        sql: "INSERT OR IGNORE INTO work_money (id, job_id, user_id, kind, amount_ugx, status, note, environment) VALUES (?, ?, ?, 'refund', ?, 'pending', ?, ?)",
        args: [backId, job.id, user.sub, extra, `Peebee Work — ${job.service_name} changed before approval`, env(job)],
      });
      await applyMoney(backId);
      return c.json({ error: "price_changed", message: "This just changed. Have another look." }, 409);
    }
    await logEvent(String(job.id), user.sub, "customer", counter ? "laundry_counter_approved" : "laundry_policy_approved", { extraUgx: extra });
  }
  const decision = parsed.data.decision;
  if (decision === "approve") {
    notifyLaundryProvider(job, "The customer approved", counter ? "They accepted the new price. You can continue." : "They approved the extra items. You can start washing.");
  } else {
    notifyLaundryProvider(job, "The customer declined", counter ? "They want the bags back unwashed. Mark them ready and request delivery." : "They want the flagged items returned as they are.");
  }
  const fresh = (await getJob(String(job.id))) as Row;
  return c.json({ job: await jobView(fresh, "customer"), actions: customerActions(fresh, work) });
});
