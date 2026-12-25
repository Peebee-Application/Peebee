import { hasLiveAuthorization } from "../sacco-live/authorization.js";
import type { Hono, Context } from "hono";
import { z } from "zod";
import { db, executeBatch, requireChangedRow, type DbStatement } from "../db/client.js";
import { inPractice } from "../db/practice-context.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { requirePermission } from "../admin/permissions.js";
import { logActivity } from "../admin/activity.js";
import { getPlatformEnvironment, getSetting, setSetting, type PlatformEnvironment } from "../lib/settings.js";
import { hasTable, tablesExist } from "../lib/schema.js";
import { newId } from "../lib/ids.js";
import { sendPushToUser } from "../lib/webpush.js";
import { sendSms, smsIsReal, configuredSmsProvider } from "../lib/sms-gateway.js";
import { hasPeebeeRole } from "../auth/roles.js";
import { postLedgerTransaction, type LedgerAccountRef } from "../ledger/service.js";
import { isAtomicAbort, primaryWalletMovementStatements } from "../wallet/service.js";
import { personalWalletIsActive } from "../wallet/personal-wallet.js";
import { requireActiveMembership, requireCircleAdmin, CircleMeetingError } from "./service.js";
import { isFinanceOfficer, requireFinanceOfficer, officerClause } from "./finance-governance.js";
import { cycleFor, voteLoan, wallet as walletAccount, creditGuards, atomic } from "./finance.js";
import { loanSchedule } from "./installments.js";
import { scheduleView } from "../stages/installments.js";

type Row = Record<string, unknown>;
const fail = (status: 400 | 403 | 404 | 409 | 503, code: string, message: string): never => {
  throw new CircleMeetingError(status, code, message);
};
const rows = async (sql: string, args: unknown[] = []) => (await db.execute({ sql, args: args as never[] })).rows as Row[];
const first = async (sql: string, args: unknown[] = []) => (await rows(sql, args))[0];
const st = (sql: string, ...args: unknown[]): DbStatement => ({ sql, args });
const user = (c: Context) => c.get("user").sub as string;
const cid = (c: Context) => c.req.param("circleId")!;
const cy = (c: Context) => c.req.param("cycleId")!;

export const circleOptionalSettingKeys = {
  repayment_reminders: "clarion_circle_repayment_reminders_enabled",
  default_tracking: "clarion_circle_default_tracking_enabled",
  social_fund: "clarion_circle_social_fund_enabled",
  geo_enrollment: "clarion_circle_geo_enrollment_enabled",
  offline_loan_approval: "clarion_circle_offline_loan_approval_enabled",
  live_sms: "clarion_circle_live_sms_enabled",
  live_ussd: "clarion_circle_live_ussd_enabled",
} as const;

export type CircleOptionalFeatureKey = keyof typeof circleOptionalSettingKeys;

export async function circleLiveFinanceAllowed(env?: PlatformEnvironment): Promise<boolean> {
  const environment = env ?? (await getPlatformEnvironment());
  if (environment === "sandbox") return true;
  return (await getSetting("clarion_circle_finance_live_enabled")) === "1" && await hasLiveAuthorization("circle_finance");
}

export async function optionalSchemaReady(): Promise<boolean> {
  return tablesExist([
    "clarion_circle_repayment_reminder_prefs",
    "sacco_repayment_reminder_log",
    "clarion_circle_loan_default_cases",
    "clarion_circle_loan_default_votes",
    "clarion_circle_social_fund_entries",
    "clarion_circle_social_fund_votes",
    "clarion_circle_geo_profiles",
    "clarion_circle_field_enrollments",
    "clarion_circle_offline_loan_approvals",
    "sacco_sms_delivery_log",
  ]);
}

export async function getCircleOptionalFlags(): Promise<Record<CircleOptionalFeatureKey, boolean>> {
  const entries = await Promise.all(
    (Object.keys(circleOptionalSettingKeys) as CircleOptionalFeatureKey[]).map(async (k) => [
      k,
      (await getSetting(circleOptionalSettingKeys[k])) === "1",
    ]),
  );
  return Object.fromEntries(entries) as Record<CircleOptionalFeatureKey, boolean>;
}

async function requireOptionalEnabled(feature: CircleOptionalFeatureKey, tableName: string) {
  if (inPractice()) fail(409, "practice_only", "Simulated Practice cannot access persistent Circle records.");
  if (!(await hasTable(tableName))) fail(503, "migration_pending", "Apply migration 0293 before enabling this optional feature.");
  const environment = await getPlatformEnvironment();
  if (environment === "live" && !(await circleLiveFinanceAllowed(environment))) {
    fail(503, "live_finance_off", "Live Circle finance is disabled.");
  }
  if ((await getSetting(circleOptionalSettingKeys[feature])) !== "1") {
    fail(403, "feature_disabled", "This optional Circle feature is disabled by Admin.");
  }
  return environment;
}

const wrap = (fn: (c: Context) => Promise<unknown>) => async (c: Context) => {
  try {
    return c.json((await fn(c)) as never);
  } catch (e) {
    if (e instanceof CircleMeetingError) return c.json({ error: e.message, code: e.code }, e.status);
    if (e instanceof z.ZodError) return c.json({ error: "Invalid request" }, 400);
    throw e;
  }
};

async function body<S extends z.ZodType>(c: Context, schema: S): Promise<z.infer<S>> {
  return schema.parse(await c.req.json().catch(() => ({})));
}

const socialAccount = (circleId: string, environment: PlatformEnvironment): LedgerAccountRef => ({
  ownerType: "platform",
  ownerId: "platform",
  purpose: `clarion-circle-social:${circleId}`,
  environment,
});

const activeOfficerGuard = (circleId: string, actor: string): DbStatement =>
  st(
    `SELECT CASE WHEN EXISTS(SELECT 1 FROM clarion_circle_members m JOIN clarion_circles c ON c.id=m.circle_id WHERE m.circle_id=? AND m.user_id=? AND m.status='active' AND c.status='active' AND ${officerClause("m")}) THEN 1 ELSE json_extract('{}','abort_atomic_write') END`,
    circleId,
    actor,
  );

const activeMemberGuard = (circleId: string, actor: string): DbStatement =>
  st(
    `SELECT CASE WHEN EXISTS(SELECT 1 FROM clarion_circle_members m JOIN clarion_circles c ON c.id=m.circle_id WHERE m.circle_id=? AND m.user_id=? AND m.status='active' AND c.status='active') THEN 1 ELSE json_extract('{}','abort_atomic_write') END`,
    circleId,
    actor,
  );

const PRIVACY_SAFE_SMS: Record<string, string> = {
  payment_update: "Peebee: A private payment update is ready. Sign in to Peebee to review it.",
  loan_update: "Peebee: A private Circle loan update is ready. Sign in to Peebee to review it.",
  repayment_reminder: "Peebee: You have an upcoming or overdue repayment reminder. Sign in to Peebee to view details.",
  meeting_reminder: "Peebee: You have an upcoming Circle meeting reminder. Sign in to Peebee to check your schedule.",
  circle_action: "Peebee: A private Circle action may need your attention. Sign in to Peebee to review.",
};

