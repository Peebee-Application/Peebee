import { parseFixBrief, parseQuoteBreakdown } from "@peebee/shared";
import { db } from "../db/client.js";
import { haversineKm } from "../lib/geo.js";
import { hasTable } from "../lib/schema.js";
import type { PlatformEnvironment } from "../lib/settings.js";
import { fallbackEtaMinutes, getWorkSettings, type WorkSettings } from "./settings.js";
import { checkCancellation } from "./onsite.js";
import { cancelOpenLaundryLegs, createLaundryRiderLeg, isLaundryJob, laundryCustomerPoints, laundryOrderFor, planLaundryCancel, planLaundrySettlement } from "./laundry-orders.js";
import {
  activeBoostTier, applyMoney, applyPendingMoney, chargeCustomer, dropUnpaidHold, fromDb, inMinutes, logEvent, notifyCustomer, notifyProviderUser, notifyProviders, percentOf, publicProvider,
  recordStrike, splitHeld, splitHeldWithBonus, toDb, transition, workExtrasReady, type ActorKind, type MoneyPlan, type Row,
} from "./service.js";

export type Actor = { id: string | null; kind: ActorKind };
export type Failure = { ok: false; status: 402 | 403 | 404 | 409; error: string; message: string };
export type Done = { ok: true };

const fail = (status: Failure["status"], error: string, message: string): Failure => ({ ok: false, status, error, message });
const env = (job: Row): PlatformEnvironment => (job.environment === "sandbox" ? "sandbox" : "live");

/** A booked Fix job whose pro has not arrived by the ETA plus the admin grace. */
async function customerNoShow(job: Row, settings: WorkSettings): Promise<boolean> {
  if (String(job.service_type) !== "fix" || String(job.status) !== "booked" || !job.provider_id) return false;
  const arrived = (await db.execute({ sql: "SELECT 1 FROM work_events WHERE job_id = ? AND action = 'arrived' LIMIT 1", args: [job.id] })).rows[0];
  if (arrived) return false;
  const offer = (await db.execute({
    sql: "SELECT eta_minutes FROM work_offers WHERE job_id = ? AND provider_id = ? ORDER BY created_at DESC LIMIT 1",
    args: [job.id, job.provider_id],
  })).rows[0] as Row | undefined;
  const provider = (await db.execute({ sql: "SELECT lat, lng FROM work_providers WHERE id = ?", args: [job.provider_id] })).rows[0] as Row | undefined;
  let eta = offer?.eta_minutes != null ? Number(offer.eta_minutes) : null;
  if ((eta == null || !Number.isFinite(eta)) && job.lat != null && job.lng != null && provider?.lat != null && provider?.lng != null) {
    eta = fallbackEtaMinutes(haversineKm(Number(provider.lat), Number(provider.lng), Number(job.lat), Number(job.lng)), settings);
  }
  if (eta == null || !Number.isFinite(eta)) return false;
  const start = job.booked_at ?? job.assigned_at;
  if (!start) return false;
  return Date.now() > fromDb(String(start)).getTime() + (eta + settings.fixNoShowGraceMinutes) * 60_000;
}

export async function getJob(id: string): Promise<Row | null> {
  return ((await db.execute({ sql: "SELECT * FROM work_jobs WHERE id = ?", args: [id] })).rows[0] as Row | undefined) ?? null;
}

export async function getProvider(id: string | null | undefined): Promise<Row | null> {
  if (!id) return null;
  return ((await db.execute({ sql: "SELECT * FROM work_providers WHERE id = ?", args: [id] })).rows[0] as Row | undefined) ?? null;
}

/** Puts money back into a wallet outside the normal status changes (a rare race). Exactly once per tag. */
async function refundOnce(job: Row, userId: string, amount: number, tag: string, note: string) {
  if (amount <= 0) return;
  const id = `refund:${job.id}:${tag}`;
  await db.execute({
    sql: "INSERT OR IGNORE INTO work_money (id, job_id, user_id, kind, amount_ugx, status, note, environment) VALUES (?, ?, ?, 'refund', ?, 'pending', ?, ?)",
    args: [id, job.id, userId, amount, note, env(job)],
  });
  await applyMoney(id);
}


