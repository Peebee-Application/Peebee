import type { Hono, Context } from "hono";
import { z } from "zod";
import { db, executeBatch, requireChangedRow, type DbStatement } from "../db/client.js";
import { inPractice } from "../db/practice-context.js";
import { getPlatformEnvironment, getSetting, setSetting, invalidateSettingsCache } from "../lib/settings.js";
import { hasTable, tablesExist } from "../lib/schema.js";
import { newId } from "../lib/ids.js";
import { requirePermission } from "../admin/permissions.js";
import { logActivity } from "../admin/activity.js";
import { smsIsReal, configuredSmsProvider } from "../lib/sms-gateway.js";

const OFFICER_ROLES_SQL = "('chairman','vice_chairman','secretary','treasurer','money_counter','mobilizer')";
const OFFICER_SET = new Set(["chairman", "vice_chairman", "secretary", "treasurer", "money_counter", "mobilizer"]);

export const stageOptionalSettingKeys = {
  repayment_reminders: "vsla_repayment_reminders_enabled",
  default_tracking: "vsla_default_tracking_enabled",
  social_fund: "vsla_social_fund_enabled",
  offline_loan_approval: "vsla_offline_loan_approval_enabled",
  live_sms: "vsla_live_sms_enabled",
  disputes_live: "vsla_disputes_live_enabled",
  offline_live: "vsla_offline_live_enabled",
  installments_live: "vsla_installments_live_enabled",
  corrections_live: "vsla_corrections_live_enabled",
} as const;

export type StageOptionalFlagKey = keyof typeof stageOptionalSettingKeys;

type Row = Record<string, unknown>;
const rows = async (sql: string, args: unknown[] = []) => (await db.execute({ sql, args: args as never[] })).rows as Row[];
const first = async (sql: string, args: unknown[] = []) => (await rows(sql, args))[0];
const st = (sql: string, ...args: unknown[]): DbStatement => ({ sql, args });
const guard = (sql: string, ...args: unknown[]) =>
  st(`SELECT CASE WHEN EXISTS(${sql}) THEN 1 ELSE json_extract('{}','abort_atomic_write') END`, ...args);

export async function stageOptionalSchemaReady(): Promise<boolean> {
  return tablesExist([
    "stage_loan_default_cases",
    "stage_loan_default_votes",
    "stage_social_fund_entries",
    "stage_social_fund_votes",
    "stage_offline_loan_approvals",
    "sacco_repayment_reminder_log",
  ]);
}

export async function getStageOptionalFlags(): Promise<Record<StageOptionalFlagKey, boolean>> {
  const entries = await Promise.all(
    (Object.keys(stageOptionalSettingKeys) as StageOptionalFlagKey[]).map(async (k) => [
      k,
      (await getSetting(stageOptionalSettingKeys[k])) === "1",
    ]),
  );
  return Object.fromEntries(entries) as Record<StageOptionalFlagKey, boolean>;
}

async function activeMember(stageId: string, riderId: string) {
  return first(
    `SELECT m.role, m.joined_at, s.group_admin_id
     FROM stage_members m
     JOIN stages s ON s.id=m.stage_id
     WHERE m.stage_id=? AND m.rider_id=? AND m.status='active' AND s.status='active' AND s.approval_status='approved'`,
    [stageId, riderId],
  );
}

async function activeCycle(stageId: string) {
  return first(
    "SELECT id, start_date, end_date FROM stage_cycles WHERE stage_id=? AND status='active' ORDER BY created_at DESC LIMIT 1",
    [stageId],
  );
}

const isOfficerRole = (role: unknown) => typeof role === "string" && OFFICER_SET.has(role);

