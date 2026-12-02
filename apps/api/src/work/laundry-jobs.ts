import { Hono } from "hono";
import { z } from "zod";
import { db, executeBatch } from "../db/client.js";
import { hasColumn } from "../lib/schema.js";
import { customerActions, getJob, jobView } from "./jobs.js";
import { createLaundryRiderLeg, isLaundryJob, laundryOrderFor } from "./laundry-orders.js";
import { weighPrice, type WeighPackage } from "./laundry-pricing.js";
import { getLaundrySettings } from "./laundry-settings.js";
import {
  applyMoney, canWork, chargeCustomer, dropUnpaidHold, inHours, logEvent, notifyCustomer, providerFor, toDb, transition, type Row,
} from "./service.js";
import { getWorkSettings } from "./settings.js";

/**
 * Laundry after booking: the provider moves the order through its stages and weighs it at pickup;
 * the customer approves the weighed price. Mounted under /v1/work. Needs migration 0182.
 */
export const LAUNDRY_STAGES = ["booked", "picked_up", "weighed", "washing", "ready", "out_for_delivery", "delivered"] as const;
export type LaundryStage = (typeof LAUNDRY_STAGES)[number];

export const laundryJobRoutes = new Hono();

const pending = { error: "laundry_upgrade_pending", message: "Laundry tracking is being set up. Try again shortly." } as const;
const NOT_PROVIDER = { error: "not_a_provider", message: "Register as a provider first." } as const;
const env = (job: Row) => (job.environment === "sandbox" ? "sandbox" : "live") as "sandbox" | "live";
const ugx = (n: number) => `UGX ${n.toLocaleString("en-UG")}`;

export const laundryStagesReady = () => hasColumn("laundry_orders", "weight_status");

