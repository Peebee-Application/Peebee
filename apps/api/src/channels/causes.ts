import { randomBytes, createHash } from "node:crypto";
import { normalizeClarionMilestones, normalizeUgandaMsisdn, parseClarionMilestones, type ChannelsConfig } from "@peebee/shared";
import { db, executeBatch, requireChangedRow, type DbStatement } from "../db/client.js";
import { postLedgerTransaction, reverseLedgerTransaction } from "../ledger/service.js";
import { newId } from "../lib/ids.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { getPlatformEnvironment, type PlatformEnvironment } from "../lib/settings.js";
import { checkPaymentStatus, prepareWalletDispatch, paymentProviderErrorResponse, UnsupportedNetworkError } from "../payments/service.js";
import { walletIsFrozen } from "../wallet/freeze.js";
import { scheduleMoneyAlert } from "../wallet/alerts.js";
import { primaryWalletMovementStatements, isAtomicAbort } from "../wallet/service.js";
import { absUrl, addDays, ChannelsError, requireChannels, sqlTime, type Row } from "./common.js";
import { ensureClarionChannel, getChannelById } from "./channels.js";
import { kycState } from "./kyc.js";
import { ownMediaPath } from "./media.js";
import { creditCreator } from "./money.js";

/**
 * Causes: fundraising pages with a goal and a deadline. A cause is public only after staff approve it.
 * Donations (from signed-in people or guests on the public link) are held in a ledger account for the
 * cause and released to the creator, who must be verified before taking any of it out.
 */

export async function requireCauses(): Promise<ChannelsConfig> {
  const cfg = await requireChannels();
  if (!cfg.causes.enabled) throw new ChannelsError("causes_unavailable", "Fundraising is not available yet.", 503);
  for (const t of ["causes", "donations", "cause_updates", "creator_balances"] as const) {
    if (!(await hasTable(t))) throw new ChannelsError("causes_unavailable", "Fundraising is not available yet.", 503);
  }
  return cfg;
}

const escrowPurpose = (causeId: string) => `cause_escrow:${causeId}`;

function slugify(title: string): string {
  const base = title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "cause";
  return `${base}-${randomBytes(3).toString("hex")}`;
}

export type CauseRow = Row & {
  id: string; channel_id: string; owner_id: string; slug: string; title: string; story: string; goal_ugx: number; raised_ugx: number; released_ugx: number;
  status: string; ends_at: string; funding_mode: string; environment: string;
};

export async function getCauseById(id: string, environment?: PlatformEnvironment): Promise<CauseRow | null> {
  const env = environment ?? await getPlatformEnvironment();
  return ((await db.execute({ sql: "SELECT * FROM causes WHERE id = ? AND environment = ?", args: [id, env] })).rows[0] as unknown as CauseRow | undefined) ?? null;
}
export async function getCauseBySlug(slug: string): Promise<CauseRow | null> {
  return ((await db.execute({ sql: "SELECT * FROM causes WHERE slug = ? AND environment = ?", args: [slug, await getPlatformEnvironment()] })).rows[0] as unknown as CauseRow | undefined) ?? null;
}

export type CauseInput = { title: string; story: string; coverPath?: string | null; beneficiary?: string; goalUgx: number; days: number; fundingMode?: string; milestones?: unknown; commentPolicy?: string };

/** Saves the milestones a creator chose (percentages, whole amounts, or both), once the column exists. */
async function saveMilestones(causeId: string, milestones: unknown, goal: number) {
  if (milestones === undefined || !(await hasColumn("causes", "milestones_json"))) return;
  const m = milestones === null ? null : normalizeClarionMilestones(milestones, goal);
  await db.execute({ sql: "UPDATE causes SET milestones_json = ? WHERE id = ?", args: [m ? JSON.stringify(m) : null, causeId] });
}

/** Who can comment, once migration 0205 has added the column. Before that every cause is open to anyone signed in. */
async function saveCommentPolicy(causeId: string, policy: string | undefined) {
  if (policy === undefined || !(await hasColumn("causes", "comment_policy"))) return;
  await db.execute({ sql: "UPDATE causes SET comment_policy = ? WHERE id = ?", args: [policy === "supporters_only" ? "supporters_only" : "public", causeId] });
}

function checkCause(input: CauseInput, cfg: ChannelsConfig) {
  const title = input.title.trim();
  const story = input.story.trim();
  if (title.length < 5 || title.length > 100) throw new ChannelsError("invalid_title", "Give the cause a title of 5 to 100 characters.", 400);
  if (story.length < 30 || story.length > 5000) throw new ChannelsError("invalid_story", "Tell the story in 30 to 5,000 characters.", 400);
  const goal = Math.round(input.goalUgx);
  if (goal < cfg.causes.minGoalUgx || goal > cfg.causes.maxGoalUgx) throw new ChannelsError("invalid_goal", `The goal must be between UGX ${cfg.causes.minGoalUgx.toLocaleString()} and UGX ${cfg.causes.maxGoalUgx.toLocaleString()}.`, 400);
  const days = Math.round(input.days);
  if (days < cfg.causes.minDays || days > cfg.causes.maxDays) throw new ChannelsError("invalid_days", `A cause runs for ${cfg.causes.minDays} to ${cfg.causes.maxDays} days.`, 400);
  let mode = input.fundingMode ?? cfg.causes.defaultFundingMode;
  if (mode !== "keep" && mode !== "all_or_nothing") mode = cfg.causes.defaultFundingMode;
  if (mode === "all_or_nothing" && !cfg.causes.allowAllOrNothing) mode = "keep";
  return { title, story, goal, days, mode };
}

