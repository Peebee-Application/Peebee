import { Hono } from "hono";
import {
  isFixQuoteJob,
  parseQuoteBreakdown,
  sumQuoteItems,
  type WorkCareReminder,
  type WorkQuoteQuestion,
  type WorkScopeRevision,
} from "@peebee/shared";
import { z } from "zod";
import { db } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { consume } from "../lib/ratelimit.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { getJob, getProvider, jobView } from "./jobs.js";
import {
  activeBoostTier,
  applyMoney,
  autoInviteTopProviders,
  canWork,
  chargeCustomer,
  dropUnpaidHold,
  inMinutes,
  logEvent,
  notifyCustomer,
  notifyProviderUser,
  notifyProviders,
  openJobsFor,
  providerFor,
  toDb,
  type Row,
} from "./service.js";
import { getWorkSettings } from "./settings.js";

/**
 * Enriched Work endpoints (migration 0187):
 *  - Job boosting, Urgent Express Bonuses & auto-inviting top pros
 *  - Pre-booking Q&A on quotes (with strict phone-number privacy)
 *  - On-site v2 scope revisions (distinct from v1 original scope)
 *  - Provider saved-job bookmarks
 *  - Non-auto-charging periodic Care Reminders
 *
 * Every endpoint checks hasColumn / hasTable so pre-migration deployments stay safe.
 */
export const enrichmentRoutes = new Hono();

const UPGRADE_PENDING = {
  error: "work_upgrade_pending",
  message: "This feature is being set up. Try again shortly.",
} as const;

const UGANDA_PHONE_RE = /(?:\+?256|0)\s*[732]\d(?:[\s.-]*\d){7}/;

function tierFeeUgx(tier: "none" | "priority" | "wide_invite", settings: Awaited<ReturnType<typeof getWorkSettings>>): number {
  if (tier === "wide_invite") return settings.boostWideInviteFeeUgx;
  if (tier === "priority") return settings.boostPriorityFeeUgx;
  return 0;
}

function tierRank(tier: "none" | "priority" | "wide_invite"): number {
  return tier === "wide_invite" ? 2 : tier === "priority" ? 1 : 0;
}

// ---------------------------------------------------------------------------
// 1. Job Boosting & Aided Discovery (Customer)
// ---------------------------------------------------------------------------

const boostSchema = z.object({
  tier: z.enum(["none", "priority", "wide_invite"]).optional(),
  urgentBonusUgx: z.number().int().min(0).max(1_000_000).optional(),
  idempotencyKey: z.string().min(6).max(64).optional(),
});