async function dispatchLaundryPickup(job: Row, provider: Row, actor: Actor): Promise<void> {
  if (!isLaundryJob(job)) return;
  const ord = await laundryOrderFor(String(job.id));
  if (!ord || Number(ord.pickup_ride_ugx) <= 0) return;
  const points = laundryCustomerPoints(job, ord);
  try {
    await createLaundryRiderLeg({
      jobId: String(job.id),
      leg: "pickup",
      customerId: String(job.customer_id),
      provider: { id: String(provider.id), name: String(provider.display_name), address: provider.address, lat: provider.lat, lng: provider.lng },
      customerAddress: points.pickup.address,
      customerArea: points.pickup.area,
      customerLat: points.pickup.lat,
      customerLng: points.pickup.lng,
      returnAddress: points.return.address,
      returnArea: points.return.area,
      returnLat: points.return.lat,
      returnLng: points.return.lng,
      rideFeeUgx: Number(ord.pickup_ride_ugx),
    });
  } catch (err) {
    console.error("[laundry] pickup leg failed after assignment:", err);
    await logEvent(String(job.id), actor.id, actor.kind, "laundry_pickup_dispatch_failed", { message: err instanceof Error ? err.message : String(err) });
    notifyCustomer(job, "We're still sending a pickup rider", "The laundry is booked. We'll try the rider dispatch again shortly.");
  }
}

// ---------------------------------------------------------------------------
// Assigning a provider. Used by: a provider accepting (broadcast), the customer
// picking an offer, and staff assigning by hand. One conditional update decides
// the winner when several try at once.
// ---------------------------------------------------------------------------

export async function assignProvider(
  job: Row,
  provider: Row,
  opts: { actor: Actor; workerId?: string; offerPriceUgx?: number },
): Promise<Done | Failure> {
  if (job.status !== "open") return fail(409, "not_open", "That job has already been taken or closed.");
  const workerId = opts.workerId ?? String(provider.user_id);
  const now = toDb();
  const base = { provider_id: provider.id, worker_id: workerId, assigned_at: now };

  // A fixed-price job is already paid for: assigning it makes it ready to start.
  if (job.pricing_mode === "fixed") {
    const ok = await transition({
      jobId: String(job.id), from: ["open"], to: "booked", set: { ...base, booked_at: now, expires_at: null },
      environment: env(job), actor: opts.actor, action: "assigned", detail: { providerId: provider.id },
    });
    if (isLaundryJob(job)) await dispatchLaundryPickup(job, provider, opts.actor);
    return ok ? { ok: true } : fail(409, "not_open", "That job has already been taken or closed.");
  }

  // Quote-priced, with a price already on the table (the customer picked an offer).
  if (opts.offerPriceUgx && opts.offerPriceUgx > 0) {
    const bonus = Math.max(0, Number(job.urgent_bonus_ugx ?? 0));
    const price = opts.offerPriceUgx + bonus;
    const extra = price - Number(job.held_ugx);
    if (extra > 0) {
      const result = await chargeCustomer({
        jobId: String(job.id), key: `offer:${provider.id}:${price}`, customerId: String(job.customer_id), amount: extra, environment: env(job),
        note: `Peebee Work — ${job.service_name}`,
        then: {
          sql: `UPDATE work_jobs SET status = 'booked', provider_id = ?, worker_id = ?, assigned_at = ?, booked_at = ?, price_ugx = ?, held_ugx = ?, expires_at = NULL,
                  updated_at = datetime('now') WHERE id = ? AND status = 'open'`,
          args: [provider.id, workerId, now, now, price, price, job.id],
        },
      });
      if (!result.charged) {
        await dropUnpaidHold(String(job.id), `offer:${provider.id}:${price}`);
        return fail(402, "insufficient_wallet", `Add UGX ${extra.toLocaleString("en-UG")} to your wallet to accept this price.`);
      }
      if (!result.applied) {
        // Only the request that took the money may give it back. A repeat of the same tap sees it already charged and must leave it alone.
        if (result.debited) await refundOnce(job, String(job.customer_id), extra, `offer-${provider.id}`, "Peebee Work — job was taken before payment completed");
        return fail(409, "not_open", "That job has already been taken or closed.");
      }
      await logEvent(String(job.id), opts.actor.id, opts.actor.kind, "assigned", { providerId: provider.id, priceUgx: price });
      return { ok: true };
    }
    const ok = await transition({
      jobId: String(job.id), from: ["open"], to: "booked", set: { ...base, booked_at: now, price_ugx: price, expires_at: null },
      environment: env(job), actor: opts.actor, action: "assigned", detail: { providerId: provider.id, priceUgx: price },
    });
    if (isLaundryJob(job)) await dispatchLaundryPickup(job, provider, opts.actor);
    return ok ? { ok: true } : fail(409, "not_open", "That job has already been taken or closed.");
  }

  // Quote-priced, no price yet: the provider will inspect and quote.
  const ok = await transition({
    jobId: String(job.id), from: ["open"], to: "assigned", set: { ...base, expires_at: null },
    environment: env(job), actor: opts.actor, action: "assigned", detail: { providerId: provider.id },
  });
    if (isLaundryJob(job)) await dispatchLaundryPickup(job, provider, opts.actor);
    return ok ? { ok: true } : fail(409, "not_open", "That job has already been taken or closed.");
}