export async function createCause(userId: string, input: CauseInput): Promise<CauseRow> {
  const cfg = await requireCauses();
  const channel = await ensureClarionChannel(userId);
  const v = checkCause(input, cfg);
  const env = await getPlatformEnvironment();
  const active = Number(((await db.execute({ sql: "SELECT COUNT(*) AS n FROM causes WHERE owner_id = ? AND environment = ? AND status IN ('draft', 'submitted', 'live')", args: [userId, env] })).rows[0] as Row).n);
  if (active >= cfg.causes.maxActivePerChannel) throw new ChannelsError("too_many_causes", `You can have up to ${cfg.causes.maxActivePerChannel} calls open at once.`, 400);
  const id = newId("cau");
  await db.execute({
    sql: `INSERT INTO causes (id, channel_id, owner_id, slug, title, story, cover_url, beneficiary, goal_ugx, ends_at, funding_mode, environment)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [id, channel.id, userId, slugify(v.title), v.title, v.story, ownMediaPath(input.coverPath), input.beneficiary?.trim().slice(0, 120) || null, v.goal, sqlTime(addDays(new Date(), v.days)), v.mode, env],
  });
  await saveMilestones(id, input.milestones, v.goal);
  await saveCommentPolicy(id, input.commentPolicy);
  const created = (await getCauseById(id))!;
  // Respect the Admin publication policy, including initial submissions.
  return cfg.causes.requireApproval ? submitCause(userId, id) : goLive(created, cfg, null);
}

export async function updateCause(userId: string, causeId: string, input: Partial<CauseInput>): Promise<CauseRow> {
  const cfg = await requireCauses();
  const cause = await getCauseById(causeId);
  if (!cause || cause.owner_id !== userId) throw new ChannelsError("not_found", "Cause not found.", 404);
  if (!["draft", "rejected", "submitted", "live"].includes(cause.status)) throw new ChannelsError("locked", "This cause can no longer be edited.", 409);

  const baseDate = new Date(`${String(cause.published_at ?? cause.created_at).replace(" ", "T")}Z`);
  const endsAtSql = input.days !== undefined ? sqlTime(addDays(baseDate, Math.round(input.days))) : null;
  const check = checkCause({
    title: input.title ?? cause.title, story: input.story ?? cause.story, goalUgx: input.goalUgx ?? cause.goal_ugx,
    days: input.days ?? cfg.causes.minDays, fundingMode: input.fundingMode ?? cause.funding_mode,
  }, cfg);
  if (cause.published_at && check.goal < Number(cause.raised_ugx)) throw new ChannelsError("goal_below_raised", "The goal cannot be lower than what is already raised.", 400);
  if (cause.published_at && input.fundingMode !== undefined && check.mode !== cause.funding_mode) throw new ChannelsError("mode_locked", "The funding mode cannot change once a cause is live.", 409);

  const milestonesEnabled = input.milestones !== undefined && await hasColumn("causes", "milestones_json");
  const nextMilestones = milestonesEnabled ? (input.milestones === null ? null : JSON.stringify(normalizeClarionMilestones(input.milestones, check.goal))) : null;
  const material = check.title !== cause.title || check.story !== cause.story || check.goal !== Number(cause.goal_ugx) || (input.beneficiary !== undefined && (input.beneficiary.trim() || null) !== (cause.beneficiary ?? null)) || (input.coverPath !== undefined && ownMediaPath(input.coverPath) !== (cause.cover_url ?? null)) || (milestonesEnabled && nextMilestones !== (cause.milestones_json ?? null)) || endsAtSql !== null;
  const backToReview = cause.status === "live" && material && cfg.causes.reviewEditsAfterApproval && cfg.causes.requireApproval;
  const nextStatus = backToReview ? "submitted" : cause.status;
  const editStatement: DbStatement = {
    sql: `UPDATE causes SET title = ?, story = ?, goal_ugx = ?, beneficiary = ?, cover_url = ?, ends_at = ?, funding_mode = ?, status = ?, reviewed_by = CASE WHEN ? THEN NULL ELSE reviewed_by END, reviewed_at = CASE WHEN ? THEN NULL ELSE reviewed_at END, updated_at = datetime('now') WHERE id = ? AND status = ? AND environment = ?`,
    args: [
      check.title, check.story, check.goal, input.beneficiary !== undefined ? input.beneficiary.trim().slice(0, 120) || null : (cause.beneficiary as string | null),
      input.coverPath !== undefined ? ownMediaPath(input.coverPath) : (cause.cover_url as string | null), endsAtSql ?? cause.ends_at, check.mode,
      nextStatus, backToReview ? 1 : 0, backToReview ? 1 : 0, causeId, cause.status, cause.environment,
    ],
  };
  const statements: DbStatement[] = [editStatement, requireChangedRow];
  if (milestonesEnabled) statements.push({ sql: "UPDATE causes SET milestones_json = ? WHERE id = ? AND environment = ?", args: [nextMilestones, causeId, cause.environment] });
  if (input.commentPolicy !== undefined && await hasColumn("causes", "comment_policy")) statements.push({ sql: "UPDATE causes SET comment_policy = ? WHERE id = ? AND environment = ?", args: [input.commentPolicy === "supporters_only" ? "supporters_only" : "public", causeId, cause.environment] });
  try { await executeBatch(statements); }
  catch (err) { if (isAtomicAbort(err)) throw new ChannelsError("busy", "The campaign changed. Reload and try again.", 409); throw err; }
  return (await getCauseById(causeId))!;
}

/** Drafts and rejected campaigns cannot bypass a required independent review. */
export async function submitCause(userId: string, causeId: string): Promise<CauseRow> {
  const cfg = await requireCauses();
  const cause = await getCauseById(causeId);
  if (!cause || cause.owner_id !== userId) throw new ChannelsError("not_found", "Cause not found.", 404);
  if (cause.status === "live" || cause.status === "submitted") return cause;
  if (!["draft", "rejected"].includes(cause.status)) throw new ChannelsError("already_submitted", "This cause has already been sent.", 409);
  if (!cfg.causes.requireApproval) return goLive(cause, cfg, null);
  const submitted = await db.execute({ sql: "UPDATE causes SET status = 'submitted', rejection_reason = NULL, reviewed_by = NULL, reviewed_at = NULL, updated_at = datetime('now') WHERE id = ? AND status = ? AND environment = ?", args: [cause.id, cause.status, cause.environment] });
  if (!submitted.rowsAffected) throw new ChannelsError("busy", "The campaign changed. Reload and try again.", 409);
  return (await getCauseById(cause.id))!;
}

async function goLive(cause: CauseRow, cfg: ChannelsConfig, reviewerId: string | null): Promise<CauseRow> {
  if (cfg.causes.requireApproval && (!reviewerId || reviewerId === cause.owner_id || cause.status !== "submitted")) throw new ChannelsError("approval_required", "An independent staff approval is required.", 403);
  // The clock starts when it goes live, so the organizer does not lose days.
  const days = Math.max(1, Math.ceil((new Date(`${cause.ends_at.replace(" ", "T")}Z`).getTime() - new Date(`${String(cause.created_at).replace(" ", "T")}Z`).getTime()) / 86_400_000));
  const hasMilestones = await hasColumn("causes", "milestones_json");
  const live = await db.execute({
    sql: `UPDATE causes SET status = 'live', published_at = COALESCE(published_at, datetime('now')), ends_at = CASE WHEN published_at IS NULL THEN ? ELSE ends_at END,
            rejection_reason = NULL, reviewed_by = ?, reviewed_at = CASE WHEN ? IS NULL THEN NULL ELSE datetime('now') END, updated_at = datetime('now') WHERE id = ? AND status = ? AND environment = ? AND title = ? AND story = ? AND goal_ugx = ? AND ends_at = ? AND beneficiary IS ? AND cover_url IS ? AND funding_mode = ?${hasMilestones ? " AND milestones_json IS ?" : ""}`,
    args: [sqlTime(addDays(new Date(), days)), reviewerId, reviewerId, cause.id, cause.status, cause.environment, cause.title, cause.story, cause.goal_ugx, cause.ends_at, (cause.beneficiary as string | null) ?? null, (cause.cover_url as string | null) ?? null, cause.funding_mode, ...(hasMilestones ? [(cause.milestones_json as string | null) ?? null] : [])],
  });
  if (!live.rowsAffected) throw new ChannelsError("busy", "The campaign changed. Review it again.", 409);
  return (await getCauseById(cause.id))!;
}

export async function reviewCause(causeId: string, decision: "approve" | "reject", reviewerId: string, reason?: string): Promise<CauseRow> {
  const cfg = await requireCauses();
  const cause = await getCauseById(causeId);
  if (!cause) throw new ChannelsError("not_found", "Cause not found.", 404);
  if (cause.owner_id === reviewerId) throw new ChannelsError("independent_review_required", "You cannot review your own campaign.", 403);
  if (cause.status !== "submitted") throw new ChannelsError("not_waiting", "This cause is not waiting for review.", 409);
  if (decision === "approve") return goLive(cause, cfg, reviewerId);
  if (!reason?.trim()) throw new ChannelsError("reason_required", "Say why it was rejected so the creator can fix it.", 400);
  const rejected = await db.execute({ sql: "UPDATE causes SET status = 'rejected', rejection_reason = ?, reviewed_by = ?, reviewed_at = datetime('now'), updated_at = datetime('now') WHERE id = ? AND status = 'submitted' AND environment = ?", args: [reason.trim().slice(0, 300), reviewerId, causeId, cause.environment] });
  if (!rejected.rowsAffected) throw new ChannelsError("busy", "The campaign changed. Review it again.", 409);
  return (await getCauseById(causeId))!;
}

export async function freezeCause(causeId: string, frozen: boolean): Promise<void> {
  if (!frozen && !(await hasTable("campaign_refund_cases"))) throw new ChannelsError("refund_review_unavailable", "Unfreezing requires the campaign refund safety migration.", 503);
  const res = await db.execute({
    sql: frozen ? "UPDATE causes SET ended_at = CASE WHEN status IN ('ended', 'closed') THEN COALESCE(ended_at, datetime('now')) ELSE ended_at END, status = 'frozen', updated_at = datetime('now') WHERE id = ? AND environment = ? AND status IN ('live', 'ended', 'closed')"
      : "UPDATE causes SET status = CASE WHEN ended_at IS NOT NULL AND ended_at < ends_at THEN 'closed' WHEN ended_at IS NOT NULL OR ends_at <= datetime('now') THEN 'ended' ELSE 'live' END, updated_at = datetime('now') WHERE id = ? AND environment = ? AND status = 'frozen' AND NOT EXISTS (SELECT 1 FROM campaign_refund_cases WHERE cause_id = causes.id AND environment = causes.environment)",
    args: [causeId, await getPlatformEnvironment()],
  });
  if (!res.rowsAffected) throw new ChannelsError("not_found", "Nothing to change.", 409);
}

export async function closeCause(userId: string, causeId: string): Promise<void> {
  await requireCauses();
  const env = await getPlatformEnvironment();
  const statement = { sql: "UPDATE causes SET status = 'closed', ended_at = datetime('now'), updated_at = datetime('now') WHERE id = ? AND owner_id = ? AND environment = ? AND status = 'live'", args: [causeId, userId, env] };
  if (await hasTable("campaign_refund_cases")) {
    try { await executeBatch([statement, requireChangedRow, missedGoalMarker(causeId, env)]); }
    catch (err) { if (isAtomicAbort(err)) throw new ChannelsError("not_found", "Cause not found.", 404); throw err; }
  } else if (!(await db.execute(statement)).rowsAffected) throw new ChannelsError("not_found", "Cause not found.", 404);
  await settleEnded(causeId);
}

export async function addCauseUpdate(userId: string, causeId: string, body: string) {
  const cfg = await requireCauses();
  if (!cfg.causes.updatesEnabled) throw new ChannelsError("updates_off", "Updates are not available.", 400);
  const cause = await getCauseById(causeId);
  if (!cause || cause.owner_id !== userId) throw new ChannelsError("not_found", "Cause not found.", 404);
  const text = body.trim();
  if (text.length < 3 || text.length > 1000) throw new ChannelsError("invalid_update", "Write an update of 3 to 1,000 characters.", 400);
  await db.execute({ sql: "INSERT INTO cause_updates (id, cause_id, body) VALUES (?, ?, ?)", args: [newId("cup"), causeId, text] });
}

// -------------------------------------------------------------------- reading

const daysLeft = (endsAt: string) => Math.max(0, Math.ceil((new Date(`${endsAt.replace(" ", "T")}Z`).getTime() - Date.now()) / 86_400_000));

export async function serializeCause(c: CauseRow, origin: string, opts: { owner?: boolean } = {}) {
  const cfg = await requireCauses().catch(() => null);
  const channel = await getChannelById(c.channel_id);
  const updates = (await db.execute({ sql: "SELECT id, body, created_at FROM cause_updates WHERE cause_id = ? ORDER BY created_at DESC LIMIT 20", args: [c.id] })).rows as Row[];
  const donorRows = cfg?.causes.donorWallVisible
    ? ((await db.execute({ sql: "SELECT donor_id, donor_name, anonymous, amount_ugx, message, created_at FROM donations WHERE cause_id = ? AND status = 'successful' ORDER BY created_at DESC LIMIT 50", args: [c.id] })).rows as Row[])
    : [];
  const todayRow = (await db.execute({
    sql: "SELECT COUNT(*) AS n FROM donations WHERE cause_id = ? AND status = 'successful' AND created_at >= datetime('now', '-1 day')",
    args: [c.id],
  })).rows[0] as Row | undefined;
  const todayDonorCount = Number(todayRow?.n ?? 0);

  let organizerVerified = false;
  let organizerAccountType: "individual" | "company" | null = null;
  try {
    if (await hasTable("creator_kyc")) {
      const hasAccType = await hasColumn("creator_kyc", "account_type");
      const kycRow = (await db.execute({
        sql: hasAccType ? "SELECT status, account_type FROM creator_kyc WHERE user_id = ?" : "SELECT status FROM creator_kyc WHERE user_id = ?",
        args: [c.owner_id],
      })).rows[0] as Row | undefined;
      if (kycRow) {
        organizerVerified = !!cfg && (await kycState(c.owner_id, cfg)).status === "approved";
        if (kycRow.account_type === "company" || kycRow.account_type === "individual") {
          organizerAccountType = kycRow.account_type;
        }
      }
    }
  } catch { /* ignore if kyc table unavailable */ }

  // Compute repeat supporter counts and 1-based chronological seq (oldest = 1, newest = N)
  const keyCounts = new Map<string, number>();
  const donorKey = (d: Row): string | null => {
    if (Number(d.anonymous) !== 1 && d.donor_id) return `id:${String(d.donor_id)}`;
    return null;
  };
  for (const d of donorRows) {
    const k = donorKey(d);
    if (k) keyCounts.set(k, (keyCounts.get(k) ?? 0) + 1);
  }
  const totalCount = Math.max(Number(c.donor_count), donorRows.length);

  const goal = Number(c.goal_ugx);
  const raised = Number(c.raised_ugx);
  return {
    id: c.id,
    slug: c.slug,
    title: c.title,
    story: c.story,
    coverUrl: absUrl(origin, c.cover_url),
    beneficiary: (c.beneficiary as string) ?? null,
    goalUgx: goal,
    raisedUgx: raised,
    releasedUgx: Number(c.released_ugx),
    percent: goal > 0 ? Math.min(100, Math.floor((raised / goal) * 100)) : 0,
    donorCount: Number(c.donor_count),
    todayDonorCount,
    organizerVerified,
    organizerAccountType,
    endsAt: c.ends_at,
    daysLeft: c.status === "live" ? daysLeft(c.ends_at) : 0,
    status: c.status,
    fundingMode: c.funding_mode,
    commentPolicy: c.comment_policy === "supporters_only" ? "supporters_only" : "public",
    publishedAt: (c.published_at as string) ?? null,
    channel: channel ? { handle: channel.handle, displayName: channel.display_name, avatarUrl: absUrl(origin, channel.avatar_url), verified: Number(channel.verified_badge) === 1 } : null,
    updates: updates.map((u) => ({ id: String(u.id), body: String(u.body), createdAt: String(u.created_at) })),
    milestones: parseClarionMilestones(c.milestones_json, goal),
    donors: donorRows.map((d, idx) => {
      const k = donorKey(d);
      return {
        name: Number(d.anonymous) === 1 || !d.donor_name ? "Anonymous" : String(d.donor_name),
        amountUgx: Number(d.amount_ugx),
        message: Number(d.anonymous) === 1 ? null : ((d.message as string) ?? null),
        createdAt: String(d.created_at),
        seq: Math.max(1, totalCount - idx),
        repeat: k ? (keyCounts.get(k) ?? 0) > 1 : false,
      };
    }),
    ...(opts.owner
      ? { refundUnderReview: await hasTable("campaign_refund_cases") && (await db.execute({ sql: "SELECT 1 FROM campaign_refund_cases WHERE cause_id = ? AND environment = ?", args: [c.id, c.environment] })).rows.length > 0, refundPendingCount: await hasTable("campaign_refund_intents") ? Number(((await db.execute({ sql: "SELECT COUNT(*) AS n FROM campaign_refund_intents WHERE cause_id = ? AND environment = ? AND state != 'confirmed'", args: [c.id, c.environment] })).rows[0] as Row).n) : null, rejectionReason: (c.rejection_reason as string) ?? null, refundedUgx: Number(c.refunded_ugx), releasableUgx: cfg ? await releasable(c, cfg) : 0 }
      : {}),
  };
}

export async function myCauses(userId: string): Promise<CauseRow[]> {
  return (await db.execute({ sql: "SELECT * FROM causes WHERE owner_id = ? AND environment = ? ORDER BY created_at DESC LIMIT 50", args: [userId, await getPlatformEnvironment()] })).rows as unknown as CauseRow[];
}

/** Public causes to browse. */
export async function liveCauses(limit = 20): Promise<CauseRow[]> {
  const env = await getPlatformEnvironment();
  return (await db.execute({ sql: "SELECT * FROM causes WHERE status = 'live' AND environment = ? AND ends_at > datetime('now') ORDER BY published_at DESC LIMIT ?", args: [env, limit] })).rows as unknown as CauseRow[];
}

export const PUBLIC_CAUSE_STATUSES = ["live", "ended", "closed"];

// -------------------------------------------------------------------- donating

function donationCode(): string {
  return randomBytes(16).toString("hex").toUpperCase();
}

export type DonateInput = {
  slug: string; amountUgx: number; tipUgx?: number; name?: string; anonymous?: boolean; message?: string;
  method: "wallet" | "momo" | "card"; msisdn?: string; donorId: string | null; returnUrl?: string; requestKey: string;
};

async function paymentSafetyReady() {
  return await hasColumn("donations", "request_fingerprint") && await hasColumn("donations", "checkout_redirect_url") && await hasTable("campaign_refund_intents") && await hasTable("campaign_refund_cases");
}

function donationResult(d: Row) {
  return { code: String(d.code), status: String(d.status), amountUgx: Number(d.amount_ugx), redirectUrl: d.status === "pending" ? (d.checkout_redirect_url as string | null) ?? null : null };
}

async function readDonation(id: string, env: PlatformEnvironment) {
  return (await db.execute({ sql: "SELECT * FROM donations WHERE id = ? AND environment = ?", args: [id, env] })).rows[0] as Row | undefined;
}

function requireMatchingDonation(d: Row, fingerprint: string) {
  if (d.request_fingerprint !== fingerprint) throw new ChannelsError("idempotency_conflict", "This payment request already belongs to another set of details. Check the original receipt before starting a new payment.", 409);
  return donationResult(d);
}

function donationRequestId(env: PlatformEnvironment, causeId: string, donorId: string | null, key: string) {
  return "don_" + createHash("sha256").update(JSON.stringify([env, causeId, donorId, key])).digest("hex").slice(0,40);
}

/** Recovery for a lost response; the same authenticated donor or guest secret is required. */
export async function recoverDonationRequest(slug: string, donorId: string | null, requestKey: string) {
  const cause = await getCauseBySlug(slug);
  if (!cause) throw new ChannelsError("not_found", "Donation not found.", 404);
  const env = cause.environment as PlatformEnvironment;
  const d = await readDonation(donationRequestId(env, cause.id, donorId, requestKey), env);
  // A missing row does not authorize a new payment while a request is in flight.
  return { donation: d ? donationResult(d) : null };
}

export async function donate(input: DonateInput) {
  const cfg = await requireCauses();
  if (!(await paymentSafetyReady())) throw new ChannelsError("payments_unavailable", "Campaign payments are temporarily unavailable. No payment was started.", 503);
  const env = await getPlatformEnvironment();
  const cause = await getCauseBySlug(input.slug);
  if (!cause || cause.environment !== env) throw new ChannelsError("not_accepting", "This cause is not taking donations.", 409);
  if (!input.donorId && !cfg.causes.guestDonations) throw new ChannelsError("sign_in_required", "Sign in to donate.", 401);
  if (!/^[a-zA-Z0-9_-]{32,128}$/.test(input.requestKey ?? "")) throw new ChannelsError("request_key_required", "Update the app and confirm your donation again.", 400);
  // A guest key is an unguessable random capability; signed-in keys are also scoped to the account.
  // The same payment request cannot be used for a different amount, donor, method or campaign.
  const id = donationRequestId(env, cause.id, input.donorId, input.requestKey);
  const fingerprint = createHash("sha256").update(JSON.stringify([input.amountUgx, input.tipUgx ?? 0, input.method, input.name?.trim() ?? "", !!input.anonymous, input.message?.trim() ?? "", input.msisdn?.trim() ?? ""])).digest("hex");
  const previous = await readDonation(id, env);
  if (previous) return requireMatchingDonation(previous, fingerprint);
  // The deployed donations schema excludes card and the shared gateway has
  // no original-rail card refund implementation. Never start an unrefundable charge.
  if (input.method === "card") throw new ChannelsError("card_unavailable", "Campaign card payments are not yet available. Use a verified wallet or mobile money method.", 503);
  if (cause.status !== "live" || new Date(`${cause.ends_at.replace(" ", "T")}Z`).getTime() <= Date.now()) throw new ChannelsError("not_accepting", "This cause is not taking donations.", 409);
  const amount = Math.round(input.amountUgx);
  if (!Number.isSafeInteger(amount) || amount < cfg.causes.minDonationUgx || amount > cfg.causes.maxDonationUgx) {
    throw new ChannelsError("invalid_amount", `Donations are between UGX ${cfg.causes.minDonationUgx.toLocaleString()} and UGX ${cfg.causes.maxDonationUgx.toLocaleString()}.`, 400);
  }
  const tip = cfg.causes.donorTipEnabled ? Math.max(0, Math.min(Math.round(input.tipUgx ?? 0), Math.max(amount, 10_000))) : 0;
  const total = amount + tip;
  const fee = Math.max(0, Math.min(amount - 1, Math.round(amount * cfg.causes.donationCutPercent / 100)));
  const anonymous = cfg.causes.allowAnonymous && !!input.anonymous;
  const code = donationCode();
  const msisdn = input.method === "momo" ? normalizeUgandaMsisdn(input.msisdn ?? "") : null;
  if (input.method === "wallet" && !cfg.causes.allowWalletPayment || input.method === "momo" && !cfg.causes.allowMobileMoney) throw new ChannelsError("method_off", "This payment method is not available.", 400);
  if (input.method === "wallet" && !input.donorId) throw new ChannelsError("sign_in_required", "Sign in to pay from your wallet.", 401);
  if (input.method === "momo" && !msisdn) throw new ChannelsError("invalid_number", "Enter the mobile money number to pay from.", 400);

  const insert: DbStatement = {
    sql: `INSERT INTO donations (id, cause_id, code, donor_id, donor_name, anonymous, message, amount_ugx, tip_ugx, fee_ugx, method, status, msisdn, environment, request_fingerprint)
          SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ? FROM causes
          WHERE id = ? AND environment = ? AND status = 'live' AND ends_at > datetime('now')`,
    args: [id, cause.id, code, input.donorId, input.name?.trim().slice(0, 60) || null, anonymous ? 1 : 0, input.message?.trim().slice(0, 300) || null, amount, tip, fee, input.method, msisdn, env, fingerprint, cause.id, env],
  };
  if (input.method === "wallet") {
    if (await walletIsFrozen(input.donorId!)) throw new ChannelsError("account_frozen", "Your Main account is frozen. Unfreeze it to give from your wallet.", 409);
    const movement = await primaryWalletMovementStatements({ userId: input.donorId!, amount: total, environment: env, type: "transfer_out", note: `Donation: ${cause.title}`, idempotencyKey: `campaign-donation:${id}` });
    if (!movement) throw new ChannelsError("insufficient_wallet", "Your wallet is unavailable or its balance is too low.", 402);
    // Donation row, wallet debit, wallet ledger, double-entry ledger, and cause total are one D1 batch.
    try {
      const tx = await recordPaidDonation({ id, causeId: cause.id, environment: env, amount, tip, feeUgx: fee, feePercent: cfg.causes.donationCutPercent, before: [insert, requireChangedRow, ...movement] });
      const result = await readDonation(id, env);
      if (!result) throw new Error("Recorded donation not found");
      if (!tx.duplicate && input.donorId !== cause.owner_id) scheduleMoneyAlert({ transferId: `donation:${id}`, amount: total, fromUserId: input.donorId!, toUserId: cause.owner_id, context: cause.title });
      return requireMatchingDonation(result, fingerprint);
    } catch (err) {
      const raced = await readDonation(id, env);
      if (raced) return requireMatchingDonation(raced, fingerprint);
      if (isAtomicAbort(err)) throw new ChannelsError("payment_not_completed", "The campaign is no longer accepting donations or your wallet cannot cover this payment. No payment was recorded.", 409);
      throw err;
    }
  }

  // Select the provider before inserting, then durably claim a single dispatch.
  // A lost response is never permission to send a second provider request.
  let dispatch: Awaited<ReturnType<typeof prepareWalletDispatch>>;
  try {
    dispatch = await prepareWalletDispatch("collection", { referenceId: id, ...(msisdn ? { msisdn } : {}), amount: total, name: input.name, narrative: `Peebee donation: ${cause.title}`.slice(0, 60), method: "mobile_money", returnUrl: input.returnUrl, forceMock: env === "sandbox" });
  } catch (err) {
    if (err instanceof UnsupportedNetworkError) throw new ChannelsError("unsupported_network", err.message, 400);
    const shaped = paymentProviderErrorResponse(err, "This payment method is temporarily unavailable. No payment was started.");
    throw new ChannelsError(shaped.error, shaped.message, 502);
  }
  if (env === "live" && (dispatch.provider.endsWith("_mock") || dispatch.provider === "airtel" || dispatch.provider === "flutterwave")) throw new ChannelsError("payment_verification_unavailable", "Verified collection and original-rail refunds are unavailable together on this rail. Choose the wallet or another approved payment method.", 503);
  try {
    await executeBatch([insert, requireChangedRow, { sql: "UPDATE donations SET provider = ?, provider_ref = ? WHERE id = ? AND environment = ?", args: [dispatch.provider, dispatch.providerRef, id, env] }, requireChangedRow]);
  } catch (err) {
    const raced = await readDonation(id, env);
    if (raced) return requireMatchingDonation(raced, fingerprint);
    if (isAtomicAbort(err)) throw new ChannelsError("not_accepting", "This cause is not taking donations.", 409);
    throw err;
  }
  try {
    const started = await dispatch.start();
    await db.execute({ sql: "UPDATE donations SET provider = ?, provider_ref = ?, checkout_redirect_url = ?, updated_at = datetime('now') WHERE id = ?", args: [started.provider, started.providerRef, started.redirectUrl ?? null, id] });
  } catch (err) {
    // The provider may have accepted the request. Keep it pending for lookup/reconciliation.
    console.error("Campaign donation dispatch requires reconciliation:", id, err);
  }
  return donationResult((await readDonation(id, env))!);
}

async function recordPaidDonation(input: {id: string; causeId: string; environment: PlatformEnvironment; amount: number; tip: number; feePercent: number; feeUgx?: number; before?: DbStatement[]}) {
  const { id, causeId, environment: env, amount, tip } = input;
  const fee = Math.max(0, Math.min(amount - 1, input.feeUgx ?? Math.round(amount * input.feePercent / 100)));
  const statements: DbStatement[] = [
    ...(input.before ?? []),
    { sql: "UPDATE donations SET status = 'successful', fee_ugx = ?, updated_at = datetime('now') WHERE id = ? AND environment = ? AND status = 'pending'", args: [fee, id, env] },
    requireChangedRow,
    { sql: "UPDATE causes SET raised_ugx = raised_ugx + ?, donor_count = donor_count + 1, updated_at = datetime('now') WHERE id = ? AND environment = ?", args: [amount, causeId, env] },
    requireChangedRow,
  ];
  const tx = await postLedgerTransaction({ kind: "cause:donation", idempotencyKey: `donation:${id}`, environment: env, referenceType: "donation", referenceId: id,
    postings: [
      { ownerType: "platform" as const, ownerId: "platform", purpose: "donation_clearing", environment: env, amount: -(amount + tip) },
      { ownerType: "platform" as const, ownerId: "platform", purpose: escrowPurpose(causeId), environment: env, amount: amount - fee },
      ...(fee + tip > 0 ? [{ ownerType: "platform" as const, ownerId: "platform", purpose: "channel_fees", environment: env, amount: fee + tip }] : []),
    ], additionalStatements: statements });
  if (!tx.duplicate) await import("./clarion-updates.js").then((m) => m.syncCauseMilestones(causeId)).catch(() => 0);
  return tx;
}

/** For provider payments, only confirmed amount/currency and reference may reach the ledger. */
export async function finalizeDonation(donationId: string): Promise<boolean> {
  const cfg = await requireChannels();
  const env = await getPlatformEnvironment();
  const d = await readDonation(donationId, env);
  if (!d || d.status !== "pending" || !["momo", "card"].includes(String(d.method)) || !d.provider) return false;
  if (env === "live" && (String(d.provider).endsWith("_mock") || d.provider === "airtel")) return false;
  const status = await checkPaymentStatus({ provider: String(d.provider), provider_ref: d.provider_ref ? String(d.provider_ref) : null, created_at: String(d.created_at), type: "collection", expectedAmount: Number(d.amount_ugx) + Number(d.tip_ugx), expectedCurrency: "UGX", walletExternalReference: String(d.id) });
  if (status === "failed") {
    await db.execute({ sql: "UPDATE donations SET status = 'failed', updated_at = datetime('now') WHERE id = ? AND environment = ? AND status = 'pending'", args: [donationId, env] });
    return false;
  }
  if (status !== "successful") return false;
  const tx = await recordPaidDonation({ id: donationId, causeId: String(d.cause_id), environment: env, amount: Number(d.amount_ugx), tip: Number(d.tip_ugx), feeUgx: d.request_fingerprint ? Number(d.fee_ugx) : undefined, feePercent: cfg.causes.donationCutPercent });
  // A late payment to a closed missed-goal or refund-frozen campaign must be reviewed/refunded, never lost.
  const cause = await getCauseById(String(d.cause_id), env);
  if (cause && cause.status !== "live") await settleEnded(cause.id);
  return !tx.duplicate;
}

export async function refreshDonation(code: string) {
  const env = await getPlatformEnvironment();
  const d = (await db.execute({ sql: "SELECT * FROM donations WHERE code = ? AND environment = ?", args: [code.toUpperCase(), env] })).rows[0] as Row | undefined;
  if (!d) throw new ChannelsError("not_found", "Donation not found.", 404);
  if (d.status === "pending" && ["momo", "card"].includes(String(d.method))) await finalizeDonation(String(d.id));
  const fresh = (await db.execute({ sql: "SELECT d.status, d.amount_ugx, d.tip_ugx, d.code, d.created_at, c.title, c.slug FROM donations d JOIN causes c ON c.id = d.cause_id AND c.environment = d.environment WHERE d.code = ? AND d.environment = ?", args: [code.toUpperCase(), env] })).rows[0] as Row;
  const refund = (await hasTable("campaign_refund_intents")) ? (await db.execute({ sql: "SELECT state FROM campaign_refund_intents WHERE donation_id = ? AND environment = ?", args: [d.id as string, env] })).rows[0] as Row | undefined : undefined;
  return { code: String(fresh.code), status: String(fresh.status), refundStatus: refund ? String(refund.state) : null, amountUgx: Number(fresh.amount_ugx), tipUgx: Number(fresh.tip_ugx), causeTitle: String(fresh.title), causeSlug: String(fresh.slug), createdAt: String(fresh.created_at) };
}

// -------------------------------------------------------------- release & refund

/** What the creator could take out of a cause right now. */
export async function releasable(c: CauseRow, cfg: ChannelsConfig): Promise<number> {
  if (!["live", "ended", "closed"].includes(c.status)) return 0;
  if (await hasTable("campaign_refund_cases")) {
    if ((await db.execute({ sql: "SELECT 1 FROM campaign_refund_cases WHERE cause_id = ? AND environment = ? LIMIT 1", args: [c.id, c.environment] })).rows.length) return 0;
  } else return 0;
  const allOrNothing = c.funding_mode === "all_or_nothing";
  const ended = c.status === "ended" || c.status === "closed";
  if ((allOrNothing || cfg.causes.releaseMode === "on_end") && !ended) return 0;
  if (allOrNothing && Number(c.raised_ugx) < Number(c.goal_ugx)) return 0;
  const row = (await db.execute({
    sql: "SELECT COALESCE(SUM(amount_ugx - fee_ugx), 0) AS n FROM donations WHERE cause_id = ? AND environment = ? AND status = 'successful' AND updated_at <= datetime('now', ?)",
    args: [c.id, c.environment, `-${cfg.causes.holdDays} days`],
  })).rows[0] as Row;
  return Math.max(0, Number(row.n) - Number(c.released_ugx));
}

/** Moves released cause money into the creator's balance. Withdrawing it needs verification, like any earnings. */
export async function releaseCause(userId: string, causeId: string, amountUgx?: number) {
  const cfg = await requireCauses();
  const cause = await getCauseById(causeId);
  if (!cause || cause.owner_id !== userId) throw new ChannelsError("not_found", "Cause not found.", 404);
  if (cause.status === "frozen") throw new ChannelsError("frozen", "This cause is on hold while staff look into it.", 409);
  if (cfg.kyc.required) {
    const kyc = await kycState(userId, cfg);
    if (kyc.status !== "approved") throw new ChannelsError("kyc_required", "Verify your identity to take out the money raised.", 403, { kycStatus: kyc.status });
  }
  const available = await releasable(cause, cfg);
  const amount = Math.round(amountUgx ?? available);
  if (amount <= 0 || amount > available) throw new ChannelsError("nothing_to_release", available > 0 ? "That is more than can be released now." : "Nothing can be released yet.", 409);

  if (!(await paymentSafetyReady())) throw new ChannelsError("payments_unavailable", "Campaign releases are temporarily unavailable.", 503);
  try {
    const result = await creditCreator({ creatorId: userId, kind: "cause_release", grossUgx: amount, sourceId: `rel:${causeId}:${Number(cause.released_ugx)}`, note: `Released from "${cause.title}"`, clearingPurpose: escrowPurpose(causeId), channelId: cause.channel_id, environment: cause.environment as PlatformEnvironment,
      additionalStatements: [
        { sql: "UPDATE causes SET released_ugx = released_ugx + ?, updated_at = datetime('now') WHERE id = ? AND environment = ? AND status = ? AND released_ugx = ? AND NOT EXISTS (SELECT 1 FROM campaign_refund_cases WHERE cause_id = causes.id AND environment = causes.environment)", args: [amount, causeId, cause.environment, cause.status, Number(cause.released_ugx)] },
        requireChangedRow,
      ] });
    if (result.duplicate) throw new ChannelsError("busy", "A release has already been processed. Refresh the balance.", 409);
  } catch (err) {
    if (isAtomicAbort(err)) throw new ChannelsError("busy", "The held balance or campaign status changed. Refresh the balance.", 409);
    throw err;
  }
  return { releasedUgx: amount };
}

/** Reverse only a verified payment, atomically with its confirmed wallet refund or external evidence. */
async function finishRefund(d: Row, extra: DbStatement[]): Promise<boolean> {
  const env = String(d.environment) as PlatformEnvironment;
  const tx = (await db.execute({ sql: "SELECT id FROM ledger_transactions WHERE environment = ? AND idempotency_key = ?", args: [env, `donation:${d.id}`] })).rows[0] as Row | undefined;
  if (!tx) return false; // Original ledger proof is absent: reconciliation required.
  const result = await reverseLedgerTransaction({ transactionId: String(tx.id), idempotencyKey: `donation-refund:${d.id}`, additionalStatements: [
    ...extra,
    { sql: "UPDATE donations SET status = 'refunded', updated_at = datetime('now') WHERE id = ? AND environment = ? AND status = 'successful'", args: [d.id as string, env] },
    requireChangedRow,
    { sql: "UPDATE causes SET refunded_ugx = refunded_ugx + ?, raised_ugx = raised_ugx - ?, donor_count = donor_count - 1 WHERE id = ? AND environment = ? AND released_ugx = 0 AND raised_ugx >= ? AND donor_count > 0", args: [Number(d.amount_ugx), Number(d.amount_ugx), d.cause_id as string, env, Number(d.amount_ugx)] },
    requireChangedRow,
    { sql: "UPDATE campaign_refund_intents SET state = 'confirmed', updated_at = datetime('now') WHERE donation_id = ? AND environment = ?", args: [d.id as string, env] },
    requireChangedRow,
  ] });
  return !result.duplicate;
}

async function refundDonation(d: Row, reason: string): Promise<boolean> {
  const env = String(d.environment) as PlatformEnvironment;
  if (!(await paymentSafetyReady())) return false;
  const total = Number(d.amount_ugx) + Number(d.tip_ugx);
  const donationId = String(d.id);
  const inserted = await db.execute({ sql: "INSERT OR IGNORE INTO campaign_refund_intents (donation_id, cause_id, environment, state, reason) SELECT ?, ?, ?, 'requested', ? FROM causes WHERE id = ? AND environment = ? AND released_ugx = 0 AND status IN ('ended','closed','frozen')", args: [donationId, d.cause_id as string, env, reason.slice(0, 300), d.cause_id as string, env] });
  const read = async () => (await db.execute({ sql: "SELECT * FROM campaign_refund_intents WHERE donation_id = ? AND environment = ?", args: [donationId, env] })).rows[0] as Row | undefined;
  let intent = await read();
  if (!intent || ["confirmed", "manual_review", "failed"].includes(String(intent.state))) return false;
  const proof = (await db.execute({ sql: "SELECT id FROM ledger_transactions WHERE environment = ? AND idempotency_key = ? AND reference_id = ?", args: [env, `donation:${donationId}`, donationId] })).rows[0];
  if (!proof) {
    await db.execute({ sql: "UPDATE campaign_refund_intents SET state = 'manual_review', updated_at = datetime('now') WHERE donation_id = ? AND environment = ? AND state = 'requested'", args: [donationId, env] });
    return false;
  }
  if (d.method === "wallet" && d.donor_id) {
    const move = await primaryWalletMovementStatements({ userId: String(d.donor_id), amount: total, environment: env, type: "refund", note: reason, idempotencyKey: `campaign-refund:${d.id}` });
    if (move) return finishRefund(d, move);
    return false;
  }
  // The original collection provider must also handle the refund on the
  // original rail. Card refunds are not implemented by the shared gateway.
  // Keep private manual-review evidence and never claim money was returned.
  if (d.method !== "momo" || !d.msisdn || !d.provider) {
    await db.execute({ sql: "UPDATE campaign_refund_intents SET state = 'manual_review', updated_at = datetime('now') WHERE donation_id = ? AND environment = ? AND state = 'requested'", args: [donationId, env] });
    return false;
  }
  if (inserted.rowsAffected || intent.state === "requested") {
    const dispatch = await prepareWalletDispatch("disbursement", { referenceId: `refund-${donationId}`, msisdn: String(d.msisdn), amount: total, forceMock: env === "sandbox", narrative: "Peebee donation refund" }).catch(() => null);
    if (!dispatch || dispatch.provider !== d.provider || (env === "live" && dispatch.provider.endsWith("_mock"))) {
      await db.execute({ sql: "UPDATE campaign_refund_intents SET state = 'manual_review', updated_at = datetime('now') WHERE donation_id = ? AND environment = ? AND state = 'requested'", args: [donationId, env] });
      return false;
    }
    const claim = await db.execute({ sql: "UPDATE campaign_refund_intents SET state = 'pending', provider = ?, provider_ref = ?, updated_at = datetime('now') WHERE donation_id = ? AND environment = ? AND state = 'requested'", args: [dispatch.provider, dispatch.providerRef, donationId, env] });
    if (claim.rowsAffected) {
      try {
        const started = await dispatch.start();
        await db.execute({ sql: "UPDATE campaign_refund_intents SET provider_ref = ?, updated_at = datetime('now') WHERE donation_id = ? AND environment = ?", args: [started.providerRef, donationId, env] });
      } catch (err) { console.error("Campaign refund dispatch requires reconciliation:", donationId, err); }
    }
    intent = await read();
  }
  if (!intent || intent.state !== "pending" || !intent.provider || (env === "live" && String(intent.provider).endsWith("_mock"))) return false;
  const status = await checkPaymentStatus({ provider: String(intent.provider), provider_ref: intent.provider_ref ? String(intent.provider_ref) : null, created_at: String(intent.created_at), type: "disbursement", expectedAmount: total, expectedCurrency: "UGX", walletExternalReference: `refund-${donationId}` });
  if (status === "successful") return finishRefund(d, []);
  if (status === "failed") await db.execute({ sql: "UPDATE campaign_refund_intents SET state = 'failed', updated_at = datetime('now') WHERE donation_id = ? AND environment = ? AND state = 'pending'", args: [donationId, env] });
  return false;
}

/** Returns the number actually refunded; external pending/failed refunds remain visible to staff. */
export async function refundCause(causeId: string, reason: string): Promise<number> {
  const env = await getPlatformEnvironment();
  const cause = await getCauseById(causeId, env);
  if (!cause || Number(cause.released_ugx) !== 0 || !["ended","closed","frozen"].includes(cause.status)) throw new ChannelsError("refund_not_allowed", "This campaign requires a separate recovery review before refunding.", 409);
  if (!(await paymentSafetyReady())) throw new ChannelsError("payments_unavailable", "Campaign refunds are temporarily unavailable.", 503);
  await db.execute({ sql: "INSERT OR IGNORE INTO campaign_refund_cases (cause_id, environment, reason) SELECT id, environment, ? FROM causes WHERE id = ? AND environment = ? AND released_ugx = 0 AND status IN ('ended','closed','frozen')", args: [reason.slice(0, 300), causeId, env] });
  const rows = (await db.execute({ sql: "SELECT * FROM donations WHERE cause_id = ? AND environment = ? AND status = 'successful'", args: [causeId, env] })).rows as Row[];
  let n = 0;
  for (const d of rows) if (await refundDonation(d, reason)) n += 1;
  return n;
}

function missedGoalMarker(causeId: string, env: PlatformEnvironment): DbStatement {
  return { sql: "INSERT OR IGNORE INTO campaign_refund_cases (cause_id, environment, reason) SELECT id, environment, 'All-or-nothing deadline missed' FROM causes WHERE id = ? AND environment = ? AND status IN ('ended','closed') AND funding_mode = 'all_or_nothing' AND raised_ugx < goal_ugx AND released_ugx = 0", args: [causeId, env] };
}

async function settleEnded(causeId: string): Promise<void> {
  const cause = await getCauseById(causeId);
  if (!cause || !(await paymentSafetyReady())) return;
  const refundStarted = (await db.execute({ sql: "SELECT 1 FROM campaign_refund_cases WHERE cause_id = ? AND environment = ? LIMIT 1", args: [cause.id, cause.environment] })).rows.length > 0;
  if (Number(cause.released_ugx) === 0 && (refundStarted || (["ended", "closed"].includes(cause.status) && cause.funding_mode === "all_or_nothing" && Number(cause.raised_ugx) < Number(cause.goal_ugx)))) await refundCause(causeId, `"${cause.title}" refund reconciliation`);
}

/** Reconciles verified provider results; elapsed time alone never means a failed payment. */
export async function sweepCauses(): Promise<{ ended: number; refunded: number }> {
  const out = { ended: 0, refunded: 0 };
  if (!(await hasTable("causes")) || !(await hasTable("donations"))) return out;
  const env = await getPlatformEnvironment();
  const due = (await db.execute({ sql: "SELECT id FROM causes WHERE status = 'live' AND environment = ? AND ends_at <= datetime('now') LIMIT 100", args: [env] })).rows as Row[];
  for (const c of due) {
    const statement = { sql: "UPDATE causes SET status = 'ended', ended_at = datetime('now'), updated_at = datetime('now') WHERE id = ? AND environment = ? AND status = 'live'", args: [c.id as string, env] };
    let ended = false;
    if (await hasTable("campaign_refund_cases")) {
      try { await executeBatch([statement, requireChangedRow, missedGoalMarker(String(c.id), env)]); ended = true; }
      catch (err) { if (!isAtomicAbort(err)) throw err; }
    } else ended = !!(await db.execute(statement)).rowsAffected;
    if (ended) {
      out.ended += 1;
      await settleEnded(String(c.id));
    }
  }
  if (!(await paymentSafetyReady())) return out;
  const pending = (await db.execute({ sql: "SELECT id FROM donations WHERE status = 'pending' AND environment = ? AND method IN ('momo','card') ORDER BY updated_at LIMIT 100", args: [env] })).rows as Row[];
  for (const d of pending) {
    await finalizeDonation(String(d.id)).catch((err) => console.error("Campaign donation reconciliation failed:", d.id, err));
    await db.execute({ sql: "UPDATE donations SET updated_at = datetime('now') WHERE id = ? AND status = 'pending' AND environment = ?", args: [d.id as string, env] });
  }
  // Old pending wallet records lack proof of the debit. Do not mint a refund.
  // These require operator reconciliation of the legacy wallet ledger.
  const missed = (await db.execute({ sql: "SELECT id FROM causes WHERE environment = ? AND status IN ('ended','closed') AND funding_mode = 'all_or_nothing' AND raised_ugx < goal_ugx AND released_ugx = 0 AND NOT EXISTS (SELECT 1 FROM campaign_refund_cases WHERE cause_id = causes.id) LIMIT 100", args: [env] })).rows as Row[];
  for (const c of missed) await settleEnded(String(c.id)).catch(err => console.error("Campaign missed goal reconciliation failed:", c.id, err));
  const cases = (await db.execute({ sql: "SELECT DISTINCT r.cause_id FROM campaign_refund_cases r JOIN donations d ON d.cause_id = r.cause_id AND d.environment = r.environment LEFT JOIN campaign_refund_intents i ON i.donation_id = d.id WHERE r.environment = ? AND d.status = 'successful' AND i.donation_id IS NULL LIMIT 100", args: [env] })).rows as Row[];
  for (const c of cases) {
    await settleEnded(String(c.cause_id)).catch(err => console.error("Campaign refund case reconciliation failed:", c.cause_id, err));
  }
  const refunds = (await db.execute({ sql: "SELECT d.*, r.reason FROM campaign_refund_intents r JOIN donations d ON d.id = r.donation_id WHERE r.environment = ? AND r.state IN ('requested','pending') AND d.status = 'successful' ORDER BY r.updated_at LIMIT 100", args: [env] })).rows as Row[];
  for (const d of refunds) {
    if (await refundDonation(d, String(d.reason)).catch((err) => { console.error("Campaign refund reconciliation failed:", d.id, err); return false; })) out.refunded++;
    await db.execute({ sql: "UPDATE campaign_refund_intents SET updated_at = datetime('now') WHERE donation_id = ? AND state IN ('requested','pending') AND environment = ?", args: [d.id as string, env] });
  }
  return out;
}
