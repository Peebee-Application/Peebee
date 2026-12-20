import { Hono } from "hono";
import {
  DEFAULT_TRADE_BLUEPRINTS,
  formatVehicleSpec,
  parseFixBrief,
  parseFixTrades,
  workFixUpfrontMatches,
  workFixUpfrontTotal,
  type FixBrief,
  type FixTrade,
  type WorkBoostConfig,
} from "@peebee/shared";
import { z } from "zod";
import { db } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { baseMimeType, extensionForMime } from "../lib/mime.js";
import { consume } from "../lib/ratelimit.js";
import { hasColumn } from "../lib/schema.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { getR2Bucket, r2IsReady, uploadResponseHeaders } from "../storage/r2.js";
import { customerActions, getJob, jobView } from "./jobs.js";
import {
  autoInviteTopProviders,
  canWork,
  chargeCustomer,
  commissionFor,
  dropUnpaidHold,
  inMinutes,
  logEvent,
  notifyProviders,
  openJobsFor,
  providerFor,
  toDb,
  workExtrasReady,
  type Row,
} from "./service.js";
import { getWorkSettings, type WorkSettings } from "./settings.js";

/**
 * Fix quotes. The customer describes a job and posts it with nothing held (unless they
 * opt into a Call-out Guarantee, Urgent Express Bonus, or Priority Boost).
 * Nearby providers send a price inside the admin window. The wallet holds the repair
 * price when the customer picks one (the existing offer-select path).
 * Clean and Laundry keep booking the way they do today.
 */

export const fixRoutes = new Hono();

const VOICE_TYPES = new Set(["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav", "audio/x-m4a"]);

export function boostConfigView(settings: WorkSettings, colsReady: boolean): WorkBoostConfig {
  return {
    enabled: colsReady && settings.boostEnabled,
    priorityFeeUgx: settings.boostPriorityFeeUgx,
    wideInviteFeeUgx: settings.boostWideInviteFeeUgx,
    wideRadiusMultiplier: settings.boostWideRadiusMultiplier,
    autoInviteCount: settings.boostAutoInviteCount,
    urgentBonusOptionsUgx: settings.urgentBonusOptionsUgx,
    urgentBonusCommissionPercent: settings.urgentBonusCommissionPercent,
    calloutGuaranteeEnabled: colsReady && settings.calloutGuaranteeEnabled,
    careRemindersEnabled: settings.careRemindersEnabled,
  };
}

fixRoutes.get("/fix/config", async (c) => {
  const settings = await getWorkSettings();
  const [brief, voice, extras, boostCols] = await Promise.all([
    hasColumn("work_jobs", "fix_brief"),
    hasColumn("work_jobs", "voice_note_key"),
    workExtrasReady(),
    hasColumn("work_jobs", "boost_tier"),
  ]);
  return c.json({
    quoteWindowMinutes: settings.fixQuoteWindowMinutes,
    maxQuotes: settings.fixMaxQuotes,
    selectionDeadlineMinutes: settings.fixSelectionDeadlineMinutes,
    minQuoteUgx: settings.fixMinQuoteUgx,
    minLeadMinutes: settings.minLeadMinutes,
    maxAdvanceDays: settings.maxAdvanceDays,
    voiceMaxSeconds: settings.fixVoiceMaxSeconds,
    voiceMaxKb: settings.fixVoiceMaxKb,
    maxPhotos: settings.maxPhotosPerJob,
    maxPhotoKb: settings.maxPhotoKb,
    trades: settings.fixTrades.filter((t) => t.enabled),
    photosEnabled: extras && settings.photosEnabled,
    voiceEnabled: voice && r2IsReady(),
    briefEnabled: brief,
    boost: boostConfigView(settings, boostCols),
  });
});