export function registerCircleOptionalFeatureRoutes(app: Hono) {
  // ── 1. Automated Loan Repayment Reminders (member preferences) ──
  app.get(
    "/clarion/circles/:circleId/repayment-reminders/preferences",
    requireAuth,
    wrap(async (c) => {
      const circleId = cid(c);
      const actor = user(c);
      await requireActiveMembership(circleId, actor);
      const ready = await hasTable("clarion_circle_repayment_reminder_prefs");
      const featureOn = (await getSetting(circleOptionalSettingKeys.repayment_reminders)) === "1";
      const liveOk = await circleLiveFinanceAllowed();
      if (!ready) return { available: false, enabled: false, leadDays: 3, recent: [] };
      const pref = await first(
        "SELECT enabled, lead_days FROM clarion_circle_repayment_reminder_prefs WHERE circle_id=? AND user_id=?",
        [circleId, actor],
      );
      const recent = (await hasTable("sacco_repayment_reminder_log"))
        ? await rows(
            "SELECT id, loan_id, installment_key, window_kind, channel, status, created_at FROM sacco_repayment_reminder_log WHERE scope='circle' AND entity_id=? AND user_id=? ORDER BY created_at DESC LIMIT 20",
            [circleId, actor],
          )
        : [];
      return {
        available: featureOn && liveOk,
        enabled: Number(pref?.enabled ?? 0) === 1,
        leadDays: Number(pref?.lead_days ?? 3),
        recent,
      };
    }),
  );

  app.put(
    "/clarion/circles/:circleId/repayment-reminders/preferences",
    requireAuth,
    wrap(async (c) => {
      const circleId = cid(c);
      const actor = user(c);
      await requireOptionalEnabled("repayment_reminders", "clarion_circle_repayment_reminder_prefs");
      await requireActiveMembership(circleId, actor);
      const input = await body(c, z.object({ enabled: z.boolean(), leadDays: z.number().int().min(1).max(14) }).strict());
      await db.execute({
        sql: `INSERT INTO clarion_circle_repayment_reminder_prefs(circle_id, user_id, enabled, lead_days)
              VALUES(?,?,?,?)
              ON CONFLICT(circle_id, user_id) DO UPDATE SET enabled=excluded.enabled, lead_days=excluded.lead_days, updated_at=datetime('now')`,
        args: [circleId, actor, input.enabled ? 1 : 0, input.leadDays],
      });
      return { ok: true, enabled: input.enabled, leadDays: input.leadDays };
    }),
  );

  // ── 2. Loan Default Marking, Restructuring & Bad-Debt Write-Off (2-officer independent review) ──
  app.get(
    "/clarion/circles/:circleId/finance/:cycleId/default-cases",
    requireAuth,
    wrap(async (c) => {
      const circleId = cid(c);
      const cycleId = cy(c);
      const actor = user(c);
      const ctx = await cycleFor(circleId, cycleId, actor, false, true);
      if (!(await hasTable("clarion_circle_loan_default_cases"))) {
        return { available: false, cases: [] };
      }
      const isOfficer = ctx.member.role === "admin";
      const enabled = (await getSetting(circleOptionalSettingKeys.default_tracking)) === "1";
      const cases = await rows(
        `SELECT dc.*, l.user_id AS borrower_id, l.amount AS loan_amount, l.interest_amount, l.repaid,
          (SELECT COUNT(*) FROM clarion_circle_loan_default_votes v WHERE v.case_id=dc.id AND v.decision='approve') AS approve_votes,
          (SELECT COUNT(*) FROM clarion_circle_loan_default_votes v WHERE v.case_id=dc.id AND v.decision='reject') AS reject_votes
         FROM clarion_circle_loan_default_cases dc
         JOIN clarion_circle_loans l ON l.id=dc.loan_id
         WHERE dc.circle_id=? AND dc.cycle_id=? AND dc.environment=? AND (?=1 OR l.user_id=?)
         ORDER BY dc.created_at DESC LIMIT 100`,
        [circleId, cycleId, ctx.environment, isOfficer ? 1 : 0, actor],
      );
      return { available: enabled, isOfficer, cases };
    }),
  );

  app.post(
    "/clarion/circles/:circleId/finance/:cycleId/default-cases",
    requireAuth,
    wrap(async (c) => {
      const circleId = cid(c);
      const cycleId = cy(c);
      const actor = user(c);
      await requireOptionalEnabled("default_tracking", "clarion_circle_loan_default_cases");
      const ctx = await cycleFor(circleId, cycleId, actor, true);
      const input = await body(
        c,
        z
          .object({
            loanId: z.string().min(1).max(100),
            kind: z.enum(["mark_defaulted", "restructure", "write_off"]),
            reason: z.string().trim().min(5).max(500),
            recoveryNote: z.string().trim().max(500).optional(),
          })
          .strict(),
      );
      const loan = await first(
        "SELECT id, user_id, status FROM clarion_circle_loans WHERE id=? AND cycle_id=?",
        [input.loanId, cycleId],
      );
      if (!loan || loan.status !== "disbursed") fail(404, "loan_not_eligible", "Only an active disbursed loan can enter default review.");
      if (loan.user_id === actor) fail(403, "self_review_forbidden", "Borrowers cannot propose default or write-off actions on their own loan.");
      const id = newId("cldef");
      await atomic([
        activeOfficerGuard(circleId, actor),
        st(
          `INSERT INTO clarion_circle_loan_default_cases(id, circle_id, cycle_id, loan_id, environment, kind, proposed_by, reason, recovery_note)
           VALUES(?,?,?,?,?,?,?,?,?)`,
          id,
          circleId,
          cycleId,
          input.loanId,
          ctx.environment,
          input.kind,
          actor,
          input.reason,
          input.recoveryNote ?? null,
        ),
        st(
          "INSERT INTO clarion_circle_loan_default_votes(case_id, user_id, decision) VALUES(?,?,'approve')",
          id,
          actor,
        ),
      ]);
      return { id, status: "proposed", approveVotes: 1 };
    }),
  );

  app.post(
    "/clarion/circles/:circleId/finance/:cycleId/default-cases/:caseId/vote",
    requireAuth,
    wrap(async (c) => {
      const circleId = cid(c);
      const cycleId = cy(c);
      const caseId = c.req.param("caseId")!;
      const actor = user(c);
      await requireOptionalEnabled("default_tracking", "clarion_circle_loan_default_cases");
      const ctx = await cycleFor(circleId, cycleId, actor, true);
      const { decision } = await body(c, z.object({ decision: z.enum(["approve", "reject"]) }).strict());
      const dc = await first(
        `SELECT dc.*, l.user_id AS borrower_id
         FROM clarion_circle_loan_default_cases dc
         JOIN clarion_circle_loans l ON l.id=dc.loan_id
         WHERE dc.id=? AND dc.circle_id=? AND dc.cycle_id=? AND dc.environment=?`,
        [caseId, circleId, cycleId, ctx.environment],
      );
      if (!dc) fail(404, "default_case_missing", "Default review case not found.");
      if (dc.borrower_id === actor) fail(403, "self_review_forbidden", "Borrowers cannot vote on their own default case.");
      if (dc.status !== "proposed") return { id: caseId, status: dc.status };

      await atomic([
        activeOfficerGuard(circleId, actor),
        st(
          "INSERT OR IGNORE INTO clarion_circle_loan_default_votes(case_id, user_id, decision) VALUES(?,?,?)",
          caseId,
          actor,
          decision,
        ),
      ]);

      const counts = await first(
        `SELECT
           SUM(CASE WHEN v.decision='approve' THEN 1 ELSE 0 END) AS approvals,
           SUM(CASE WHEN v.decision='reject' THEN 1 ELSE 0 END) AS rejections
         FROM clarion_circle_loan_default_votes v
         JOIN clarion_circle_members m ON m.circle_id=? AND m.user_id=v.user_id AND m.status='active' AND ${officerClause("m")}
         WHERE v.case_id=? AND v.user_id<>?`,
        [circleId, caseId, dc.borrower_id],
      );
      const approvals = Number(counts?.approvals ?? 0);
      const rejections = Number(counts?.rejections ?? 0);
      let status = "proposed";
      if (approvals >= 2) status = "approved";
      else if (rejections >= 2) status = "rejected";
      if (status !== "proposed") {
        await db.execute({
          sql: "UPDATE clarion_circle_loan_default_cases SET status=?, resolved_at=datetime('now') WHERE id=? AND status='proposed'",
          args: [status, caseId],
        });
      }
      return { id: caseId, status, approvals, rejections };
    }),
  );

  // ── 3. Separate Social / Welfare / Emergency Fund Pot (isolated from share savings) ──
  app.get(
    "/clarion/circles/:circleId/social-fund",
    requireAuth,
    wrap(async (c) => {
      const circleId = cid(c);
      const actor = user(c);
      await requireActiveMembership(circleId, actor);
      const ready = await hasTable("clarion_circle_social_fund_entries");
      const enabled = (await getSetting(circleOptionalSettingKeys.social_fund)) === "1";
      const environment = await getPlatformEnvironment();
      const liveOk = await circleLiveFinanceAllowed(environment);
      if (!ready) return { available: false, balanceUgx: 0, entries: [], isOfficer: false };
      const isOfficer = await isFinanceOfficer(circleId, actor);
      const totals = await first(
        `SELECT
           COALESCE(SUM(CASE WHEN kind='contribution' AND status='confirmed' THEN amount_ugx ELSE 0 END), 0)
           - COALESCE(SUM(CASE WHEN kind='grant' AND status='paid' THEN amount_ugx ELSE 0 END), 0) AS balance
         FROM clarion_circle_social_fund_entries
         WHERE circle_id=? AND environment=?`,
        [circleId, environment],
      );
      const entries = await rows(
        `SELECT e.*,
           (SELECT COUNT(*) FROM clarion_circle_social_fund_votes v WHERE v.entry_id=e.id AND v.decision='approve') AS approve_votes,
           (SELECT COUNT(*) FROM clarion_circle_social_fund_votes v WHERE v.entry_id=e.id AND v.decision='reject') AS reject_votes
         FROM clarion_circle_social_fund_entries e
         WHERE e.circle_id=? AND e.environment=? AND (?=1 OR e.user_id=?)
         ORDER BY e.created_at DESC LIMIT 100`,
        [circleId, environment, isOfficer ? 1 : 0, actor],
      );
      return {
        available: enabled && liveOk,
        balanceUgx: Math.max(0, Number(totals?.balance ?? 0)),
        isOfficer,
        entries,
      };
    }),
  );

  app.post(
    "/clarion/circles/:circleId/social-fund/contribute",
    requireAuth,
    wrap(async (c) => {
      const circleId = cid(c);
      const actor = user(c);
      const environment = await requireOptionalEnabled("social_fund", "clarion_circle_social_fund_entries");
      await requireActiveMembership(circleId, actor);
      const input = await body(
        c,
        z
          .object({
            amountUgx: z.number().int().positive().max(10_000_000),
            method: z.enum(["wallet", "external_cash"]),
            requestKey: z.string().trim().min(8).max(100),
            referenceNote: z.string().trim().min(3).max(300),
          })
          .strict(),
      );
      const prior = await first(
        "SELECT * FROM clarion_circle_social_fund_entries WHERE circle_id=? AND environment=? AND user_id=? AND request_key=?",
        [circleId, environment, actor, input.requestKey],
      );
      if (prior) {
        if (prior.kind !== "contribution" || Number(prior.amount_ugx) !== input.amountUgx || prior.method !== input.method) {
          fail(409, "idempotency_conflict", "Use a new request key for different social fund contribution details.");
        }
        return { id: prior.id, status: prior.status, replay: true };
      }

      const id = newId("csf");
      if (input.method === "external_cash") {
        await atomic([
          activeMemberGuard(circleId, actor),
          st(
            `INSERT INTO clarion_circle_social_fund_entries(id, circle_id, environment, user_id, kind, amount_ugx, method, status, request_key, reference_note, proposed_by)
             VALUES(?,?,?,?,'contribution',?,'external_cash','pending',?,?,?)`,
            id,
            circleId,
            environment,
            actor,
            input.amountUgx,
            input.requestKey,
            input.referenceNote,
            actor,
          ),
        ]);
        return { id, status: "pending", replay: false };
      }

      if (!(await personalWalletIsActive(actor))) fail(409, "wallet_inactive", "Activate your personal wallet first.");
      const debits = await primaryWalletMovementStatements({
        userId: actor,
        amount: input.amountUgx,
        environment,
        type: "order_payment",
        note: "Clarion Circle Social Fund contribution",
        idempotencyKey: `circle:social_contrib:${id}`,
      });
      if (!debits) fail(409, "wallet_inactive", "Activate your personal wallet first.");
      try {
        await postLedgerTransaction({
          kind: "clarion_circle_social_contribution",
          idempotencyKey: `circle:social_contrib:${id}`,
          environment,
          referenceType: "clarion_circle_social_fund",
          referenceId: circleId,
          actorId: actor,
          postings: [
            { ...socialAccount(circleId, environment), amount: input.amountUgx },
            { ...walletAccount(actor, environment), amount: -input.amountUgx },
          ],
          additionalStatements: [
            activeMemberGuard(circleId, actor),
            st(
              `INSERT INTO clarion_circle_social_fund_entries(id, circle_id, environment, user_id, kind, amount_ugx, method, status, request_key, reference_note, proposed_by, resolved_at)
               VALUES(?,?,?,?,'contribution',?,'wallet','confirmed',?,?,?,datetime('now'))`,
              id,
              circleId,
              environment,
              actor,
              input.amountUgx,
              input.requestKey,
              input.referenceNote,
              actor,
            ),
            ...(debits ?? []),
          ],
        });
      } catch (err) {
        if (isAtomicAbort(err)) fail(409, "insufficient_funds", "Insufficient wallet balance or membership changed.");
        throw err;
      }
      return { id, status: "confirmed", replay: false };
    }),
  );

  app.post(
    "/clarion/circles/:circleId/social-fund/grants",
    requireAuth,
    wrap(async (c) => {
      const circleId = cid(c);
      const actor = user(c);
      const environment = await requireOptionalEnabled("social_fund", "clarion_circle_social_fund_entries");
      await requireFinanceOfficer(circleId, actor);
      const input = await body(
        c,
        z
          .object({
            beneficiaryUserId: z.string().min(1).max(100),
            amountUgx: z.number().int().positive().max(10_000_000),
            method: z.enum(["wallet", "external_cash"]),
            requestKey: z.string().trim().min(8).max(100),
            referenceNote: z.string().trim().min(5).max(300),
          })
          .strict(),
      );
      if (input.beneficiaryUserId === actor) {
        fail(403, "self_grant_forbidden", "Another finance officer must propose a welfare grant for you.");
      }
      const id = newId("csg");
      await atomic([
        activeOfficerGuard(circleId, actor),
        activeMemberGuard(circleId, input.beneficiaryUserId),
        st(
          `INSERT INTO clarion_circle_social_fund_entries(id, circle_id, environment, user_id, kind, amount_ugx, method, status, request_key, reference_note, proposed_by)
           VALUES(?,?,?,?,'grant',?,?,'pending',?,?,?)`,
          id,
          circleId,
          environment,
          input.beneficiaryUserId,
          input.amountUgx,
          input.method,
          input.requestKey,
          input.referenceNote,
          actor,
        ),
        st("INSERT INTO clarion_circle_social_fund_votes(entry_id, user_id, decision) VALUES(?,?,'approve')", id, actor),
      ]);
      return { id, status: "pending", approveVotes: 1 };
    }),
  );

  app.post(
    "/clarion/circles/:circleId/social-fund/entries/:entryId/vote",
    requireAuth,
    wrap(async (c) => {
      const circleId = cid(c);
      const entryId = c.req.param("entryId")!;
      const actor = user(c);
      const environment = await requireOptionalEnabled("social_fund", "clarion_circle_social_fund_entries");
      await requireFinanceOfficer(circleId, actor);
      const { decision } = await body(c, z.object({ decision: z.enum(["approve", "reject"]) }).strict());
      const entry = await first(
        "SELECT * FROM clarion_circle_social_fund_entries WHERE id=? AND circle_id=? AND environment=?",
        [entryId, circleId, environment],
      );
      if (!entry) fail(404, "social_entry_missing", "Social fund entry not found.");
      if (entry.user_id === actor) fail(403, "self_review_forbidden", "Another finance officer must review your own social fund entry.");
      if (entry.status !== "pending") return { id: entryId, status: entry.status };

      // External cash contribution confirmation needs 1 independent officer
      if (entry.kind === "contribution" && entry.method === "external_cash") {
        const nextStatus = decision === "approve" ? "confirmed" : "rejected";
        await atomic([
          activeOfficerGuard(circleId, actor),
          st("INSERT OR IGNORE INTO clarion_circle_social_fund_votes(entry_id, user_id, decision) VALUES(?,?,?)", entryId, actor, decision),
          st(
            "UPDATE clarion_circle_social_fund_entries SET status=?, resolved_at=datetime('now') WHERE id=? AND status='pending'",
            nextStatus,
            entryId,
          ),
          requireChangedRow,
        ]);
        return { id: entryId, status: nextStatus };
      }

      // Welfare grants require 2 independent active finance officers
      await atomic([
        activeOfficerGuard(circleId, actor),
        st("INSERT OR IGNORE INTO clarion_circle_social_fund_votes(entry_id, user_id, decision) VALUES(?,?,?)", entryId, actor, decision),
      ]);
      const counts = await first(
        `SELECT
           SUM(CASE WHEN v.decision='approve' THEN 1 ELSE 0 END) AS approvals,
           SUM(CASE WHEN v.decision='reject' THEN 1 ELSE 0 END) AS rejections
         FROM clarion_circle_social_fund_votes v
         JOIN clarion_circle_members m ON m.circle_id=? AND m.user_id=v.user_id AND m.status='active' AND ${officerClause("m")}
         WHERE v.entry_id=? AND v.user_id<>?`,
        [circleId, entryId, entry.user_id],
      );
      const approvals = Number(counts?.approvals ?? 0);
      const rejections = Number(counts?.rejections ?? 0);
      if (rejections >= 2) {
        await db.execute({
          sql: "UPDATE clarion_circle_social_fund_entries SET status='rejected', resolved_at=datetime('now') WHERE id=? AND status='pending'",
          args: [entryId],
        });
        return { id: entryId, status: "rejected", approvals, rejections };
      }
      if (approvals < 2) return { id: entryId, status: "pending", approvals, rejections };

      const amountUgx = Number(entry.amount_ugx);
      const beneficiary = String(entry.user_id);
      const balanceGuard = st(
        `SELECT CASE WHEN (
           COALESCE((SELECT SUM(amount_ugx) FROM clarion_circle_social_fund_entries WHERE circle_id=? AND environment=? AND kind='contribution' AND status='confirmed' AND method=?), 0)
           - COALESCE((SELECT SUM(amount_ugx) FROM clarion_circle_social_fund_entries WHERE circle_id=? AND environment=? AND kind='grant' AND status='paid' AND method=?), 0)
         ) >= ? THEN 1 ELSE json_extract('{}','abort_atomic_write') END`,
        circleId,
        environment,
        entry.method,
        circleId,
        environment,
        entry.method,
        amountUgx,
      );

      if (entry.method === "external_cash") {
        await atomic([
          activeOfficerGuard(circleId, actor),
          balanceGuard,
          st("UPDATE clarion_circle_social_fund_entries SET status='paid', resolved_at=datetime('now') WHERE id=? AND status='pending'", entryId),
          requireChangedRow,
        ]);
        return { id: entryId, status: "paid", approvals, rejections };
      }

      const guards = await creditGuards(beneficiary, environment, amountUgx);
      const credits = await primaryWalletMovementStatements({
        userId: beneficiary,
        amount: amountUgx,
        environment,
        type: "adjustment",
        note: "Clarion Circle Social Fund emergency grant",
        idempotencyKey: `circle:social_grant:${entryId}`,
      });
      if (!credits) fail(409, "wallet_inactive", "Recipient needs an active wallet.");
      try {
        await postLedgerTransaction({
          kind: "clarion_circle_social_grant",
          idempotencyKey: `circle:social_grant:${entryId}`,
          environment,
          referenceType: "clarion_circle_social_fund",
          referenceId: circleId,
          actorId: actor,
          postings: [
            { ...socialAccount(circleId, environment), amount: -amountUgx },
            { ...walletAccount(beneficiary, environment), amount: amountUgx },
          ],
          additionalStatements: [
            activeOfficerGuard(circleId, actor),
            ...guards,
            balanceGuard,
            st("UPDATE clarion_circle_social_fund_entries SET status='paid', resolved_at=datetime('now') WHERE id=? AND status='pending'", entryId),
            requireChangedRow,
            ...(credits ?? []),
          ],
        });
      } catch (err) {
        if (isAtomicAbort(err)) fail(409, "insufficient_social_fund", "Insufficient digital social fund balance or state changed.");
        throw err;
      }
      return { id: entryId, status: "paid", approvals, rejections };
    }),
  );

  // ── 4. Geographic & Field-Agent Enrollment on Clarion Circles (phone-private) ──
  app.get(
    "/clarion/circles/:circleId/geo-profile",
    requireAuth,
    wrap(async (c) => {
      const circleId = cid(c);
      const actor = user(c);
      await requireActiveMembership(circleId, actor);
      const ready = await hasTable("clarion_circle_geo_profiles");
      const enabled = (await getSetting(circleOptionalSettingKeys.geo_enrollment)) === "1";
      const profile = ready
        ? await first("SELECT * FROM clarion_circle_geo_profiles WHERE circle_id=?", [circleId])
        : null;
      return { available: ready && enabled, profile: profile ?? null };
    }),
  );

  app.put(
    "/clarion/circles/:circleId/geo-profile",
    requireAuth,
    wrap(async (c) => {
      const circleId = cid(c);
      const actor = user(c);
      await requireOptionalEnabled("geo_enrollment", "clarion_circle_geo_profiles");
      await requireCircleAdmin(circleId, actor);
      const input = await body(
        c,
        z
          .object({
            district: z.string().trim().min(2).max(80),
            subcounty: z.string().trim().max(80).optional().nullable(),
            parish: z.string().trim().max(80).optional().nullable(),
            villageNote: z.string().trim().max(120).optional().nullable(),
            fieldAgentName: z.string().trim().max(80).optional().nullable(),
            fieldAgentCode: z.string().trim().max(40).optional().nullable(),
          })
          .strict(),
      );
      await db.execute({
        sql: `INSERT INTO clarion_circle_geo_profiles(circle_id, district, subcounty, parish, village_note, field_agent_name, field_agent_code, updated_by)
              VALUES(?,?,?,?,?,?,?,?)
              ON CONFLICT(circle_id) DO UPDATE SET
                district=excluded.district, subcounty=excluded.subcounty, parish=excluded.parish,
                village_note=excluded.village_note, field_agent_name=excluded.field_agent_name,
                field_agent_code=excluded.field_agent_code, updated_by=excluded.updated_by, updated_at=datetime('now')`,
        args: [
          circleId,
          input.district,
          input.subcounty ?? null,
          input.parish ?? null,
          input.villageNote ?? null,
          input.fieldAgentName ?? null,
          input.fieldAgentCode ?? null,
          actor,
        ],
      });
      return { ok: true };
    }),
  );

  app.get(
    "/clarion/circles/:circleId/field-enrollments",
    requireAuth,
    wrap(async (c) => {
      const circleId = cid(c);
      const actor = user(c);
      await requireCircleAdmin(circleId, actor);
      const ready = await hasTable("clarion_circle_field_enrollments");
      const enabled = (await getSetting(circleOptionalSettingKeys.geo_enrollment)) === "1";
      const environment = await getPlatformEnvironment();
      if (!ready) return { available: false, enrollments: [] };
      const enrollments = await rows(
        `SELECT fe.id, fe.district, fe.subcounty, fe.parish, fe.village_note, fe.field_agent_code,
                fe.status, fe.review_note, fe.created_at, fe.reviewed_at, fe.submitted_by = ? AS submitted_by_me,
                COALESCE(u.name, 'Peebee member') AS target_name
         FROM clarion_circle_field_enrollments fe
         JOIN users u ON u.id=fe.target_id
         WHERE fe.circle_id=? AND fe.environment=?
         ORDER BY fe.created_at DESC LIMIT 100`,
        [actor, circleId, environment],
      );
      return { available: enabled, enrollments };
    }),
  );

  app.post(
    "/clarion/circles/:circleId/field-enrollments",
    requireAuth,
    wrap(async (c) => {
      const circleId = cid(c);
      const actor = user(c);
      const environment = await requireOptionalEnabled("geo_enrollment", "clarion_circle_field_enrollments");
      await requireCircleAdmin(circleId, actor);
      const input = await body(
        c,
        z
          .object({
            accountCode: z.string().trim().min(3).max(80).transform((v) => v.toUpperCase()),
            district: z.string().trim().min(2).max(80),
            subcounty: z.string().trim().max(80).optional().nullable(),
            parish: z.string().trim().max(80).optional().nullable(),
            villageNote: z.string().trim().max(120).optional().nullable(),
            fieldAgentCode: z.string().trim().max(40).optional().nullable(),
          })
          .strict(),
      );
      const target = await first("SELECT id FROM users WHERE account_code=? AND status='active'", [input.accountCode]);
      if (!target || target.id === actor || !(await hasPeebeeRole(String(target.id), "customer"))) {
        fail(404, "prospect_missing", "No eligible Peebee customer account found for that account code.");
      }
      const hash = Array.from(
        new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input.accountCode))),
        (n) => n.toString(16).padStart(2, "0"),
      ).join("");
      const id = newId("cgeo");
      await db.execute({
        sql: `INSERT INTO clarion_circle_field_enrollments(id, circle_id, environment, submitted_by, target_id, account_code_hash, district, subcounty, parish, village_note, field_agent_code)
              VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
        args: [
          id,
          circleId,
          environment,
          actor,
          String(target.id),
          hash,
          input.district,
          input.subcounty ?? null,
          input.parish ?? null,
          input.villageNote ?? null,
          input.fieldAgentCode ?? null,
        ],
      });
      return { id, status: "pending_review" };
    }),
  );

  app.post(
    "/clarion/circles/:circleId/field-enrollments/:id/review",
    requireAuth,
    wrap(async (c) => {
      const circleId = cid(c);
      const id = c.req.param("id")!;
      const actor = user(c);
      const environment = await requireOptionalEnabled("geo_enrollment", "clarion_circle_field_enrollments");
      await requireFinanceOfficer(circleId, actor);
      const input = await body(
        c,
        z.object({ decision: z.enum(["invite", "reject"]), note: z.string().trim().min(3).max(200) }).strict(),
      );
      const fe = await first(
        "SELECT * FROM clarion_circle_field_enrollments WHERE id=? AND circle_id=? AND environment=? AND status='pending_review'",
        [id, circleId, environment],
      );
      if (!fe) fail(404, "enrollment_missing", "Pending field enrollment not found.");
      if (fe.submitted_by === actor || fe.target_id === actor) {
        fail(403, "independent_review", "Another finance officer must review this field enrollment.");
      }
      if (input.decision === "reject") {
        await atomic([
          activeOfficerGuard(circleId, actor),
          st(
            "UPDATE clarion_circle_field_enrollments SET status='rejected', reviewed_by=?, review_note=?, reviewed_at=datetime('now') WHERE id=? AND status='pending_review'",
            actor,
            input.note,
            id,
          ),
          requireChangedRow,
        ]);
        return { id, status: "rejected" };
      }
      const inviteId = newId("cfi");
      await atomic([
        activeOfficerGuard(circleId, actor),
        st(
          `INSERT INTO clarion_circle_member_invitations(id, circle_id, inviter_id, target_id, role)
           SELECT ?,?,?,?,'member' WHERE NOT EXISTS(SELECT 1 FROM clarion_circle_members WHERE circle_id=? AND user_id=? AND status='active')`,
          inviteId,
          circleId,
          fe.submitted_by,
          fe.target_id,
          circleId,
          fe.target_id,
        ),
        requireChangedRow,
        st(
          "UPDATE clarion_circle_field_enrollments SET status='invited', reviewed_by=?, review_note=?, invitation_id=?, reviewed_at=datetime('now') WHERE id=? AND status='pending_review'",
          actor,
          input.note,
          inviteId,
          id,
        ),
        requireChangedRow,
      ]);
      return { id, status: "invited", invitationId: inviteId };
    }),
  );

  // ── 5. Optional Offline Loan Approvals (staged attestations only; never disburse offline) ──
  app.post(
    "/clarion/circles/:circleId/finance/:cycleId/offline-loan-approvals/sync",
    requireAuth,
    wrap(async (c) => {
      const circleId = cid(c);
      const cycleId = cy(c);
      const actor = user(c);
      const environment = await requireOptionalEnabled("offline_loan_approval", "clarion_circle_offline_loan_approvals");
      const input = await body(
        c,
        z
          .object({
            clientUuid: z.string().uuid(),
            loanId: z.string().min(1).max(100),
            decision: z.enum(["approve", "decline"]),
          })
          .strict(),
      );
      const prior = await first(
        "SELECT * FROM clarion_circle_offline_loan_approvals WHERE circle_id=? AND environment=? AND officer_id=? AND client_uuid=?",
        [circleId, environment, actor, input.clientUuid],
      );
      if (prior) {
        if (prior.cycle_id !== cycleId || prior.loan_id !== input.loanId || prior.decision !== input.decision) {
          fail(409, "offline_conflict", "Offline approval UUID already used with different data.");
        }
        return { id: prior.id, status: prior.status, replay: true };
      }

      const id = newId("cola");
      try {
        // Verify current active finance mandate and apply online vote; never disburse offline.
        await requireFinanceOfficer(circleId, actor);
        await voteLoan(circleId, cycleId, actor, input.loanId, input.decision);
        await db.execute({
          sql: `INSERT INTO clarion_circle_offline_loan_approvals(id, circle_id, cycle_id, loan_id, environment, officer_id, client_uuid, decision, status)
                VALUES(?,?,?,?,?,?,?,?,'applied')`,
          args: [id, circleId, cycleId, input.loanId, environment, actor, input.clientUuid, input.decision],
        });
        return { id, status: "applied", replay: false, disbursed: false };
      } catch (err) {
        const reason = err instanceof Error ? err.message.slice(0, 200) : "Offline approval rejected";
        await db.execute({
          sql: `INSERT OR IGNORE INTO clarion_circle_offline_loan_approvals(id, circle_id, cycle_id, loan_id, environment, officer_id, client_uuid, decision, status, rejection_reason)
                VALUES(?,?,?,?,?,?,?,?,'rejected',?)`,
          args: [id, circleId, cycleId, input.loanId, environment, actor, input.clientUuid, input.decision, reason],
        });
        throw err;
      }
    }),
  );

  // ── 6. Live SMS & USSD Gateway Transport (default OFF; privacy-safe) ──
  app.post(
    "/clarion/circles/:circleId/finance/:cycleId/sms-send",
    requireAuth,
    wrap(async (c) => {
      const circleId = cid(c);
      const cycleId = cy(c);
      const actor = user(c);
      await requireOptionalEnabled("live_sms", "sacco_sms_delivery_log");
      await cycleFor(circleId, cycleId, actor, true);
      const input = await body(
        c,
        z
          .object({
            memberId: z.string().min(1).max(100),
            template: z.enum(["payment_update", "loan_update", "repayment_reminder", "meeting_reminder", "circle_action"]),
          })
          .strict(),
      );
      if (!(await smsIsReal())) {
        fail(503, "sms_credentials_missing", "Configure live SMS gateway credentials in Admin before sending live SMS.");
      }
      const target = await first(
        `SELECT u.id, u.phone FROM users u
         JOIN clarion_circle_members m ON m.user_id=u.id
         WHERE m.circle_id=? AND u.id=? AND m.status='active' AND u.phone IS NOT NULL AND u.phone_verified_at IS NOT NULL`,
        [circleId, input.memberId],
      );
      if (!target || !target.phone) {
        fail(404, "recipient_no_verified_phone", "Recipient has no verified phone number for SMS delivery.");
      }
      const text = PRIVACY_SAFE_SMS[input.template];
      const result = await sendSms(String(target.phone), text);
      const logId = newId("ssms");
      await db.execute({
        sql: `INSERT INTO sacco_sms_delivery_log(id, scope, entity_id, user_id, template, provider, status, external_id, error)
              VALUES(?,'circle',?,?,?,?,?,?,?)`,
        args: [
          logId,
          circleId,
          input.memberId,
          input.template,
          result.provider,
          result.status,
          result.status === "failed" ? null : result.externalId,
          result.status === "failed" ? result.error : null,
        ],
      });
      return { id: logId, status: result.status, provider: result.provider };
    }),
  );

  // Authenticated operator USSD callback (default OFF; requires shared secret header)
  app.post("/clarion/circles/ussd/callback", async (c) => {
      if ((await getSetting(circleOptionalSettingKeys.live_ussd)) !== "1") {
        return c.text("END Clarion Circles USSD service is not enabled.", 503);
      }
      const expectedSecret = process.env.CLARION_USSD_CALLBACK_SECRET;
      const provided = c.req.header("x-clarion-ussd-secret");
      if (!expectedSecret || !provided || provided !== expectedSecret) {
        return c.text("END Unauthorized USSD gateway request.", 403);
      }
      const form = await c.req.parseBody().catch(() => ({} as Record<string, string>));
      const phoneNumber = String(form.phoneNumber ?? "").trim();
      const text = String(form.text ?? "").trim();
      if (!phoneNumber) return c.text("END Invalid phone number.", 400);
      const member = await first(
        "SELECT id, name FROM users WHERE phone=? AND status='active' AND phone_verified_at IS NOT NULL",
        [phoneNumber],
      );
      if (!member) return c.text("END No verified Peebee account found for this number.");
      if (text === "") {
        return c.text("CON Clarion Circles\n1. Check membership status\n2. Request app sign-in link\n0. Exit");
      }
      if (text === "1") {
        const count = await first(
          "SELECT COUNT(*) AS n FROM clarion_circle_members WHERE user_id=? AND status='active'",
          [member.id],
        );
        return c.text(`END Active Circles: ${Number(count?.n ?? 0)}. Open the Peebee app to view private balances or confirm transactions.`);
      }
      if (text === "2") {
        return c.text("END Open Peebee on your phone or visit app.peebee.online to review balances and approve requests.");
      }
      return c.text("END Session ended. No funds moved.");
    });

  // ── Part B: Admin Live-Mode Unlock & Optional Feature Toggles (all default OFF) ──
  const adminGate = [requireAuth, requireRole("admin"), requirePermission("settings.manage")] as const;

  app.put(
    "/admin/clarion/circle-finance/live-config",
    ...adminGate,
    wrap(async (c) => {
      const { liveEnabled } = await body(c, z.object({ liveEnabled: z.boolean() }).strict());
      if (liveEnabled && !(await hasTable("clarion_circle_cycles"))) {
        fail(503, "migration_pending", "Apply Circle finance migration 0232 before enabling Live finance.");
      }
      if (liveEnabled && !await hasLiveAuthorization("circle_finance")) fail(409,"live_authorization_required","Independent live financial authorization is required.");
      const before = (await getSetting("clarion_circle_finance_live_enabled")) === "1";
      await setSetting("clarion_circle_finance_live_enabled", liveEnabled ? "1" : "0");
      await logActivity({
        actor: c.get("user"),
        action: "clarion_circle_finance_live_config",
        summary: `Updated Clarion Circle Live finance switch (liveEnabled=${liveEnabled})`,
        before: { liveEnabled: before },
        after: { liveEnabled },
      });
      return { liveEnabled };
    }),
  );

  app.put(
    "/admin/clarion/circle-cash/live-config",
    ...adminGate,
    wrap(async (c) => {
      const { liveEnabled } = await body(c, z.object({ liveEnabled: z.boolean() }).strict());
      const ready =
        (await hasTable("clarion_circle_cash_entries")) &&
        (await hasTable("clarion_circle_cash_reconciliation"));
      if (liveEnabled && !ready) {
        fail(503, "migration_pending", "Apply Circle cash migrations 0229 and 0254 before enabling Live cash records.");
      }
      if (liveEnabled && !await hasLiveAuthorization("circle_cash")) fail(409,"live_authorization_required","Independent live cash authorization is required.");
      const before = (await getSetting("clarion_circle_cash_live_enabled")) === "1";
      await setSetting("clarion_circle_cash_live_enabled", liveEnabled ? "1" : "0");
      await logActivity({
        actor: c.get("user"),
        action: "clarion_circle_cash_live_config",
        summary: `Updated Clarion Circle Live physical cash switch (liveEnabled=${liveEnabled})`,
        before: { liveEnabled: before },
        after: { liveEnabled },
      });
      return { liveEnabled };
    }),
  );

  app.get(
    "/admin/clarion/circle-finance/optional",
    ...adminGate,
    wrap(async () => ({
      schemaReady: await optionalSchemaReady(),
      environment: await getPlatformEnvironment(),
      liveFinanceEnabled: (await getSetting("clarion_circle_finance_live_enabled")) === "1",
      smsProvider: await configuredSmsProvider(),
      smsCredentialsPresent: await smsIsReal(),
      ussdSecretPresent: Boolean(process.env.CLARION_USSD_CALLBACK_SECRET),
      flags: await getCircleOptionalFlags(),
    })),
  );

  app.put(
    "/admin/clarion/circle-finance/optional",
    ...adminGate,
    wrap(async (c) => {
      const input = await body(
        c,
        z
          .object({
            feature: z.enum([
              "repayment_reminders",
              "default_tracking",
              "social_fund",
              "geo_enrollment",
              "offline_loan_approval",
              "live_sms",
              "live_ussd",
            ]),
            enabled: z.boolean(),
          })
          .strict(),
      );
      if (input.enabled && !(await optionalSchemaReady())) {
        fail(503, "migration_pending", "Apply migration 0293 before enabling optional SACCO features.");
      }
      if (input.enabled && input.feature === "live_sms" && !(await smsIsReal())) {
        fail(409, "sms_credentials_missing", "Configure Africa's Talking or Twilio credentials before enabling Live SMS.");
      }
      if (input.enabled && input.feature === "live_ussd" && !process.env.CLARION_USSD_CALLBACK_SECRET) {
        fail(409, "ussd_secret_missing", "Set CLARION_USSD_CALLBACK_SECRET before enabling Live USSD.");
      }
      const key = circleOptionalSettingKeys[input.feature];
      const before = (await getSetting(key)) === "1";
      await setSetting(key, input.enabled ? "1" : "0");
      await logActivity({
        actor: c.get("user"),
        action: "clarion_circle_optional_feature",
        summary: `Updated Clarion Circle optional feature ${input.feature}=${input.enabled}`,
        before: { feature: input.feature, enabled: before },
        after: { feature: input.feature, enabled: input.enabled },
      });
      return { feature: input.feature, enabled: input.enabled };
    }),
  );
}

/**
 * Scheduled cron sweep for automated SACCO (Clarion Circles) & Rider RSLA loan
 * repayment reminders. Immediately no-ops when both Admin switches are OFF.
 * Never leaks balances or amounts in push or SMS notifications.
 */
export async function sweepSaccoRepaymentReminders(): Promise<{ circlesReminded: number; stagesReminded: number }> {
  const circlesOn = (await getSetting(circleOptionalSettingKeys.repayment_reminders)) === "1";
  const stagesOn = (await getSetting("vsla_repayment_reminders_enabled")) === "1";
  if (!circlesOn && !stagesOn) return { circlesReminded: 0, stagesReminded: 0 };
  if (!(await hasTable("sacco_repayment_reminder_log"))) return { circlesReminded: 0, stagesReminded: 0 };

  const today = new Date().toISOString().slice(0, 10);
  const environment = await getPlatformEnvironment();
  let circlesReminded = 0;
  let stagesReminded = 0;

  if (circlesOn && (await hasTable("clarion_circle_repayment_reminder_prefs")) && (await circleLiveFinanceAllowed(environment))) {
    const circleSmsOn = (await getSetting(circleOptionalSettingKeys.live_sms)) === "1" && (await smsIsReal());
    const prefs = await rows(
      `SELECT p.circle_id, p.user_id, p.lead_days, u.phone, u.phone_verified_at
       FROM clarion_circle_repayment_reminder_prefs p
       JOIN users u ON u.id=p.user_id
       WHERE p.enabled=1 AND u.status='active' LIMIT 200`,
    );
    for (const p of prefs) {
      const leadDays = Number(p.lead_days ?? 3);
      const cutoff = new Date(Date.now() + leadDays * 86400000).toISOString().slice(0, 10);
      const loans = await rows(
        `SELECT l.* FROM clarion_circle_loans l
         JOIN clarion_circle_cycles cy ON cy.id=l.cycle_id
         WHERE cy.circle_id=? AND cy.environment=? AND cy.status='open' AND l.user_id=? AND l.status='disbursed'`,
        [p.circle_id, environment, p.user_id],
      );
      for (const l of loans) {
        const sched = loanSchedule(l, 1);
        const dueItem = sched?.installments.find((i) => i.remaining > 0 && i.dueAt.slice(0, 10) <= cutoff);
        const fallbackDue = String(l.due_at ?? "").slice(0, 10);
        const targetDue = dueItem ? dueItem.dueAt.slice(0, 10) : fallbackDue;
        if (!targetDue || targetDue > cutoff) continue;
        const windowKind: "upcoming" | "due" | "overdue" =
          targetDue < today ? "overdue" : targetDue === today ? "due" : "upcoming";
        const installmentKey = dueItem ? `inst_${dueItem.number}_${targetDue}` : `loan_${targetDue}`;
        const existing = await first(
          "SELECT 1 FROM sacco_repayment_reminder_log WHERE scope='circle' AND loan_id=? AND installment_key=? AND window_kind=? AND channel='push'",
          [l.id, installmentKey, windowKind],
        );
        if (existing) continue;
        await sendPushToUser(String(p.user_id), {
          title: "Circle repayment reminder",
          body: "You have a private Circle repayment reminder. Open Peebee to review your schedule.",
          url: `/clarion/circles?circle=${encodeURIComponent(String(p.circle_id))}`,
          tag: `circle-repay-${l.id}-${windowKind}`,
        }).catch(() => {});
        await db.execute({
          sql: `INSERT OR IGNORE INTO sacco_repayment_reminder_log(id, scope, entity_id, loan_id, user_id, installment_key, window_kind, channel, status)
                VALUES(?,'circle',?,?,?,?,?,'push','sent')`,
          args: [newId("srem"), String(p.circle_id), String(l.id), String(p.user_id), installmentKey, windowKind],
        });
        if (circleSmsOn && p.phone && p.phone_verified_at) {
          const smsRes = await sendSms(String(p.phone), PRIVACY_SAFE_SMS.repayment_reminder);
          await db.execute({
            sql: `INSERT OR IGNORE INTO sacco_repayment_reminder_log(id, scope, entity_id, loan_id, user_id, installment_key, window_kind, channel, status, detail)
                  VALUES(?,'circle',?,?,?,?,?,'sms',?,?)`,
            args: [newId("srem"), String(p.circle_id), String(l.id), String(p.user_id), installmentKey, windowKind, smsRes.status, smsRes.status === "failed" ? smsRes.error : null],
          });
        }
        circlesReminded++;
      }
    }
  }

  if (stagesOn && (await hasTable("stage_repayment_reminder_preferences"))) {
    const stageSmsOn = (await getSetting("vsla_live_sms_enabled")) === "1" && (await smsIsReal());
    const prefs = await rows(
      `SELECT p.stage_id, p.rider_id, p.lead_days, u.phone, u.phone_verified_at
       FROM stage_repayment_reminder_preferences p
       JOIN users u ON u.id=p.rider_id
       WHERE p.enabled=1 AND u.status='active' LIMIT 200`,
    );
    for (const p of prefs) {
      const leadDays = Number(p.lead_days ?? 3);
      const cutoff = new Date(Date.now() + leadDays * 86400000).toISOString().slice(0, 10);
      const loans = await rows(
        `SELECT l.*, COALESCE((SELECT SUM(amount) FROM stage_repayments r WHERE r.loan_id=l.id AND r.status='confirmed'), 0) AS paid
         FROM stage_loans l
         WHERE l.stage_id=? AND l.member_id=? AND l.status IN ('disbursed','defaulted')`,
        [p.stage_id, p.rider_id],
      );
      for (const l of loans) {
        const sched = l.schedule_consent ? scheduleView(l.schedule_consent, l.disbursement_confirmed_at, Number(l.paid), today) : null;
        const dueItem = sched?.items.find((i) => i.remaining > 0 && i.due && i.due <= cutoff);
        const fallbackDue = String(l.due_date ?? "").slice(0, 10);
        const targetDue = dueItem?.due ?? fallbackDue;
        if (!targetDue || targetDue > cutoff) continue;
        const windowKind: "upcoming" | "due" | "overdue" =
          targetDue < today ? "overdue" : targetDue === today ? "due" : "upcoming";
        const installmentKey = dueItem ? `inst_m${dueItem.month}_${targetDue}` : `loan_${targetDue}`;
        const existing = await first(
          "SELECT 1 FROM sacco_repayment_reminder_log WHERE scope='stage' AND loan_id=? AND installment_key=? AND window_kind=? AND channel='push'",
          [l.id, installmentKey, windowKind],
        );
        if (existing) continue;
        await sendPushToUser(String(p.rider_id), {
          title: "Stage savings repayment reminder",
          body: "You have a private repayment reminder. Open Peebee Rider to view your loan schedule.",
          url: `/savings/${encodeURIComponent(String(p.stage_id))}/loan`,
          tag: `stage-repay-${l.id}-${windowKind}`,
        }).catch(() => {});
        await db.execute({
          sql: `INSERT OR IGNORE INTO sacco_repayment_reminder_log(id, scope, entity_id, loan_id, user_id, installment_key, window_kind, channel, status)
                VALUES(?,'stage',?,?,?,?,?,'push','sent')`,
          args: [newId("srem"), String(p.stage_id), String(l.id), String(p.rider_id), installmentKey, windowKind],
        });
        if (stageSmsOn && p.phone && p.phone_verified_at) {
          const smsRes = await sendSms(String(p.phone), PRIVACY_SAFE_SMS.repayment_reminder);
          await db.execute({
            sql: `INSERT OR IGNORE INTO sacco_repayment_reminder_log(id, scope, entity_id, loan_id, user_id, installment_key, window_kind, channel, status, detail)
                  VALUES(?,'stage',?,?,?,?,?,'sms',?,?)`,
            args: [newId("srem"), String(p.stage_id), String(l.id), String(p.rider_id), installmentKey, windowKind, smsRes.status, smsRes.status === "failed" ? smsRes.error : null],
          });
        }
        stagesReminded++;
      }
    }
  }

  return { circlesReminded, stagesReminded };
}