enrichmentRoutes.post("/jobs/:id/boost", async (c) => {
  const user = c.get("user");
  const settings = await getWorkSettings();
  if (!settings.boostEnabled) {
    return c.json({ error: "boost_disabled", message: "Job boosting is switched off right now." }, 503);
  }
  if (!(await hasColumn("work_jobs", "boost_tier"))) {
    return c.json(UPGRADE_PENDING, 503);
  }
  const job = await getJob(c.req.param("id") as string);
  if (!job || job.customer_id !== user.sub || job.status === "pending_payment") {
    return c.json({ error: "not_found", message: "Job not found." }, 404);
  }
  if (job.status !== "open") {
    return c.json({ error: "not_open", message: "Only open jobs waiting for a provider can be boosted." }, 409);
  }

  const parsed = boostSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const d = parsed.data;

  const currentTier = activeBoostTier(job);
  const nextTier = d.tier && tierRank(d.tier) > tierRank(currentTier) ? d.tier : currentTier;
  const currentBonus = Math.max(0, Number(job.urgent_bonus_ugx ?? 0));
  const nextBonus = d.urgentBonusUgx != null && d.urgentBonusUgx > currentBonus ? d.urgentBonusUgx : currentBonus;

  if (nextTier === currentTier && nextBonus === currentBonus) {
    return c.json({ error: "nothing_to_upgrade", message: "Choose a higher boost tier or express bonus." }, 400);
  }

  const feeDelta = Math.max(0, tierFeeUgx(nextTier, settings) - tierFeeUgx(currentTier, settings));
  const bonusDelta = Math.max(0, nextBonus - currentBonus);
  const totalCharge = feeDelta + bonusDelta;

  const windowMinutes = isFixQuoteJob(job) ? settings.fixQuoteWindowMinutes : settings.offerWindowMinutes;
  const newExpires = inMinutes(Math.max(windowMinutes, 30));
  const boostedUntil = nextTier !== "none" ? inMinutes(Math.max(windowMinutes, 120)) : (job.boosted_until ?? null);
  const env = job.environment === "sandbox" ? "sandbox" : "live";
  const holdKey = d.idempotencyKey ? `boost:${d.idempotencyKey}` : `boost:${nextTier}:${nextBonus}`;

  const updateStmt = {
    sql: `UPDATE work_jobs
          SET boost_tier = ?, boosted_until = ?, boost_fee_ugx = COALESCE(boost_fee_ugx, 0) + ?,
              urgent_bonus_ugx = ?, held_ugx = held_ugx + ?,
              price_ugx = CASE WHEN pricing_mode = 'fixed' THEN price_ugx + ? ELSE price_ugx END,
              expires_at = ?
          WHERE id = ? AND status = 'open'`,
    args: [nextTier === "none" ? null : nextTier, boostedUntil, feeDelta, nextBonus, bonusDelta, bonusDelta, newExpires, job.id],
  };

  if (totalCharge > 0) {
    const res = await chargeCustomer({
      jobId: String(job.id),
      key: holdKey,
      customerId: user.sub,
      amount: totalCharge,
      environment: env,
      note: `Peebee Work boost — ${job.service_name}`,
      then: updateStmt,
    });
    if (!res.charged) {
      await dropUnpaidHold(String(job.id), holdKey);
      return c.json({
        error: "insufficient_wallet",
        message: `Top up UGX ${totalCharge.toLocaleString("en-UG")} in your wallet to boost this job.`,
      }, 402);
    }
    if (!res.applied && res.debited) {
      const rid = `refund:${job.id}:${holdKey}`;
      await db.execute({
        sql: "INSERT OR IGNORE INTO work_money (id, job_id, user_id, kind, amount_ugx, status, note, environment) VALUES (?, ?, ?, 'refund', ?, 'pending', ?, ?)",
        args: [rid, job.id, user.sub, totalCharge, "Peebee Work — boost cancelled because job closed", env],
      });
      await applyMoney(rid);
      return c.json({ error: "not_open", message: "That job was just taken or closed." }, 409);
    }
  } else {
    await db.execute(updateStmt);
  }

  await logEvent(String(job.id), user.sub, "customer", "boosted", { tier: nextTier, urgentBonusUgx: nextBonus, chargedUgx: totalCharge });
  const fresh = (await getJob(String(job.id))) as Row;
  await notifyProviders(fresh, settings);
  const invitedProviders = nextTier === "wide_invite" ? await autoInviteTopProviders(fresh, settings) : 0;
  return c.json({ ok: true, job: await jobView(fresh, "customer"), chargedUgx: totalCharge, invitedProviders });
});

// ---------------------------------------------------------------------------
// 2. Pre-booking Offer Q&A (Customer <-> Provider, zero phone exposure)
// ---------------------------------------------------------------------------

const questionBodySchema = z.object({ body: z.string().trim().min(2).max(400) });