export function registerStageOptionalFeatures(app: Hono) {
  // ── 1. Rider RSLA Loan Default Marking, Restructuring & Bad-Debt Write-Off (2-officer independent review) ──
  app.get("/stages/:id/default-cases", async (c) => {
    const stageId = c.req.param("id");
    const userId = c.get("user").sub as string;
    const member = await activeMember(stageId, userId);
    if (!member) return c.json({ error: "not_a_member" }, 403);
    if (!(await hasTable("stage_loan_default_cases"))) return c.json({ available: false, cases: [] });
    const enabled = (await getSetting(stageOptionalSettingKeys.default_tracking)) === "1";
    const officer = isOfficerRole(member.role);
    const cases = await rows(
      `SELECT dc.*, l.member_id AS borrower_id, l.amount AS loan_amount, l.total_repayment, l.status AS loan_status,
        (SELECT COUNT(*) FROM stage_loan_default_votes v WHERE v.case_id=dc.id AND v.decision='approve') AS approve_votes,
        (SELECT COUNT(*) FROM stage_loan_default_votes v WHERE v.case_id=dc.id AND v.decision='reject') AS reject_votes
       FROM stage_loan_default_cases dc
       JOIN stage_loans l ON l.id=dc.loan_id
       WHERE dc.stage_id=? AND (?=1 OR l.member_id=?)
       ORDER BY dc.created_at DESC LIMIT 100`,
      [stageId, officer ? 1 : 0, userId],
    );
    return c.json({ available: enabled, isOfficer: officer, cases });
  });

  app.post("/stages/:id/default-cases", async (c) => {
    if (inPractice()) return c.json({ error: "practice_only" }, 409);
    const stageId = c.req.param("id");
    const userId = c.get("user").sub as string;
    if (!(await hasTable("stage_loan_default_cases"))) return c.json({ error: "migration_pending" }, 503);
    if ((await getSetting(stageOptionalSettingKeys.default_tracking)) !== "1") {
      return c.json({ error: "feature_disabled", message: "Loan default tracking is disabled by Admin." }, 403);
    }
    const member = await activeMember(stageId, userId);
    if (!member || !isOfficerRole(member.role)) return c.json({ error: "officers_only" }, 403);
    const parsed = z
      .object({
        loanId: z.string().min(1).max(128),
        kind: z.enum(["mark_defaulted", "restructure", "write_off"]),
        reason: z.string().trim().min(5).max(500),
        recoveryNote: z.string().trim().max(500).optional(),
      })
      .strict()
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "validation_error" }, 400);

    const loan = await first(
      "SELECT id, cycle_id, member_id, status FROM stage_loans WHERE id=? AND stage_id=?",
      [parsed.data.loanId, stageId],
    );
    if (!loan || !["disbursed", "defaulted"].includes(String(loan.status))) {
      return c.json({ error: "loan_not_eligible", message: "Only an active disbursed or defaulted loan can enter default review." }, 404);
    }
    if (loan.member_id === userId) {
      return c.json({ error: "self_review_forbidden", message: "Borrowers cannot propose default actions on their own loan." }, 403);
    }
    const id = newId("sldef");
    await executeBatch([
      st(
        `INSERT INTO stage_loan_default_cases(id, stage_id, cycle_id, loan_id, kind, proposed_by, reason, recovery_note)
         VALUES(?,?,?,?,?,?,?,?)`,
        id,
        stageId,
        loan.cycle_id,
        loan.id,
        parsed.data.kind,
        userId,
        parsed.data.reason,
        parsed.data.recoveryNote ?? null,
      ),
      st("INSERT INTO stage_loan_default_votes(case_id, rider_id, decision) VALUES(?,?,'approve')", id, userId),
    ]);
    return c.json({ id, status: "proposed", approveVotes: 1 });
  });

  app.post("/stages/:id/default-cases/:caseId/vote", async (c) => {
    if (inPractice()) return c.json({ error: "practice_only" }, 409);
    const stageId = c.req.param("id");
    const caseId = c.req.param("caseId");
    const userId = c.get("user").sub as string;
    if (!(await hasTable("stage_loan_default_cases"))) return c.json({ error: "migration_pending" }, 503);
    if ((await getSetting(stageOptionalSettingKeys.default_tracking)) !== "1") {
      return c.json({ error: "feature_disabled" }, 403);
    }
    const member = await activeMember(stageId, userId);
    if (!member || !isOfficerRole(member.role)) return c.json({ error: "officers_only" }, 403);
    const parsed = z.object({ decision: z.enum(["approve", "reject"]) }).strict().safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "validation_error" }, 400);

    const dc = await first(
      `SELECT dc.*, l.member_id AS borrower_id
       FROM stage_loan_default_cases dc
       JOIN stage_loans l ON l.id=dc.loan_id
       WHERE dc.id=? AND dc.stage_id=?`,
      [caseId, stageId],
    );
    if (!dc) return c.json({ error: "not_found" }, 404);
    if (dc.borrower_id === userId) return c.json({ error: "self_review_forbidden" }, 403);
    if (dc.status !== "proposed") return c.json({ id: caseId, status: dc.status });

    await db.execute({
      sql: "INSERT OR IGNORE INTO stage_loan_default_votes(case_id, rider_id, decision) VALUES(?,?,?)",
      args: [caseId, userId, parsed.data.decision],
    });
    const counts = await first(
      `SELECT
         SUM(CASE WHEN v.decision='approve' THEN 1 ELSE 0 END) AS approvals,
         SUM(CASE WHEN v.decision='reject' THEN 1 ELSE 0 END) AS rejections
       FROM stage_loan_default_votes v
       JOIN stage_members m ON m.stage_id=? AND m.rider_id=v.rider_id AND m.status='active' AND m.role IN ${OFFICER_ROLES_SQL}
       WHERE v.case_id=? AND v.rider_id<>?`,
      [stageId, caseId, dc.borrower_id],
    );
    const approvals = Number(counts?.approvals ?? 0);
    const rejections = Number(counts?.rejections ?? 0);
    if (rejections >= 2) {
      await db.execute({
        sql: "UPDATE stage_loan_default_cases SET status='rejected', resolved_at=datetime('now') WHERE id=? AND status='proposed'",
        args: [caseId],
      });
      return c.json({ id: caseId, status: "rejected", approvals, rejections });
    }
    if (approvals >= 2) {
      const statements: DbStatement[] = [
        st("UPDATE stage_loan_default_cases SET status='approved', resolved_at=datetime('now') WHERE id=? AND status='proposed'", caseId),
        requireChangedRow,
      ];
      if (dc.kind === "mark_defaulted") {
        statements.push(st("UPDATE stage_loans SET status='defaulted' WHERE id=? AND status='disbursed'", dc.loan_id));
      }
      await executeBatch(statements);
      return c.json({ id: caseId, status: "approved", approvals, rejections });
    }
    return c.json({ id: caseId, status: "proposed", approvals, rejections });
  });

  // ── 2. Rider RSLA Separate Social / Welfare / Emergency Fund Pot (isolated from savings pot) ──
  app.get("/stages/:id/social-fund", async (c) => {
    const stageId = c.req.param("id");
    const userId = c.get("user").sub as string;
    const member = await activeMember(stageId, userId);
    if (!member) return c.json({ error: "not_a_member" }, 403);
    if (!(await hasTable("stage_social_fund_entries"))) return c.json({ available: false, balanceUgx: 0, entries: [] });
    const enabled = (await getSetting(stageOptionalSettingKeys.social_fund)) === "1";
    const officer = isOfficerRole(member.role);
    const totals = await first(
      `SELECT
         COALESCE(SUM(CASE WHEN kind='contribution' AND status='confirmed' THEN amount_ugx ELSE 0 END), 0)
         - COALESCE(SUM(CASE WHEN kind='grant' AND status='received' THEN amount_ugx ELSE 0 END), 0) AS balance
       FROM stage_social_fund_entries WHERE stage_id=?`,
      [stageId],
    );
    const entries = await rows(
      `SELECT e.*,
         (SELECT COUNT(*) FROM stage_social_fund_votes v WHERE v.entry_id=e.id AND v.decision='approve') AS approve_votes,
         (SELECT COUNT(*) FROM stage_social_fund_votes v WHERE v.entry_id=e.id AND v.decision='reject') AS reject_votes
       FROM stage_social_fund_entries e
       WHERE e.stage_id=? AND (?=1 OR e.member_id=?)
       ORDER BY e.created_at DESC LIMIT 100`,
      [stageId, officer ? 1 : 0, userId],
    );
    return c.json({
      available: enabled,
      balanceUgx: Math.max(0, Number(totals?.balance ?? 0)),
      isOfficer: officer,
      entries,
    });
  });

  app.post("/stages/:id/social-fund/contribute", async (c) => {
    if (inPractice()) return c.json({ error: "practice_only" }, 409);
    const stageId = c.req.param("id");
    const userId = c.get("user").sub as string;
    if (!(await hasTable("stage_social_fund_entries"))) return c.json({ error: "migration_pending" }, 503);
    if ((await getSetting(stageOptionalSettingKeys.social_fund)) !== "1") return c.json({ error: "feature_disabled" }, 403);
    const member = await activeMember(stageId, userId);
    if (!member) return c.json({ error: "not_a_member" }, 403);
    const cycle = await activeCycle(stageId);
    if (!cycle) return c.json({ error: "no_active_cycle" }, 400);
    const parsed = z
      .object({
        amountUgx: z.number().int().positive().max(10_000_000),
        requestKey: z.string().trim().min(8).max(100),
        referenceNote: z.string().trim().min(3).max(300),
      })
      .strict()
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "validation_error" }, 400);

    const prior = await first(
      "SELECT * FROM stage_social_fund_entries WHERE stage_id=? AND member_id=? AND request_key=?",
      [stageId, userId, parsed.data.requestKey],
    );
    if (prior) {
      if (prior.kind !== "contribution" || Number(prior.amount_ugx) !== parsed.data.amountUgx) {
        return c.json({ error: "idempotency_conflict" }, 409);
      }
      return c.json({ id: prior.id, status: prior.status, replay: true });
    }
    const id = newId("ssf");
    await db.execute({
      sql: `INSERT INTO stage_social_fund_entries(id, stage_id, cycle_id, member_id, kind, amount_ugx, status, request_key, reference_note, proposed_by)
            VALUES(?,?,?,?,'contribution',?,'pending',?,?,?)`,
      args: [id, stageId, String(cycle.id), userId, parsed.data.amountUgx, parsed.data.requestKey, parsed.data.referenceNote, userId],
    });
    return c.json({ id, status: "pending", replay: false });
  });

  app.post("/stages/:id/social-fund/grants", async (c) => {
    if (inPractice()) return c.json({ error: "practice_only" }, 409);
    const stageId = c.req.param("id");
    const userId = c.get("user").sub as string;
    if (!(await hasTable("stage_social_fund_entries"))) return c.json({ error: "migration_pending" }, 503);
    if ((await getSetting(stageOptionalSettingKeys.social_fund)) !== "1") return c.json({ error: "feature_disabled" }, 403);
    const member = await activeMember(stageId, userId);
    if (!member || !isOfficerRole(member.role)) return c.json({ error: "officers_only" }, 403);
    const cycle = await activeCycle(stageId);
    if (!cycle) return c.json({ error: "no_active_cycle" }, 400);
    const parsed = z
      .object({
        beneficiaryRiderId: z.string().min(1).max(128),
        amountUgx: z.number().int().positive().max(10_000_000),
        requestKey: z.string().trim().min(8).max(100),
        referenceNote: z.string().trim().min(5).max(300),
      })
      .strict()
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "validation_error" }, 400);
    if (parsed.data.beneficiaryRiderId === userId) return c.json({ error: "self_grant_forbidden" }, 403);
    if (!(await activeMember(stageId, parsed.data.beneficiaryRiderId))) return c.json({ error: "beneficiary_not_member" }, 404);

    const id = newId("ssg");
    await executeBatch([
      st(
        `INSERT INTO stage_social_fund_entries(id, stage_id, cycle_id, member_id, kind, amount_ugx, status, request_key, reference_note, proposed_by)
         VALUES(?,?,?,?,'grant',?,'pending',?,?,?)`,
        id,
        stageId,
        cycle.id,
        parsed.data.beneficiaryRiderId,
        parsed.data.amountUgx,
        parsed.data.requestKey,
        parsed.data.referenceNote,
        userId,
      ),
      st("INSERT INTO stage_social_fund_votes(entry_id, rider_id, decision) VALUES(?,?,'approve')", id, userId),
    ]);
    return c.json({ id, status: "pending", approveVotes: 1 });
  });

  app.post("/stages/:id/social-fund/entries/:entryId/vote", async (c) => {
    if (inPractice()) return c.json({ error: "practice_only" }, 409);
    const stageId = c.req.param("id");
    const entryId = c.req.param("entryId");
    const userId = c.get("user").sub as string;
    if (!(await hasTable("stage_social_fund_entries"))) return c.json({ error: "migration_pending" }, 503);
    if ((await getSetting(stageOptionalSettingKeys.social_fund)) !== "1") return c.json({ error: "feature_disabled" }, 403);
    const member = await activeMember(stageId, userId);
    if (!member || !isOfficerRole(member.role)) return c.json({ error: "officers_only" }, 403);
    const parsed = z.object({ decision: z.enum(["approve", "reject"]) }).strict().safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "validation_error" }, 400);

    const entry = await first("SELECT * FROM stage_social_fund_entries WHERE id=? AND stage_id=?", [entryId, stageId]);
    if (!entry) return c.json({ error: "not_found" }, 404);
    if (entry.member_id === userId) return c.json({ error: "self_review_forbidden" }, 403);
    if (entry.status !== "pending") return c.json({ id: entryId, status: entry.status });

    if (entry.kind === "contribution") {
      const next = parsed.data.decision === "approve" ? "confirmed" : "rejected";
      await executeBatch([
        st("INSERT OR IGNORE INTO stage_social_fund_votes(entry_id, rider_id, decision) VALUES(?,?,?)", entryId, userId, parsed.data.decision),
        st("UPDATE stage_social_fund_entries SET status=?, resolved_at=datetime('now') WHERE id=? AND status='pending'", next, entryId),
        requireChangedRow,
      ]);
      return c.json({ id: entryId, status: next });
    }

    await db.execute({
      sql: "INSERT OR IGNORE INTO stage_social_fund_votes(entry_id, rider_id, decision) VALUES(?,?,?)",
      args: [entryId, userId, parsed.data.decision],
    });
    const counts = await first(
      `SELECT
         SUM(CASE WHEN v.decision='approve' THEN 1 ELSE 0 END) AS approvals,
         SUM(CASE WHEN v.decision='reject' THEN 1 ELSE 0 END) AS rejections
       FROM stage_social_fund_votes v
       JOIN stage_members m ON m.stage_id=? AND m.rider_id=v.rider_id AND m.status='active' AND m.role IN ${OFFICER_ROLES_SQL}
       WHERE v.entry_id=? AND v.rider_id<>?`,
      [stageId, entryId, entry.member_id],
    );
    const approvals = Number(counts?.approvals ?? 0);
    const rejections = Number(counts?.rejections ?? 0);
    if (rejections >= 2) {
      await db.execute({
        sql: "UPDATE stage_social_fund_entries SET status='rejected', resolved_at=datetime('now') WHERE id=? AND status='pending'",
        args: [entryId],
      });
      return c.json({ id: entryId, status: "rejected", approvals, rejections });
    }
    if (approvals >= 2) {
      const balGuard = guard(
        `SELECT 1 WHERE (
           COALESCE((SELECT SUM(amount_ugx) FROM stage_social_fund_entries WHERE stage_id=? AND kind='contribution' AND status='confirmed'), 0)
           - COALESCE((SELECT SUM(amount_ugx) FROM stage_social_fund_entries WHERE stage_id=? AND kind='grant' AND status IN ('confirmed','handed_over','received')), 0)
         ) >= ?`,
        stageId,
        stageId,
        Number(entry.amount_ugx),
      );
      try {
        await executeBatch([
          balGuard,
          st("UPDATE stage_social_fund_entries SET status='confirmed', resolved_at=datetime('now') WHERE id=? AND status='pending'", entryId),
          requireChangedRow,
        ]);
      } catch {
        return c.json({ error: "insufficient_social_fund", message: "Insufficient social fund balance for this grant." }, 409);
      }
      return c.json({ id: entryId, status: "confirmed", approvals, rejections });
    }
    return c.json({ id: entryId, status: "pending", approvals, rejections });
  });

  app.post("/stages/:id/social-fund/entries/:entryId/handover", async (c) => {
    const stageId = c.req.param("id");
    const entryId = c.req.param("entryId");
    const userId = c.get("user").sub as string;
    const member = await activeMember(stageId, userId);
    if (!member || !isOfficerRole(member.role)) return c.json({ error: "officers_only" }, 403);
    const res = await db.execute({
      sql: "UPDATE stage_social_fund_entries SET status='handed_over', handover_by=? WHERE id=? AND stage_id=? AND kind='grant' AND status='confirmed' AND member_id<>?",
      args: [userId, entryId, stageId, userId],
    });
    if (!res.rowsAffected) return c.json({ error: "invalid_state" }, 409);
    return c.json({ id: entryId, status: "handed_over" });
  });

  app.post("/stages/:id/social-fund/entries/:entryId/receipt", async (c) => {
    const stageId = c.req.param("id");
    const entryId = c.req.param("entryId");
    const userId = c.get("user").sub as string;
    const res = await db.execute({
      sql: "UPDATE stage_social_fund_entries SET status='received', resolved_at=datetime('now') WHERE id=? AND stage_id=? AND kind='grant' AND status='handed_over' AND member_id=?",
      args: [entryId, stageId, userId],
    });
    if (!res.rowsAffected) return c.json({ error: "invalid_state" }, 409);
    return c.json({ id: entryId, status: "received" });
  });

  // ── 3. Rider RSLA Optional Offline Loan Approvals (staged attestations only; never disburse offline) ──
  app.post("/stages/:id/offline-loan-approvals/sync", async (c) => {
    if (inPractice()) return c.json({ error: "practice_only" }, 409);
    const stageId = c.req.param("id");
    const userId = c.get("user").sub as string;
    if (!(await hasTable("stage_offline_loan_approvals"))) return c.json({ error: "migration_pending" }, 503);
    if ((await getSetting(stageOptionalSettingKeys.offline_loan_approval)) !== "1") {
      return c.json({ error: "feature_disabled", message: "Offline loan approvals are disabled by Admin." }, 403);
    }
    const parsed = z
      .object({
        clientUuid: z.string().uuid(),
        loanId: z.string().min(1).max(128),
        decision: z.enum(["approved", "rejected"]),
        cycleSnapshot: z.string().min(1).max(2000),
      })
      .strict()
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "validation_error" }, 400);

    const prior = await first(
      "SELECT * FROM stage_offline_loan_approvals WHERE stage_id=? AND officer_id=? AND client_uuid=?",
      [stageId, userId, parsed.data.clientUuid],
    );
    if (prior) {
      if (prior.loan_id !== parsed.data.loanId || prior.decision !== parsed.data.decision) {
        return c.json({ error: "offline_conflict" }, 409);
      }
      return c.json({ id: prior.id, status: prior.status, replay: true });
    }

    const member = await activeMember(stageId, userId);
    const loan = await first(
      "SELECT id, cycle_id, member_id, status FROM stage_loans WHERE id=? AND stage_id=?",
      [parsed.data.loanId, stageId],
    );
    const id = newId("sola");
    if (!member || !isOfficerRole(member.role) || !loan || loan.status !== "pending" || loan.member_id === userId) {
      const reason = !member || !isOfficerRole(member.role)
        ? "officer_mandate_revoked"
        : loan?.member_id === userId
          ? "self_approval_forbidden"
          : "loan_not_pending";
      await db.execute({
        sql: `INSERT OR IGNORE INTO stage_offline_loan_approvals(id, stage_id, cycle_id, loan_id, officer_id, client_uuid, decision, cycle_snapshot, status, rejection_reason)
              VALUES(?,?,?,?,?,?,?,?,'rejected',?)`,
        args: [id, stageId, String(loan?.cycle_id ?? "unknown"), parsed.data.loanId, userId, parsed.data.clientUuid, parsed.data.decision, parsed.data.cycleSnapshot, reason],
      });
      return c.json({ error: reason, id, status: "rejected" }, 403);
    }

    const voteId = newId("slvote");
    const hasVoteRoles = await hasTable("stage_finance_loan_vote_roles");
    try {
      await executeBatch([
        guard(
          `SELECT 1 FROM stage_loans l
           JOIN stage_members m ON m.stage_id=l.stage_id AND m.rider_id=? AND m.status='active'
           JOIN stage_loan_approval_workflow w ON w.cycle_id=l.cycle_id AND w.role=m.role
           WHERE l.id=? AND l.stage_id=? AND l.status='pending' AND l.member_id<>m.rider_id`,
          userId,
          loan.id,
          stageId,
        ),
        st(
          "INSERT INTO stage_loan_votes(id, loan_id, member_id, status, comment) VALUES(?,?,?,?,'Staged offline officer attestation')",
          voteId,
          loan.id,
          userId,
          parsed.data.decision,
        ),
        ...(hasVoteRoles
          ? [
              st(
                "INSERT OR REPLACE INTO stage_finance_loan_vote_roles(loan_id, reviewer_id, reviewer_role, joined_at, revoked_at) VALUES(?,?,?,?,NULL)",
                loan.id,
                userId,
                member.role,
                member.joined_at,
              ),
            ]
          : []),
        st(
          `INSERT INTO stage_offline_loan_approvals(id, stage_id, cycle_id, loan_id, officer_id, client_uuid, decision, cycle_snapshot, status)
           VALUES(?,?,?,?,?,?,?,?,'applied')`,
          id,
          stageId,
          loan.cycle_id,
          loan.id,
          userId,
          parsed.data.clientUuid,
          parsed.data.decision,
          parsed.data.cycleSnapshot,
        ),
      ]);
    } catch {
      return c.json({ error: "vote_not_eligible", message: "Officer role is not eligible in the loan approval workflow or already voted." }, 409);
    }
    return c.json({ id, status: "applied", replay: false, disbursed: false });
  });
}