/** Stages the provider sets by hand, and the stage each must follow. Weighing has its own endpoint. */
const NEXT_FROM: Record<Exclude<LaundryStage, "booked" | "weighed">, LaundryStage[]> = {
  picked_up: ["booked"],
  washing: ["weighed", "picked_up"],
  ready: ["washing"],
  out_for_delivery: ["ready"],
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

/** The package lines of an order with their sizes, and every bag the order could be repriced to. */
async function weighInputs(jobId: string): Promise<{ packages: WeighPackage[]; options: WeighPackage[] }> {
  const lines = (await db.execute({ sql: "SELECT ref_id, count, unit_price_ugx FROM laundry_order_lines WHERE job_id = ? AND kind = 'package'", args: [jobId] })).rows as Row[];
  const rows = (await db.execute("SELECT id, price_ugx, min_kg, max_kg FROM laundry_packages WHERE active = 1 AND price_ugx > 0")).rows as Row[];
  const size = new Map(rows.map((r) => [String(r.id), r]));
  const kg = (v: unknown) => (v == null ? null : Number(v));
  return {
    packages: lines.map((l) => ({
      packageId: String(l.ref_id), count: Number(l.count), unitUgx: Number(l.unit_price_ugx),
      minKg: kg(size.get(String(l.ref_id))?.min_kg), maxKg: kg(size.get(String(l.ref_id))?.max_kg),
    })),
    options: rows.map((r) => ({ packageId: String(r.id), count: 1, unitUgx: Number(r.price_ugx), minKg: kg(r.min_kg), maxKg: kg(r.max_kg) })),
  };
}

// ---------------------------------------------------------------------------
// Provider: stage updates
// ---------------------------------------------------------------------------

laundryJobRoutes.post("/provider/jobs/:id/laundry/stage", async (c) => {
  const w = await providerJob(c);
  if ("error" in w) return c.json(w.error, w.status);
  const parsed = z.object({ stage: z.enum(["picked_up", "washing", "ready", "out_for_delivery", "delivered"]) }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", message: "Choose a stage." }, 400);
  const { job, order, settings } = w;
  const stage = parsed.data.stage;
  const current = String(order.stage ?? "booked") as LaundryStage;
  if (current === stage) return c.json({ job: await jobView(job, "provider"), repeated: true });
  if (!NEXT_FROM[stage].includes(current)) return c.json({ error: "wrong_stage", message: "Do the earlier steps first." }, 409);
  // A bag is weighed before it is washed, and a weighed price waits for the customer.
  if (stage === "washing") {
    const { packages } = await weighInputs(String(job.id));
    if (current === "picked_up" && packages.length > 0) return c.json({ error: "weigh_first", message: "Weigh the bag first." }, 409);
    if (order.weight_status === "awaiting_approval") return c.json({ error: "awaiting_approval", message: "Wait for the customer to approve the weighed price." }, 409);
  }

  const status = String(job.status);
  const now = toDb();
  if (stage === "picked_up") {
    if (status === "booked") {
      const ok = await transition({ jobId: String(job.id), from: ["booked"], to: "in_progress", set: { started_at: now }, environment: env(job), actor: w.actor, action: "started" });
      if (!ok) return c.json({ error: "wrong_state", message: "This job just changed. Refresh and try again." }, 409);
    } else if (status !== "in_progress") {
      return c.json({ error: "wrong_state", message: "This job isn't ready for pickup." }, 409);
    }
  } else if (status !== "in_progress") {
    return c.json({ error: "wrong_state", message: "This job isn't in progress." }, 409);
  }

  const moved = await db.execute({ sql: "UPDATE laundry_orders SET stage = ?, stage_at = ? WHERE job_id = ? AND stage = ?", args: [stage, now, job.id, current] });
  if ((moved.rowsAffected ?? 0) !== 1) return c.json({ error: "wrong_stage", message: "This order just changed. Refresh and try again." }, 409);
  await logEvent(String(job.id), w.userId, w.actor.kind, `laundry_${stage}`);

  if (stage === "out_for_delivery" && Number(order.delivery_ride_ugx) > 0 && !order.delivery_order_id) {
    const p = w.ctx.provider;
    await createLaundryRiderLeg({
      jobId: String(job.id), leg: "delivery", customerId: String(job.customer_id),
      provider: { id: String(p.id), name: String(p.display_name), address: p.address ?? undefined, lat: p.lat ?? undefined, lng: p.lng ?? undefined },
      customerAddress: String(job.address), customerLat: job.lat ?? undefined, customerLng: job.lng ?? undefined, rideFeeUgx: Number(order.delivery_ride_ugx),
    });
  }
  if (stage === "delivered") {
    const ok = await transition({
      jobId: String(job.id), from: ["in_progress"], to: "completed", set: { completed_at: now, confirm_by: inHours(settings.autoConfirmHours) },
      environment: env(job), actor: w.actor, action: "completed",
    });
    if (!ok) return c.json({ error: "wrong_state", message: "This job isn't in progress." }, 409);
  }
  const titles: Record<typeof stage, string> = {
    picked_up: "Your laundry was picked up", washing: "Your laundry is washing", ready: "Your laundry is ready",
    out_for_delivery: "Your laundry is on its way", delivered: "Your laundry was delivered — please confirm",
  };
  notifyCustomer(job, titles[stage], String(job.service_name));
  return c.json({ job: await jobView((await getJob(String(job.id))) as Row, "provider") });
});

// ---------------------------------------------------------------------------
// Provider: weigh at pickup
// ---------------------------------------------------------------------------

laundryJobRoutes.post("/provider/jobs/:id/laundry/weigh", async (c) => {
  const w = await providerJob(c);
  if ("error" in w) return c.json(w.error, w.status);
  const parsed = z.object({ kg: z.number().min(0.1).max(500) }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", message: "Enter the weight in kg." }, 400);
  const { job, order } = w;
  if (String(job.status) !== "in_progress" || !["picked_up", "weighed"].includes(String(order.stage))) {
    return c.json({ error: "wrong_stage", message: "Mark the bag as picked up, then weigh it." }, 409);
  }
  if (order.weight_status === "approved") return c.json({ error: "already_approved", message: "The customer already approved this weight." }, 409);
  const kg = Math.round(parsed.data.kg * 10) / 10;
  const settings = await getLaundrySettings();
  const inputs = await weighInputs(String(job.id));
  const r = weighPrice({ weighedKg: kg, packages: inputs.packages, options: inputs.options, extraKgUgx: settings.extraKgUgx });
  const bookedGoods = order.booked_goods_ugx == null ? Number(order.goods_ugx) : Number(order.booked_goods_ugx);
  const now = toDb();
  const status = r.diffUgx === 0 ? "approved" : "awaiting_approval";
  const res = await db.execute({
    sql: `UPDATE laundry_orders SET stage = 'weighed', stage_at = ?, weighed_kg = ?, included_kg = ?, extra_kg_ugx = ?, weight_diff_ugx = ?, weight_status = ?,
            booked_goods_ugx = ?, weighed_at = ?, weight_approved_at = ? WHERE job_id = ? AND stage IN ('picked_up', 'weighed') AND weight_status != 'approved'`,
    args: [now, kg, r.includedKg, r.extraUgx, r.diffUgx, status, bookedGoods, now, status === "approved" ? now : null, job.id],
  });
  if ((res.rowsAffected ?? 0) !== 1) return c.json({ error: "wrong_stage", message: "This order just changed. Refresh and try again." }, 409);
  await logEvent(String(job.id), w.userId, w.actor.kind, "laundry_weighed", { kg, includedKg: r.includedKg, diffUgx: r.diffUgx, downgradeTo: r.downgradeTo?.packageId ?? null });
  if (r.diffUgx !== 0) {
    notifyCustomer(job, "Your laundry was weighed", r.diffUgx > 0 ? `${kg} kg. Approve ${ugx(r.diffUgx)} more to continue.` : `${kg} kg. Approve to get ${ugx(-r.diffUgx)} back.`);
  }
  return c.json({ job: await jobView((await getJob(String(job.id))) as Row, "provider"), weigh: { kg, includedKg: r.includedKg, extraKg: r.extraKg, extraUgx: r.extraUgx, diffUgx: r.diffUgx } });
});

// ---------------------------------------------------------------------------
// Customer: approve the weighed price. More is held from the wallet; less is refunded.
// ---------------------------------------------------------------------------

laundryJobRoutes.post("/jobs/:id/laundry/approve", async (c) => {
  const user = c.get("user");
  const job = await getJob(c.req.param("id") as string);
  if (!job || job.customer_id !== user.sub || job.status === "pending_payment" || !isLaundryJob(job)) return c.json({ error: "not_found", message: "Job not found." }, 404);
  if (!(await laundryStagesReady())) return c.json(pending, 503);
  const order = await laundryOrderFor(String(job.id));
  if (!order || order.weight_status !== "awaiting_approval") return c.json({ error: "nothing_to_approve", message: "There's no weighed price waiting for you." }, 409);
  if (String(job.status) !== "in_progress") return c.json({ error: "wrong_state", message: "This order just changed. Refresh and try again." }, 409);
  const diff = Number(order.weight_diff_ugx);
  const now = toDb();
  const approveOrder = {
    sql: `UPDATE laundry_orders SET weight_status = 'approved', weight_approved_at = ?, goods_ugx = goods_ugx + ? WHERE job_id = ? AND weight_status = 'awaiting_approval' AND weight_diff_ugx = ?`,
    args: [now, diff, job.id, diff],
  };
  const adjustJob = { sql: "UPDATE work_jobs SET held_ugx = held_ugx + ?, price_ugx = price_ugx + ?, unit_price_ugx = unit_price_ugx + ?, updated_at = datetime('now') WHERE id = ?", args: [diff, diff, diff, job.id] };
  const work = await getWorkSettings();

  if (diff > 0) {
    // One charge per weighing: a repeat of the same tap finds it already paid and changes nothing.
    const key = `weigh:${String(order.weighed_at ?? "").replace(/\D/g, "")}`;
    const result = await chargeCustomer({ jobId: String(job.id), key, customerId: user.sub, amount: diff, environment: env(job), note: `Peebee Work — ${job.service_name} (weighed)`, then: approveOrder, after: adjustJob });
    if (!result.charged) {
      await dropUnpaidHold(String(job.id), key);
      return c.json({ error: "insufficient_wallet", message: `Add ${ugx(diff)} to your wallet to approve this price.`, neededUgx: diff }, 402);
    }
    if (!result.applied) {
      // Only the request that took the money gives it back; the weighed price changed while it was paying.
      if (result.debited) {
        const backId = `refund:${job.id}:${key}`;
        await db.execute({
          sql: "INSERT OR IGNORE INTO work_money (id, job_id, user_id, kind, amount_ugx, status, note, environment) VALUES (?, ?, ?, 'refund', ?, 'pending', ?, ?)",
          args: [backId, job.id, user.sub, diff, `Peebee Work — ${job.service_name} price changed before approval`, env(job)],
        });
        await applyMoney(backId);
        return c.json({ error: "price_changed", message: "The weighed price just changed. Have another look." }, 409);
      }
    }
  } else {
    const refundId = `refund:${job.id}:weigh:${String(order.weighed_at ?? "").replace(/\D/g, "")}`;
    await executeBatch([
      approveOrder,
      { sql: `${adjustJob.sql} AND changes() > 0`, args: adjustJob.args },
      {
        sql: `INSERT OR IGNORE INTO work_money (id, job_id, user_id, kind, amount_ugx, status, note, environment) SELECT ?, ?, ?, 'refund', ?, 'pending', ?, ? WHERE changes() > 0`,
        args: [refundId, job.id, user.sub, -diff, `Peebee Work refund — ${job.service_name} (weighed less)`, env(job)],
      },
    ]);
    await applyMoney(refundId);
  }
  await logEvent(String(job.id), user.sub, "customer", "laundry_weight_approved", { diffUgx: diff });
  const fresh = (await getJob(String(job.id))) as Row;
  return c.json({ job: await jobView(fresh, "customer"), actions: customerActions(fresh, work) });
});