// ---------------------------------------------------------------------------
// Cancelling
// ---------------------------------------------------------------------------

export async function cancelJob(job: Row, by: ActorKind, actorId: string | null, settings: WorkSettings, reason: string): Promise<Done | Failure> {
  const held = Number(job.held_ugx);
  const status = String(job.status);
  const provider = await getProvider(job.provider_id);
  const providerUser = provider ? String(provider.user_id) : null;
  const money: MoneyPlan[] = [];
  let commission = 0;

  const cancellable = by === "admin" ? ["open", "assigned", "quoted", "booked", "in_progress"] : ["open", "assigned", "quoted", "booked"];
  if (by === "provider" && status === "open") return fail(409, "not_assigned", "You haven't taken this job.");
  if (!cancellable.includes(status)) {
    return fail(409, "cannot_cancel", status === "in_progress" || status === "completed"
      ? "This job has started. If something is wrong, report a problem instead." : "This job can't be cancelled now.");
  }

  // A laundry order follows its own money rules (rider share, tip, Peebee's fee), locked in when it was placed.
  const laundry = isLaundryJob(job) ? await laundryOrderFor(String(job.id)) : null;
  let ledger: { kind: "late_cancel"; amount: number } | undefined;
  let noShow = false;
  if (laundry) {
    const plan = planLaundryCancel(job, laundry);
    money.push(...plan.money);
    commission = plan.platformUgx;
  } else if (by === "customer" && status !== "open" && held > 0 && providerUser && (await customerNoShow(job, settings))) {
    // The pro missed the ETA plus the admin grace. The customer is not charged, and the pro is struck.
    noShow = true;
    money.push({ kind: "refund", userId: String(job.customer_id), amount: held, note: `Peebee Work refund — pro no-show — ${job.service_name}` });
  } else if (by === "customer" && status !== "open" && held > 0 && providerUser) {
    // After a provider is on the job, a late cancellation pays them a share.
    const sinceAssigned = job.assigned_at ? (Date.now() - fromDb(String(job.assigned_at)).getTime()) / 60_000 : Infinity;
    const free = sinceAssigned <= settings.freeCancelMinutes;
    const fee = free ? 0 : percentOf(held, settings.lateCancelFeePercent);
    const split = splitHeld(held, Number(job.commission_percent), held - fee);
    commission = split.commission;
    if (!free) ledger = { kind: "late_cancel", amount: split.commission };
    money.push({ kind: "refund", userId: String(job.customer_id), amount: split.refund, note: `Peebee Work cancellation — ${job.service_name}` });
    money.push({ kind: "payout", userId: providerUser, amount: split.payout, note: `Peebee Work cancellation fee — ${job.service_name}` });
  } else {
    money.push({ kind: "refund", userId: String(job.customer_id), amount: held, note: `Peebee Work refund — ${job.service_name}` });
  }

  const ok = await transition({
    jobId: String(job.id), from: cancellable.filter((s) => s === status), to: "cancelled",
    set: { cancelled_at: toDb(), cancelled_by: by, cancel_reason: reason.slice(0, 300), commission_ugx: commission },
    money, ledger, environment: env(job), actor: { id: actorId, kind: by }, action: "cancelled", detail: { reason, noShow },
  });
  if (!ok) return fail(409, "cannot_cancel", "This job just changed. Refresh and try again.");
  if (noShow && job.provider_id) {
    await recordStrike(String(job.provider_id), String(job.id), env(job), "Did not arrive by the ETA plus the no-show grace");
    if (providerUser) await notifyProviderUser(providerUser, String(job.id), "no_show", "No-show strike", "You didn't arrive in time. The customer cancelled for free.");
  }
  if (laundry) await cancelOpenLaundryLegs(String(job.id), actorId);
  notifyCustomer(job, "Your booking was cancelled", String(job.service_name));
  if (by === "customer" || by === "provider") await checkCancellation(job, by, settings);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// A provider backing out. If admin allows it (and migration 0099 is applied), the
// job goes back to the other providers instead of being refunded and closed, so
// the customer is not left to start again. The money stays held.
// ---------------------------------------------------------------------------

export async function providerCancel(job: Row, actorId: string | null, settings: WorkSettings, reason: string): Promise<(Done & { rematched: boolean }) | Failure> {
  const status = String(job.status);
  const quote = job.pricing_mode === "quote";
  // A fixed-price job stays paid for and can go back out as it is. A quote job can go back out before the customer
  // has accepted a price (the call-out fee stays held). Once a quote is accepted the customer paid for that provider's
  // price, so a cancellation there is refunded as before.
  const reopenable = quote ? ["assigned", "quoted"].includes(status) : status === "booked";
  const canRematch =
    settings.rematchOnProviderCancel && reopenable && Number(job.rematch_count ?? 0) < settings.maxRematches && job.provider_id && (await workExtrasReady());
  if (!canRematch) {
    const done = await cancelJob(job, "provider", actorId, settings, reason);
    return done.ok ? { ok: true, rematched: false } : done;
  }

  const providerId = String(job.provider_id);
  const ok = await transition({
    jobId: String(job.id), from: [status], to: "open",
    set: {
      provider_id: null, worker_id: null, assigned_at: null, booked_at: null, quoted_at: null, quote_expires_at: null,
      ...(quote ? { price_ugx: 0 } : {}),
      expires_at: inMinutes(settings.offerWindowMinutes),
      rematch_count: Number(job.rematch_count ?? 0) + 1,
      provider_lat: null, provider_lng: null, provider_located_at: null,
    },
    where: { sql: "provider_id = ?", args: [providerId] },
    environment: env(job), actor: { id: actorId, kind: "provider" }, action: "provider_cancelled", detail: { providerId, reason: reason.slice(0, 300) },
  });
  if (!ok) return fail(409, "cannot_cancel", "This job just changed. Refresh and try again.");
  if (isLaundryJob(job)) await cancelOpenLaundryLegs(String(job.id), actorId);

  // Others' offers come back to the customer; this provider's does not.
  await db.execute({ sql: "UPDATE work_offers SET status = 'withdrawn' WHERE job_id = ? AND provider_id = ?", args: [job.id, providerId] });
  await db.execute({ sql: "UPDATE work_offers SET status = 'pending' WHERE job_id = ? AND provider_id != ? AND status IN ('selected', 'declined')", args: [job.id, providerId] });
  await logEvent(String(job.id), null, "system", "rematched", { attempt: Number(job.rematch_count ?? 0) + 1 });

  const fresh = (await getJob(String(job.id))) as Row;
  await checkCancellation(job, "provider", settings);
  notifyCustomer(fresh, "Your provider had to cancel", "We're finding you another one.");
  if (fresh.matching_mode === "broadcast" || fresh.matching_mode === "customer_picks") await notifyProviders(fresh, settings);
  return { ok: true, rematched: true };
}

// ---------------------------------------------------------------------------
// Paying out (customer confirms, auto-confirm, or an admin rules on a dispute)
// ---------------------------------------------------------------------------

function workJobSettlement(job: Row, laundry: Row | null, opts: {
  providerUserId: string;
  urgentBonusCommissionPercent: number;
  refundUgx: number;
  to: "settled" | "refunded";
}) {
  const plan = laundry ? planLaundrySettlement(job, laundry, { userId: opts.providerUserId }, {
    refundUgx: opts.refundUgx, to: opts.to, disputed: String(job.status) === "disputed",
  }) : null;
  const split = plan
    ? { commission: plan.platformUgx, payout: plan.money.find((m) => m.kind === "payout")?.amount ?? 0, refund: plan.money.find((m) => m.kind === "refund")?.amount ?? 0 }
    : splitHeldWithBonus(Number(job.held_ugx), Number(job.commission_percent), Math.max(0, Number(job.urgent_bonus_ugx ?? 0)), opts.urgentBonusCommissionPercent, opts.refundUgx);
  return { plan, split };
}

/** An estimate of the provider's share under today's settings, not a posted payout.
 * Laundry needs its own order record to exclude rider fees and the customer fee.
 */
export function estimateProviderPayout(job: Row, laundry: Row | null, urgentBonusCommissionPercent: number): number | null {
  if (isLaundryJob(job) && !laundry) return null;
  const gross = Number(job.held_ugx) || Number(job.price_ugx);
  if (gross <= 0) return null;
  return workJobSettlement({ ...job, held_ugx: gross }, laundry, {
    providerUserId: String(job.provider_id ?? ""),
    urgentBonusCommissionPercent,
    refundUgx: 0,
    to: "settled",
  }).split.payout;
}

export async function settleJob(
  job: Row,
  opts: { from: string[]; to: "settled" | "refunded"; refundUgx: number; actor: Actor; action: string; note?: string; resolvedBy?: string },
): Promise<Done | Failure> {
  const provider = await getProvider(job.provider_id);
  if (!provider) return fail(409, "no_provider", "This job has no provider.");
  const laundry = isLaundryJob(job) ? await laundryOrderFor(String(job.id)) : null;
  const held = Number(job.held_ugx);
  const bonusCommissionPct = Number(job.urgent_bonus_ugx ?? 0) > 0 ? (await getWorkSettings()).urgentBonusCommissionPercent : Number(job.commission_percent);
  const { plan, split } = workJobSettlement(job, laundry, {
    providerUserId: String(provider.user_id), urgentBonusCommissionPercent: bonusCommissionPct,
    refundUgx: opts.refundUgx, to: opts.to,
  });
  const money: MoneyPlan[] = plan ? plan.money : [
    { kind: "refund", userId: String(job.customer_id), amount: split.refund, note: `Peebee Work refund — ${job.service_name}` },
    { kind: "payout", userId: String(provider.user_id), amount: split.payout, note: `Peebee Work earnings — ${job.service_name}` },
  ];
  const refundUgx = split.refund;
  const ledgerKind = refundUgx <= 0 ? "settle" as const : refundUgx < held ? "partial_refund" as const : null;
  const set: Record<string, unknown> = { settled_at: toDb(), commission_ugx: split.commission };
  if (opts.note) set.resolution_note = opts.note.slice(0, 500);
  if (opts.resolvedBy) set.resolved_by = opts.resolvedBy;
  const ok = await transition({
    jobId: String(job.id), from: opts.from, to: opts.to, set, money,
    ledger: ledgerKind ? { kind: ledgerKind, amount: split.commission } : undefined,
    environment: env(job), actor: opts.actor, action: opts.action,
    detail: { refundUgx, payoutUgx: split.payout, commissionUgx: split.commission },
  });
  if (!ok) return fail(409, "already_settled", "This job was already paid out or changed.");
  // The rider share of a laundry order is not the provider's: record it for the rider payout.
  if (plan && plan.riderFeeUgx > 0) await db.execute({ sql: "UPDATE laundry_orders SET rider_fee_ugx = ? WHERE job_id = ?", args: [plan.riderFeeUgx, job.id] });
  if (split.payout > 0) {
    await db.execute({ sql: "UPDATE work_providers SET jobs_completed = jobs_completed + 1, updated_at = datetime('now') WHERE id = ?", args: [provider.id] });
  }
  await applyPendingMoney(String(job.id));
  return { ok: true };
}

// ---------------------------------------------------------------------------
// What the apps see
// ---------------------------------------------------------------------------

function parseJsonList(raw: unknown): { itemId: string; name: string; count: number; unitUgx: number }[] {
  if (typeof raw !== "string") return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function parseCompletionReport(raw: unknown): { checklist: string[]; partsNote: string; completedAt: string } | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    if (!v || typeof v !== "object") return null;
    const checklist = Array.isArray(v.checklist) ? v.checklist.filter((s): s is string => typeof s === "string").slice(0, 12) : [];
    const partsNote = typeof v.partsNote === "string" ? v.partsNote.slice(0, 400) : "";
    const completedAt = typeof v.completedAt === "string" ? v.completedAt : "";
    return checklist.length || partsNote ? { checklist, partsNote, completedAt } : null;
  } catch {
    return null;
  }
}