const vehicleSchema = z.object({
  kind: z.enum(["saloon", "suv", "van", "boda", "truck"]).default("saloon"),
  make: z.string().trim().min(1).max(50),
  model: z.string().trim().min(1).max(60),
  year: z.string().trim().max(24).default("Not sure"),
  fuel: z.enum(["petrol", "diesel", "hybrid", "electric", "not_sure"]).default("not_sure"),
  transmission: z.enum(["automatic", "manual", "not_sure"]).default("not_sure"),
  drivable: z.enum(["yes", "limp", "no", "not_sure"]).optional(),
});

const postSchema = z.object({
  tradeId: z.string().min(2).max(32),
  subserviceId: z.string().min(1).max(64).optional(),
  answers: z.record(z.string(), z.string().min(1).max(80)).default({}),
  subserviceAnswers: z.record(z.string(), z.union([z.string().max(120), z.array(z.string().max(80)).max(8)])).optional(),
  vehicle: vehicleSchema.nullable().optional(),
  partsPolicy: z.enum(["pro_supplies", "customer_has_parts", "inspect_first"]).nullable().optional(),
  utilities: z.object({
    water: z.enum(["customer", "provider", "not_needed"]).default("customer"),
    power: z.enum(["customer", "provider", "not_needed"]).default("customer"),
  }).nullable().optional(),
  accessNotes: z.string().max(240).optional(),
  calloutGuarantee: z.boolean().optional(),
  expectedUpfront: z.object({
    inspectionUgx: z.number().int().nonnegative(),
    expressUgx: z.number().int().nonnegative(),
    spotlightUgx: z.number().int().nonnegative(),
  }).optional(),
  boostTier: z.enum(["none", "priority", "wide_invite"]).optional(),
  urgentBonusUgx: z.number().int().min(0).max(1_000_000).optional(),
  note: z.string().max(500).optional(),
  address: z.string().min(3).max(200),
  area: z.string().max(80).optional(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  placeLabel: z.string().max(40).optional(),
  timeBand: z.enum(["asap", "morning", "afternoon", "evening"]),
  scheduledFor: z.string().max(40).optional(),
  scheduledLabel: z.string().max(80).optional(),
  idempotencyKey: z.string().min(8).max(64).optional(),
});

fixRoutes.post("/fix/jobs", async (c) => {
  const user = c.get("user");
  if (user.role === "admin") return c.json({ error: "forbidden", message: "Staff accounts can't book jobs." }, 403);
  const parsed = postSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", message: "Check the job details and try again.", issues: parsed.error.issues }, 400);
  const d = parsed.data;
  const settings = await getWorkSettings();
  if (!settings.serviceTypes.includes("fix")) return c.json({ error: "service_closed", message: "Fix isn't open right now." }, 403);
  if (!settings.pricingModes.includes("quote")) return c.json({ error: "pricing_unavailable", message: "Quotes are switched off for Fix right now." }, 409);

  if (d.idempotencyKey) {
    const existing = (await db.execute({ sql: "SELECT * FROM work_jobs WHERE customer_id = ? AND idempotency_key = ?", args: [user.sub, d.idempotencyKey] })).rows[0] as Row | undefined;
    if (existing) return c.json({ job: await jobView(existing, "customer"), actions: customerActions(existing, settings), repeated: true });
  }

  const trade = settings.fixTrades.find((t) => t.id === d.tradeId && t.enabled);
  if (!trade) return c.json({ error: "unknown_trade", message: "Choose a trade from the list." }, 400);
  const brief = briefFor(trade, d);
  if (!brief) return c.json({ error: "invalid_answers", message: "Answer each question to post this job." }, 400);

  let scheduledFor: string | null = null;
  if (d.timeBand !== "asap") {
    if (!d.scheduledFor) return c.json({ error: "invalid_schedule", message: "Choose a day and a time of day." }, 400);
    const when = new Date(d.scheduledFor);
    if (Number.isNaN(when.getTime())) return c.json({ error: "invalid_schedule", message: "That date and time isn't valid." }, 400);
    const minutesAhead = (when.getTime() - Date.now()) / 60_000;
    if (minutesAhead < settings.minLeadMinutes) {
      return c.json({
        error: "too_soon",
        message: settings.minLeadMinutes > 0
          ? `Book at least ${settings.minLeadMinutes} minutes ahead.`
          : "That time has already passed. Pick a later one.",
      }, 400);
    }
    if (minutesAhead > settings.maxAdvanceDays * 1440) return c.json({ error: "too_far", message: `You can book up to ${settings.maxAdvanceDays} days ahead.` }, 400);
    scheduledFor = toDb(when);
  }

  const [briefColumn, boostColumn] = await Promise.all([
    hasColumn("work_jobs", "fix_brief"),
    hasColumn("work_jobs", "boost_tier"),
  ]);

  const calloutHold = d.calloutGuarantee && settings.calloutGuaranteeEnabled && boostColumn
    ? Math.max(0, brief.priceGuide?.calloutUgx ?? trade.calloutDefaultUgx ?? 0)
    : 0;
  const bonusHold = settings.boostEnabled && boostColumn && d.urgentBonusUgx && d.urgentBonusUgx > 0
    ? d.urgentBonusUgx
    : 0;
  const boostTier = settings.boostEnabled && boostColumn && d.boostTier && d.boostTier !== "none" ? d.boostTier : "none";
  const boostFee = boostTier === "wide_invite" ? settings.boostWideInviteFeeUgx : boostTier === "priority" ? settings.boostPriorityFeeUgx : 0;
  const escrowHold = calloutHold + bonusHold;
  const upfront = { inspectionUgx: calloutHold, expressUgx: bonusHold, spotlightUgx: boostFee };
  const totalUpfront = workFixUpfrontTotal(upfront);
  if (!workFixUpfrontMatches(d.expectedUpfront, upfront)) {
    return c.json({ error: "fix_upfront_changed", message: "The upfront costs changed. Review the updated amounts before posting.", upfront }, 409);
  }
  const limit = await consume(`work-book:${user.sub}`, settings.jobsPerHour, 3600);
  if (!limit.allowed) return c.json({ error: "too_many_requests", message: "You've posted several jobs already. Try again later.", retryAfterSeconds: limit.retryAfterSeconds }, 429);

  const service = await ensureTradeService(trade);
  const environment = await getPlatformEnvironment();
  const id = newId("wjob");
  const details = detailText(brief);
  const expires = toDb(new Date(Date.now() + settings.fixQuoteWindowMinutes * 60_000));
  const boostedUntil = boostTier !== "none" ? inMinutes(Math.max(settings.fixQuoteWindowMinutes, 120)) : null;

  try {
    const initialStatus = totalUpfront > 0 ? "pending_payment" : "open";
    if (briefColumn) {
      await db.execute({
        sql: `INSERT INTO work_jobs (id, customer_id, service_id, service_type, service_name, pricing_mode, matching_mode, status, quantity, details,
                address, area, lat, lng, scheduled_for, unit_price_ugx, callout_fee_ugx, price_ugx, held_ugx, commission_percent, idempotency_key, environment, expires_at, fix_brief)
              VALUES (?, ?, ?, 'fix', ?, 'quote', 'customer_picks', ?, 1, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, ?, ?, ?, ?, ?)`,
        args: [id, user.sub, service.id, trade.name, initialStatus, details, d.address, d.area ?? null, d.lat, d.lng, scheduledFor, commissionFor(service, settings), d.idempotencyKey ?? null, environment, expires, JSON.stringify(brief)],
      });
    } else {
      await db.execute({
        sql: `INSERT INTO work_jobs (id, customer_id, service_id, service_type, service_name, pricing_mode, matching_mode, status, quantity, details,
                address, area, lat, lng, scheduled_for, unit_price_ugx, callout_fee_ugx, price_ugx, held_ugx, commission_percent, idempotency_key, environment, expires_at)
              VALUES (?, ?, ?, 'fix', ?, 'quote', 'customer_picks', ?, 1, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, ?, ?, ?, ?)`,
        args: [id, user.sub, service.id, trade.name, initialStatus, details, d.address, d.area ?? null, d.lat, d.lng, scheduledFor, commissionFor(service, settings), d.idempotencyKey ?? null, environment, expires],
      });
    }
  } catch (err) {
    const again = d.idempotencyKey && (await db.execute({ sql: "SELECT * FROM work_jobs WHERE customer_id = ? AND idempotency_key = ?", args: [user.sub, d.idempotencyKey] })).rows[0];
    if (again) return c.json({ job: await jobView(again as Row, "customer"), actions: customerActions(again as Row, settings), repeated: true });
    throw err;
  }

  if (totalUpfront > 0) {
    const activate = {
      sql: `UPDATE work_jobs SET status = 'open', callout_fee_ugx = ?, held_ugx = ?, callout_guaranteed = ?, urgent_bonus_ugx = ?,
              boost_tier = ?, boosted_until = ?, boost_fee_ugx = ?, updated_at = datetime('now')
            WHERE id = ? AND status = 'pending_payment'`,
      args: [calloutHold, escrowHold, calloutHold > 0 ? 1 : 0, bonusHold, boostTier === "none" ? null : boostTier, boostedUntil, boostFee, id],
    };
    const charged = await chargeCustomer({
      jobId: id,
      key: "fix-open",
      customerId: user.sub,
      amount: totalUpfront,
      environment,
      note: `Peebee Fix — ${trade.name}${boostTier !== "none" ? " (boosted)" : ""}`,
      then: activate,
    });
    if (!charged.charged) {
      await dropUnpaidHold(id, "fix-open");
      await db.execute({ sql: "DELETE FROM work_jobs WHERE id = ? AND status = 'pending_payment'", args: [id] });
      return c.json({
        error: "insufficient_wallet",
        message: `Add UGX ${totalUpfront.toLocaleString("en-UG")} to your wallet for the selected boost or call-out guarantee, or post free without them.`,
      }, 402);
    }
  }

  await logEvent(id, user.sub, "customer", "created", {
    tradeId: trade.id,
    subserviceId: brief.subserviceId ?? null,
    pricingMode: "quote",
    matchingMode: "customer_picks",
    fixQuotes: true,
    boostTier: boostTier === "none" ? undefined : boostTier,
    urgentBonusUgx: bonusHold || undefined,
    calloutGuaranteed: calloutHold > 0 || undefined,
  });
  const job = (await getJob(id)) as Row;
  await notifyProviders(job, settings);
  if (boostTier === "wide_invite") await autoInviteTopProviders(job, settings);
  return c.json({ job: await jobView(job, "customer"), actions: customerActions(job, settings) }, 201);
});

fixRoutes.post("/fix/jobs/:id/voice-note", async (c) => {
  if (!(await hasColumn("work_jobs", "voice_note_key"))) {
    return c.json({ error: "work_upgrade_pending", message: "Voice notes are being set up. Your job is posted without one." }, 503);
  }
  if (!r2IsReady()) return c.json({ error: "voice_unavailable", message: "Voice notes can't be saved right now. Your job is posted without one." }, 503);
  const user = c.get("user");
  const job = await getJob(c.req.param("id") as string);
  if (!job || job.customer_id !== user.sub || String(job.service_type) !== "fix") {
    return c.json({ error: "not_found", message: "Job not found." }, 404);
  }
  if (!["open", "booked", "assigned"].includes(String(job.status))) return c.json({ error: "job_closed", message: "This job isn't taking a voice note now." }, 409);
  const form = await c.req.formData().catch(() => null);
  const file = form?.get("audio");
  if (!(file instanceof File)) return c.json({ error: "missing_audio", message: "Record a voice note first." }, 400);
  if (!VOICE_TYPES.has(baseMimeType(file.type))) return c.json({ error: "unsupported_file_type", message: "That recording format isn't supported." }, 400);
  const settings = await getWorkSettings();
  if (file.size <= 0 || file.size > settings.fixVoiceMaxKb * 1024) return c.json({ error: "file_too_large", message: `Voice notes can be up to ${Math.round(settings.fixVoiceMaxKb / 1024 * 10) / 10} MB.` }, 400);
  const key = `work/${job.id}/voice-note.${extensionForMime(file.type, "webm")}`;
  await getR2Bucket().put(key, await file.arrayBuffer(), { httpMetadata: { contentType: baseMimeType(file.type) || "audio/webm" } });
  await db.execute({ sql: "UPDATE work_jobs SET voice_note_key = ?, updated_at = datetime('now') WHERE id = ? AND customer_id = ?", args: [key, job.id, user.sub] });
  await logEvent(String(job.id), user.sub, "customer", "voice_note", {});
  return c.json({ ok: true });
});

fixRoutes.get("/fix/jobs/:id/voice-note", async (c) => {
  if (!(await hasColumn("work_jobs", "voice_note_key"))) return c.json({ error: "not_found", message: "No voice note." }, 404);
  const user = c.get("user");
  const job = await getJob(c.req.param("id") as string);
  if (!job || !job.voice_note_key) return c.json({ error: "not_found", message: "No voice note." }, 404);
  const provider = await providerFor(user.sub);
  let allowed = job.customer_id === user.sub || user.role === "admin" || provider?.provider.id === job.provider_id;
  if (!allowed && provider && provider.role === "owner" && job.status === "open" && canWork(provider.provider, await getWorkSettings())) {
    allowed = (await openJobsFor(provider.provider, await getWorkSettings())).some((j) => j.id === job.id);
  }
  if (!allowed) return c.json({ error: "forbidden", message: "You can't play this voice note." }, 403);
  if (!r2IsReady()) return c.json({ error: "voice_unavailable", message: "Voice notes can't be played right now." }, 503);
  const object = await getR2Bucket().get(String(job.voice_note_key));
  if (!object) return c.json({ error: "not_found", message: "No voice note." }, 404);
  return new Response(object.body, { headers: uploadResponseHeaders(object.httpMetadata?.contentType, "audio/webm") });
});

/** Four digits from the platform CSPRNG, written once when the customer holds the quote. */
export function newFinishCode(): string {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return String(1000 + (buf[0] % 9000));
}

/** Four digits, written once, when the customer holds the quote. Safe before the column exists. */
export async function stampFinishCode(jobId: string): Promise<void> {
  if (!(await hasColumn("work_jobs", "finish_code"))) return;
  await db.execute({
    sql: "UPDATE work_jobs SET finish_code = ? WHERE id = ? AND (finish_code IS NULL OR finish_code = '')",
    args: [newFinishCode(), jobId],
  });
}

const finishKey = (jobId: string) => `work-finish:${jobId}`;

function sqliteMs(value: string): number {
  return new Date(`${value.replace(" ", "T")}Z`).getTime();
}

/** Wrong finish codes lock the job after the admin's attempt limit. A right code during the lock is still refused. */
export async function checkFinishCode(
  jobId: string,
  given: string,
  expected: string,
  maxAttempts: number,
  lockMinutes: number,
): Promise<{ ok: true } | { ok: false; status: 403 | 429; error: string; message: string; retryAfterSeconds?: number }> {
  const key = finishKey(jobId);
  const row = (await db.execute({ sql: "SELECT count, window_start, locked_until FROM rate_limits WHERE key = ?", args: [key] })).rows[0] as Row | undefined;
  if (row?.locked_until) {
    const left = Math.ceil((sqliteMs(String(row.locked_until)) - Date.now()) / 1000);
    if (left > 0) {
      return { ok: false, status: 429, error: "code_locked", message: `Too many wrong codes. Try again in ${Math.ceil(left / 60)} minute${left > 60 ? "s" : ""}.`, retryAfterSeconds: left };
    }
  }
  if (given === expected) {
    await db.execute({ sql: "DELETE FROM rate_limits WHERE key = ?", args: [key] });
    return { ok: true };
  }
  const window = `-${lockMinutes} minutes`;
  await db.execute({
    sql: `INSERT INTO rate_limits (key, count, window_start)
          VALUES (?, 1, datetime('now'))
          ON CONFLICT(key) DO UPDATE SET
            count = CASE WHEN rate_limits.window_start <= datetime('now', ?) THEN 1 ELSE rate_limits.count + 1 END,
            window_start = CASE WHEN rate_limits.window_start <= datetime('now', ?) THEN datetime('now') ELSE rate_limits.window_start END`,
    args: [key, window, window],
  });
  const after = (await db.execute({ sql: "SELECT count FROM rate_limits WHERE key = ?", args: [key] })).rows[0] as Row | undefined;
  const count = Number(after?.count ?? 1);
  if (count >= maxAttempts) {
    await db.execute({ sql: "UPDATE rate_limits SET locked_until = datetime('now', ?) WHERE key = ?", args: [`+${lockMinutes} minutes`, key] });
    return { ok: false, status: 429, error: "code_locked", message: `Too many wrong codes. Try again in ${lockMinutes} minutes.`, retryAfterSeconds: lockMinutes * 60 };
  }
  const left = maxAttempts - count;
  return { ok: false, status: 403, error: "wrong_code", message: `That finish code isn't right. ${left} ${left === 1 ? "try" : "tries"} left before this job locks.` };
}

type TradeRow = { type?: unknown };

/**
 * An admin-added trade must point at a Fix service. A missing catalogue row is created here,
 * so the first customer to post it is not the moment the service appears (and then expires unseen).
 * Returns an error message, or null when the trades are safe to save.
 */
export async function syncFixTradeServices(trades: unknown): Promise<string | null> {
  const list = parseFixTrades(trades);
  for (const trade of list) {
    const existing = (await db.execute({ sql: "SELECT type FROM work_services WHERE id = ?", args: [trade.serviceId] })).rows[0] as TradeRow | undefined;
    if (existing && String(existing.type) !== "fix") {
      return `${trade.name} must use a Fix service. ${trade.serviceId} is a ${String(existing.type)} service.`;
    }
    if (!existing) {
      await db.execute({
        sql: `INSERT OR IGNORE INTO work_services (id, type, category, name, description, pricing_mode, unit_label, unit_price_ugx, callout_fee_ugx, min_quantity, max_quantity, sort_order, active)
              VALUES (?, 'fix', ?, ?, ?, 'quote', 'job', 0, 0, 1, 1, 200, 1)`,
        args: [trade.serviceId, trade.id, trade.name, `${trade.name}. Compare quotes from pros near you.`],
      });
    }
  }
  return null;
}

function briefFor(trade: FixTrade, d: z.infer<typeof postSchema>): FixBrief | null {
  const bp = DEFAULT_TRADE_BLUEPRINTS[trade.id];
  const sub = d.subserviceId ? bp?.subservices.find((s) => s.id === d.subserviceId) : undefined;
  const answers: FixBrief["answers"] = [];

  if (sub && sub.prompts && sub.prompts.length > 0 && d.subserviceAnswers) {
    for (const p of sub.prompts) {
      const raw = d.subserviceAnswers[p.id];
      const chosen = Array.isArray(raw)
        ? raw.filter((v) => p.options.includes(v))
        : typeof raw === "string" && p.options.includes(raw)
          ? [raw]
          : [];
      if (chosen.length === 0) return null;
      answers.push({ question: p.label, answer: chosen.join(", ") });
    }
    // Also capture optional secondary trade questions (like "Where is the vehicle?") if answered.
    for (const question of trade.questions.slice(1)) {
      const chipId = d.answers[question.id];
      const chip = chipId ? question.chips.find((c) => c.id === chipId) : undefined;
      if (chip) answers.push({ question: question.prompt, answer: chip.label });
    }
  } else {
    for (const question of trade.questions) {
      const chipId = d.answers[question.id];
      const chip = question.chips.find((c) => c.id === chipId);
      if (!chip) return null;
      answers.push({ question: question.prompt, answer: chip.label });
    }
  }

  const priceGuide = sub
    ? {
        minUgx: sub.guideMinUgx,
        avgUgx: sub.guideAvgUgx,
        maxUgx: sub.guideMaxUgx,
        calloutUgx: sub.calloutUgx,
        unitLabel: sub.unitLabel,
      }
    : trade.guideMinUgx != null && trade.guideAvgUgx != null && trade.guideMaxUgx != null
      ? {
          minUgx: trade.guideMinUgx,
          avgUgx: trade.guideAvgUgx,
          maxUgx: trade.guideMaxUgx,
          calloutUgx: trade.calloutDefaultUgx ?? bp?.calloutDefaultUgx ?? 0,
          unitLabel: bp?.unitLabel ?? "estimated labour",
        }
      : null;

  return {
    tradeId: trade.id,
    tradeName: trade.name,
    ...(sub ? { subserviceId: sub.id, subserviceName: sub.name, subserviceGroup: sub.group } : {}),
    answers,
    ...(d.vehicle ? { vehicle: d.vehicle } : {}),
    ...(d.partsPolicy ? { partsPolicy: d.partsPolicy } : {}),
    ...(d.utilities ? { utilities: d.utilities } : {}),
    ...(d.accessNotes?.trim() ? { accessNotes: d.accessNotes.trim().slice(0, 240) } : {}),
    ...(priceGuide ? { priceGuide } : {}),
    note: (d.note ?? "").trim(),
    timeBand: d.timeBand,
    placeLabel: (d.placeLabel ?? "").trim(),
    scheduledLabel: (d.scheduledLabel ?? "").trim(),
  };
}

function detailText(brief: FixBrief): string {
  const bits = brief.answers.map((a) => a.answer);
  const when = brief.timeBand === "asap" ? "As soon as possible" : brief.scheduledLabel || brief.timeBand;
  const head = brief.subserviceName ? `${brief.tradeName} (${brief.subserviceName})` : brief.tradeName;
  const veh = brief.vehicle ? `Vehicle: ${formatVehicleSpec(brief.vehicle)}.` : "";
  const parts =
    brief.partsPolicy === "customer_has_parts"
      ? "Parts: Customer already has parts."
      : brief.partsPolicy === "pro_supplies"
        ? "Parts: Pro to quote & bring parts."
        : brief.partsPolicy === "inspect_first"
          ? "Parts: Inspect & confirm parts needed."
          : "";
  const utils = brief.utilities
    ? [
        brief.utilities.water === "provider" ? "Bring water" : "",
        brief.utilities.power === "provider" ? "Bring generator/power" : "",
      ].filter(Boolean).join(", ")
    : "";
  const lines = [
    `${head}: ${bits.join(", ")}.`,
    veh,
    parts,
    utils ? `Utilities: ${utils}.` : "",
    brief.accessNotes ? `Access: ${brief.accessNotes}.` : "",
    brief.note,
    `When: ${when}.`,
    brief.placeLabel ? `Place: ${brief.placeLabel}.` : "",
  ];
  return lines.filter(Boolean).join("\n").slice(0, 1000);
}

async function ensureTradeService(trade: FixTrade): Promise<Row> {
  const existing = (await db.execute({ sql: "SELECT * FROM work_services WHERE id = ?", args: [trade.serviceId] })).rows[0] as Row | undefined;
  if (existing) return existing;
  await db.execute({
    sql: `INSERT OR IGNORE INTO work_services (id, type, category, name, description, pricing_mode, unit_label, unit_price_ugx, callout_fee_ugx, min_quantity, max_quantity, sort_order, active)
          VALUES (?, 'fix', ?, ?, ?, 'quote', 'job', 0, 0, 1, 1, 200, 1)`,
    args: [trade.serviceId, trade.id, trade.name, `${trade.name}. Compare quotes from pros near you.`],
  });
  return (await db.execute({ sql: "SELECT * FROM work_services WHERE id = ?", args: [trade.serviceId] })).rows[0] as Row;
}

export function readFixBrief(job: Row): FixBrief | null {
  if (!job.fix_brief) return null;
  try { return parseFixBrief(JSON.parse(String(job.fix_brief))); } catch { return null; }
}