export function registerStageOptionalAdmin(app: Hono) {
  const permission = requirePermission("payments.manage");
  const buildView = async () => ({
    schemaReady: await stageOptionalSchemaReady(),
    disputesReady: await tablesExist(["stage_cash_disputes", "stage_cash_dispute_reviews", "stage_cash_dispute_outcomes"]),
    offlineReady: await tablesExist(["stage_offline_cash_intents", "stage_offline_enrollments", "stage_finance_closeouts"]),
    installmentsReady: await hasTable("stage_repayment_reminder_preferences"),
    correctionsReady: await tablesExist(["stage_fine_disputes", "stage_payout_exceptions"]),
    environment: await getPlatformEnvironment(),
    smsProvider: await configuredSmsProvider(),
    smsCredentialsPresent: await smsIsReal(),
    flags: await getStageOptionalFlags(),
  });

  app.get("/admin/stages/optional/settings", permission, async (c: Context) => c.json(await buildView()));

  app.put("/admin/stages/optional/settings", permission, async (c: Context) => {
    const parsed = z
      .object({
        feature: z.enum([
          "repayment_reminders",
          "default_tracking",
          "social_fund",
          "offline_loan_approval",
          "live_sms",
          "disputes_live",
          "offline_live",
          "installments_live",
          "corrections_live",
        ]),
        enabled: z.boolean(),
      })
      .strict()
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "validation_error" }, 400);

    const { feature, enabled } = parsed.data;
    if (enabled) {
      if (["repayment_reminders", "default_tracking", "social_fund", "offline_loan_approval", "live_sms"].includes(feature)) {
        if (!(await stageOptionalSchemaReady())) {
          return c.json({ error: "migration_pending", message: "Apply migration 0294 before enabling this feature." }, 503);
        }
      }
      if (feature === "live_sms" && !(await smsIsReal())) {
        return c.json({ error: "sms_credentials_missing", message: "Configure live SMS credentials before enabling Live SMS." }, 409);
      }
      if (feature === "disputes_live" && !(await tablesExist(["stage_cash_disputes", "stage_cash_dispute_outcomes"]))) {
        return c.json({ error: "migration_pending", message: "Apply migration 0277 before enabling Live disputes." }, 503);
      }
      if (feature === "offline_live" && !(await tablesExist(["stage_offline_cash_intents", "stage_offline_enrollments"]))) {
        return c.json({ error: "migration_pending", message: "Apply migration 0275 before enabling Live offline requests." }, 503);
      }
      if (feature === "installments_live" && !(await hasTable("stage_repayment_reminder_preferences"))) {
        return c.json({ error: "migration_pending", message: "Apply migration 0276 before enabling Live installments." }, 503);
      }
      if (feature === "corrections_live" && !(await tablesExist(["stage_fine_disputes", "stage_payout_exceptions"]))) {
        return c.json({ error: "migration_pending", message: "Apply migration 0295 before enabling Live fine disputes & payout recovery." }, 503);
      }
    }

    const key = stageOptionalSettingKeys[feature];
    const before = (await getSetting(key)) === "1";
    await setSetting(key, enabled ? "1" : "0");
    invalidateSettingsCache();
    await logActivity({
      actor: c.get("user"),
      action: "rsla.optional.settings",
      entityType: "settings",
      summary: `Updated Rider RSLA optional/live setting ${feature}=${enabled}`,
      before: { feature, enabled: before },
      after: { feature, enabled },
    });
    return c.json(await buildView());
  });
}