enrichmentRoutes.post("/jobs/:id/offers/:offerId/questions", async (c) => {
  const user = c.get("user");
  const settings = await getWorkSettings();
  if (!settings.chatEnabled) return c.json({ error: "chat_disabled", message: "Messaging is switched off right now." }, 503);
  if (!(await hasTable("work_quote_questions"))) return c.json(UPGRADE_PENDING, 503);

  const job = await getJob(c.req.param("id") as string);
  if (!job || job.customer_id !== user.sub || job.status !== "open") {
    return c.json({ error: "not_found", message: "Open job not found." }, 404);
  }
  const offer = (await db.execute({
    sql: "SELECT id, provider_id FROM work_offers WHERE id = ? AND job_id = ? AND status = 'pending'",
    args: [c.req.param("offerId") as string, job.id],
  })).rows[0] as Row | undefined;
  if (!offer) return c.json({ error: "offer_not_found", message: "That quote is no longer open." }, 404);

  const parsed = questionBodySchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", message: "Write a short question (up to 400 characters)." }, 400);
  if (UGANDA_PHONE_RE.test(parsed.data.body)) {
    return c.json({
      error: "contact_hidden",
      message: "Keep phone numbers private until you hold a quote — ask about parts, warranty or timing here.",
    }, 422);
  }
  if (!(await consume(`work-qa:${user.sub}`, 20, 600)).allowed) {
    return c.json({ error: "rate_limited", message: "Slow down a moment before sending another question." }, 429);
  }

  const id = newId("wqq");
  const createdAt = toDb();
  await db.execute({
    sql: "INSERT INTO work_quote_questions (id, job_id, offer_id, sender_id, sender_kind, body, created_at) VALUES (?, ?, ?, ?, 'customer', ?, ?)",
    args: [id, job.id, offer.id, user.sub, parsed.data.body, createdAt],
  });
  const provider = await getProvider(String(offer.provider_id));
  if (provider) {
    await notifyProviderUser(String(provider.user_id), String(job.id), "quote_question", `Question on your ${job.service_name} quote`, parsed.data.body.slice(0, 120));
  }
  const question: WorkQuoteQuestion = { id, offerId: String(offer.id), senderKind: "customer", body: parsed.data.body, createdAt };
  return c.json({ question }, 201);
});

enrichmentRoutes.post("/provider/jobs/:id/offer/questions", async (c) => {
  const user = c.get("user");
  const settings = await getWorkSettings();
  if (!settings.chatEnabled) return c.json({ error: "chat_disabled", message: "Messaging is switched off right now." }, 503);
  if (!(await hasTable("work_quote_questions"))) return c.json(UPGRADE_PENDING, 503);

  const ctx = await providerFor(user.sub);
  if (!ctx || !canWork(ctx.provider, settings)) return c.json({ error: "not_a_provider", message: "Approved provider account required." }, 403);

  const job = await getJob(c.req.param("id") as string);
  if (!job || job.status !== "open") return c.json({ error: "not_open", message: "This job is no longer open for quote Q&A." }, 409);

  const offer = (await db.execute({
    sql: "SELECT id FROM work_offers WHERE job_id = ? AND provider_id = ? AND status = 'pending'",
    args: [job.id, ctx.provider.id],
  })).rows[0] as Row | undefined;
  if (!offer) return c.json({ error: "offer_not_found", message: "Send a quote on this job first." }, 404);

  const parsed = questionBodySchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", message: "Write a short reply (up to 400 characters)." }, 400);
  if (UGANDA_PHONE_RE.test(parsed.data.body)) {
    return c.json({
      error: "contact_hidden",
      message: "Phone numbers stay private until the customer holds your quote.",
    }, 422);
  }
  if (!(await consume(`work-qa:${user.sub}`, 20, 600)).allowed) {
    return c.json({ error: "rate_limited", message: "Slow down a moment." }, 429);
  }

  const id = newId("wqq");
  const createdAt = toDb();
  await db.execute({
    sql: "INSERT INTO work_quote_questions (id, job_id, offer_id, sender_id, sender_kind, body, created_at) VALUES (?, ?, ?, ?, 'provider', ?, ?)",
    args: [id, job.id, offer.id, user.sub, parsed.data.body, createdAt],
  });
  await notifyCustomer(job, `${ctx.provider.display_name} replied to your question`, parsed.data.body.slice(0, 120));
  const question: WorkQuoteQuestion = { id, offerId: String(offer.id), senderKind: "provider", body: parsed.data.body, createdAt };
  return c.json({ question }, 201);
});