function redactFixDetails(details: unknown): string {
  return String(details ?? "")
    .split("\n")
    .filter((line) => !/^Place:\s/i.test(line.trim()))
    .join("\n");
}

export type JobViewOptions = {
  /** The viewing provider's id, so private job locations are revealed only to the assigned provider. */
  providerId?: string;
  /** The viewing provider's coordinates, used to compute approximate distanceKm without exposing the customer's exact pin. */
  providerCoords?: { lat: number; lng: number } | null;
};

export async function jobView(job: Row, viewer: "customer" | "provider" | "admin", opts?: JobViewOptions) {
  const provider = await getProvider(job.provider_id);
  const cleanCandidate = viewer === "provider" && job.service_type === "clean" &&
    (!job.provider_id || job.status === "open" || String(job.provider_id) !== opts?.providerId);
  const worker = job.worker_id
    ? ((await db.execute({ sql: "SELECT name FROM users WHERE id = ?", args: [job.worker_id] })).rows[0] as Row | undefined)
    : undefined;
  // A provider learns who the customer is only once the job is theirs.
  const customer =
    viewer === "provider" && !cleanCandidate && job.provider_id && job.status !== "open" && (!opts?.providerId || String(job.provider_id) === opts.providerId)
      ? ((await db.execute({ sql: "SELECT name, phone FROM users WHERE id = ?", args: [job.customer_id] })).rows[0] as Row | undefined)
      : undefined;
  // When the provider marked themselves as arrived (only meaningful while they are on the job).
  let laundryDetail: Row | null = null;
  let laundryLines: Row[] = [];
  let laundryStageTimes: Record<string, string> = {};
  if (isLaundryJob(job)) {
    const [ord, lns, evs] = await Promise.all([
      db.execute({ sql: "SELECT * FROM laundry_orders WHERE job_id = ?", args: [job.id] }),
      db.execute({ sql: "SELECT * FROM laundry_order_lines WHERE job_id = ? ORDER BY id", args: [job.id] }),
      db.execute({ sql: "SELECT action, MAX(created_at) AS at FROM work_events WHERE job_id = ? AND action LIKE 'laundry_%' GROUP BY action", args: [job.id] }),
    ]);
    laundryDetail = (ord.rows[0] as Row | undefined) ?? null;
    laundryLines = lns.rows as Row[];
    laundryStageTimes = Object.fromEntries((evs.rows as Row[]).map((e) => [String(e.action).replace(/^laundry_/, ""), String(e.at)]));
  }
  // Rider legs (parcel orders, like food deliveries): leg 1 customer -> laundry, leg 2 laundry -> customer.
  const laundryLegs: Record<"pickup" | "delivery", { orderId: string; stage: string; riderName: string | null } | null> = { pickup: null, delivery: null };
  if (laundryDetail) {
    const ids = [laundryDetail.pickup_order_id, laundryDetail.delivery_order_id].filter(Boolean).map(String);
    if (ids.length) {
      const rows = (await db.execute({
        sql: `SELECT o.id, o.stage, u.name AS rider_name FROM orders o LEFT JOIN users u ON u.id = o.rider_id WHERE o.id IN (${ids.map(() => "?").join(",")})`,
        args: ids,
      })).rows as Row[];
      const leg = (id: unknown) => {
        const r = rows.find((x) => x.id === id);
        return r ? { orderId: String(r.id), stage: String(r.stage), riderName: r.rider_name == null ? null : String(r.rider_name).split(" ")[0] } : null;
      };
      laundryLegs.pickup = leg(laundryDetail.pickup_order_id);
      laundryLegs.delivery = leg(laundryDetail.delivery_order_id);
    }
  }
  // Like a food restaurant, a laundry never meets the customer: riders carry the bag both ways, so it sees no phone or address.
  const laundryProviderView = viewer === "provider" && isLaundryJob(job);
  // Fix pros see only the area (and approximate distance) until the customer picks them; never the street address, placeLabel, or exact pin.
  const unpickedFixProvider =
    viewer === "provider" &&
    String(job.service_type) === "fix" &&
    (!job.provider_id || (opts?.providerId != null && String(job.provider_id) !== opts.providerId));
  const arrived = ["booked", "in_progress"].includes(String(job.status))
    ? ((await db.execute({ sql: "SELECT MIN(created_at) AS at FROM work_events WHERE job_id = ? AND action = 'arrived' AND created_at >= COALESCE(?, '')", args: [job.id, job.assigned_at ?? null] })).rows[0] as Row | undefined)
    : undefined;
  const arrivedAt = (arrived?.at as string | null | undefined) ?? null;
  let providerPhone: string | null = null;
  if (viewer === "customer" && provider && job.service_type === "fix" && ["booked", "in_progress", "completed"].includes(String(job.status))) {
    const person = (await db.execute({ sql: "SELECT phone FROM users WHERE id = ?", args: [provider.user_id] })).rows[0] as Row | undefined;
    providerPhone = person?.phone ? String(person.phone) : null;
  }
  let fix = null;
  if (job.fix_brief) {
    try { fix = parseFixBrief(JSON.parse(String(job.fix_brief))); } catch { fix = null; }
  }
  if (unpickedFixProvider && fix) {
    fix = { ...fix, placeLabel: "" };
  }
  let revisions: Array<{
    id: string;
    jobId: string;
    version: number;
    reason: string;
    items: ReturnType<typeof parseQuoteBreakdown> extends infer T ? T extends { items: infer I } ? I : never : never;
    extraUgx: number;
    photoId: string | null;
    status: "pending" | "approved" | "declined";
    createdAt: string;
    decidedAt: string | null;
  }> = [];
  if (!unpickedFixProvider && job.provider_id && (await hasTable("work_scope_revisions"))) {
    const revRows = (await db.execute({
      sql: "SELECT * FROM work_scope_revisions WHERE job_id = ? ORDER BY version, created_at",
      args: [job.id],
    })).rows as Row[];
    revisions = revRows.map((r) => {
      let parsedItems: ReturnType<typeof parseQuoteBreakdown> = null;
      try {
        parsedItems = parseQuoteBreakdown({ items: JSON.parse(String(r.items_json ?? "[]")) });
      } catch {
        parsedItems = null;
      }
      return {
        id: String(r.id),
        jobId: String(r.job_id ?? job.id),
        version: Number(r.version ?? 2),
        reason: String(r.reason ?? ""),
        items: parsedItems?.items ?? [],
        extraUgx: Number(r.extra_ugx ?? 0),
        photoId: r.photo_id ? String(r.photo_id) : null,
        status: (r.status === "approved" || r.status === "declined" ? r.status : "pending"),
        createdAt: String(r.created_at),
        decidedAt: r.decided_at ? String(r.decided_at) : null,
      };
    });
  }
  const distanceKm =
    viewer === "provider" && opts?.providerCoords && job.lat != null && job.lng != null
      ? (cleanCandidate
        ? Math.ceil(haversineKm(opts.providerCoords.lat, opts.providerCoords.lng, Number(job.lat), Number(job.lng)))
        : Math.round(haversineKm(opts.providerCoords.lat, opts.providerCoords.lng, Number(job.lat), Number(job.lng)) * 10) / 10)
      : null;
  const boostTier = activeBoostTier(job);
  let providerEarnings: { amountUgx: number; status: "estimated" | "pending" | "paid" } | null = null;
  if (viewer === "provider") {
    if (["settled", "refunded", "cancelled"].includes(String(job.status))) {
      const entry = (await db.execute({
        sql: "SELECT SUM(amount_ugx) AS amount, SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) AS pending FROM work_money WHERE job_id=? AND kind='payout' HAVING COUNT(*)>0",
        args: [job.id],
      })).rows[0];
      if (entry) providerEarnings = { amountUgx: Number(entry.amount), status: Number(entry.pending) ? "pending" : "paid" };
    } else if (!["expired", "pending_payment"].includes(String(job.status))) {
      const bonusPct = Number(job.urgent_bonus_ugx ?? 0) > 0 ? (await getWorkSettings()).urgentBonusCommissionPercent : 0;
      const amountUgx = estimateProviderPayout(job, laundryDetail, bonusPct);
      if (amountUgx !== null) providerEarnings = { amountUgx, status: "estimated" };
    }
  }
  return {
    id: job.id,
    status: job.status,
    customer: customer ? (laundryProviderView ? { name: String(customer.name ?? "").split(" ")[0], phone: null } : { name: customer.name, phone: customer.phone ?? null }) : null,
    service: { id: job.service_id, type: job.service_type, name: job.service_name },
    pricingMode: job.pricing_mode,
    matchingMode: job.matching_mode,
    quantity: Number(job.quantity),
    details: cleanCandidate ? "" : unpickedFixProvider ? redactFixDetails(job.details) : job.details,
    address: laundryProviderView ? "Picked up and delivered by a Peebee rider" : unpickedFixProvider || cleanCandidate ? "" : job.address,
    area: cleanCandidate ? null : job.area ?? null,
    lat: laundryProviderView || unpickedFixProvider || cleanCandidate ? null : job.lat ?? null,
    lng: laundryProviderView || unpickedFixProvider || cleanCandidate ? null : job.lng ?? null,
    distanceKm,
    scheduledFor: job.scheduled_for ?? null,
    unitPriceUgx: Number(job.unit_price_ugx),
    calloutFeeUgx: Number(job.callout_fee_ugx),
    priceUgx: Number(job.price_ugx),
    heldUgx: Number(job.held_ugx),
    commissionPercent: Number(job.commission_percent),
    commissionUgx: Number(job.commission_ugx),
    ...(viewer === "provider" ? { providerEarnings } : {}),
    expiresAt: job.expires_at ?? null,
    quoteExpiresAt: job.quote_expires_at ?? null,
    confirmBy: job.confirm_by ?? null,
    provider: viewer === "admin" ? provider : publicProvider(provider),
    workerName: worker?.name ?? null,
    rating: job.rating ?? null,
    review: job.review ?? null,
    cancelReason: job.cancel_reason ?? null,
    cancelledBy: job.cancelled_by ?? null,
    disputeReason: job.dispute_reason ?? null,
    resolutionNote: job.resolution_note ?? null,
    createdAt: job.created_at,
    assignedAt: job.assigned_at ?? null,
    startedAt: job.started_at ?? null,
    completedAt: job.completed_at ?? null,
    settledAt: job.settled_at ?? null,
    arrivedAt,
    rematchCount: Number(job.rematch_count ?? 0),
    boostTier: boostTier === "none" ? null : boostTier,
    boosted: boostTier !== "none",
    boostedUntil: boostTier === "none" ? null : (job.boosted_until ?? null),
    boostFeeUgx: Number(job.boost_fee_ugx ?? 0),
    urgentBonusUgx: Number(job.urgent_bonus_ugx ?? 0),
    calloutGuaranteed: Number(job.callout_guaranteed ?? 0) === 1,
    completionReport: parseCompletionReport(job.completion_report),
    revisions,
    laundry: laundryDetail ? {
      returnAddress: !laundryProviderView && laundryDetail.return_address != null && String(laundryDetail.return_address).trim() ? String(laundryDetail.return_address) : null,
      returnArea: laundryProviderView ? null : laundryDetail.return_area ?? null,
      pickupRiderPaidUgx: Number(laundryDetail.pickup_rider_paid_ugx ?? 0),
      deliveryRiderPaidUgx: Number(laundryDetail.delivery_rider_paid_ugx ?? 0),
      riderFeeUgx: Number(laundryDetail.rider_fee_ugx ?? 0),
      mode: laundryDetail.mode,
      pricingMode: laundryDetail.pricing_mode,
      frequency: laundryDetail.frequency,
      detergent: laundryDetail.detergent,
      contactless: Number(laundryDetail.contactless) === 1,
      notes: laundryDetail.notes,
      goodsUgx: Number(laundryDetail.goods_ugx),
      tipKind: laundryDetail.tip_kind,
      tipUgx: Number(laundryDetail.tip_ugx),
      customerRideUgx: Number(laundryDetail.customer_ride_ugx),
      providerRideUgx: Number(laundryDetail.provider_ride_ugx),
      feeUgx: Number(laundryDetail.fee_ugx),
      // Stages and the bag policy (migration 0182). Before it lands every order reads as booked.
      stage: laundryDetail.stage ?? "booked",
      stageTimes: laundryStageTimes,
      legs: laundryLegs,
      // Wash & fold: "Using approved Peebee bags?" (null when not asked). Without them the laundry may counter the price.
      hasApprovedBag: laundryDetail.has_approved_bag == null ? null : Number(laundryDetail.has_approved_bag) === 1,
      // Bag policy breach: items the laundry flagged, charged per item once the customer approves, or returned as they are.
      policy: {
        status: laundryDetail.policy_status ?? "none",
        // "policy": per-item charges for items outside the bag policy; "counter": a new total for an order without approved bags.
        kind: laundryDetail.policy_kind === "counter" ? "counter" : "policy",
        extraUgx: Number(laundryDetail.policy_extra_ugx ?? 0),
        items: parseJsonList(laundryDetail.policy_items),
        note: laundryDetail.policy_note ?? null,
        photoId: laundryDetail.policy_photo_id ?? null,
        flaggedAt: laundryDetail.policy_flagged_at ?? null,
      },
      lines: laundryLines.map((l) => ({
        id: l.id,
        kind: l.kind,
        name: l.name,
        treatment: l.treatment ?? null,
        count: Number(l.count),
        unitPriceUgx: Number(l.unit_price_ugx),
        lineTotalUgx: Number(l.line_total_ugx),
      })),
    } : null,
    // Where the provider is while the job is on (customer and staff only; the provider already knows).
    providerLocation:
      viewer !== "provider" && !isLaundryJob(job) && job.provider_lat != null && job.provider_lng != null && ["booked", "in_progress"].includes(String(job.status))
        ? { lat: Number(job.provider_lat), lng: Number(job.provider_lng), updatedAt: job.provider_located_at ?? null }
        : null,
    // The provider must be told the code by the customer. Staff and the customer still see it.
    finishCode: viewer === "provider" ? null : (job.finish_code ? String(job.finish_code) : null),
    providerPhone,
    hasVoiceNote: Boolean(job.voice_note_key),
    fix,
  };
}

/** What the customer can do next, so the app doesn't have to know the rules. */
export function customerActions(job: Row, settings: WorkSettings): string[] {
  const s = String(job.status);
  const actions: string[] = [];
  if (["open", "assigned", "quoted", "booked"].includes(s)) actions.push("cancel");
  if (s === "quoted") actions.push("accept_quote", "decline_quote");
  if (s === "open" && job.matching_mode === "customer_picks") actions.push("choose_provider");
  if (s === "completed") {
    actions.push("confirm");
    const deadline = job.completed_at ? fromDb(String(job.completed_at)).getTime() + settings.disputeWindowHours * 3_600_000 : 0;
    if (Date.now() <= deadline) actions.push("report_problem");
  }
  if (s === "settled" && job.rating == null) actions.push("rate");
  return actions;
}