// ---------------------------------------------------------------------------
// 3. On-site Additional Work Revisions (v2+, keeping v1 untouched)
// ---------------------------------------------------------------------------

const revisionProposeSchema = z.object({
  reason: z.string().trim().min(5).max(400),
  items: z.array(z.object({
    label: z.string().trim().min(1).max(100),
    kind: z.enum(["labour", "parts", "fee"]).default("parts"),
    qty: z.number().positive().max(1000).default(1),
    unitUgx: z.number().int().min(1).max(500_000_000),
  })).min(1).max(15),
  photoId: z.string().max(64).optional(),
});

enrichmentRoutes.post("/provider/jobs/:id/revisions", async (c) => {
  const user = c.get("user");
  const settings = await getWorkSettings();
  if (!(await hasTable("work_scope_revisions"))) return c.json(UPGRADE_PENDING, 503);

  const ctx = await providerFor(user.sub);
  if (!ctx || !canWork(ctx.provider, settings)) return c.json({ error: "not_a_provider", message: "Provider account required." }, 403);
  const job = await getJob(c.req.param("id") as string);
  if (!job || job.provider_id !== ctx.provider.id || (ctx.role === "staff" && job.worker_id !== user.sub)) {
    return c.json({ error: "not_found", message: "Job not found." }, 404);
  }
  if (job.status !== "in_progress") {
    return c.json({ error: "wrong_state", message: "Additional work (v2) can only be proposed once the job is in progress on site." }, 409);
  }

  const parsed = revisionProposeSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", message: "Explain what was found on site and list the extra items.", issues: parsed.error.issues }, 400);
  const clean = parseQuoteBreakdown({ items: parsed.data.items });
  const items = clean?.items ?? [];
  const extraUgx = sumQuoteItems(items);
  if (items.length === 0 || extraUgx <= 0 || extraUgx > settings.maxQuoteUgx) {
    return c.json({ error: "invalid_price", message: `Extra work must be between UGX 1,000 and UGX ${settings.maxQuoteUgx.toLocaleString("en-UG")}.` }, 400);
  }

  const existing = (await db.execute({
    sql: "SELECT status FROM work_scope_revisions WHERE job_id = ?",
    args: [job.id],
  })).rows as Row[];
  if (existing.some((r) => r.status === "pending")) {
    return c.json({ error: "revision_pending", message: "Wait for the customer to approve or decline the open v2 request first." }, 409);
  }

  const version = existing.length + 2;
  const id = newId("wsr");
  const createdAt = toDb();
  await db.execute({
    sql: `INSERT INTO work_scope_revisions (id, job_id, provider_id, version, reason, items_json, extra_ugx, photo_id, status, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
    args: [id, job.id, ctx.provider.id, version, parsed.data.reason, JSON.stringify(items), extraUgx, parsed.data.photoId ?? null, createdAt],
  });
  await logEvent(String(job.id), user.sub, "provider", "revision_proposed", { revisionId: id, version, extraUgx });
  await notifyCustomer(job, `Additional work (v${version}) proposed`, `UGX ${extraUgx.toLocaleString("en-UG")} — review & approve or decline in the app.`);

  const revision: WorkScopeRevision = {
    id,
    jobId: String(job.id),
    version,
    reason: parsed.data.reason,
    items,
    extraUgx,
    photoId: parsed.data.photoId ?? null,
    status: "pending",
    createdAt,
    decidedAt: null,
  };
  return c.json({ revision }, 201);
});

enrichmentRoutes.post("/jobs/:id/revisions/:revId/decide", async (c) => {
  const user = c.get("user");
  if (!(await hasTable("work_scope_revisions"))) return c.json(UPGRADE_PENDING, 503);

  const job = await getJob(c.req.param("id") as string);
  if (!job || job.customer_id !== user.sub) return c.json({ error: "not_found", message: "Job not found." }, 404);
  if (job.status !== "in_progress") return c.json({ error: "wrong_state", message: "This job is no longer in progress." }, 409);

  const rev = (await db.execute({
    sql: "SELECT * FROM work_scope_revisions WHERE id = ? AND job_id = ?",
    args: [c.req.param("revId") as string, job.id],
  })).rows[0] as Row | undefined;
  if (!rev || rev.status !== "pending") {
    return c.json({ error: "revision_not_pending", message: "This additional work request has already been decided." }, 409);
  }

  const parsed = z.object({ decision: z.enum(["approve", "decline"]) }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", message: "Choose approve or decline." }, 400);

  const provider = await getProvider(String(job.provider_id));
  const extraUgx = Number(rev.extra_ugx);
  const version = Number(rev.version ?? 2);
  const env = job.environment === "sandbox" ? "sandbox" : "live";

  if (parsed.data.decision === "decline") {
    const res = await db.execute({
      sql: "UPDATE work_scope_revisions SET status = 'declined', decided_at = datetime('now') WHERE id = ? AND status = 'pending'",
      args: [rev.id],
    });
    if ((res.rowsAffected ?? 0) !== 1) return c.json({ error: "revision_not_pending", message: "Already decided." }, 409);
    await logEvent(String(job.id), user.sub, "customer", "revision_declined", { revisionId: rev.id, version, extraUgx });
    if (provider) {
      await notifyProviderUser(String(provider.user_id), String(job.id), "revision_declined", `Additional work (v${version}) declined`, "Continue and complete the original v1 scope.");
    }
    const fresh = (await getJob(String(job.id))) as Row;
    return c.json({ ok: true, job: await jobView(fresh, "customer") });
  }

  const holdKey = `rev:${rev.id}`;
  const charged = await chargeCustomer({
    jobId: String(job.id),
    key: holdKey,
    customerId: user.sub,
    amount: extraUgx,
    environment: env,
    note: `Peebee Work v${version} extra — ${job.service_name}`,
    then: {
      sql: `UPDATE work_jobs SET held_ugx = held_ugx + ?, price_ugx = price_ugx + ?, updated_at = datetime('now')
            WHERE id = ? AND status = 'in_progress'
              AND EXISTS (SELECT 1 FROM work_scope_revisions WHERE id = ? AND status = 'pending')`,
      args: [extraUgx, extraUgx, job.id, rev.id],
    },
    after: {
      sql: "UPDATE work_scope_revisions SET status = 'approved', decided_at = datetime('now') WHERE id = ? AND status = 'pending'",
      args: [rev.id],
    },
  });

  if (!charged.charged) {
    await dropUnpaidHold(String(job.id), holdKey);
    return c.json({
      error: "insufficient_wallet",
      message: `Top up UGX ${extraUgx.toLocaleString("en-UG")} in your wallet to approve v${version} additional work.`,
    }, 402);
  }
  if (!charged.applied && charged.debited) {
    const rid = `refund:${job.id}:${holdKey}`;
    await db.execute({
      sql: "INSERT OR IGNORE INTO work_money (id, job_id, user_id, kind, amount_ugx, status, note, environment) VALUES (?, ?, ?, 'refund', ?, 'pending', ?, ?)",
      args: [rid, job.id, user.sub, extraUgx, "Peebee Work — revision changed before approval", env],
    });
    await applyMoney(rid);
    return c.json({ error: "wrong_state", message: "This job changed before approval completed. Your wallet was refunded." }, 409);
  }

  await logEvent(String(job.id), user.sub, "customer", "revision_approved", { revisionId: rev.id, version, extraUgx });
  if (provider) {
    await notifyProviderUser(String(provider.user_id), String(job.id), "revision_approved", `Additional work (v${version}) approved`, `UGX ${extraUgx.toLocaleString("en-UG")} held in escrow — go ahead.`);
  }
  const fresh = (await getJob(String(job.id))) as Row;
  return c.json({ ok: true, job: await jobView(fresh, "customer") });
});

// ---------------------------------------------------------------------------
// 4. Provider Saved Jobs (Bookmarks)
// ---------------------------------------------------------------------------

enrichmentRoutes.get("/provider/jobs/saved", async (c) => {
  const ctx = await providerFor(c.get("user").sub);
  if (!ctx) return c.json({ error: "not_a_provider", message: "Register as a provider first." }, 404);
  if (ctx.role !== "owner") return c.json({ jobs: [] });
  const settings = await getWorkSettings();
  if (!canWork(ctx.provider, settings)) return c.json({ jobs: [] });

  const [saved, offers] = await Promise.all([
    hasTable("work_saved_jobs").then(async (exists) => exists ? (await db.execute({
      sql: "SELECT job_id FROM work_saved_jobs WHERE provider_id = ? ORDER BY created_at DESC LIMIT 50", args: [ctx.provider.id],
    })).rows as Row[] : []),
    db.execute({
      sql: "SELECT job_id, price_ugx, eta_minutes, status FROM work_offers WHERE provider_id = ? AND status = 'pending'",
      args: [ctx.provider.id],
    }).then((result) => result.rows as Row[]),
  ]);
  const savedIds = new Set(saved.map((row) => String(row.job_id)));
  const pending = new Map(offers.map((row) => [String(row.job_id), {
    price_ugx: Number(row.price_ugx),
    eta_minutes: row.eta_minutes == null ? null : Number(row.eta_minutes),
    status: String(row.status),
  }]));
  if (savedIds.size === 0 && pending.size === 0) return c.json({ jobs: [] });
  const open = (await openJobsFor(ctx.provider, settings)).filter((j) => savedIds.has(String(j.id)) || pending.has(String(j.id)));
  const providerCoords = ctx.provider.lat != null && ctx.provider.lng != null
    ? { lat: Number(ctx.provider.lat), lng: Number(ctx.provider.lng) }
    : null;
  const jobs = await Promise.all(open.map(async (j) => ({
    ...(await jobView(j, "provider", { providerId: String(ctx.provider.id), providerCoords })),
    savedByMe: savedIds.has(String(j.id)),
    myOffer: pending.get(String(j.id)) ?? null,
  })));
  return c.json({ jobs });
});

enrichmentRoutes.post("/provider/jobs/:id/save", async (c) => {
  const ctx = await providerFor(c.get("user").sub);
  if (!ctx) return c.json({ error: "not_a_provider", message: "Register as a provider first." }, 404);
  if (!(await hasTable("work_saved_jobs"))) return c.json(UPGRADE_PENDING, 503);
  const jobId = c.req.param("id") as string;
  const job = await getJob(jobId);
  if (!job) return c.json({ error: "not_found", message: "Job not found." }, 404);

  const removed = await db.execute({
    sql: "DELETE FROM work_saved_jobs WHERE provider_id = ? AND job_id = ?",
    args: [ctx.provider.id, jobId],
  });
  if ((removed.rowsAffected ?? 0) > 0) return c.json({ saved: false });

  await db.execute({
    sql: "INSERT OR IGNORE INTO work_saved_jobs (provider_id, job_id) VALUES (?, ?)",
    args: [ctx.provider.id, jobId],
  });
  return c.json({ saved: true });
});

// ---------------------------------------------------------------------------
// 5. Periodic Care Reminders (Non-auto-charging: Confirm / Change / Skip)
// ---------------------------------------------------------------------------

function reminderView(r: Row): WorkCareReminder {
  let prefill: Record<string, unknown> = {};
  try {
    const p = JSON.parse(String(r.prefill_json ?? "{}"));
    if (p && typeof p === "object" && !Array.isArray(p)) prefill = p as Record<string, unknown>;
  } catch {
    prefill = {};
  }
  return {
    id: String(r.id),
    serviceType: r.service_type === "clean" ? "clean" : "fix",
    tradeId: r.trade_id ? String(r.trade_id) : null,
    subserviceId: r.subservice_id ? String(r.subservice_id) : null,
    title: String(r.title),
    area: r.area ? String(r.area) : null,
    cadenceDays: Number(r.cadence_days),
    nextDueAt: String(r.next_due_at),
    status: r.status === "paused" || r.status === "cancelled" ? r.status : "active",
    prefill,
  };
}

enrichmentRoutes.get("/care-reminders", async (c) => {
  const user = c.get("user");
  const settings = await getWorkSettings();
  if (!settings.careRemindersEnabled || !(await hasTable("work_care_reminders"))) {
    return c.json({ reminders: [] });
  }
  const env = await getPlatformEnvironment();
  const rows = (await db.execute({
    sql: "SELECT * FROM work_care_reminders WHERE user_id = ? AND environment = ? AND status != 'cancelled' ORDER BY next_due_at ASC LIMIT 30",
    args: [user.sub, env],
  })).rows as Row[];
  return c.json({ reminders: rows.map(reminderView) });
});

const createReminderSchema = z.object({
  serviceType: z.enum(["clean", "fix"]),
  tradeId: z.string().max(40).optional(),
  subserviceId: z.string().max(64).optional(),
  title: z.string().trim().min(3).max(120),
  area: z.string().trim().max(80).optional(),
  cadenceDays: z.number().int().min(7).max(730),
  prefill: z.record(z.string(), z.unknown()).optional(),
});

enrichmentRoutes.post("/care-reminders", async (c) => {
  const user = c.get("user");
  const settings = await getWorkSettings();
  if (!settings.careRemindersEnabled) {
    return c.json({ error: "reminders_disabled", message: "Care reminders are switched off right now." }, 503);
  }
  if (!(await hasTable("work_care_reminders"))) return c.json(UPGRADE_PENDING, 503);
  const parsed = createReminderSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const d = parsed.data;
  const env = await getPlatformEnvironment();

  const id = newId("wcr");
  const nextDue = toDb(new Date(Date.now() + d.cadenceDays * 86_400_000));
  await db.execute({
    sql: `INSERT INTO work_care_reminders (id, user_id, service_type, trade_id, subservice_id, title, area, cadence_days, next_due_at, prefill_json, status, environment)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
    args: [id, user.sub, d.serviceType, d.tradeId ?? null, d.subserviceId ?? null, d.title, d.area ?? null, d.cadenceDays, nextDue, JSON.stringify(d.prefill ?? {}), env],
  });
  const row = (await db.execute({ sql: "SELECT * FROM work_care_reminders WHERE id = ?", args: [id] })).rows[0] as Row;
  return c.json({ reminder: reminderView(row) }, 201);
});

enrichmentRoutes.post("/care-reminders/:id/:action", async (c) => {
  const user = c.get("user");
  if (!(await hasTable("work_care_reminders"))) return c.json(UPGRADE_PENDING, 503);
  const action = c.req.param("action");
  if (!["skip", "pause", "resume", "cancel"].includes(action)) {
    return c.json({ error: "invalid_action", message: "Choose skip, pause, resume or cancel." }, 400);
  }
  const row = (await db.execute({
    sql: "SELECT * FROM work_care_reminders WHERE id = ? AND user_id = ?",
    args: [c.req.param("id") as string, user.sub],
  })).rows[0] as Row | undefined;
  if (!row) return c.json({ error: "not_found", message: "Reminder not found." }, 404);

  if (action === "skip") {
    const baseMs = Math.max(Date.now(), new Date(`${String(row.next_due_at).replace(" ", "T")}Z`).getTime());
    const nextDue = toDb(new Date(baseMs + Number(row.cadence_days) * 86_400_000));
    await db.execute({
      sql: "UPDATE work_care_reminders SET next_due_at = ?, updated_at = datetime('now') WHERE id = ?",
      args: [nextDue, row.id],
    });
  } else {
    const nextStatus = action === "pause" ? "paused" : action === "resume" ? "active" : "cancelled";
    await db.execute({
      sql: "UPDATE work_care_reminders SET status = ?, updated_at = datetime('now') WHERE id = ?",
      args: [nextStatus, row.id],
    });
  }
  const updated = (await db.execute({ sql: "SELECT * FROM work_care_reminders WHERE id = ?", args: [row.id] })).rows[0] as Row;
  return c.json({ ok: true, reminder: reminderView(updated) });
});
