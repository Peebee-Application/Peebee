import { getPlatformEnvironment } from "../lib/settings.js";
import { demoPeopleFilter, visibleInWorld, isDemoUserId } from "../practice/people.js";
import { inPractice } from "../db/practice-context.js";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { db, executeBatch, requireChangedRow, type DbStatement } from "../db/client.js";
import { hasTable } from "../lib/schema.js";
import { registerInstallmentRoutes,registerInstallmentAdmin,installmentModelsReady,installmentAvailability,makeTerms,parseSchedule,dueMonth,scheduleView } from "./installments.js";
import { registerStageCorrections } from "./corrections.js";
import { registerStageStatements } from "./statements.js";
import { registerStageDisputes,disputesReady,blockedDispute,blockedRecord,noDisputedFundsSql } from "./disputes.js";
import { registerStageCloseout } from "./closeout.js";
import { registerStageOffline,registerStageOfflineAdmin } from "./offline.js";
import { registerStageOptionalFeatures, registerStageOptionalAdmin } from "./optional-features.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { requirePermission } from "../admin/permissions.js";
import { newId } from "../lib/ids.js";
import { baseMimeType, extensionForMime } from "../lib/mime.js";
import { getR2Bucket, uploadResponseHeaders } from "../storage/r2.js";
import { getVslaSettings } from "../lib/settings.js";
import { isProSubscriptionCurrent } from "../riders/pro-subscription.js";
import { notifyUser } from "../lib/webpush.js";
import { findActiveUserWithRoleByIdentifier, peebeeRolePredicate } from "../auth/roles.js";

/**
 * Rider Stage Savings Circles — a VSLA-style group savings/loans feature,
 * one circle per boda stage. Cash-first and non-custodial by design: every
 * money-moving step here is a two-part "intent, then officer-confirmed"
 * record, never a payment the platform itself processes. See
 * apps/api/src/db/migrations/0054_stage_savings_circles.sql for the schema
 * this reads and writes.
 */

export const stageRoutes = new Hono();
stageRoutes.use("/stages/*", requireAuth, requireRole("rider"));
stageRoutes.use("/stages/*", async (c,next)=>{await next();c.header("Cache-Control","private, no-store");});
// Stage ledgers are non-custodial but persistent. A shared-world Practice
// or platform Sandbox request must not mutate a live stage or change a live
// rider's canonical stage. Existing synthetic stage IDs use the prac_ prefix.
const stageIsSynthetic=(id:string)=>id.startsWith("prac_");
async function stageWorldIsSandbox(){return inPractice() || (await getPlatformEnvironment())==="sandbox";}
const stageWorldPredicate=(sandbox:boolean,alias:string)=>sandbox ? `${alias}.id GLOB 'prac_*'` : `${alias}.id NOT GLOB 'prac_*'`;
stageRoutes.use("/stages/*", async(c,next)=>{
  const user=c.get("user"), sandbox=await stageWorldIsSandbox();
  if(sandbox!==isDemoUserId(user.sub))return c.json({error:"stage_world_mismatch",message:"Use a synthetic rider account for sandbox Stage Savings; live rider records are not writable there."},403);
  const parts=c.req.path.split("/").filter(Boolean);
  const stagesIndex=parts.indexOf("stages"),kind=parts[stagesIndex+1],id=parts[stagesIndex+2];
  let target:string|null=null;
  if(kind&&!(["mine","discover","finance","offline"].includes(kind))){
    if(kind==="contributions"&&id)target=String((await db.execute({sql:"SELECT stage_id FROM stage_contributions WHERE id=?",args:[id]})).rows[0]?.stage_id??"");
    else if(kind==="loans"&&id)target=String((await db.execute({sql:"SELECT stage_id FROM stage_loans WHERE id=?",args:[id]})).rows[0]?.stage_id??"");
    else if(kind==="repayments"&&id)target=String((await db.execute({sql:"SELECT l.stage_id FROM stage_repayments r JOIN stage_loans l ON l.id=r.loan_id WHERE r.id=?",args:[id]})).rows[0]?.stage_id??"");
    else if(kind==="elections"&&id)target=String((await db.execute({sql:"SELECT stage_id FROM stage_officer_elections WHERE id=?",args:[id]})).rows[0]?.stage_id??"");
    else target=kind;
  }
  if(target&&stageIsSynthetic(target)!==sandbox)return c.json({error:"stage_world_mismatch"},403);
  await next();
});
registerStageCloseout(stageRoutes);
registerStageOffline(stageRoutes);
registerStageDisputes(stageRoutes);
registerStageCorrections(stageRoutes);
registerStageStatements(stageRoutes);
registerInstallmentRoutes(stageRoutes);
registerStageOptionalFeatures(stageRoutes);

const OFFICER_ROLES = ["chairman", "vice_chairman", "secretary", "treasurer", "money_counter", "mobilizer"] as const;
type OfficerRole = (typeof OFFICER_ROLES)[number];
type StageRole = "member" | OfficerRole;

type Membership = { id: string; stage_id: string; rider_id: string; role: StageRole; status: string };

async function getMembership(stageId: string, riderId: string): Promise<Membership | undefined> {
  const riderRole = await peebeeRolePredicate("u", "rider");
  const res = await db.execute({
    sql: `SELECT m.* FROM stage_members m JOIN users u ON u.id = m.rider_id
          JOIN riders r ON r.user_id = m.rider_id
          WHERE m.stage_id = ? AND m.rider_id = ? AND m.status = 'active'
            AND u.status = 'active' AND r.verified = 1 AND ${riderRole}
            AND (r.stage_id IS NULL OR r.stage_id = m.stage_id)`,
    args: [stageId, riderId],
  });
  return res.rows[0] as unknown as Membership | undefined;
}

function isOfficer(membership: Membership | undefined): membership is Membership & { role: OfficerRole } {
  return !!membership && (OFFICER_ROLES as readonly string[]).includes(membership.role);
}

/** Whether this rider is allowed to record a contribution/repayment as
 * received, per the admin-configured recorder policy. */
async function canRecordCash(stageId: string, riderId: string): Promise<boolean> {
  const membership = await getMembership(stageId, riderId);
  if (!isOfficer(membership)) return false;
  const settings = await getVslaSettings();
  if (settings.contributionRecorderRole === "treasurer_only") return membership.role === "treasurer";
  return true;
}

async function getGroupAdminId(stageId: string): Promise<string | null> {
  const res = await db.execute({ sql: "SELECT group_admin_id FROM stages WHERE id = ?", args: [stageId] });
  return (res.rows[0]?.group_admin_id as string | null) ?? null;
}

/** Whether this rider already belongs to any stage circle — the
 * grandfather clause for vsla_requires_pro: a rider who already has the
 * feature keeps free access to it, including joining/creating further
 * circles, even after an admin turns the Pro requirement on. */
async function hasAnyStageMembership(riderId: string): Promise<boolean> {
  const res = await db.execute({
    sql: "SELECT 1 FROM stage_members WHERE rider_id = ? AND status = 'active' LIMIT 1",
    args: [riderId],
  });
  return res.rows.length > 0;
}

/** Gate on the two actions that grant a rider *new* stage membership
 * (create, join) — every other action inside a stage a rider already
 * belongs to stays exactly as ungated as it is today. Returns a 403
 * Response to return directly, or null when the action may proceed. */
async function assertProIfRequired(c: Context, riderId: string): Promise<Response | null> {
  const settings = await getVslaSettings();
  if (!settings.requiresPro) return null;
  if (await hasAnyStageMembership(riderId)) return null;
  const riderRes = await db.execute({ sql: "SELECT pro_status, pro_paid_through FROM riders WHERE user_id = ?", args: [riderId] });
  const rider = riderRes.rows[0] as { pro_status?: string; pro_paid_through?: string } | undefined;
  if (rider && isProSubscriptionCurrent(rider)) return null;
  return c.json({ error: "pro_required", message: "Stage Savings now requires a Pro subscription." }, 403);
}

/** The group admin — the person responsible for onboarding fellow stage
 * members and configuring cycles — is a distinct standing role from the
 * elected chairman/secretary/treasurer/etc, though usually the same person
 * at first (whoever created the stage). Cycle/workflow setup is allowed by
 * either: an elected officer, or the group admin even if not one. */
async function canManageStage(stageId: string, riderId: string): Promise<boolean> {
  const membership = await getMembership(stageId, riderId);
  if (isOfficer(membership)) return true;
  const groupAdminId = await getGroupAdminId(stageId);
  return !!membership && groupAdminId === riderId;
}

async function unassignedVerifiedRider() {
  const riderRole = await peebeeRolePredicate("u", "rider");
  return `SELECT 1 FROM riders r JOIN users u ON u.id = r.user_id
          WHERE r.user_id = ? AND r.verified = 1 AND u.status = 'active'
            AND ${riderRole} AND (r.stage_id IS NULL OR r.stage_id = ?)`;
}

/** Join and canonical stage attachment must commit together. Existing stage
 * memberships keep their history, including former-member repayment access. */
async function enrollStageRider(stageId: string, riderId: string, invitingAdmin?: string): Promise<boolean> {
  const riderRole = await peebeeRolePredicate("u", "rider");
  const adminRole = invitingAdmin ? await peebeeRolePredicate("au", "rider") : "";
  const inviteGuard = invitingAdmin ? `AND s.group_admin_id = ? AND EXISTS (
    SELECT 1 FROM stage_members admin JOIN users au ON au.id = admin.rider_id
    JOIN riders ar ON ar.user_id = admin.rider_id
    WHERE admin.stage_id = s.id AND admin.rider_id = s.group_admin_id
      AND admin.status = 'active' AND au.status = 'active' AND ar.verified = 1 AND ${adminRole}
      AND (ar.stage_id IS NULL OR ar.stage_id = s.id)
  )` : "";
  const [enrolled] = await executeBatch([
    {
      sql: `INSERT INTO stage_members (id, stage_id, rider_id)
            SELECT ?, s.id, r.user_id
            FROM riders r JOIN users u ON u.id = r.user_id JOIN stages s ON s.id = ?
            WHERE r.user_id = ? AND r.verified = 1 AND u.status = 'active' AND ${riderRole}
              AND (r.stage_id IS NULL OR r.stage_id = s.id)
              AND s.approval_status = 'approved' AND s.status = 'active' ${inviteGuard}
            ON CONFLICT(stage_id, rider_id) DO UPDATE
            SET status = 'active', role = 'member', joined_at = datetime('now'), left_at = NULL
            WHERE stage_members.status = 'left'`,
      args: [newId("smem"), stageId, riderId, ...(invitingAdmin ? [invitingAdmin] : [])],
    },
    {
      sql: "UPDATE riders SET stage_id = ? WHERE user_id = ? AND stage_id IS NULL AND changes() = 1",
      args: [stageId, riderId],
    },
    ...(!invitingAdmin ? [{
      // A newly joined rider fills the group-admin slot only if it is vacant.
      sql: `UPDATE stages SET group_admin_id = ? WHERE id = ? AND group_admin_id IS NULL
            AND EXISTS (SELECT 1 FROM stage_members WHERE stage_id = ? AND rider_id = ? AND status = 'active')`,
      args: [riderId, stageId, stageId, riderId],
    }] : []),
  ]);
  return enrolled > 0;
}

async function cycleSettling(cycleId:string):Promise<boolean> {
  if(!(await hasTable("stage_finance_closeouts")))return false;
  return (await db.execute({sql:"SELECT 1 FROM stage_finance_closeouts WHERE cycle_id=? AND status IN ('approved','closed')",args:[cycleId]})).rows.length>0;
}

async function getActiveCycle(stageId: string) {
  const res = await db.execute({
    sql: "SELECT * FROM stage_cycles WHERE stage_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1",
    args: [stageId],
  });
  return res.rows[0] as unknown as
    | {
        id: string;
        stage_id: string;
        start_date: string;
        end_date: string;
        interest_rate: number;
        loanable_contribution_multiple: number;
        max_loan_duration_months: number;
        share_price: number;
        status: string;
      }
    | undefined;
}

/** Every stage financial event also lands in the group chat as a system
 * pill, mirroring how order_events drive the WhatsApp-style timeline on
 * an order's chat thread. */
async function postSystemMessage(
  stageId: string,
  senderId: string,
  eventType: string,
  body: string,
  relatedId?: string,
) {
  await db.execute({
    sql: `INSERT INTO stage_messages (id, stage_id, sender_id, body, type, system_event_type, related_id)
          VALUES (?, ?, ?, ?, 'system', ?, ?)`,
    args: [newId("smsg"), stageId, senderId, body, eventType, relatedId ?? null],
  });
}

/** Seeds a sensible default quorum the first time a cycle is created —
 * every officer role must approve, any single rejection kills it. Admin
 * or the stage's own officers can adjust these rows later. */
async function ensureDefaultLoanWorkflow(cycleId: string) {
  const existing = await db.execute({ sql: "SELECT 1 FROM stage_loan_approval_workflow WHERE cycle_id = ?", args: [cycleId] });
  if (existing.rows.length > 0) return;
  for (const role of ["chairman", "secretary", "treasurer"] as const) {
    await db.execute({
      sql: `INSERT INTO stage_loan_approval_workflow (id, cycle_id, role, approvals_required, rejections_required)
            VALUES (?, ?, ?, 1, 1)`,
      args: [newId("wf"), cycleId, role],
    });
  }
}

// Financial amounts here are acknowledgements of funds already exchanged
// outside Peebee. Never use a scheduled fine or an unverified positive
// manual ledger entry as spendable cash.
const verifiedPotSql = (cycle: string) => `(
  COALESCE((SELECT SUM(contribution_row.amount) FROM stage_contributions contribution_row WHERE contribution_row.cycle_id = ${cycle} AND contribution_row.status = 'confirmed' AND EXISTS (SELECT 1 FROM stage_transactions entry WHERE entry.cycle_id=contribution_row.cycle_id AND entry.stage_id=contribution_row.stage_id AND entry.member_id=contribution_row.member_id AND entry.related_id=contribution_row.id AND entry.type='contribution' AND entry.amount=contribution_row.amount)), 0)
  + COALESCE((SELECT SUM(repay_row.amount) FROM stage_repayments repay_row JOIN stage_loans loan_row ON loan_row.id = repay_row.loan_id WHERE loan_row.cycle_id = ${cycle} AND repay_row.status = 'confirmed' AND EXISTS (SELECT 1 FROM stage_transactions entry WHERE entry.cycle_id=loan_row.cycle_id AND entry.stage_id=loan_row.stage_id AND entry.member_id=loan_row.member_id AND entry.related_id=repay_row.id AND entry.type='repayment' AND entry.amount=repay_row.amount)), 0)
  + COALESCE((SELECT SUM(amount) FROM stage_transactions WHERE cycle_id = ${cycle} AND (amount < 0 OR (type = 'fine' AND related_id GLOB 'rslaadj_*'))), 0)
)`;
const reservedSql = (cycle: string) => `COALESCE((SELECT SUM(amount) FROM stage_loans WHERE cycle_id = ${cycle} AND status = 'approved'), 0)`;

// All configured role thresholds must be satisfied by distinct, currently
// active riders. A borrower never votes on their own request; two
// independent affirmative votes is the minimum structural safety rail.
const voteCount = (status: "approved" | "rejected", role: boolean, snapshot: boolean) => `(
  SELECT COUNT(DISTINCT v.member_id) FROM stage_loan_votes v
  JOIN stage_members m ON m.rider_id = v.member_id AND m.stage_id = stage_loans.stage_id
  JOIN users u ON u.id = m.rider_id AND u.status = 'active'
  JOIN riders rider ON rider.user_id = m.rider_id AND rider.verified = 1
    AND (rider.stage_id IS NULL OR rider.stage_id = stage_loans.stage_id)
  ${snapshot ? "JOIN stage_finance_loan_vote_roles vrole ON vrole.loan_id=v.loan_id AND vrole.reviewer_id=v.member_id AND vrole.reviewer_role=m.role AND vrole.joined_at=m.joined_at AND vrole.revoked_at IS NULL" : ""}
  WHERE v.loan_id = stage_loans.id AND m.status = 'active' AND v.member_id <> stage_loans.member_id
    AND v.status = '${status}'
    ${role ? "AND m.role = w.role" : "AND EXISTS (SELECT 1 FROM stage_loan_approval_workflow q WHERE q.cycle_id = stage_loans.cycle_id AND q.role = m.role)"}
)`;
const hasRejectionSql = (snapshot: boolean) => `EXISTS (
  SELECT 1 FROM stage_loan_approval_workflow w WHERE w.cycle_id = stage_loans.cycle_id
    AND ${voteCount("rejected", true, snapshot)} >= w.rejections_required
)`;
const hasApprovalSql = (snapshot: boolean) => `(
  ${voteCount("approved", false, snapshot)} >= 2
  AND EXISTS (SELECT 1 FROM stage_loan_approval_workflow w WHERE w.cycle_id = stage_loans.cycle_id)
  AND NOT EXISTS (SELECT 1 FROM stage_loan_approval_workflow w WHERE w.cycle_id = stage_loans.cycle_id AND ${voteCount("approved", true, snapshot)} < w.approvals_required)
  AND NOT ${hasRejectionSql(snapshot)}
)`;
const activeBorrowerSql = `EXISTS (
  SELECT 1 FROM stage_members m JOIN users u ON u.id = m.rider_id
  JOIN riders r ON r.user_id = m.rider_id
  WHERE m.stage_id = stage_loans.stage_id AND m.rider_id = stage_loans.member_id AND m.status = 'active'
    AND u.status = 'active' AND r.verified = 1 AND (r.stage_id IS NULL OR r.stage_id = m.stage_id)
)`;
const activeCycleSql = `EXISTS (SELECT 1 FROM stage_cycles c WHERE c.id = stage_loans.cycle_id AND c.stage_id = stage_loans.stage_id AND c.status = 'active')`;

async function recomputeLoanStatus(loanId: string) {
  const snapshot=await hasTable("stage_finance_loan_vote_roles");
  const rejected = await db.execute({
    sql: `UPDATE stage_loans SET status = 'rejected', decided_at = datetime('now') WHERE id = ? AND status = 'pending' AND ${hasRejectionSql(snapshot)}`,
    args: [loanId],
  });
  const approved = rejected.rowsAffected ? null : await db.execute({
    sql: `UPDATE stage_loans SET status = 'approved', decided_at = datetime('now')
          WHERE id = ? AND status = 'pending' AND ${hasApprovalSql(snapshot)} AND ${activeBorrowerSql} AND ${activeCycleSql}
            AND ${await noDisputedFundsSql("stage_loans.cycle_id")} AND amount <= ${verifiedPotSql("stage_loans.cycle_id")} - ${reservedSql("stage_loans.cycle_id")}`,
    args: [loanId],
  });
  if (!rejected.rowsAffected && !approved?.rowsAffected) return;
  const loan = (await db.execute({ sql: "SELECT stage_id, member_id, amount, status FROM stage_loans WHERE id = ?", args: [loanId] })).rows[0] as unknown as { stage_id: string; member_id: string; amount: number; status: string };
  // Loan details and amounts belong to the applicant and reviewers, not a general chat.
  const isApproved = loan.status === "approved";
  await postSystemMessage(loan.stage_id, "system", isApproved ? "loan_approved" : "loan_rejected", isApproved ? "A loan request was approved." : "A loan request was rejected.", loanId);
  if(await installmentModelsReady()&&(await db.execute({sql:"SELECT schedule_consent FROM stage_loans WHERE id=?",args:[loanId]})).rows[0]?.schedule_consent)return;
  await notifyUser(loan.member_id, {
    title: isApproved ? "Loan approved" : "Loan request declined",
    body: isApproved ? "Coordinate with your treasurer to receive it." : "Your loan request wasn't approved this time.",
    url: `/savings/${loan.stage_id}/loan`, tag: `stage-loan-decided-${loanId}`,
  }).catch(() => {});
  if (isApproved) for (const treasurerId of await getTreasurerIds(loan.stage_id)) {
    if (treasurerId === loan.member_id) continue;
    await notifyUser(treasurerId, { title: "Loan cleared for handover", body: "Review the approved loan and record the actual handover in RSLA.", url: `/savings/${loan.stage_id}/loan`, tag: `stage-loan-cleared-${loanId}` }).catch(() => {});
  }
}

async function canSeeFinance(_stageId: string, _riderId: string, membership: Membership): Promise<boolean> {
  return isOfficer(membership);
}

const allOfficerSql = "m.role IN ('chairman','vice_chairman','secretary','treasurer','money_counter','mobilizer')";

async function activeRecorderSql(): Promise<string> {
  const settings = await getVslaSettings();
  return settings.contributionRecorderRole === "treasurer_only" ? "m.role = 'treasurer'" : allOfficerSql;
}

/** Existing Admin cash-double-check option now has a durable, independent
 * review. When off, one officer other than the payer remains mandatory. */
async function recordCashReview(kind: "contribution" | "repayment", recordId: string, stageId: string, payer: string, officer: string): Promise<"ready" | "waiting" | "missing_schema"> {
  const settings = await getVslaSettings();
  if (!settings.cashDoubleCheckRequired) return "ready";
  if (!(await hasTable("stage_finance_cash_reviews"))) return "missing_schema";
  if (payer === officer) return "waiting";
  const role = allOfficerSql;
  const table = kind === "contribution" ? "stage_contributions" : "stage_repayments";
  await db.execute({
    sql: `INSERT INTO stage_finance_cash_reviews (kind, record_id, stage_id, reviewer_id, reviewer_role, joined_at)
          SELECT ?, ?, ?, m.rider_id, m.role, m.joined_at FROM stage_members m WHERE m.stage_id = ? AND m.rider_id = ? AND m.status = 'active' AND ${role}
            AND EXISTS (SELECT 1 FROM ${table} WHERE id = ? AND status = 'pending')
          ON CONFLICT(kind, record_id, reviewer_id) DO UPDATE SET reviewer_role=excluded.reviewer_role, joined_at=excluded.joined_at, revoked_at=NULL`,
    args: [kind, recordId, stageId, stageId, officer, recordId],
  });
  const result = await db.execute({
    sql: `SELECT COUNT(*) AS n FROM stage_finance_cash_reviews r JOIN stage_members m ON m.stage_id = r.stage_id AND m.rider_id = r.reviewer_id
      WHERE r.kind = ? AND r.record_id = ? AND r.stage_id = ? AND r.reviewer_id <> ? AND m.status = 'active' AND m.role = r.reviewer_role AND m.joined_at = r.joined_at AND r.revoked_at IS NULL AND ${role}`,
    args: [kind, recordId, stageId, payer],
  });
  const currentRecorder = await activeRecorderSql();
  const authorized = await db.execute({
    sql: `SELECT 1 FROM stage_finance_cash_reviews r JOIN stage_members m ON m.stage_id = r.stage_id AND m.rider_id = r.reviewer_id
      WHERE r.kind = ? AND r.record_id = ? AND r.stage_id = ? AND r.reviewer_id <> ? AND m.status = 'active' AND m.role = r.reviewer_role AND m.joined_at = r.joined_at AND r.revoked_at IS NULL AND ${currentRecorder} LIMIT 1`,
    args: [kind, recordId, stageId, payer],
  });
  return Number(result.rows[0]?.n) >= 2 && authorized.rows.length ? "ready" : "waiting";
}

async function cashReviewGuard(kind: "contribution" | "repayment", record: string, stage: string, payer: string): Promise<string> {
  const settings = await getVslaSettings();
  if (!settings.cashDoubleCheckRequired) return "1";
  if (!(await hasTable("stage_finance_cash_reviews"))) return "0";
  const where = `FROM stage_finance_cash_reviews r JOIN stage_members m ON m.stage_id = r.stage_id AND m.rider_id = r.reviewer_id
    WHERE r.kind = '${kind}' AND r.record_id = ${record} AND r.stage_id = ${stage}
      AND r.reviewer_id <> ${payer} AND m.status = 'active' AND m.role = r.reviewer_role AND m.joined_at = r.joined_at AND r.revoked_at IS NULL`;
  const recorder = await activeRecorderSql();
  return `((SELECT COUNT(*) ${where} AND ${allOfficerSql}) >= 2 AND EXISTS (SELECT 1 ${where} AND ${recorder}))`;
}

async function canReviewCash(stageId: string, officerId: string): Promise<boolean> {
  return (await getVslaSettings()).cashDoubleCheckRequired
    ? isOfficer(await getMembership(stageId, officerId))
    : canRecordCash(stageId, officerId);
}

/** A guarded write and its ledger journal commit together or neither does. */
async function commitFinancialWrite(update: DbStatement, ...journal: DbStatement[]): Promise<boolean> {
  try { await executeBatch([update, requireChangedRow, ...journal]); return true; }
  catch (err) { if (!String(err).includes("abort_atomic_write") && !String(err).includes("JSON path") && !String(err).includes("stage_dispute_blocked")) throw err; return false; }
}

/** Every active member whose role is named in this cycle's approval
 * workflow — i.e. everyone eligible to cast a vote that actually counts
 * toward a loan decision. Used to notify the right people the moment a
 * loan request comes in. */
async function getEligibleApproverIds(stageId: string, cycleId: string): Promise<string[]> {
  const res = await db.execute({
    sql: `SELECT DISTINCT m.rider_id FROM stage_members m
          JOIN stage_loan_approval_workflow w ON w.role = m.role AND w.cycle_id = ?
          WHERE m.stage_id = ? AND m.status = 'active'`,
    args: [cycleId, stageId],
  });
  return (res.rows as unknown as { rider_id: string }[]).map((r) => r.rider_id);
}

async function getTreasurerIds(stageId: string): Promise<string[]> {
  const res = await db.execute({
    sql: "SELECT rider_id FROM stage_members WHERE stage_id = ? AND status = 'active' AND role = 'treasurer'",
    args: [stageId],
  });
  return (res.rows as unknown as { rider_id: string }[]).map((r) => r.rider_id);
}

// An exited member loses access to stage meetings, roster and other riders'
 // records, but does not lose their personal financial history or loan debt.
stageRoutes.get("/stages/finance/history",async(c)=>{
  const user=c.get("user");
  const stageScope=stageWorldPredicate(await stageWorldIsSandbox(),"s");
  const [contributions,loans,repayments,journal]=await Promise.all([
    db.execute({sql:`SELECT sc.id,sc.stage_id,s.name AS stage_name,sc.cycle_id,sc.amount,sc.method,sc.status,sc.created_at,sc.confirmed_at
      FROM stage_contributions sc JOIN stages s ON s.id=sc.stage_id WHERE sc.member_id=? AND ${stageScope} ORDER BY sc.created_at DESC LIMIT 200`,args:[user.sub]}),
    db.execute({sql:`SELECT l.id,l.stage_id,s.name AS stage_name,l.cycle_id,l.amount,l.total_repayment,l.status,l.requested_at,l.due_date,
      MAX(0,l.total_repayment-COALESCE((SELECT SUM(r.amount) FROM stage_repayments r WHERE r.loan_id=l.id AND r.status='confirmed'),0)) AS remaining
      FROM stage_loans l JOIN stages s ON s.id=l.stage_id WHERE l.member_id=? AND ${stageScope} ORDER BY l.requested_at DESC LIMIT 200`,args:[user.sub]}),
    db.execute({sql:`SELECT r.id,r.loan_id,l.stage_id,s.name AS stage_name,r.amount,r.method,r.status,r.created_at,r.confirmed_at
      FROM stage_repayments r JOIN stage_loans l ON l.id=r.loan_id JOIN stages s ON s.id=l.stage_id WHERE l.member_id=? AND ${stageScope} ORDER BY r.created_at DESC LIMIT 200`,args:[user.sub]}),
    db.execute({sql:`SELECT t.id,t.stage_id,s.name AS stage_name,t.cycle_id,t.type,t.amount,t.created_at,t.narrative
      FROM stage_transactions t JOIN stages s ON s.id=t.stage_id WHERE t.member_id=? AND ${stageScope} ORDER BY t.created_at DESC LIMIT 200`,args:[user.sub]}),
  ]);
  return c.json({contributions:contributions.rows,loans:loans.rows,repayments:repayments.rows,journal:journal.rows});
});

// ---- Stages ----------------------------------------------------------

/** Includes each stage's current pot inline (via its active cycle) so
 * callers like the rider Home/Wallet teaser card can render in one round
 * trip instead of following up with a per-stage GET /stages/:id. */
stageRoutes.get("/stages/mine", async (c) => {
  const user = c.get("user");
  const stageScope=stageWorldPredicate(await stageWorldIsSandbox(),"s");
  const res = await db.execute({
    sql: `SELECT s.*, m.role,
                 (SELECT id FROM stage_cycles WHERE stage_id = s.id AND status = 'active' ORDER BY created_at DESC LIMIT 1) AS active_cycle_id,
                 ${verifiedPotSql("(SELECT id FROM stage_cycles WHERE stage_id = s.id AND status = 'active' ORDER BY created_at DESC LIMIT 1)")} AS pot
          FROM stages s
          JOIN stage_members m ON m.stage_id = s.id
          WHERE m.rider_id = ? AND m.status = 'active' AND ${stageScope}`,
    args: [user.sub],
  });
  return c.json({ stages: res.rows });
});

/** Every active stage this rider hasn't joined yet — how they discover and
 * join a circle admin already registered for their stage. */
stageRoutes.get("/stages/discover", async (c) => {
  const user = c.get("user");
  const world = await getPlatformEnvironment();
  const res = await db.execute({
    sql: `SELECT s.*, (SELECT COUNT(*) FROM stage_members m2 WHERE m2.stage_id = s.id AND m2.status = 'active') AS member_count
          FROM stages s
          WHERE s.status = 'active' AND s.approval_status = 'approved' AND ${visibleInWorld(world, "s.id")} AND ${stageWorldPredicate(world==='sandbox',"s")}
            AND NOT EXISTS (SELECT 1 FROM stage_members m WHERE m.stage_id = s.id AND m.rider_id = ? AND m.status = 'active')
          ORDER BY s.created_at DESC LIMIT 100`,
    args: [user.sub],
  });
  return c.json({ stages: res.rows });
});

const createStageSchema = z.object({
  name: z.string().trim().min(2),
  area: z.string().trim().optional(),
  address: z.string().trim().optional(),
  description: z.string().trim().optional(),
});

/** A rider proposing a stage — always allowed, but goes into
 * approval_status='pending' until Peebee admin reviews it (see
 * POST /admin/stages/:id/approve). Every stage is canonical once approved:
 * the case/whitespace-insensitive uniqueness index on stages(name) means
 * "Airport Stage" and "airport stage " can't both exist, so this checks
 * for a name collision up front and points the rider at the existing
 * circle instead of letting them file a duplicate proposal. */
stageRoutes.post("/stages", async (c) => {
  const user = c.get("user");
  const proGate = await assertProIfRequired(c, user.sub);
  if (proGate) return proGate;
  const parsed = createStageSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "validation_error", details: parsed.error.flatten() }, 400);

  const existing = await db.execute({
    sql: "SELECT id FROM stages WHERE approval_status = 'approved' AND LOWER(TRIM(name)) = LOWER(TRIM(?))",
    args: [parsed.data.name],
  });
  const existingStage = existing.rows[0] as unknown as { id: string } | undefined;
  if (existingStage) {
    return c.json({ error: "stage_exists", message: "A stage with that name already exists — join it instead.", stageId: existingStage.id }, 409);
  }

  const id = newId((await stageWorldIsSandbox())?"prac_stage":"stage");
  const [created] = await executeBatch([
    {
      sql: `INSERT INTO stages (id, name, area, address, description, created_by, group_admin_id, approval_status)
            SELECT ?, ?, ?, ?, ?, ?, ?, 'pending' WHERE EXISTS (${await unassignedVerifiedRider()})`,
      args: [id, parsed.data.name, parsed.data.area ?? null, parsed.data.address ?? null, parsed.data.description ?? null,
        user.sub, user.sub, user.sub, id],
    },
    {
      sql: `INSERT INTO stage_members (id, stage_id, rider_id, role)
            SELECT ?, id, ?, 'chairman' FROM stages WHERE id = ?`,
      args: [newId("smem"), user.sub, id],
    },
  ]);
  if (!created) return c.json({ error: "stage_enrollment_unavailable", message: "A verified rider without a stage assignment is required." }, 409);
  return c.json({ stageId: id, status: "pending" });
});

const stageMemberProfileSchema = z.object({
  nationality: z.string().trim().max(60).nullable().optional(),
  district: z.string().trim().max(60).nullable().optional(),
  gender: z.enum(["male", "female", "other"]).nullable().optional(),
  date_of_birth: z.string().nullable().optional(),
  household_size: z.number().int().positive().nullable().optional(),
  literate: z.union([z.literal(0), z.literal(1)]).nullable().optional(),
});

/** RSLA-specific membership details — separate from the rider's core Peebee
 * profile (see migration 0062). Self-service only: a member reads/writes
 * their own row, never another member's. */
stageRoutes.get("/stages/:id/members/me/profile", async (c) => {
  const stageId = c.req.param("id");
  const user = c.get("user");
  const membership = await getMembership(stageId, user.sub);
  if (!membership) return c.json({ error: "not_a_member", message: "You're not a member of this stage circle." }, 403);
  const res = await db.execute({
    sql: `SELECT nationality, district, gender, date_of_birth, household_size, literate, profile_completed_at
          FROM stage_members WHERE stage_id = ? AND rider_id = ?`,
    args: [stageId, user.sub],
  });
  return c.json(res.rows[0] ?? {});
});

stageRoutes.put("/stages/:id/members/me/profile", async (c) => {
  const stageId = c.req.param("id");
  const user = c.get("user");
  const membership = await getMembership(stageId, user.sub);
  if (!membership) return c.json({ error: "not_a_member", message: "You're not a member of this stage circle." }, 403);
  const parsed = stageMemberProfileSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "validation_error", details: parsed.error.flatten() }, 400);

  const sets: string[] = [];
  const args: (string | number | null)[] = [];
  for (const [key, value] of Object.entries(parsed.data)) {
    if (value === undefined) continue;
    sets.push(`${key} = ?`);
    args.push(value);
  }
  if (sets.length === 0) return c.json({ ok: true });
  sets.push("profile_completed_at = datetime('now')");
  await db.execute({
    sql: `UPDATE stage_members SET ${sets.join(", ")} WHERE stage_id = ? AND rider_id = ?`,
    args: [...args, stageId, user.sub],
  });
  return c.json({ ok: true });
});

stageRoutes.get("/stages/:id", async (c) => {
  const stageId = c.req.param("id");
  const user = c.get("user");
  const membership = await getMembership(stageId, user.sub);
  if (!membership) return c.json({ error: "not_a_member", message: "You're not a member of this stage circle." }, 403);

  const stageRes = await db.execute({ sql: "SELECT * FROM stages WHERE id = ?", args: [stageId] });
  const stage = stageRes.rows[0];
  if (!stage) return c.json({ error: "not_found", message: "That couldn't be found." }, 404);
  const stageRow = stage as unknown as { approval_status: string; created_by: string | null };
  if (stageRow.approval_status !== "approved" && stageRow.created_by !== user.sub) {
    return c.json({ error: "not_found", message: "That couldn't be found." }, 404);
  }

  const membersRes = await db.execute({
    sql: `SELECT m.rider_id, m.role, u.name FROM stage_members m
          JOIN users u ON u.id = m.rider_id
          WHERE m.stage_id = ? AND m.status = 'active'`,
    args: [stageId],
  });

  const cycle = await getActiveCycle(stageId);
  let pot = 0;
  let outOnLoan = 0;
  if (cycle) {
    const potRes = await db.execute({
      sql: `SELECT ${verifiedPotSql("?")} AS pot`,
      args: [cycle.id, cycle.id, cycle.id],
    });
    pot = Number(potRes.rows[0]?.pot) || 0;
    const loanRes = await db.execute({
      sql: `SELECT COALESCE(SUM(total_repayment), 0) AS total,
                   (SELECT COALESCE(SUM(r.amount), 0) FROM stage_repayments r
                    JOIN stage_loans l2 ON l2.id = r.loan_id WHERE l2.cycle_id = ? AND l2.status IN ('disbursed','defaulted') AND r.status = 'confirmed') AS repaid
            FROM stage_loans WHERE cycle_id = ? AND status IN ('disbursed','defaulted')`,
      args: [cycle.id, cycle.id],
    });
    const total = Number(loanRes.rows[0]?.total) || 0;
    const repaid = Number(loanRes.rows[0]?.repaid) || 0;
    outOnLoan = Math.max(0, total - repaid);
  }

  const groupAdminId = (stage as unknown as { group_admin_id: string | null }).group_admin_id ?? null;
  let approvalWorkflow: { role: string; approvals_required: number; rejections_required: number }[] = [];
  if (cycle) {
    const wfRes = await db.execute({
      sql: "SELECT role, approvals_required, rejections_required FROM stage_loan_approval_workflow WHERE cycle_id = ?",
      args: [cycle.id],
    });
    approvalWorkflow = wfRes.rows as unknown as typeof approvalWorkflow;
  }

  return c.json({
    stage,
    members: membersRes.rows,
    myRole: membership.role,
    cycle: cycle ?? null,
    pot,
    outOnLoan,
    groupAdminId,
    isGroupAdmin: groupAdminId === user.sub,
    approvalWorkflow,
    financeReviewAvailable: await hasTable("stage_finance_cash_reviews"),
    disputeReviewAvailable: !inPractice()&&(await getPlatformEnvironment())==="sandbox"&&stageId.startsWith("prac_")&&await disputesReady(),
    offlineAvailable: !inPractice() && (await stageWorldIsSandbox()) && await hasTable("stage_offline_cash_intents"),
  });
});

const setMemberRoleSchema = z.object({ role: z.enum(["member", ...OFFICER_ROLES]) });

/** Step 5 of the guided RSLA launch wizard: the group admin directly seats
 * officers rather than running an election for a brand-new circle with no
 * track record to vote on yet. Elections (POST /stages/:id/elections) stay
 * available for re-electing officers on a later cycle. Group-admin-only —
 * more sensitive than the general canManageStage (officer-or-admin) gate,
 * since it lets one person hand out every other role. */
stageRoutes.put("/stages/:id/members/:riderId/role", async (c) => {
  const stageId = c.req.param("id");
  const targetRiderId = c.req.param("riderId");
  const user = c.get("user");
  const groupAdminId = await getGroupAdminId(stageId);
  if (groupAdminId !== user.sub || !(await getMembership(stageId,user.sub))) return c.json({ error: "forbidden", message: "Only the active group admin can assign roles." }, 403);

  const parsed = setMemberRoleSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "validation_error", details: parsed.error.flatten() }, 400);
  const target = await getMembership(stageId, targetRiderId);
  if (!target) return c.json({ error: "not_a_member", message: "That rider isn't an active member of this circle." }, 400);

  await db.execute({ sql: "UPDATE stage_members SET role = ? WHERE stage_id = ? AND rider_id = ?", args: [parsed.data.role, stageId, targetRiderId] });
  return c.json({ ok: true });
});

/** Marks the RSLA live — the last step of the guided setup wizard.
 * Requires at least a cycle and a non-empty approval workflow; members and
 * roles are encouraged but not hard-blocked, since the group admin can add
 * those later (per the deliberate "can skip and add later" design). */
stageRoutes.post("/stages/:id/launch", async (c) => {
  const stageId = c.req.param("id");
  const user = c.get("user");
  if (!(await canManageStage(stageId, user.sub))) {
    return c.json({ error: "officers_only", message: "Only the group admin or an elected officer can do that." }, 403);
  }
  const cycle = await getActiveCycle(stageId);
  if (!cycle) return c.json({ error: "no_active_cycle", message: "Add a savings cycle before launching." }, 400);
  const wfRes = await db.execute({ sql: "SELECT 1 FROM stage_loan_approval_workflow WHERE cycle_id = ? LIMIT 1", args: [cycle.id] });
  if (wfRes.rows.length === 0) return c.json({ error: "no_workflow", message: "Set up a loan approval workflow before launching." }, 400);

  await db.execute({ sql: "UPDATE stages SET rsla_launched_at = datetime('now') WHERE id = ?", args: [stageId] });
  await postSystemMessage(stageId, user.sub, "rsla_launched", "The RSLA is now live.");
  return c.json({ ok: true });
});

const transferAdminSchema = z.object({ targetRiderId: z.string() });

/** Onboarding + succession lever: the group admin invites members directly
 * rather than relying only on self-discovery, and can hand the role to
 * anyone else who is still an active member (e.g. before they leave the
 * stage or the app). */
stageRoutes.post("/stages/:id/transfer-admin", async (c) => {
  const stageId = c.req.param("id");
  const user = c.get("user");
  const groupAdminId = await getGroupAdminId(stageId);
  if (groupAdminId !== user.sub) return c.json({ error: "forbidden", message: "Only the current group admin can do that." }, 403);

  const parsed = transferAdminSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "validation_error", details: parsed.error.flatten() }, 400);
  const target = await getMembership(stageId, parsed.data.targetRiderId);
  if (!target) return c.json({ error: "not_a_member", message: "That rider isn't an active member of this circle." }, 400);

  await db.execute({ sql: "UPDATE stages SET group_admin_id = ? WHERE id = ?", args: [parsed.data.targetRiderId, stageId] });
  await postSystemMessage(stageId, user.sub, "group_admin_transferred", "Group admin rights were transferred to another member.", parsed.data.targetRiderId);
  return c.json({ ok: true });
});

const constitutionSchema = z.object({
  constitution: z.string().trim().max(8000).nullable(),
});

/** Saves or clears the stage's written constitution (stages.constitution).
 * Group-admin-only; readable by every active member via GET /stages/:id. */
stageRoutes.put("/stages/:id/constitution", async (c) => {
  const stageId = c.req.param("id");
  const user = c.get("user");
  const groupAdminId = await getGroupAdminId(stageId);
  if (groupAdminId !== user.sub || !(await getMembership(stageId, user.sub))) {
    return c.json({ error: "forbidden", message: "Only the active group admin can update the constitution." }, 403);
  }
  const parsed = constitutionSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "validation_error", details: parsed.error.flatten() }, 400);
  const text = parsed.data.constitution && parsed.data.constitution.length > 0 ? parsed.data.constitution : null;
  await db.execute({
    sql: "UPDATE stages SET constitution = ?, updated_at = datetime('now') WHERE id = ?",
    args: [text, stageId],
  });
  await postSystemMessage(stageId, user.sub, "constitution_updated", text ? "The stage constitution was updated." : "The stage constitution was cleared.");
  return c.json({ ok: true, constitution: text });
});

/** Controlled member exit: marks stage_members.status = 'left' while preserving
 * historical ledger and share-out rights (accessible via /stages/finance/history).
 * Blocks exit when the member holds an unresolved financial obligation or is
 * the group admin with other active members still in the stage. The 0265 DB
 * trigger automatically revokes any pending officer cash reviews and loan vote
 * mandates when status transitions to 'left'. */
stageRoutes.post("/stages/:id/leave", async (c) => {
  const stageId = c.req.param("id");
  const user = c.get("user");
  const membership = await getMembership(stageId, user.sub);
  if (!membership) return c.json({ error: "not_a_member", message: "You're not an active member of this stage circle." }, 403);

  // Reuse the same predicates for friendly feedback and the final atomic guard.
  const blockers = [
    `SELECT 1 FROM stage_loans l WHERE l.stage_id = ? AND l.member_id = ?
      AND (l.status IN ('pending','approved','disbursed') OR
        (l.status = 'defaulted' AND l.total_repayment > COALESCE(
          (SELECT SUM(r.amount) FROM stage_repayments r WHERE r.loan_id=l.id AND r.status='confirmed'),0)))`,
    `SELECT 1 FROM stage_contributions sc JOIN stage_cycles cy ON cy.id=sc.cycle_id
      WHERE cy.stage_id=? AND sc.member_id=? AND sc.status='pending'`,
    `SELECT 1 FROM stage_repayments r JOIN stage_loans l ON l.id=r.loan_id
      WHERE l.stage_id=? AND l.member_id=? AND r.status='pending'`,
  ];
  if (await hasTable("stage_cash_disputes")) {
    blockers.push(`SELECT 1 FROM stage_cash_disputes d WHERE d.stage_id=? AND d.owner_id=?
      AND NOT EXISTS (SELECT 1 FROM stage_cash_dispute_outcomes o WHERE o.dispute_id=d.id)`);
  }
  const [groupAdminId, otherMembersRes, checks] = await Promise.all([
    getGroupAdminId(stageId),
    db.execute({ sql: "SELECT COUNT(*) AS n FROM stage_members WHERE stage_id = ? AND status = 'active' AND rider_id <> ?", args: [stageId, user.sub] }),
    Promise.all(blockers.map(sql => db.execute({ sql: sql + " LIMIT 1", args: [stageId, user.sub] }))),
  ]);
  const blocked = checks.map(check => check.rows.length > 0);

  const otherActiveCount = Number(otherMembersRes.rows[0]?.n ?? 0);
  if (groupAdminId === user.sub && otherActiveCount > 0) {
    return c.json({ error: "transfer_admin_before_leave", message: "Transfer group admin rights to another active member before leaving." }, 409);
  }
  if (blocked[0]) {
    return c.json({ error: "active_loan_blocks_leave", message: "Settle or cancel your active loan before leaving this stage." }, 409);
  }
  if (blocked[1] || blocked[2]) {
    return c.json({ error: "pending_cash_blocks_leave", message: "Resolve or cancel your pending cash records before leaving this stage." }, 409);
  }
  if (blocked[3]) {
    return c.json({ error: "active_dispute_blocks_leave", message: "Wait for your open cash dispute review to finish before leaving this stage." }, 409);
  }

  // changes() links each cleanup to the preceding write. If eligibility
  // changed while the request was in flight, no membership or rider is changed.
  const [left] = await executeBatch([
    {
      sql: `UPDATE stage_members SET status='left', left_at=datetime('now')
        WHERE stage_id=? AND rider_id=? AND status='active'
          AND EXISTS (SELECT 1 FROM stages s WHERE s.id=stage_members.stage_id AND s.group_admin_id IS ?
            AND (s.group_admin_id IS NOT stage_members.rider_id OR NOT EXISTS (
              SELECT 1 FROM stage_members other WHERE other.stage_id=s.id
                AND other.rider_id<>stage_members.rider_id AND other.status='active')))
          AND ${blockers.map(sql => "NOT EXISTS (" + sql + ")").join(" AND ")}`,
      args: [stageId, user.sub, groupAdminId, ...blockers.flatMap(() => [stageId, user.sub])],
    },
    ...(groupAdminId === user.sub ? [{
      sql: "UPDATE stages SET group_admin_id=NULL, updated_at=datetime('now') WHERE id=? AND group_admin_id=? AND changes()=1",
      args: [stageId, user.sub],
    }] : []),
    {
      sql: "UPDATE riders SET stage_id=NULL WHERE user_id=? AND stage_id=? AND changes()=1",
      args: [user.sub, stageId],
    },
  ]);
  if (left !== 1) return c.json({ error: "membership_changed", message: "Stage records changed. Refresh and review your obligations before leaving." }, 409);

  return c.json({ ok: true });
});

const inviteSchema = z.object({ phone: z.string().trim().min(6) });

/** Group-admin-only direct onboarding by phone number, alongside the
 * existing self-serve discover/join path. */
stageRoutes.post("/stages/:id/invite", async (c) => {
  const stageId = c.req.param("id");
  const user = c.get("user");
  const groupAdminId = await getGroupAdminId(stageId);
  if (groupAdminId !== user.sub) return c.json({ error: "forbidden", message: "Only the group admin can invite members." }, 403);

  const parsed = inviteSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "validation_error", details: parsed.error.flatten() }, 400);

  const rider = await findActiveUserWithRoleByIdentifier(parsed.data.phone, "rider");
  if (!rider||isDemoUserId(rider.id)!==(await stageWorldIsSandbox())) return c.json({ error: "not_found", message: "No active rider found with that phone number in this environment." }, 404);

  const existing = await db.execute({ sql: "SELECT status FROM stage_members WHERE stage_id = ? AND rider_id = ?", args: [stageId, rider.id] });
  if ((existing.rows[0] as unknown as { status: string } | undefined)?.status === "active") {
    return c.json({ error: "already_member", message: `${rider.name} is already a member of this circle.` }, 400);
  }
  if (!await enrollStageRider(stageId, rider.id, user.sub)) {
    return c.json({ error: "stage_enrollment_unavailable", message: "Enrollment requires verified riders, an active approved stage, and a matching stage assignment." }, 409);
  }
  await postSystemMessage(stageId, user.sub, "member_invited", `${rider.name} was added to the circle by the group admin.`);
  return c.json({ ok: true, riderId: rider.id, name: rider.name });
});

stageRoutes.post("/stages/:id/join", async (c) => {
  const stageId = c.req.param("id");
  const user = c.get("user");
  const proGate = await assertProIfRequired(c, user.sub);
  if (proGate) return proGate;
  const stageRes = await db.execute({ sql: "SELECT approval_status FROM stages WHERE id = ?", args: [stageId] });
  const stageRow = stageRes.rows[0] as unknown as { approval_status: string } | undefined;
  if (!stageRow) return c.json({ error: "not_found", message: "That couldn't be found." }, 404);
  if (stageRow.approval_status !== "approved") {
    return c.json({ error: "not_approved", message: "This stage hasn't been approved yet." }, 403);
  }
  if (await getMembership(stageId, user.sub)) return c.json({ ok: true });
  if (!await enrollStageRider(stageId, user.sub)) {
    if (await getMembership(stageId, user.sub)) return c.json({ ok: true });
    return c.json({ error: "stage_enrollment_unavailable", message: "Only verified riders assigned to this stage or without a stage can join an active stage." }, 409);
  }
  await postSystemMessage(stageId, user.sub, "member_joined", `${user.name} joined the circle.`);
  return c.json({ ok: true });
});

// ---- Officer elections (session-based) ------------------------------------
// An election is a deliberate, time-boxed event the group admin activates —
// not an always-open self-nomination. Phases: nominating -> voting -> closed
// (results tallied but hidden) -> published (admin makes it public).

const MAX_VOICE_BYTES = 8 * 1024 * 1024;
const ALLOWED_VOICE_MIME = new Set(["audio/mpeg", "audio/mp4", "audio/aac", "audio/ogg", "audio/webm", "audio/wav", "audio/x-m4a"]);

type ElectionSession = {
  id: string;
  stage_id: string;
  roles: string;
  status: "nominating" | "voting" | "closed" | "published";
  nomination_deadline: string;
  voting_deadline: string | null;
  vote_change_grace_seconds: number;
};

async function getActiveElectionSession(stageId: string): Promise<ElectionSession | undefined> {
  const res = await db.execute({
    sql: `SELECT * FROM stage_election_sessions WHERE stage_id = ? AND status != 'published' ORDER BY created_at DESC LIMIT 1`,
    args: [stageId],
  });
  return res.rows[0] as unknown as ElectionSession | undefined;
}

const createSessionSchema = z.object({
  roles: z.array(z.enum(OFFICER_ROLES)).min(1),
  nominationDeadline: z.string(),
  voteChangeGraceSeconds: z.number().int().min(0).max(3600).optional(),
});

type OpenSessionInput = { roles: OfficerRole[]; nominationDeadline: string; voteChangeGraceSeconds?: number };

/** Creates the session, one election per role, and the group-chat notice.
 * Callers must have already checked there is no active session. */
async function openElectionSession(stageId: string, userId: string, input: OpenSessionInput): Promise<string> {
  const sessionId = newId("esess");
  await db.execute({
    sql: `INSERT INTO stage_election_sessions (id, stage_id, roles, nomination_deadline, vote_change_grace_seconds, created_by)
          VALUES (?, ?, ?, ?, ?, ?)`,
    args: [sessionId, stageId, JSON.stringify(input.roles), input.nominationDeadline, input.voteChangeGraceSeconds ?? 120, userId],
  });
  for (const role of input.roles) {
    await db.execute({
      sql: "INSERT INTO stage_officer_elections (id, stage_id, role, session_id) VALUES (?, ?, ?, ?)",
      args: [newId("elec"), stageId, role, sessionId],
    });
  }
  await postSystemMessage(
    stageId,
    userId,
    "election_opened",
    `An election was opened for: ${input.roles.map((r) => r.replace("_", " ")).join(", ")}. Apply before ${input.nominationDeadline}.`,
    sessionId,
  );
  return sessionId;
}

/** Starts a new election — the group admin (or an officer) names which
 * roles are up for election and when self-nominations close. Only one
 * non-published session may exist per stage at a time. */
stageRoutes.post("/stages/:id/elections/sessions", async (c) => {
  const stageId = c.req.param("id");
  const user = c.get("user");
  if (!(await canManageStage(stageId, user.sub))) {
    return c.json({ error: "officers_only", message: "Only the group admin or an elected officer can do that." }, 403);
  }
  const existing = await getActiveElectionSession(stageId);
  if (existing) return c.json({ error: "session_active", message: "An election is already in progress.", sessionId: existing.id }, 400);

  const parsed = createSessionSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "validation_error", details: parsed.error.flatten() }, 400);

  const sessionId = await openElectionSession(stageId, user.sub, parsed.data);
  return c.json({ sessionId });
});

/** The active (non-published) session, its per-role elections, and every
 * applicant's rich profile — enough for a voter to review before choosing.
 * Vote counts are only included once the requester is allowed to see them:
 * the group admin/officers any time, everyone else only once published. */
stageRoutes.get("/stages/:id/elections/sessions/active", async (c) => {
  const stageId = c.req.param("id");
  const user = c.get("user");
  const membership = await getMembership(stageId, user.sub);
  if (!membership) return c.json({ error: "not_a_member", message: "You're not a member of this stage circle." }, 403);

  const session = await getActiveElectionSession(stageId);
  if (!session) return c.json({ session: null, elections: [], isManager: await canManageStage(stageId, user.sub) });

  const canSeeCounts = session.status === "published" || (await canManageStage(stageId, user.sub));

  const electionsRes = await db.execute({
    sql: "SELECT id, role, status, winner_rider_id FROM stage_officer_elections WHERE session_id = ?",
    args: [session.id],
  });
  const elections = electionsRes.rows as unknown as { id: string; role: string; status: string; winner_rider_id: string | null }[];

  const withDetail = await Promise.all(
    elections.map(async (election) => {
      const nomineesRes = await db.execute({
        sql: `SELECT n.candidate_rider_id, u.name, r.profile_photo_key, r.rating, r.vehicle_info, u.created_at AS member_since,
                     n.statement, n.voice_note_key
              FROM stage_officer_nominations n
              JOIN users u ON u.id = n.candidate_rider_id
              LEFT JOIN riders r ON r.user_id = n.candidate_rider_id
              WHERE n.election_id = ?`,
        args: [election.id],
      });
      let myVote: string | null = null;
      const myVoteRes = await db.execute({
        sql: "SELECT candidate_rider_id, updated_at FROM stage_officer_votes WHERE election_id = ? AND voter_rider_id = ?",
        args: [election.id, user.sub],
      });
      const myVoteRow = myVoteRes.rows[0] as unknown as { candidate_rider_id: string; updated_at: string } | undefined;
      let canChangeVote = true;
      if (myVoteRow) {
        myVote = myVoteRow.candidate_rider_id;
        const votedAt = new Date(myVoteRow.updated_at.replace(" ", "T") + "Z").getTime();
        canChangeVote = (Date.now() - votedAt) / 1000 <= session.vote_change_grace_seconds;
      }
      let tallies: Record<string, number> | undefined;
      if (canSeeCounts) {
        const tallyRes = await db.execute({
          sql: "SELECT candidate_rider_id, COUNT(*) AS n FROM stage_officer_votes WHERE election_id = ? GROUP BY candidate_rider_id",
          args: [election.id],
        });
        tallies = Object.fromEntries((tallyRes.rows as unknown as { candidate_rider_id: string; n: number }[]).map((r) => [r.candidate_rider_id, Number(r.n) || 0]));
      }
      return { ...election, nominees: nomineesRes.rows, myVote, canChangeVote, tallies: tallies ?? null };
    }),
  );

  return c.json({
    session: { ...session, roles: JSON.parse(session.roles) as string[] },
    elections: withDetail,
    isManager: await canManageStage(stageId, user.sub),
  });
});

const applySchema = z.object({ statement: z.string().trim().max(1000).optional() });

/** Self-application ("nomination") during the session's nominating phase.
 * Anyone eligible can apply for themselves — this isn't one member
 * nominating another. */
stageRoutes.post("/stages/elections/:electionId/apply", async (c) => {
  const electionId = c.req.param("electionId");
  const user = c.get("user");
  const electionRes = await db.execute({
    sql: `SELECT e.id, e.stage_id, e.role, s.id AS session_id, s.status, s.nomination_deadline
          FROM stage_officer_elections e JOIN stage_election_sessions s ON s.id = e.session_id
          WHERE e.id = ?`,
    args: [electionId],
  });
  const election = electionRes.rows[0] as unknown as { id: string; stage_id: string; session_id: string; status: string; nomination_deadline: string } | undefined;
  if (!election) return c.json({ error: "not_found", message: "That couldn't be found." }, 404);
  const membership = await getMembership(election.stage_id, user.sub);
  if (!membership) return c.json({ error: "not_a_member", message: "You're not a member of this stage circle." }, 403);
  if (election.status !== "nominating" || new Date() > new Date(election.nomination_deadline.replace(" ", "T") + "Z")) {
    return c.json({ error: "nominations_closed", message: "Applications for this role are closed." }, 400);
  }

  // One position per applicant per election session — applying for
  // Treasurer, for instance, rules out also applying for Secretary in the
  // same session. Doesn't block re-applying for the *same* role (the
  // ON CONFLICT below updates that statement in place).
  const otherApplication = await db.execute({
    sql: `SELECT e.role FROM stage_officer_nominations n
          JOIN stage_officer_elections e ON e.id = n.election_id
          WHERE e.session_id = ? AND n.candidate_rider_id = ? AND n.election_id != ?`,
    args: [election.session_id, user.sub, electionId],
  });
  const otherRole = (otherApplication.rows[0] as unknown as { role: string } | undefined)?.role;
  if (otherRole) {
    return c.json({ error: "already_applied_elsewhere", message: `You've already applied for ${otherRole.replace("_", " ")} this election — you can only run for one position.` }, 400);
  }

  const parsed = applySchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "validation_error", details: parsed.error.flatten() }, 400);

  await db.execute({
    sql: `INSERT INTO stage_officer_nominations (id, election_id, candidate_rider_id, nominated_by, statement)
          VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(election_id, candidate_rider_id) DO UPDATE SET statement = excluded.statement`,
    args: [newId("nom"), electionId, user.sub, user.sub, parsed.data.statement ?? null],
  });
  await postSystemMessage(election.stage_id, user.sub, "election_application", `${user.name} applied to run.`, electionId);
  return c.json({ ok: true });
});

/** Uploads/replaces the applicant's own voice-note pitch — same R2 pattern
 * as contribution/repayment proof photos, just an audio mime allowlist. */
stageRoutes.post("/stages/elections/:electionId/apply/voice", async (c) => {
  const electionId = c.req.param("electionId");
  const user = c.get("user");
  const nomRes = await db.execute({
    sql: `SELECT n.id, e.stage_id FROM stage_officer_nominations n JOIN stage_officer_elections e ON e.id = n.election_id
          WHERE n.election_id = ? AND n.candidate_rider_id = ?`,
    args: [electionId, user.sub],
  });
  const nomination = nomRes.rows[0] as unknown as { id: string; stage_id: string } | undefined;
  if (!nomination) return c.json({ error: "not_found", message: "Apply with a statement first." }, 404);

  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return c.json({ error: "missing_file", message: "Choose an audio file." }, 400);
  if (!ALLOWED_VOICE_MIME.has(baseMimeType(file.type))) return c.json({ error: "unsupported_file_type", message: "Use a common audio format (mp3, m4a, ogg, wav)." }, 400);
  if (file.size > MAX_VOICE_BYTES) return c.json({ error: "file_too_large", message: "That audio file is too large." }, 400);

  const ext = extensionForMime(file.type, "m4a");
  const key = `stages/${nomination.stage_id}/elections/${electionId}/${user.sub}.${ext}`;
  await getR2Bucket().put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type } });
  await db.execute({ sql: "UPDATE stage_officer_nominations SET voice_note_key = ? WHERE election_id = ? AND candidate_rider_id = ?", args: [key, electionId, user.sub] });
  return c.json({ ok: true });
});

/** Streams a nominee's voice-note pitch — same "only fetch the blob when
 * the listener actually taps play" pattern as GET /chat/media/:messageId. */
stageRoutes.get("/stages/elections/:electionId/voice/:candidateRiderId", async (c) => {
  const electionId = c.req.param("electionId");
  const candidateRiderId = c.req.param("candidateRiderId");
  const user = c.get("user");
  const nomRes = await db.execute({
    sql: `SELECT n.voice_note_key, e.stage_id FROM stage_officer_nominations n JOIN stage_officer_elections e ON e.id = n.election_id
          WHERE n.election_id = ? AND n.candidate_rider_id = ?`,
    args: [electionId, candidateRiderId],
  });
  const nomination = nomRes.rows[0] as unknown as { voice_note_key: string | null; stage_id: string } | undefined;
  if (!nomination?.voice_note_key) return c.json({ error: "not_found", message: "That couldn't be found." }, 404);
  const membership = await getMembership(nomination.stage_id, user.sub);
  if (!membership) return c.json({ error: "not_a_member", message: "You're not a member of this stage circle." }, 403);

  const object = await getR2Bucket().get(nomination.voice_note_key);
  if (!object) return c.json({ error: "not_found", message: "That couldn't be found." }, 404);
  return new Response(object.body, { headers: uploadResponseHeaders(object.httpMetadata?.contentType, "application/octet-stream") });
});

/** Starts the voting phase — closes nominations early if need be, opens
 * voting for votingHours. */
stageRoutes.post("/stages/:id/elections/sessions/:sessionId/start-voting", async (c) => {
  const stageId = c.req.param("id");
  const sessionId = c.req.param("sessionId");
  const user = c.get("user");
  if (!(await canManageStage(stageId, user.sub))) {
    return c.json({ error: "officers_only", message: "Only the group admin or an elected officer can do that." }, 403);
  }
  const sessionRes = await db.execute({ sql: "SELECT id, status FROM stage_election_sessions WHERE id = ? AND stage_id = ?", args: [sessionId, stageId] });
  const session = sessionRes.rows[0] as unknown as { id: string; status: string } | undefined;
  if (!session) return c.json({ error: "not_found", message: "That couldn't be found." }, 404);
  if (session.status !== "nominating") return c.json({ error: "not_nominating", message: "This election isn't in its nomination phase." }, 400);

  const parsed = z.object({ votingHours: z.number().positive().max(168) }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "validation_error", details: parsed.error.flatten() }, 400);

  const votingDeadline = new Date(Date.now() + parsed.data.votingHours * 3_600_000).toISOString();
  await db.execute({
    sql: "UPDATE stage_election_sessions SET status = 'voting', voting_deadline = ?, voting_started_at = datetime('now') WHERE id = ?",
    args: [votingDeadline, sessionId],
  });
  await postSystemMessage(stageId, user.sub, "election_voting_started", `Voting is open — closes in ${parsed.data.votingHours}h.`, sessionId);
  return c.json({ ok: true });
});

const voteElectionSchema = z.object({ candidateRiderId: z.string() });

stageRoutes.post("/stages/elections/:electionId/vote", async (c) => {
  const electionId = c.req.param("electionId");
  const user = c.get("user");
  const parsed = voteElectionSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "validation_error", details: parsed.error.flatten() }, 400);

  const electionRes = await db.execute({
    sql: `SELECT e.id, e.stage_id, e.role, s.id AS session_id, s.status, s.voting_deadline, s.vote_change_grace_seconds
          FROM stage_officer_elections e JOIN stage_election_sessions s ON s.id = e.session_id
          WHERE e.id = ?`,
    args: [electionId],
  });
  const election = electionRes.rows[0] as unknown as
    | { id: string; stage_id: string; role: string; session_id: string; status: string; voting_deadline: string | null; vote_change_grace_seconds: number }
    | undefined;
  if (!election || election.status !== "voting" || (election.voting_deadline && new Date() > new Date(election.voting_deadline.replace(" ", "T") + "Z"))) {
    return c.json({ error: "election_closed", message: "This vote isn't open anymore." }, 400);
  }
  const membership = await getMembership(election.stage_id, user.sub);
  if (!membership) return c.json({ error: "not_a_member", message: "You're not a member of this stage circle." }, 403);
  const nomineeCheck = await db.execute({
    sql: "SELECT 1 FROM stage_officer_nominations WHERE election_id = ? AND candidate_rider_id = ?",
    args: [electionId, parsed.data.candidateRiderId],
  });
  if (nomineeCheck.rows.length === 0) return c.json({ error: "not_a_nominee", message: "That person isn't running for this role." }, 400);

  const existingVoteRes = await db.execute({
    sql: "SELECT updated_at FROM stage_officer_votes WHERE election_id = ? AND voter_rider_id = ?",
    args: [electionId, user.sub],
  });
  const existingVote = existingVoteRes.rows[0] as unknown as { updated_at: string } | undefined;
  if (existingVote) {
    const votedAt = new Date(existingVote.updated_at.replace(" ", "T") + "Z").getTime();
    if ((Date.now() - votedAt) / 1000 > election.vote_change_grace_seconds) {
      return c.json({ error: "vote_locked", message: "You can no longer change this vote." }, 400);
    }
  }

  await db.execute({
    sql: `INSERT INTO stage_officer_votes (id, election_id, candidate_rider_id, voter_rider_id, updated_at) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
          ON CONFLICT(election_id, voter_rider_id) DO UPDATE SET candidate_rider_id = excluded.candidate_rider_id, updated_at = CURRENT_TIMESTAMP`,
    args: [newId("evote"), electionId, parsed.data.candidateRiderId, user.sub],
  });
  return c.json({ ok: true });
});

/** Tallies every role's votes (highest count wins; ties stay unresolved
 * for the admin to break manually via direct role assignment) and reveals
 * the results to every member. Only callable once the session is
 * 'closed' — see sweepElectionSessions for the automatic voting_deadline
 * -> closed transition. */
stageRoutes.post("/stages/:id/elections/sessions/:sessionId/publish", async (c) => {
  const stageId = c.req.param("id");
  const sessionId = c.req.param("sessionId");
  const user = c.get("user");
  if (!(await canManageStage(stageId, user.sub))) {
    return c.json({ error: "officers_only", message: "Only the group admin or an elected officer can do that." }, 403);
  }
  const sessionRes = await db.execute({ sql: "SELECT id, status FROM stage_election_sessions WHERE id = ? AND stage_id = ?", args: [sessionId, stageId] });
  const session = sessionRes.rows[0] as unknown as { id: string; status: string } | undefined;
  if (!session) return c.json({ error: "not_found", message: "That couldn't be found." }, 404);
  if (session.status !== "closed") return c.json({ error: "not_closed", message: "Voting hasn't finished yet." }, 400);

  await db.execute({ sql: "UPDATE stage_election_sessions SET status = 'published', published_at = datetime('now') WHERE id = ?", args: [sessionId] });
  const electionsRes = await db.execute({ sql: "SELECT id, role, winner_rider_id FROM stage_officer_elections WHERE session_id = ?", args: [sessionId] });
  for (const election of electionsRes.rows as unknown as { id: string; role: string; winner_rider_id: string | null }[]) {
    if (election.winner_rider_id) {
      await postSystemMessage(stageId, "system", "election_resolved", `${election.role.replace("_", " ")}: results are in.`, election.id);
      await notifyUser(election.winner_rider_id, {
        title: "You were elected",
        body: `You're the new ${election.role.replace("_", " ")}.`,
        url: `/savings/${stageId}/elections`,
        tag: `stage-election-won-${election.id}`,
      }).catch(() => {});
    }
  }
  return c.json({ ok: true });
});

// ---- Cycles ------------------------------------------------------------

const createCycleSchema = z.object({
  startDate: z.string(),
  interestRate: z.number().nonnegative().optional(),
  loanableContributionMultiple: z.number().positive().optional(),
  maxLoanDurationMonths: z.number().int().positive().optional(),
  cycleMonths: z.number().int().positive().optional(),
  sharePrice: z.number().int().positive().optional(),
  // Elections are set when a cycle starts: the roles up for election and
  // when self-nominations close.
  election: createSessionSchema.optional(),
});

/** Cycle setup — duration, share price, interest, loanable multiple — is
 * the group admin's call as much as the elected officers', per the group
 * admin owning "cycle details like cycle duration, share price, approval
 * workflows." */
stageRoutes.post("/stages/:id/cycles", async (c) => {
  const stageId = c.req.param("id");
  const user = c.get("user");
  if (!(await canManageStage(stageId, user.sub))) {
    return c.json({ error: "officers_only", message: "Only the group admin or an elected officer can do that." }, 403);
  }

  const existing = await getActiveCycle(stageId);
  if (existing) {
    return c.json({ error: "cycle_already_active", message: "This circle already has an active savings cycle.", cycleId: existing.id }, 400);
  }

  const parsed = createCycleSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "validation_error", details: parsed.error.flatten() }, 400);
  if (parsed.data.election && (await getActiveElectionSession(stageId))) {
    return c.json({ error: "session_active", message: "An election is already in progress." }, 400);
  }
  const settings = await getVslaSettings();

  const start = new Date(parsed.data.startDate);
  const months = parsed.data.cycleMonths ?? settings.defaultCycleMonths;
  const end = new Date(start);
  end.setMonth(end.getMonth() + months);

  const id = newId("cycle");
  const createdCycle=await db.execute({
    sql: `INSERT INTO stage_cycles
            (id, stage_id, start_date, end_date, interest_rate, loanable_contribution_multiple, max_loan_duration_months, share_price)
          SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS(SELECT 1 FROM stage_cycles WHERE stage_id=? AND status='active')`,
    args: [
      id,
      stageId,
      parsed.data.startDate,
      end.toISOString().slice(0, 10),
      settings.loanInterestEnabled ? parsed.data.interestRate ?? settings.defaultInterestRate : 0,
      parsed.data.loanableContributionMultiple ?? settings.defaultLoanableMultiple,
      parsed.data.maxLoanDurationMonths ?? settings.defaultMaxLoanMonths,
      parsed.data.sharePrice ?? settings.defaultSharePrice,
      stageId,
    ],
  });
  if(!createdCycle.rowsAffected)return c.json({error:"cycle_already_active"},409);
  await ensureDefaultLoanWorkflow(id);
  await postSystemMessage(stageId, user.sub, "cycle_started", "A new savings cycle has started.", id);
  const sessionId = parsed.data.election ? await openElectionSession(stageId, user.sub, parsed.data.election) : undefined;
  return c.json({ cycleId: id, sessionId });
});

const updateCycleSchema = z.object({
  endDate: z.string().optional(),
  interestRate: z.number().nonnegative().optional(),
  loanableContributionMultiple: z.number().positive().optional(),
  maxLoanDurationMonths: z.number().int().positive().optional(),
  sharePrice: z.number().int().positive().optional(),
});

/** Lets the group admin (or an officer) adjust an already-started cycle's
 * numbers — share price, interest rate, loanable multiple, max loan
 * duration, end date — rather than only being able to set them once at
 * creation. Existing contributions/loans keep the amounts they were
 * recorded with; this only changes what applies going forward. */
stageRoutes.put("/stages/:id/cycles/:cycleId", async (c) => {
  const stageId = c.req.param("id");
  const cycleId = c.req.param("cycleId");
  const user = c.get("user");
  if (!(await canManageStage(stageId, user.sub))) {
    return c.json({ error: "officers_only", message: "Only the group admin or an elected officer can do that." }, 403);
  }
  const cycleRes = await db.execute({ sql: "SELECT id FROM stage_cycles WHERE id = ? AND stage_id = ?", args: [cycleId, stageId] });
  if (!cycleRes.rows[0]) return c.json({ error: "not_found", message: "That couldn't be found." }, 404);

  const parsed = updateCycleSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "validation_error", details: parsed.error.flatten() }, 400);

  const sets: string[] = [];
  const args: (string | number)[] = [];
  if (parsed.data.endDate != null) { sets.push("end_date = ?"); args.push(parsed.data.endDate); }
  if (parsed.data.interestRate != null) { sets.push("interest_rate = ?"); args.push(parsed.data.interestRate); }
  if (parsed.data.loanableContributionMultiple != null) { sets.push("loanable_contribution_multiple = ?"); args.push(parsed.data.loanableContributionMultiple); }
  if (parsed.data.maxLoanDurationMonths != null) { sets.push("max_loan_duration_months = ?"); args.push(parsed.data.maxLoanDurationMonths); }
  if (parsed.data.sharePrice != null) { sets.push("share_price = ?"); args.push(parsed.data.sharePrice); }
  if (sets.length === 0) return c.json({ ok: true });

  const changed = await db.execute({ sql: `UPDATE stage_cycles SET ${sets.join(", ")} WHERE id = ? AND status = 'active'
    AND NOT EXISTS (SELECT 1 FROM stage_contributions WHERE cycle_id = stage_cycles.id AND status IN ('pending','confirmed','disputed'))
    AND NOT EXISTS (SELECT 1 FROM stage_loans WHERE cycle_id = stage_cycles.id)`, args: [...args, cycleId] });
  if (!changed.rowsAffected) return c.json({ error: "cycle_terms_locked", message: "Cycle rules are locked once a financial commitment exists." }, 409);
  await postSystemMessage(stageId, user.sub, "cycle_updated", "The active cycle's settings were updated.", cycleId);
  return c.json({ ok: true });
});

const createFineTypeSchema = z.object({
  name: z.string().trim().min(1),
  schedule: z.enum(["flat", "daily", "weekly", "monthly"]),
  amount: z.number().int().positive(),
});

/** Fine types belong to a cycle, not the stage — a new cycle starts with
 * none, matching "each cycle has its own fines." Applied automatically by
 * sweepStageFines (apps/api/src/stages/escalation.ts) against loans still
 * overdue on repayment. */
stageRoutes.post("/stages/:id/cycles/:cycleId/fine-types", async (c) => {
  const stageId = c.req.param("id");
  const cycleId = c.req.param("cycleId");
  const user = c.get("user");
  if (!(await canManageStage(stageId, user.sub))) {
    return c.json({ error: "officers_only", message: "Only the group admin or an elected officer can do that." }, 403);
  }
  const cycleRes = await db.execute({ sql: "SELECT id FROM stage_cycles WHERE id = ? AND stage_id = ?", args: [cycleId, stageId] });
  if (!cycleRes.rows[0]) return c.json({ error: "not_found", message: "That couldn't be found." }, 404);

  const parsed = createFineTypeSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "validation_error", details: parsed.error.flatten() }, 400);

  const id = newId("fine");
  await db.execute({
    sql: `INSERT INTO stage_fine_types (id, cycle_id, name, schedule, amount, created_by) VALUES (?, ?, ?, ?, ?, ?)`,
    args: [id, cycleId, parsed.data.name, parsed.data.schedule, parsed.data.amount, user.sub],
  });
  return c.json({ fineTypeId: id });
});

stageRoutes.get("/stages/:id/cycles/:cycleId/fine-types", async (c) => {
  const stageId = c.req.param("id");
  const cycleId = c.req.param("cycleId");
  const user = c.get("user");
  const membership = await getMembership(stageId, user.sub);
  if (!membership) return c.json({ error: "not_a_member", message: "You're not a member of this stage circle." }, 403);
  const cycleRes = await db.execute({ sql: "SELECT id FROM stage_cycles WHERE id = ? AND stage_id = ?", args: [cycleId, stageId] });
  if (!cycleRes.rows[0]) return c.json({ error: "not_found", message: "That couldn't be found." }, 404);

  const res = await db.execute({
    sql: "SELECT id, cycle_id, name, schedule, amount, created_at FROM stage_fine_types WHERE cycle_id = ? ORDER BY created_at ASC",
    args: [cycleId],
  });
  return c.json({ fineTypes: res.rows });
});

stageRoutes.delete("/stages/:id/fine-types/:fineTypeId", async (c) => {
  const stageId = c.req.param("id");
  const fineTypeId = c.req.param("fineTypeId");
  const user = c.get("user");
  if (!(await canManageStage(stageId, user.sub))) {
    return c.json({ error: "officers_only", message: "Only the group admin or an elected officer can do that." }, 403);
  }
  await db.execute({
    sql: `DELETE FROM stage_fine_types WHERE id = ? AND cycle_id IN (SELECT id FROM stage_cycles WHERE stage_id = ?)`,
    args: [fineTypeId, stageId],
  });
  return c.json({ ok: true });
});

const setWorkflowSchema = z.object({
  workflow: z
    .array(
      z.object({
        // "member" here means any rank-and-file member (not just elected
        // officers) can be designated as an approver pool — e.g. "any 2 of
        // our members can approve," per the group admin's own choice.
        role: z.enum(["member", ...OFFICER_ROLES]),
        approvalsRequired: z.number().int().min(0),
        rejectionsRequired: z.number().int().min(1),
      }),
    )
    .min(1),
});

/** Lets the group admin (or an officer) redefine the per-role loan approval
 * quorum for the active cycle, replacing the default seeded by
 * ensureDefaultLoanWorkflow. */
stageRoutes.put("/stages/:id/cycles/:cycleId/workflow", async (c) => {
  const stageId = c.req.param("id");
  const cycleId = c.req.param("cycleId");
  const user = c.get("user");
  if (!(await canManageStage(stageId, user.sub))) {
    return c.json({ error: "officers_only", message: "Only the group admin or an elected officer can do that." }, 403);
  }
  const cycleRes = await db.execute({ sql: "SELECT id FROM stage_cycles WHERE id = ? AND stage_id = ?", args: [cycleId, stageId] });
  if (!cycleRes.rows[0]) return c.json({ error: "not_found", message: "That couldn't be found." }, 404);

  const parsed = setWorkflowSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "validation_error", details: parsed.error.flatten() }, 400);

  if (new Set(parsed.data.workflow.map((w) => w.role)).size !== parsed.data.workflow.length || parsed.data.workflow.reduce((sum, w) => sum + w.approvalsRequired, 0) < 2) {
    return c.json({ error: "independent_quorum_required", message: "Choose unique roles and at least two independent approvals." }, 400);
  }
  const written = await commitFinancialWrite({
    sql: `UPDATE stage_cycles SET updated_at = datetime('now') WHERE id = ? AND status = 'active'
          AND NOT EXISTS (SELECT 1 FROM stage_loans WHERE cycle_id = stage_cycles.id AND status IN ('pending','approved'))`,
    args: [cycleId],
  }, { sql: "DELETE FROM stage_loan_approval_workflow WHERE cycle_id = ?", args: [cycleId] },
  ...parsed.data.workflow.map((row) => ({
    sql: `INSERT INTO stage_loan_approval_workflow (id, cycle_id, role, approvals_required, rejections_required) VALUES (?, ?, ?, ?, ?)`,
    args: [newId("wf"), cycleId, row.role, row.approvalsRequired, row.rejectionsRequired],
  })));
  if (!written) return c.json({ error: "workflow_locked", message: "Resolve outstanding loan decisions before changing the approval workflow." }, 409);
  await postSystemMessage(stageId, user.sub, "workflow_updated", "The loan approval workflow was updated.", cycleId);
  return c.json({ ok: true });
});

const idempotencyKeySchema = z.string().trim().min(12).max(128).optional();
async function scopedRecordId(prefix: string, owner: string, scope: string, key: string | undefined): Promise<string> {
  if (!key) return newId(prefix);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([prefix,owner,scope,key])));
  return prefix + "_" + Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2,"0")).join("");
}

// ---- Contributions (intent -> confirm) ---------------------------------

const contributionSchema = z.object({
  shares: z.number().int().positive(),
  idempotencyKey: idempotencyKeySchema,
  method: z.enum(["cash", "momo"]),
});

/** Standardized-share contributions, per the reference VSLA design: a
 * member declares how many shares they intend to buy this round, and the
 * amount is always share price × shares — never a client-supplied amount. */
stageRoutes.post("/stages/:id/contributions", async (c) => {
  const stageId = c.req.param("id");
  const user = c.get("user");
  const membership = await getMembership(stageId, user.sub);
  if (!membership) return c.json({ error: "not_a_member", message: "You're not a member of this stage circle." }, 403);
  const cycle = await getActiveCycle(stageId);
  if (!cycle) return c.json({ error: "no_active_cycle", message: "This circle hasn't started a savings cycle yet." }, 400);
  if(await cycleSettling(cycle.id))return c.json({error:"cycle_settling",message:"The approved share-out is in progress. No new financial commitments are allowed."},409);

  const parsed = contributionSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "validation_error", details: parsed.error.flatten() }, 400);
  const amount = parsed.data.shares * cycle.share_price;
  if (!Number.isSafeInteger(amount) || amount <= 0) return c.json({ error: "invalid_amount", message: "Enter a valid whole share amount." }, 400);

  let momoRecipient: string | null = null;
  if (parsed.data.method === "momo") {
    const treasurerRes = await db.execute({
      sql: `SELECT r.momo_msisdn FROM stage_members m JOIN riders r ON r.user_id = m.rider_id
            WHERE m.stage_id = ? AND m.role = 'treasurer' AND m.status = 'active' LIMIT 1`,
      args: [stageId],
    });
    momoRecipient = (treasurerRes.rows[0]?.momo_msisdn as string | null) ?? null;
  }

  const id = await scopedRecordId("scontr",user.sub,stageId,parsed.data.idempotencyKey);
  const replay = await db.execute({sql:"SELECT id,amount,shares,method,momo_recipient_msisdn,status FROM stage_contributions WHERE id=? AND member_id=? AND stage_id=?",args:[id,user.sub,stageId]});
  if (replay.rows[0]) {
    const existing = replay.rows[0];
    if (Number(existing.shares) !== parsed.data.shares || existing.method !== parsed.data.method) return c.json({error:"idempotency_conflict"},409);
    return c.json({ contributionId:id, amount:Number(existing.amount), momoRecipientMsisdn:existing.momo_recipient_msisdn, alreadyRecorded:true });
  }
  const declared = await db.execute({
    sql: `INSERT INTO stage_contributions (id, stage_id, cycle_id, member_id, amount, shares, method, momo_recipient_msisdn)
          SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM stage_cycles WHERE id = ? AND status = 'active' AND share_price = ?)
          AND EXISTS (SELECT 1 FROM stage_members WHERE stage_id = ? AND rider_id = ? AND status = 'active') ON CONFLICT(id) DO NOTHING`,
    args: [id, stageId, cycle.id, user.sub, amount, parsed.data.shares, parsed.data.method, momoRecipient, cycle.id, cycle.share_price, stageId, user.sub],
  });
  if (!declared.rowsAffected) {
    const existing = (await db.execute({sql:"SELECT shares,method,amount,momo_recipient_msisdn FROM stage_contributions WHERE id=? AND member_id=? AND stage_id=?",args:[id,user.sub,stageId]})).rows[0];
    if (existing && Number(existing.shares) === parsed.data.shares && existing.method === parsed.data.method) return c.json({contributionId:id,amount:Number(existing.amount),momoRecipientMsisdn:existing.momo_recipient_msisdn,alreadyRecorded:true});
    return c.json({ error: "cycle_changed", message: "Reload the current cycle and try again." }, 409);
  }
  await postSystemMessage(
    stageId,
    user.sub,
    "contribution_intent",
    `A member declared a contribution.`,
    id,
  );
  return c.json({ contributionId: id, amount, momoRecipientMsisdn: momoRecipient });
});

const MAX_PROOF_BYTES = 8 * 1024 * 1024;
const ALLOWED_PROOF_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);

stageRoutes.post("/stages/contributions/:id/proof", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const res = await db.execute({ sql: "SELECT * FROM stage_contributions WHERE id = ?", args: [id] });
  const contribution = res.rows[0] as unknown as { id: string; stage_id: string; member_id: string; status: string } | undefined;
  if (!contribution) return c.json({ error: "not_found", message: "That couldn't be found." }, 404);
  if (contribution.member_id !== user.sub || contribution.status !== "pending" || !(await getMembership(contribution.stage_id, user.sub))) return c.json({ error: "forbidden", message: "Only your own pending contribution can be updated." }, 403);

  const disputeSchema=await disputesReady();
  if(disputeSchema&&(await db.execute({sql:"SELECT 1 FROM stage_cash_disputes WHERE kind='contribution' AND record_id=?",args:[id]})).rows.length)return c.json({error:"receipt_locked",message:"This receipt is retained as private dispute evidence."},409);
  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return c.json({ error: "missing_file", message: "Choose a photo to upload." }, 400);
  if (!ALLOWED_PROOF_MIME.has(baseMimeType(file.type))) return c.json({ error: "unsupported_file_type", message: "Use a JPEG, PNG, or WEBP image." }, 400);
  if (file.size > MAX_PROOF_BYTES) return c.json({ error: "file_too_large", message: "That image is too large." }, 400);

  const ext = extensionForMime(file.type, "jpg");
  const key = `stages/${contribution.stage_id}/contributions/${id}-${newId("proof")}.${ext}`;
  await getR2Bucket().put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type } });
  const locked=await hasTable("stage_finance_cash_reviews");
  const changed=await db.execute({
    sql: `UPDATE stage_contributions SET proof_photo_key = ?, proof_reminder_dismissed = 1 WHERE id = ? AND status='pending'
      ${locked ? "AND NOT EXISTS(SELECT 1 FROM stage_finance_cash_reviews WHERE kind='contribution' AND record_id=stage_contributions.id)" : ""}
      ${disputeSchema?"AND NOT EXISTS(SELECT 1 FROM stage_cash_disputes d WHERE d.kind='contribution' AND d.record_id=stage_contributions.id)":""}`,
    args:[key,id],
  });
  if(!changed.rowsAffected){await getR2Bucket().delete(key).catch(()=>{});return c.json({error:"receipt_locked",message:"This receipt has entered independent review and cannot be replaced."},409);}
  // Keep receipt evidence in the private record, not the stage's general chat.
  return c.json({ ok: true });
});

stageRoutes.post("/stages/contributions/:id/confirm", async (c) => {
  const id = c.req.param("id");
  if(inPractice()&&await hasTable("stage_offline_cash_intents")&&(await db.execute({sql:"SELECT 1 FROM stage_offline_cash_intents WHERE record_id=?",args:[id]})).rows.length)return c.json({error:"offline_review_unavailable",message:"Review synchronized claims in actual Sandbox, not Practice."},403);
  const user = c.get("user");
  const res = await db.execute({ sql: "SELECT * FROM stage_contributions WHERE id = ?", args: [id] });
  const contribution = res.rows[0] as unknown as
    | { id: string; stage_id: string; cycle_id: string; member_id: string; amount: number; status: string }
    | undefined;
  if (!contribution) return c.json({ error: "not_found", message: "That couldn't be found." }, 404);
  if (contribution.member_id === user.sub || !(await canReviewCash(contribution.stage_id, user.sub))) return c.json({ error: "forbidden", message: "Another eligible officer must verify the contribution." }, 403);
  if (contribution.status === "confirmed") return c.json({ ok: true });
  if (contribution.status !== "pending") return c.json({ error: "not_pending", message: "This has already been handled." }, 400);
  if(await blockedRecord("contribution",id))return c.json({error:"private_dispute_open",message:"An independent private review is required before this record can be confirmed."},409);
  const review = await recordCashReview("contribution", id, contribution.stage_id, contribution.member_id, user.sub);
  if (review === "missing_schema") return c.json({ error: "review_unavailable", message: "Independent review is not set up yet." }, 503);
  if (review === "waiting") return c.json({ ok: true, awaitingReview: true });
  const recorder = (await getVslaSettings()).cashDoubleCheckRequired ? allOfficerSql : await activeRecorderSql();
  const reviewGuard = await cashReviewGuard("contribution", "stage_contributions.id", "stage_contributions.stage_id", "stage_contributions.member_id");
  const completed = await commitFinancialWrite({
    sql: `UPDATE stage_contributions SET status = 'confirmed', confirmed_by = ?, confirmed_at = datetime('now')
      WHERE id = ? AND status = 'pending' AND member_id <> ? AND ${reviewGuard}
      AND EXISTS (SELECT 1 FROM stage_members m WHERE m.stage_id = stage_contributions.stage_id AND m.rider_id = ? AND m.status = 'active' AND ${recorder})
      AND EXISTS (SELECT 1 FROM stage_cycles c WHERE c.id = stage_contributions.cycle_id AND c.status = 'active')`,
    args: [user.sub, id, user.sub, user.sub],
  }, {
    sql: `INSERT INTO stage_transactions (id, stage_id, cycle_id, member_id, type, amount, narrative, related_id)
          SELECT ?, stage_id, cycle_id, member_id, 'contribution', amount, 'Confirmed savings contribution', id FROM stage_contributions WHERE id = ?`,
    args: [newId("stxn"), id],
  });
  if (!completed) {
    const current = await db.execute({ sql: "SELECT status FROM stage_contributions WHERE id = ?", args: [id] });
    if (current.rows[0]?.status === "confirmed") return c.json({ ok: true });
    return c.json({ error: "record_changed", message: "The contribution changed; refresh and try again." }, 409);
  }
  await postSystemMessage(contribution.stage_id, user.sub, "contribution_confirmed", "A contribution was confirmed received.", id);
  return c.json({ ok: true });
});

stageRoutes.post("/stages/contributions/:id/cancel", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const res = await db.execute({ sql: "SELECT * FROM stage_contributions WHERE id = ?", args: [id] });
  const contribution = res.rows[0] as unknown as { id: string; stage_id: string; member_id: string; status: string } | undefined;
  if (!contribution) return c.json({ error: "not_found", message: "That couldn't be found." }, 404);
  if (contribution.member_id !== user.sub) return c.json({ error: "forbidden", message: "You don't have permission to do that." }, 403);
  if (contribution.status !== "pending") return c.json({ error: "not_pending", message: "This has already been handled." }, 400);
  if(await blockedRecord("contribution",id))return c.json({error:"private_dispute_open"},409);
  const cancelled = await db.execute({
    sql: `UPDATE stage_contributions SET status = 'cancelled', cancelled_at = datetime('now') WHERE id = ? AND status = 'pending' AND member_id = ? ${await disputesReady()?"AND NOT EXISTS(SELECT 1 FROM stage_cash_dispute_blockers d WHERE d.kind='contribution' AND d.record_id=stage_contributions.id)":""}`,
    args: [id, user.sub],
  });
  return cancelled.rowsAffected ? c.json({ ok: true }) : c.json({ error: "record_changed" }, 409);
});

stageRoutes.get("/stages/:id/contributions", async (c) => {
  const stageId = c.req.param("id");
  const user = c.get("user");
  const membership = await getMembership(stageId, user.sub);
  if (!membership) return c.json({ error: "not_a_member", message: "You're not a member of this stage circle." }, 403);
  const reviewer = await canSeeFinance(stageId, user.sub, membership);
  const res = await db.execute({
    sql: `SELECT sc.*, u.name AS member_name FROM stage_contributions sc
          JOIN users u ON u.id = sc.member_id
          WHERE sc.stage_id = ? AND (sc.member_id = ? OR ?) ORDER BY sc.created_at DESC LIMIT 200`,
    args: [stageId, user.sub, reviewer ? 1 : 0],
  });
  return c.json({ contributions: res.rows.map((row) => ({ ...row, momo_recipient_msisdn: row.member_id === user.sub ? row.momo_recipient_msisdn : null })) });
});

// ---- Loans ---------------------------------------------------------------

const requestLoanSchema = z.object({
  idempotencyKey: idempotencyKeySchema,
  amount: z.number().int().positive(),
  reason: z.string().trim().optional(),
  numberOfInstallments: z.number().int().positive().default(1),
  scheduleConsent: z.string().max(4096).optional(),
});

stageRoutes.post("/stages/:id/loans", async (c) => {
  const stageId = c.req.param("id");
  const user = c.get("user");
  const membership = await getMembership(stageId, user.sub);
  if (!membership) return c.json({ error: "not_a_member", message: "You're not a member of this stage circle." }, 403);
  const cycle = await getActiveCycle(stageId);
  if (!cycle) return c.json({ error: "no_active_cycle", message: "This circle hasn't started a savings cycle yet." }, 400);
  if(await cycleSettling(cycle.id))return c.json({error:"cycle_settling",message:"The approved share-out is in progress. No new financial commitments are allowed."},409);

  const parsed = requestLoanSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "validation_error", details: parsed.error.flatten() }, 400);
  const id = await scopedRecordId("sloan",user.sub,stageId,parsed.data.idempotencyKey);
  const scheduleReady=await installmentModelsReady();
  const scheduleCol=scheduleReady?",schedule_consent":"";
  const requestedConsent=parsed.data.scheduleConsent??null;
  const replay = (await db.execute({sql:`SELECT amount,reason,number_of_installments${scheduleCol} FROM stage_loans WHERE id=? AND stage_id=? AND member_id=?`,args:[id,stageId,user.sub]})).rows[0];
  if (replay) {
    if (Number(replay.amount) !== parsed.data.amount || (replay.reason ?? null) !== (parsed.data.reason ?? null) || Number(replay.number_of_installments) !== parsed.data.numberOfInstallments || (replay.schedule_consent??null)!==requestedConsent) return c.json({error:"idempotency_conflict"},409);
    return c.json({loanId:id,alreadyRecorded:true});
  }
  if(requestedConsent){
    const availability=await installmentAvailability(stageId,user.sub);
    const terms=makeTerms(cycle,parsed.data.amount,parsed.data.numberOfInstallments);
    if(!scheduleReady||!availability.schedule||!terms||JSON.stringify(terms)!==requestedConsent)return c.json({error:"schedule_changed",message:"Review and consent to current installment terms before requesting."},409);
  }
  if(await blockedDispute(cycle.id,true))return c.json({error:"stage_reconciliation_required",message:"New commitments are paused while the stage reconciles a disputed confirmed cash record."},409);
  const existingLoan = await db.execute({
    sql: "SELECT 1 FROM stage_loans WHERE member_id = ? AND cycle_id = ? AND status IN ('pending', 'approved', 'disbursed')",
    args: [user.sub, cycle.id],
  });
  if (existingLoan.rows.length > 0) return c.json({ error: "existing_loan", message: "You already have a loan in progress this cycle." }, 400);

  // System pre-check: a member with a defaulted loan on record can't
  // request another until the group's officers sort that out directly —
  // the "poor repayment record" screen, ahead of the human approval step.
  const defaultedRes = await db.execute({
    sql: "SELECT 1 FROM stage_loans WHERE stage_id = ? AND member_id = ? AND status = 'defaulted' LIMIT 1",
    args: [stageId, user.sub],
  });
  if (defaultedRes.rows.length > 0) {
    return c.json({ error: "poor_repayment_record", message: "You have a defaulted loan on record — talk to your officers before requesting another." }, 400);
  }

  const savedRes = await db.execute({
    sql: "SELECT COALESCE(SUM(amount), 0) AS saved FROM stage_contributions WHERE member_id = ? AND cycle_id = ? AND status = 'confirmed'",
    args: [user.sub, cycle.id],
  });
  const saved = Number(savedRes.rows[0]?.saved) || 0;
  const maxLoan = saved * cycle.loanable_contribution_multiple;
  if (parsed.data.amount > maxLoan) {
    return c.json({ error: "over_limit", message: `Can borrow up to UGX ${maxLoan.toLocaleString("en-UG")} (savings × ${cycle.loanable_contribution_multiple}).` }, 400);
  }

  const potRes = await db.execute({ sql: `SELECT ${verifiedPotSql("?")} - ${reservedSql("?")} AS pot`, args: [cycle.id, cycle.id, cycle.id, cycle.id] });
  const pot = Number(potRes.rows[0]?.pot) || 0;
  if (parsed.data.amount > pot) return c.json({ error: "insufficient_funds", message: "The circle doesn't have enough saved right now." }, 400);

  const totalRepayment = Math.round(parsed.data.amount * (1 + cycle.interest_rate / 100));
  const due = new Date();
  due.setMonth(due.getMonth() + cycle.max_loan_duration_months);

  if (!Number.isSafeInteger(totalRepayment)) return c.json({ error: "invalid_amount" }, 400);
  const requested = await db.execute({
    sql: `INSERT INTO stage_loans (id, stage_id, cycle_id, member_id, amount, interest_rate, number_of_installments, total_repayment, reason, due_date${scheduleCol})
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${scheduleReady?",?":""}
      FROM stage_cycles c WHERE c.id = ? AND c.status = 'active'
      AND c.interest_rate = ? AND c.max_loan_duration_months = ?
      AND ${await noDisputedFundsSql("c.id")}
      ${requestedConsent?"AND EXISTS(SELECT 1 FROM settings WHERE key='vsla_installment_schedule_enabled' AND value='1') AND EXISTS(SELECT 1 FROM settings WHERE key='platform_environment' AND value='sandbox') AND EXISTS(SELECT 1 FROM riders r JOIN users u ON u.id=r.user_id WHERE r.user_id=? AND r.verified=1 AND u.status='active') AND EXISTS(SELECT 1 FROM stages s WHERE s.id=c.stage_id AND s.status='active' AND s.approval_status='approved' AND s.rsla_launched_at IS NOT NULL)":""}
      AND EXISTS (SELECT 1 FROM stage_members m WHERE m.stage_id = c.stage_id AND m.rider_id = ? AND m.status = 'active')
      AND NOT EXISTS (SELECT 1 FROM stage_loans l WHERE l.member_id = ? AND l.cycle_id = c.id AND l.status IN ('pending','approved','disbursed'))
      AND ? <= c.loanable_contribution_multiple * COALESCE((SELECT SUM(amount) FROM stage_contributions WHERE cycle_id = c.id AND member_id = ? AND status = 'confirmed'), 0)
      AND ? <= ${verifiedPotSql("c.id")} - ${reservedSql("c.id")} ON CONFLICT(id) DO NOTHING`,
    args: [id, stageId, cycle.id, user.sub, parsed.data.amount, cycle.interest_rate, parsed.data.numberOfInstallments, totalRepayment, parsed.data.reason ?? null, requestedConsent?null:due.toISOString().slice(0, 10), ...(scheduleReady?[requestedConsent]:[]), cycle.id, cycle.interest_rate, cycle.max_loan_duration_months, ...(requestedConsent?[user.sub]:[]), user.sub, user.sub, parsed.data.amount, user.sub, parsed.data.amount],
  });
  if (!requested.rowsAffected) {
    const existing = (await db.execute({sql:`SELECT amount,reason,number_of_installments${scheduleCol} FROM stage_loans WHERE id=? AND stage_id=? AND member_id=?`,args:[id,stageId,user.sub]})).rows[0];
    if (existing && Number(existing.amount) === parsed.data.amount && (existing.reason ?? null) === (parsed.data.reason ?? null) && Number(existing.number_of_installments) === parsed.data.numberOfInstallments && (existing.schedule_consent??null)===requestedConsent) return c.json({loanId:id,alreadyRecorded:true});
    return c.json({ error: "loan_capacity_changed", message: "Available funds, membership or cycle settings changed. Please reload." }, 409);
  }
  await postSystemMessage(stageId, user.sub, "loan_requested", "A loan request was submitted.", id);

  const approverIds = requestedConsent?[]:await getEligibleApproverIds(stageId, cycle.id);
  for (const approverId of approverIds) {
    if (approverId === user.sub) continue;
    await notifyUser(approverId, {
      title: "Loan approval needed",
      body: `${user.name} requested UGX ${parsed.data.amount.toLocaleString("en-UG")} — your vote is needed.`,
      url: `/savings/${stageId}/loan`,
      tag: `stage-loan-vote-${id}`,
    }).catch(() => {});
  }
  for (const treasurerId of requestedConsent?[]:await getTreasurerIds(stageId)) {
    if (approverIds.includes(treasurerId) || treasurerId === user.sub) continue;
    await notifyUser(treasurerId, {
      title: "Loan requested",
      body: `${user.name} requested UGX ${parsed.data.amount.toLocaleString("en-UG")} — waiting on approval before it can be sent.`,
      url: `/savings/${stageId}/loan`,
      tag: `stage-loan-vote-${id}`,
    }).catch(() => {});
  }
  return c.json({ loanId: id });
});

const voteLoanSchema = z.object({ status: z.enum(["approved", "rejected"]), comment: z.string().trim().optional() });

stageRoutes.post("/stages/loans/:id/vote", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const loanRes = await db.execute({ sql: "SELECT * FROM stage_loans WHERE id = ?", args: [id] });
  const loan = loanRes.rows[0] as unknown as { id: string; stage_id: string; cycle_id: string; member_id: string; status: string } | undefined;
  if (!loan) return c.json({ error: "not_found", message: "That couldn't be found." }, 404);
  if (loan.status !== "pending") return c.json({ error: "not_pending", message: "This has already been handled." }, 400);
  const membership = await getMembership(loan.stage_id, user.sub);
  if (!membership || loan.member_id === user.sub) return c.json({ error: "forbidden", message: "You cannot vote on your own loan." }, 403);
  const parsed = voteLoanSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "validation_error", details: parsed.error.flatten() }, 400);
  const snapshot=await hasTable("stage_finance_loan_vote_roles");
  const vote = await commitFinancialWrite({
    sql: `INSERT INTO stage_loan_votes (id, loan_id, member_id, status, comment)
          SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM stage_loans l JOIN stage_members m ON m.stage_id = l.stage_id
          JOIN stage_loan_approval_workflow w ON w.cycle_id = l.cycle_id AND w.role = m.role
          WHERE l.id = ? AND l.status = 'pending' AND m.rider_id = ? AND m.status = 'active' AND l.member_id <> m.rider_id)
          ON CONFLICT(loan_id, member_id) DO UPDATE SET status = excluded.status, comment = excluded.comment, created_at = datetime('now')`,
    args: [newId("svote"), id, user.sub, parsed.data.status, parsed.data.comment ?? null, id, user.sub],
  },...(snapshot ? [{
    sql: `INSERT INTO stage_finance_loan_vote_roles(loan_id,reviewer_id,reviewer_role,joined_at)
          SELECT ?,m.rider_id,m.role,m.joined_at FROM stage_members m JOIN stage_loans l ON l.stage_id=m.stage_id
          WHERE l.id=? AND m.rider_id=? AND m.status='active'
          ON CONFLICT(loan_id,reviewer_id) DO UPDATE SET reviewer_role=excluded.reviewer_role,joined_at=excluded.joined_at,revoked_at=NULL`,
    args: [id,id,user.sub],
  }] : []));
  if (!vote) return c.json({ error: "not_eligible", message: "Your active role is not eligible to vote on this request." }, 403);
  await recomputeLoanStatus(id);
  return c.json({ ok: true });
});

stageRoutes.post("/stages/loans/:id/handover", async(c)=>{
  const id=c.req.param("id"),user=c.get("user");
  if (!(await hasTable("stage_finance_loan_handovers"))) return c.json({error:"review_unavailable"},503);
  const loan=(await db.execute({sql:"SELECT stage_id,member_id,status FROM stage_loans WHERE id=?",args:[id]})).rows[0];
  if(!loan||loan.member_id===user.sub||!isOfficer(await getMembership(String(loan.stage_id),user.sub))) return c.json({error:"forbidden"},403);
  const snapshot=await hasTable("stage_finance_loan_vote_roles");
  const recorded=await db.execute({
    sql:`INSERT INTO stage_finance_loan_handovers(loan_id,officer_id,officer_role,joined_at)
      SELECT stage_loans.id,m.rider_id,m.role,m.joined_at FROM stage_loans JOIN stage_members m ON m.stage_id=stage_loans.stage_id
      WHERE stage_loans.id=? AND stage_loans.status='approved' AND m.rider_id=? AND m.status='active' AND m.rider_id<>stage_loans.member_id
      AND ${allOfficerSql} AND ${hasApprovalSql(snapshot)} AND ${activeBorrowerSql} AND ${activeCycleSql}
      AND ${await noDisputedFundsSql("stage_loans.cycle_id")}
      AND stage_loans.amount <= ${verifiedPotSql("stage_loans.cycle_id")} - ${reservedSql("stage_loans.cycle_id")} + stage_loans.amount
      ON CONFLICT(loan_id) DO NOTHING`,
    args:[id,user.sub],
  });
  if(!recorded.rowsAffected) {
    const existing=(await db.execute({sql:"SELECT officer_id FROM stage_finance_loan_handovers WHERE loan_id=?",args:[id]})).rows[0];
    if(existing?.officer_id===user.sub) return c.json({ok:true});
    return c.json({error:"handover_not_allowed",message:"Loan approval, officer or available fund requires review."},409);
  }
  return c.json({ok:true});
});

stageRoutes.post("/stages/loans/:id/disbursement-confirm", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const loanRes = await db.execute({ sql: "SELECT * FROM stage_loans WHERE id = ?", args: [id] });
  const loan = loanRes.rows[0] as unknown as { id: string; stage_id: string; cycle_id: string; member_id: string; amount: number; status: string } | undefined;
  if (!loan) return c.json({ error: "not_found", message: "That couldn't be found." }, 404);
  if (loan.member_id !== user.sub) return c.json({ error: "forbidden", message: "You don't have permission to do that." }, 403);
  if (loan.status === "disbursed" || loan.status === "repaid") return c.json({ ok: true });
  if (loan.status !== "approved") return c.json({ error: "not_approved", message: "This loan hasn't been approved yet." }, 400);
  const snapshot=await hasTable("stage_finance_loan_vote_roles");
  const handoverRequired=await hasTable("stage_finance_loan_handovers");
  const handoverGuard=handoverRequired? "EXISTS(SELECT 1 FROM stage_finance_loan_handovers h WHERE h.loan_id=stage_loans.id AND h.officer_id<>stage_loans.member_id)" : "1";
  const terms=parseSchedule(loanRes.rows[0]?.schedule_consent);
  const receiptTime=new Date().toISOString();
  const receiptDay=receiptTime.slice(0,10);
  const recorded = await commitFinancialWrite({
    sql: `UPDATE stage_loans SET status = 'disbursed', disbursement_confirmed_at = ${terms?"datetime(?)":"datetime('now')"}${terms?", due_date=?":""}
      WHERE id = ? AND member_id = ? AND status = 'approved' AND ${activeCycleSql}
        AND ${handoverRequired ? handoverGuard : `(${activeBorrowerSql} AND ${hasApprovalSql(snapshot)})`} AND amount <= ${verifiedPotSql("stage_loans.cycle_id")} - ${reservedSql("stage_loans.cycle_id")} + amount`,
    args: [...(terms?[receiptTime,dueMonth(receiptDay,terms.months)]:[]),id, user.sub],
  }, {
    sql: `INSERT INTO stage_transactions (id, stage_id, cycle_id, member_id, type, amount, narrative, related_id)
          SELECT ?, stage_id, cycle_id, member_id, 'loan_disbursement', -amount, 'Loan handover confirmed by recipient', id FROM stage_loans WHERE id = ?`,
    args: [newId("stxn"), id],
  });
  if (!recorded) {
    const current = await db.execute({ sql: "SELECT status FROM stage_loans WHERE id = ?", args: [id] });
    if (["disbursed", "repaid"].includes(String(current.rows[0]?.status))) return c.json({ ok: true });
    // If quorum changed, return to pending and require the active workflow again.
    await db.execute({ sql: `UPDATE stage_loans SET status = 'pending', decided_at = NULL WHERE id = ? AND status = 'approved' AND NOT ${hasApprovalSql(snapshot)} AND ${handoverRequired ? `NOT ${handoverGuard}` : '1'}`, args: [id] });
    return c.json({ error: "loan_review_required", message: "The approval or available fund changed. Officers must review the loan again." }, 409);
  }
  await postSystemMessage(loan.stage_id, user.sub, "loan_disbursed", "A loan payout was confirmed received.", id);
  return c.json({ ok: true });
});

stageRoutes.get("/stages/:id/loans", async (c) => {
  const stageId = c.req.param("id");
  const user = c.get("user");
  const membership = await getMembership(stageId, user.sub);
  if (!membership) return c.json({ error: "not_a_member", message: "You're not a member of this stage circle." }, 403);
  const reviewer = await canSeeFinance(stageId, user.sub, membership);
  const handoverRequired=await hasTable("stage_finance_loan_handovers");
  const res = await db.execute({
    sql: `SELECT l.*, u.name AS member_name, COALESCE((SELECT SUM(r.amount) FROM stage_repayments r WHERE r.loan_id=l.id AND r.status='confirmed'),0) AS confirmed_repaid, ${handoverRequired ? "EXISTS(SELECT 1 FROM stage_finance_loan_handovers h WHERE h.loan_id=l.id) AS handover_recorded" : "1 AS handover_recorded"} FROM stage_loans l JOIN users u ON u.id = l.member_id
          WHERE l.stage_id = ? AND (l.member_id = ? OR ? OR (l.status = 'pending' AND EXISTS (SELECT 1 FROM stage_loan_approval_workflow w WHERE w.cycle_id = l.cycle_id AND w.role = ?)))
          ORDER BY l.requested_at DESC LIMIT 200`,
    args: [stageId, user.sub, reviewer ? 1 : 0, membership.role],
  });
  return c.json({ loans: res.rows.map(l=>{const {schedule_consent,...row}=l;return {...row,installmentSchedule:scheduleView(schedule_consent,l.disbursement_confirmed_at,Number(l.confirmed_repaid))};}) });
});

// ---- Repayments (same intent -> confirm pattern) --------------------------

const repaymentSchema = z.object({ amount: z.number().int().positive(), idempotencyKey: idempotencyKeySchema, method: z.enum(["cash", "momo"]) });

stageRoutes.post("/stages/loans/:id/repayments", async (c) => {
  const loanId = c.req.param("id");
  const user = c.get("user");
  const loanRes = await db.execute({ sql: "SELECT * FROM stage_loans WHERE id = ?", args: [loanId] });
  const loan = loanRes.rows[0] as unknown as { id: string; stage_id: string; member_id: string; status: string } | undefined;
  if (!loan) return c.json({ error: "not_found", message: "That couldn't be found." }, 404);
  if (loan.member_id !== user.sub) return c.json({ error: "forbidden", message: "You don't have permission to do that." }, 403);
  const parsed = repaymentSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "validation_error", details: parsed.error.flatten() }, 400);

  const id = await scopedRecordId("srepay",user.sub,loanId,parsed.data.idempotencyKey);
  const existing = (await db.execute({sql:"SELECT amount,method,momo_recipient_msisdn FROM stage_repayments WHERE id=? AND loan_id=?",args:[id,loanId]})).rows[0];
  if (existing) {
    if (Number(existing.amount) !== parsed.data.amount || existing.method !== parsed.data.method) return c.json({error:"idempotency_conflict"},409);
    return c.json({repaymentId:id,momoRecipientMsisdn:existing.momo_recipient_msisdn,alreadyRecorded:true});
  }
  if (!["disbursed", "defaulted"].includes(loan.status)) return c.json({ error: "not_repayable", message: "This loan isn't in a repayable state." }, 400);
  let momoRecipient: string | null = null;
  if (parsed.data.method === "momo") {
    const treasurerRes = await db.execute({
      sql: `SELECT r.momo_msisdn FROM stage_members m JOIN riders r ON r.user_id = m.rider_id
            WHERE m.stage_id = ? AND m.role = 'treasurer' AND m.status = 'active' LIMIT 1`,
      args: [loan.stage_id],
    });
    momoRecipient = (treasurerRes.rows[0]?.momo_msisdn as string | null) ?? null;
  }

  const recorded = await db.execute({
    sql: `INSERT INTO stage_repayments (id, loan_id, amount, method, momo_recipient_msisdn)
          SELECT ?, ?, ?, ?, ? FROM stage_loans l WHERE l.id = ? AND l.member_id = ? AND l.status IN ('disbursed','defaulted')
          AND ? <= l.total_repayment - COALESCE((SELECT SUM(amount) FROM stage_repayments WHERE loan_id = l.id AND status IN ('pending','confirmed','disputed')), 0) ON CONFLICT(id) DO NOTHING`,
    args: [id, loanId, parsed.data.amount, parsed.data.method, momoRecipient, loanId, user.sub, parsed.data.amount],
  });
  if (!recorded.rowsAffected) {
    const replay = (await db.execute({sql:"SELECT amount,method,momo_recipient_msisdn FROM stage_repayments WHERE id=? AND loan_id=?",args:[id,loanId]})).rows[0];
    if (replay && Number(replay.amount) === parsed.data.amount && replay.method === parsed.data.method) return c.json({repaymentId:id,momoRecipientMsisdn:replay.momo_recipient_msisdn,alreadyRecorded:true});
    return c.json({ error: "repayment_exceeds_balance", message: "Amount exceeds the remaining repayment after pending receipts." }, 409);
  }
  await postSystemMessage(loan.stage_id, user.sub, "repayment_intent", "A member declared a repayment.", id);
  return c.json({ repaymentId: id, momoRecipientMsisdn: momoRecipient });
});

stageRoutes.post("/stages/repayments/:id/proof", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const res = await db.execute({
    sql: `SELECT r.*, l.stage_id, l.member_id FROM stage_repayments r JOIN stage_loans l ON l.id = r.loan_id WHERE r.id = ?`,
    args: [id],
  });
  const repayment = res.rows[0] as unknown as { id: string; stage_id: string; member_id: string; status: string } | undefined;
  if (!repayment) return c.json({ error: "not_found", message: "That couldn't be found." }, 404);
  if (repayment.member_id !== user.sub || repayment.status !== "pending") return c.json({ error: "forbidden", message: "Only your own pending repayment can be updated." }, 403);

  const disputeSchema=await disputesReady();
  if(disputeSchema&&(await db.execute({sql:"SELECT 1 FROM stage_cash_disputes WHERE kind='repayment' AND record_id=?",args:[id]})).rows.length)return c.json({error:"receipt_locked",message:"This receipt is retained as private dispute evidence."},409);
  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return c.json({ error: "missing_file", message: "Choose a photo to upload." }, 400);
  if (!ALLOWED_PROOF_MIME.has(baseMimeType(file.type))) return c.json({ error: "unsupported_file_type", message: "Use a JPEG, PNG, or WEBP image." }, 400);
  if (file.size > MAX_PROOF_BYTES) return c.json({ error: "file_too_large", message: "That image is too large." }, 400);

  const ext = extensionForMime(file.type, "jpg");
  const key = `stages/${repayment.stage_id}/repayments/${id}-${newId("proof")}.${ext}`;
  await getR2Bucket().put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type } });
  const locked=await hasTable("stage_finance_cash_reviews");
  const changed=await db.execute({
    sql: `UPDATE stage_repayments SET proof_photo_key = ?, proof_reminder_dismissed = 1 WHERE id = ? AND status='pending'
      ${locked ? "AND NOT EXISTS(SELECT 1 FROM stage_finance_cash_reviews WHERE kind='repayment' AND record_id=stage_repayments.id)" : ""}
      ${disputeSchema?"AND NOT EXISTS(SELECT 1 FROM stage_cash_disputes d WHERE d.kind='repayment' AND d.record_id=stage_repayments.id)":""}`,
    args:[key,id],
  });
  if(!changed.rowsAffected){await getR2Bucket().delete(key).catch(()=>{});return c.json({error:"receipt_locked",message:"This receipt has entered independent review and cannot be replaced."},409);}
  // Keep receipt evidence attached to the financial record.
  return c.json({ ok: true });
});

stageRoutes.post("/stages/repayments/:id/confirm", async (c) => {
  const id = c.req.param("id");
  if(inPractice()&&await hasTable("stage_offline_cash_intents")&&(await db.execute({sql:"SELECT 1 FROM stage_offline_cash_intents WHERE record_id=?",args:[id]})).rows.length)return c.json({error:"offline_review_unavailable",message:"Review synchronized claims in actual Sandbox, not Practice."},403);
  const user = c.get("user");
  const res = await db.execute({
    sql: `SELECT r.*, l.stage_id, l.cycle_id, l.total_repayment, l.member_id FROM stage_repayments r
          JOIN stage_loans l ON l.id = r.loan_id WHERE r.id = ?`,
    args: [id],
  });
  const repayment = res.rows[0] as unknown as
    | { id: string; loan_id: string; stage_id: string; cycle_id: string; member_id: string; amount: number; status: string; total_repayment: number }
    | undefined;
  if (!repayment) return c.json({ error: "not_found", message: "That couldn't be found." }, 404);
  if (repayment.member_id === user.sub || !(await canReviewCash(repayment.stage_id, user.sub))) return c.json({ error: "forbidden", message: "Another eligible officer must verify the repayment." }, 403);
  if (repayment.status === "confirmed") return c.json({ ok: true });
  if (repayment.status !== "pending") return c.json({ error: "not_pending", message: "This has already been handled." }, 400);
  if(await blockedRecord("repayment",id))return c.json({error:"private_dispute_open",message:"An independent private review is required before this record can be confirmed."},409);
  const review = await recordCashReview("repayment", id, repayment.stage_id, repayment.member_id, user.sub);
  if (review === "missing_schema") return c.json({ error: "review_unavailable", message: "Independent review is not set up yet." }, 503);
  if (review === "waiting") return c.json({ ok: true, awaitingReview: true });
  const recorder = (await getVslaSettings()).cashDoubleCheckRequired ? allOfficerSql : await activeRecorderSql();
  const reviewGuard = await cashReviewGuard("repayment", "stage_repayments.id", "l.stage_id", "l.member_id");
  const recorded = await commitFinancialWrite({
    sql: `UPDATE stage_repayments SET status = 'confirmed', confirmed_by = ?, confirmed_at = datetime('now')
          WHERE id = ? AND status = 'pending' AND EXISTS (
            SELECT 1 FROM stage_loans l JOIN stage_members m ON m.stage_id = l.stage_id
            WHERE l.id = stage_repayments.loan_id AND l.status IN ('disbursed','defaulted') AND l.member_id <> ? AND ${reviewGuard}
              AND m.rider_id = ? AND m.status = 'active' AND ${recorder}
              AND stage_repayments.amount <= l.total_repayment - COALESCE((SELECT SUM(amount) FROM stage_repayments r WHERE r.loan_id = l.id AND r.status='confirmed'), 0)
          )`,
    args: [user.sub, id, user.sub, user.sub],
  }, {
    sql: `INSERT INTO stage_transactions (id, stage_id, cycle_id, member_id, type, amount, narrative, related_id)
          SELECT ?, l.stage_id, l.cycle_id, l.member_id, 'repayment', r.amount, 'Loan repayment received', r.id
          FROM stage_repayments r JOIN stage_loans l ON l.id = r.loan_id WHERE r.id = ?`,
    args: [newId("stxn"), id],
  }, {
    sql: `UPDATE stage_loans SET status = 'repaid' WHERE id = ? AND status IN ('disbursed','defaulted')
      AND total_repayment = (SELECT COALESCE(SUM(amount), 0) FROM stage_repayments WHERE loan_id = stage_loans.id AND status = 'confirmed')`,
    args: [repayment.loan_id],
  });
  if (!recorded) {
    const current = await db.execute({ sql: "SELECT status FROM stage_repayments WHERE id = ?", args: [id] });
    if (current.rows[0]?.status === "confirmed") return c.json({ ok: true });
    return c.json({ error: "repayment_review_required", message: "Repayment no longer matches the current outstanding loan." }, 409);
  }
  await postSystemMessage(repayment.stage_id, user.sub, "repayment_confirmed", "A loan repayment was confirmed received.", id);
  return c.json({ ok: true });
});

// Actual officer entry point for outstanding contribution and repayment
// records. The stage itself remains the authority; globally eligible users
// cannot read or decide another stage's cash evidence.
stageRoutes.get("/stages/:id/finance/review", async (c) => {
  const stageId = c.req.param("id");
  const user = c.get("user");
  if (!isOfficer(await getMembership(stageId, user.sub))) return c.json({ error: "forbidden" }, 403);
  const hasReviews = await hasTable("stage_finance_cash_reviews");
  const hasOffline=await hasTable("stage_offline_cash_intents");
  const ref=(kind:string,alias:string)=>hasOffline?`(SELECT handover_reference FROM stage_offline_cash_intents WHERE kind='${kind}' AND record_id=${alias}.id) AS offlineReference`:"NULL AS offlineReference";
  const [contributions, repayments] = await Promise.all([
    db.execute({ sql: `SELECT c.id,c.amount,c.member_id,c.method,c.created_at,c.proof_photo_key IS NOT NULL AS has_proof,u.name AS member_name,${ref("cash_contribution","c")}
      FROM stage_contributions c JOIN users u ON u.id=c.member_id WHERE c.stage_id=? AND c.status='pending' ORDER BY c.created_at LIMIT 100`, args:[stageId] }),
    db.execute({ sql: `SELECT r.id,r.amount,l.member_id,r.method,r.created_at,r.proof_photo_key IS NOT NULL AS has_proof,u.name AS member_name,${ref("cash_repayment","r")}
      FROM stage_repayments r JOIN stage_loans l ON l.id=r.loan_id JOIN users u ON u.id=l.member_id WHERE l.stage_id=? AND r.status='pending' ORDER BY r.created_at LIMIT 100`, args:[stageId] }),
  ]);
  const reviewed = hasReviews ? (await db.execute({sql:"SELECT kind,record_id FROM stage_finance_cash_reviews WHERE stage_id=? AND reviewer_id=? AND revoked_at IS NULL",args:[stageId,user.sub]})).rows : [];
  return c.json({ contributions: contributions.rows, repayments: repayments.rows, reviewed, canReviewCash: await canReviewCash(stageId,user.sub), doubleCheckRequired: (await getVslaSettings()).cashDoubleCheckRequired });
});

stageRoutes.get("/stages/:stageId/finance/:kind/:recordId/proof", async (c) => {
  const stageId = c.req.param("stageId"), kind = c.req.param("kind"), recordId = c.req.param("recordId");
  const user = c.get("user");
  const membership = await getMembership(stageId, user.sub);
  if (!membership) return c.json({ error: "forbidden" }, 403);
  if (kind !== "contribution" && kind !== "repayment") return c.json({ error: "not_found" }, 404);
  const result = await db.execute(kind === "contribution"
    ? {sql:"SELECT member_id,proof_photo_key FROM stage_contributions WHERE id=? AND stage_id=?",args:[recordId,stageId]}
    : {sql:"SELECT l.member_id,r.proof_photo_key FROM stage_repayments r JOIN stage_loans l ON l.id=r.loan_id WHERE r.id=? AND l.stage_id=?",args:[recordId,stageId]});
  const row = result.rows[0];
  if (!row || (row.member_id !== user.sub && !(await canSeeFinance(stageId,user.sub,membership)))) return c.json({ error: "not_found" }, 404);
  if (!row.proof_photo_key) return c.json({ error: "not_found" }, 404);
  const object = await getR2Bucket().get(String(row.proof_photo_key));
  if (!object) return c.json({error:"not_found"},404);
  const headers = new Headers(uploadResponseHeaders(object.httpMetadata?.contentType, "application/octet-stream"));
  headers.set("Cache-Control","private, no-store");
  headers.set("X-Content-Type-Options","nosniff");
  return new Response(object.body,{headers});
});

// ---- Ledger --------------------------------------------------------------

stageRoutes.get("/stages/:id/ledger", async (c) => {
  const stageId = c.req.param("id");
  const user = c.get("user");
  const membership = await getMembership(stageId, user.sub);
  if (!membership) return c.json({ error: "not_a_member", message: "You're not a member of this stage circle." }, 403);
  const reviewer = await canSeeFinance(stageId, user.sub, membership);
  const res = await db.execute({
    sql: `SELECT t.*, u.name AS member_name FROM stage_transactions t
          LEFT JOIN users u ON u.id = t.member_id
          WHERE t.stage_id = ? AND (t.member_id = ? OR ?) ORDER BY t.created_at DESC LIMIT 200`,
    args: [stageId, user.sub, reviewer ? 1 : 0],
  });
  return c.json({ transactions: res.rows });
});

const reconcileTransactionSchema = z.object({
  idempotencyKey:idempotencyKeySchema,
  type: z.enum(["contribution", "loan_disbursement", "repayment", "share_out", "fine", "expense"]),
  amount: z.number().int(),
  memberId: z.string().nullable().optional(),
  narrative: z.string().trim().max(240),
});

/** Manual reconciliation — the group admin (or an officer) inserts a
 * ledger entry directly for a transaction that happened but was never
 * recorded the normal way (e.g. a confirmation step got missed). Requires
 * an active cycle to attach it to. Every entry made this way is tagged in
 * its own narrative prefix so it's clearly distinguishable in the ledger
 * from the ordinary intent-confirmed flow. */
stageRoutes.post("/stages/:id/transactions", async (c) => {
  const stageId = c.req.param("id");
  const user = c.get("user");
  if (!(await canManageStage(stageId, user.sub))) {
    return c.json({ error: "officers_only", message: "Only the group admin or an elected officer can do that." }, 403);
  }
  const cycle = await getActiveCycle(stageId);
  if (!cycle) return c.json({ error: "no_active_cycle", message: "This circle hasn't started a savings cycle yet." }, 400);
  if(await cycleSettling(cycle.id))return c.json({error:"cycle_settling",message:"The approved share-out is in progress. No new financial commitments are allowed."},409);

  const parsed = reconcileTransactionSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "validation_error", details: parsed.error.flatten() }, 400);

  if (parsed.data.memberId) {
    const target = await getMembership(stageId, parsed.data.memberId);
    if (!target) return c.json({ error: "not_a_member", message: "That rider isn't an active member of this circle." }, 400);
  }

  if (!isOfficer(await getMembership(stageId, user.sub))) return c.json({ error: "officers_only", message: "Only elected officers may propose a financial adjustment." }, 403);
  if (parsed.data.memberId === user.sub) return c.json({ error: "independent_review_required", message: "Another officer must propose an adjustment involving your own record." }, 403);
  if (parsed.data.type !== "expense" && parsed.data.type !== "fine") return c.json({ error: "canonical_record_required", message: "Use the contribution, loan, or repayment workflow; those cannot be manually credited to the fund." }, 409);
  if ((parsed.data.type === "expense" && parsed.data.amount >= 0) || (parsed.data.type === "fine" && parsed.data.amount <= 0) || !parsed.data.narrative) return c.json({ error: "invalid_adjustment", message: "Enter a non-zero correctly signed amount and evidence description." }, 400);
  if (!(await hasTable("stage_finance_adjustments"))) return c.json({ error: "review_unavailable", message: "The independent adjustment review is not set up yet." }, 503);
  const id=await scopedRecordId("rslaadj",user.sub,stageId,parsed.data.idempotencyKey);
  await db.execute({
    sql: `INSERT INTO stage_finance_adjustments (id,stage_id,cycle_id,proposer_id,member_id,type,amount,narrative)
          VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING`,
    args: [id,stageId,cycle.id,user.sub,parsed.data.memberId ?? null,parsed.data.type,parsed.data.amount,parsed.data.narrative],
  });
  const result=(await db.execute({sql:"SELECT type,amount,narrative,member_id,status FROM stage_finance_adjustments WHERE id=? AND stage_id=? AND proposer_id=?",args:[id,stageId,user.sub]})).rows[0];
  if(!result||result.type!==parsed.data.type||Number(result.amount)!==parsed.data.amount||result.narrative!==parsed.data.narrative||(result.member_id??null)!==(parsed.data.memberId??null))return c.json({error:"idempotency_conflict"},409);
  return c.json({ transactionId: id, awaitingReview: result.status==="pending" });

});

stageRoutes.get("/stages/:id/finance/adjustments", async (c) => {
  const stageId = c.req.param("id"), user = c.get("user");
  if (!isOfficer(await getMembership(stageId,user.sub))) return c.json({error:"forbidden"},403);
  if (!(await hasTable("stage_finance_adjustments"))) return c.json({adjustments:[],available:false});
  const res = await db.execute({sql:`SELECT a.*,u.name AS proposer_name FROM stage_finance_adjustments a JOIN users u ON u.id=a.proposer_id WHERE a.stage_id=? ORDER BY a.created_at DESC LIMIT 100`,args:[stageId]});
  return c.json({adjustments:res.rows,available:true});
});
stageRoutes.post("/stages/:id/finance/adjustments/:adjustmentId/decision", async (c) => {
  const stageId = c.req.param("id"), id = c.req.param("adjustmentId"), user = c.get("user");
  if (!isOfficer(await getMembership(stageId,user.sub))) return c.json({error:"forbidden"},403);
  if (!(await hasTable("stage_finance_adjustments"))) return c.json({error:"review_unavailable"},503);
  const input = z.object({approve:z.boolean()}).safeParse(await c.req.json().catch(()=>({})));
  if (!input.success) return c.json({error:"validation_error"},400);
  const result = await db.execute({sql:"SELECT * FROM stage_finance_adjustments WHERE id=? AND stage_id=?",args:[id,stageId]});
  const row = result.rows[0];
  if (!row || row.proposer_id === user.sub || row.member_id === user.sub) return c.json({error:"forbidden",message:"An independent officer must decide this adjustment."},403);
  if (row.status !== "pending") return c.json({ok:true});
  const status = input.data.approve ? "approved" : "rejected";
  const update = {
    sql:`UPDATE stage_finance_adjustments SET status=?, reviewer_id=?, reviewed_at=datetime('now') WHERE id=? AND stage_id=? AND status='pending'
      AND proposer_id<>? AND (member_id IS NULL OR member_id<>?)
      AND EXISTS (SELECT 1 FROM stage_members m WHERE m.stage_id=stage_finance_adjustments.stage_id AND m.rider_id=? AND m.status='active' AND ${allOfficerSql})
      AND EXISTS (SELECT 1 FROM stage_members m WHERE m.stage_id=stage_finance_adjustments.stage_id AND m.rider_id=stage_finance_adjustments.proposer_id AND m.status='active' AND ${allOfficerSql})
      AND EXISTS (SELECT 1 FROM stage_cycles c WHERE c.id=stage_finance_adjustments.cycle_id AND c.status='active')
      AND (?='rejected' OR amount>0 OR -amount <= ${verifiedPotSql("stage_finance_adjustments.cycle_id")} - ${reservedSql("stage_finance_adjustments.cycle_id")})`,
    args:[status,user.sub,id,stageId,user.sub,user.sub,user.sub,status],
  };
  const recorded = await commitFinancialWrite(update,...(input.data.approve ? [{
    sql:`INSERT INTO stage_transactions (id,stage_id,cycle_id,member_id,type,amount,narrative,related_id)
      SELECT ?,stage_id,cycle_id,member_id,type,amount,'Independently reviewed: ' || narrative,id FROM stage_finance_adjustments WHERE id=?`,
    args:[newId("stxn"),id],
  }] : []));
  if (!recorded) return c.json({error:"adjustment_review_required",message:"The proposal, available funds or officer eligibility changed."},409);
  return c.json({ok:true});
});

// ---- Reports / analytics --------------------------------------------------

stageRoutes.get("/stages/:id/reports", async (c) => {
  const stageId = c.req.param("id");
  const user = c.get("user");
  const membership = await getMembership(stageId, user.sub);
  if (!membership) return c.json({ error: "not_a_member", message: "You're not a member of this stage circle." }, 403);

  // Default to the active cycle, or show an explicitly labelled stage lifetime
  // view while no cycle is active. A selected historical cycle is scoped to this stage.
  const selected = c.req.query("cycleId");
  let cycle = selected === "all" ? undefined : await getActiveCycle(stageId);
  if (selected && selected !== "all") {
    const selectedCycle = await db.execute({
      sql: "SELECT * FROM stage_cycles WHERE stage_id = ? AND id = ?",
      args: [stageId, selected],
    });
    if (!selectedCycle.rows[0]) return c.json({ error: "cycle_not_found", message: "This savings cycle is not available." }, 404);
    cycle = selectedCycle.rows[0] as unknown as NonNullable<typeof cycle>;
  }
  const cycleId = cycle?.id ?? null;

  const savedRes = await db.execute({
    sql: "SELECT COALESCE(SUM(amount), 0) AS total FROM stage_contributions WHERE stage_id = ? AND status = 'confirmed' AND (? IS NULL OR cycle_id = ?)",
    args: [stageId, cycleId, cycleId],
  });
  const totalSaved = Number(savedRes.rows[0]?.total) || 0;

  const disbursedRes = await db.execute({
    sql: "SELECT COALESCE(SUM(amount), 0) AS total FROM stage_loans WHERE stage_id = ? AND status IN ('disbursed', 'repaid', 'defaulted') AND (? IS NULL OR cycle_id = ?)",
    args: [stageId, cycleId, cycleId],
  });
  const totalDisbursed = Number(disbursedRes.rows[0]?.total) || 0;

  const repaidRes = await db.execute({
    sql: `SELECT COALESCE(SUM(r.amount), 0) AS total FROM stage_repayments r
          JOIN stage_loans l ON l.id = r.loan_id
          WHERE l.stage_id = ? AND r.status = 'confirmed' AND (? IS NULL OR l.cycle_id = ?)`,
    args: [stageId, cycleId, cycleId],
  });
  const totalRepaid = Number(repaidRes.rows[0]?.total) || 0;

  const loansCountRes = await db.execute({
    sql: "SELECT status, COUNT(*) AS n FROM stage_loans WHERE stage_id = ? AND (? IS NULL OR cycle_id = ?) GROUP BY status",
    args: [stageId, cycleId, cycleId],
  });
  const loansCount = { pending: 0, approved: 0, disbursed: 0, repaid: 0, rejected: 0, defaulted: 0 };
  for (const row of loansCountRes.rows as unknown as { status: keyof typeof loansCount; n: number }[]) {
    if (row.status in loansCount) loansCount[row.status] = Number(row.n) || 0;
  }

  const reportReviewer = await canSeeFinance(stageId, user.sub, membership);
  const topSaversRes = await db.execute({
    sql: `SELECT sc.member_id AS rider_id, u.name, COALESCE(SUM(sc.amount), 0) AS saved, COALESCE(SUM(sc.shares), 0) AS shares
          FROM stage_contributions sc JOIN users u ON u.id = sc.member_id
          WHERE sc.stage_id = ? AND sc.status = 'confirmed' AND (? IS NULL OR sc.cycle_id = ?) AND (sc.member_id = ? OR ?)
          GROUP BY sc.member_id ORDER BY saved DESC LIMIT 10`,
    args: [stageId, cycleId, cycleId, user.sub, reportReviewer ? 1 : 0],
  });

  const cycleHistoryRes = await db.execute({
    sql: `SELECT sc.id, sc.start_date, sc.end_date, sc.status, sc.share_price,
                 (SELECT COALESCE(SUM(amount), 0) FROM stage_contributions WHERE cycle_id = sc.id AND status = 'confirmed') AS total_saved
          FROM stage_cycles sc WHERE sc.stage_id = ? ORDER BY sc.created_at DESC LIMIT 20`,
    args: [stageId],
  });

  const portfolio=(await db.execute({sql:`SELECT COALESCE(SUM(amount),0) principal,COALESCE(SUM(total_repayment-amount),0) agreed_interest,
  COALESCE(SUM(paid),0) repaid,
  COALESCE(SUM(CASE WHEN status IN ('disbursed','defaulted') THEN MAX(total_repayment-paid,0) ELSE 0 END),0) outstanding,
  COALESCE(SUM(CASE WHEN status='defaulted' THEN MAX(total_repayment-paid,0) ELSE 0 END),0) defaulted
  FROM (SELECT l.*,COALESCE((SELECT SUM(r.amount) FROM stage_repayments r WHERE r.loan_id=l.id AND r.status='confirmed'),0) paid FROM stage_loans l
  WHERE l.stage_id=? AND l.status IN ('disbursed','defaulted','repaid') AND (? IS NULL OR l.cycle_id=?))`,args:[stageId,cycleId,cycleId]})).rows[0];
  const memberCountRes = await db.execute({
    sql: "SELECT COUNT(*) AS n FROM stage_members WHERE stage_id = ? AND status = 'active'",
    args: [stageId],
  });
  const totalMembers = Number(memberCountRes.rows[0]?.n) || 0;

  // Contractual interest on fully repaid loans in this report scope. This is
  // not a measurement of interest allocated to all individual cash receipts.
  const interestRes = await db.execute({
    sql: "SELECT COALESCE(SUM(total_repayment - amount), 0) AS total FROM stage_loans WHERE stage_id = ? AND status = 'repaid' AND (? IS NULL OR cycle_id = ?)",
    args: [stageId, cycleId, cycleId],
  });
  const totalInterestEarned = Number(interestRes.rows[0]?.total) || 0;

  // Report verified record dates, never substitute the request/creation date.
  // Uganda business dates use UTC+3 throughout the year. The null bucket covers
  // older confirmed records without a reliable date; totals still include them.
  const [contribByMonth, loansByMonth, repayByMonth] = await Promise.all([
    db.execute({
      sql: `SELECT strftime('%Y-%m', confirmed_at, '+3 hours') AS month,
                   COALESCE(SUM(amount), 0) AS total, COUNT(DISTINCT member_id) AS contributors, COUNT(*) AS n
            FROM stage_contributions WHERE stage_id = ? AND status = 'confirmed'
              AND (? IS NULL OR cycle_id = ?)
            GROUP BY month`,
      args: [stageId, cycleId, cycleId],
    }),
    db.execute({
      sql: `SELECT strftime('%Y-%m', disbursement_confirmed_at, '+3 hours') AS month,
                   COALESCE(SUM(amount), 0) AS total, COUNT(*) AS n
            FROM stage_loans WHERE stage_id = ? AND status IN ('disbursed', 'repaid', 'defaulted')
              AND (? IS NULL OR cycle_id = ?)
            GROUP BY month`,
      args: [stageId, cycleId, cycleId],
    }),
    db.execute({
      sql: `SELECT strftime('%Y-%m', r.confirmed_at, '+3 hours') AS month,
                   COALESCE(SUM(r.amount), 0) AS total, COUNT(*) AS n
            FROM stage_repayments r JOIN stage_loans l ON l.id = r.loan_id
            WHERE l.stage_id = ? AND r.status = 'confirmed' AND (? IS NULL OR l.cycle_id = ?)
            GROUP BY month`,
      args: [stageId, cycleId, cycleId],
    }),
  ]);
  type MonthRow = { month: string | null; total: number; n: number; contributors?: number };
  const contribRows = contribByMonth.rows as unknown as MonthRow[];
  const loanRows = loansByMonth.rows as unknown as MonthRow[];
  const repayRows = repayByMonth.rows as unknown as MonthRow[];
  const monthRows = [...contribRows, ...loanRows, ...repayRows];
  const byMonth = (rows: MonthRow[]) => new Map(rows.filter((r) => r.month !== null).map((r) => [r.month, Number(r.total) || 0]));
  const contribMap = byMonth(contribRows);
  const loansMap = byMonth(loanRows);
  const repayMap = byMonth(repayRows);
  const activeContributorsMap = new Map(contribRows.map((r) => [r.month, Number(r.contributors) || 0]));
  const undatedConfirmedRecords = monthRows.filter((r) => r.month === null).reduce((n, r) => n + Number(r.n), 0);
  const currentMonth = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 7);
  // A closed cycle can have a late confirmed repayment. Anchor its chart at
  // the later of its end month and last recorded event, never beyond today.
  const lastRecordedMonth = monthRows.reduce((latest, r) => r.month && r.month > latest ? r.month : latest, "");
  const closedEndMonth = cycle?.status === "closed" ? cycle.end_date.slice(0, 7) : null;
  const closedAnchor = closedEndMonth && closedEndMonth > lastRecordedMonth ? closedEndMonth : lastRecordedMonth;
  const throughMonth = closedEndMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(closedAnchor) && closedAnchor < currentMonth
    ? closedAnchor : currentMonth;
  const monthlySeries: { month: string; contributions: number; loans: number; repayments: number; activeContributors: number }[] = [];
  const [year, month] = throughMonth.split("-").map(Number);
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(year, month - 1 - i, 1));
    const key = d.toISOString().slice(0, 7);
    monthlySeries.push({
      month: key,
      contributions: contribMap.get(key) ?? 0,
      loans: loansMap.get(key) ?? 0,
      repayments: repayMap.get(key) ?? 0,
      activeContributors: activeContributorsMap.get(key) ?? 0,
    });
  }

  return c.json({
    cycle: cycle ?? null,
    reportScope: cycle ? "cycle" : "lifetime",
    monthlyThrough: throughMonth,
    undatedConfirmedRecords,
    totalMembers,
    totalSaved,
    totalDisbursed,
    totalRepaid,
    totalInterestEarned,
    outstandingLoans: Number(portfolio?.outstanding)||0,
    loanPortfolio:{principal:Number(portfolio?.principal)||0,agreedInterest:Number(portfolio?.agreed_interest)||0,confirmedRepaid:Number(portfolio?.repaid)||0,outstanding:Number(portfolio?.outstanding)||0,defaultedOutstanding:Number(portfolio?.defaulted)||0},
    loansCount,
    topSavers: topSaversRes.rows.map((r) => {
      const row = r as unknown as { rider_id: string; name: string; saved: number; shares: number };
      return { rider_id: row.rider_id, name: row.name, saved: Number(row.saved) || 0, shares: Number(row.shares) || 0 };
    }),
    cycleHistory: cycleHistoryRes.rows.map((r) => {
      const row = r as unknown as { id: string; start_date: string; end_date: string; status: string; total_saved: number; share_price: number };
      return {
        id: row.id,
        start_date: row.start_date,
        end_date: row.end_date,
        status: row.status,
        totalSaved: Number(row.total_saved) || 0,
        sharePrice: Number(row.share_price) || 0,
      };
    }),
    monthlySeries,
  });
});

// ---- Chat (group + direct) -------------------------------------------------

stageRoutes.get("/stages/:id/messages", async (c) => {
  const stageId = c.req.param("id");
  const user = c.get("user");
  const membership = await getMembership(stageId, user.sub);
  if (!membership) return c.json({ error: "not_a_member", message: "You're not a member of this stage circle." }, 403);
  const withRiderId = c.req.query("with");

  const res = await db.execute(
    withRiderId
      ? {
          sql: `SELECT * FROM stage_messages WHERE stage_id = ?
                AND ((sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?))
                ORDER BY created_at ASC LIMIT 500`,
          args: [stageId, user.sub, withRiderId, withRiderId, user.sub],
        }
      : {
          sql: "SELECT * FROM stage_messages WHERE stage_id = ? AND recipient_id IS NULL ORDER BY created_at ASC LIMIT 500",
          args: [stageId],
        },
  );
  const financeEvents = new Set(["contribution_intent","contribution_proof","contribution_confirmed","loan_requested","loan_approved","loan_rejected","loan_disbursed","repayment_intent","repayment_confirmed","repayment_proof","intent_overdue","fine_applied","transaction_reconciled"]);
  return c.json({ messages: res.rows.filter((row) => !financeEvents.has(String(row.system_event_type))) });
});

const sendMessageSchema = z.object({ body: z.string().trim().min(1), recipientId: z.string().optional() });

stageRoutes.post("/stages/:id/messages", async (c) => {
  const stageId = c.req.param("id");
  const user = c.get("user");
  const membership = await getMembership(stageId, user.sub);
  if (!membership) return c.json({ error: "not_a_member", message: "You're not a member of this stage circle." }, 403);
  const parsed = sendMessageSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "validation_error", details: parsed.error.flatten() }, 400);

  const id = newId("smsg");
  await db.execute({
    sql: "INSERT INTO stage_messages (id, stage_id, sender_id, recipient_id, body, type) VALUES (?, ?, ?, ?, ?, 'text')",
    args: [id, stageId, user.sub, parsed.data.recipientId ?? null, parsed.data.body],
  });
  return c.json({ messageId: id });
});

// ---- Admin oversight ------------------------------------------------------
// Read-only, gated by the vslaAdminLedgerVisibility setting (default
// "read_only_all") — support/technical visibility only. Money disagreements
// between members are the group's own to resolve, never Peebee's to referee.

export const stageAdminRoutes = new Hono();
stageAdminRoutes.use("/admin/stages/*", requireAuth, requireRole("admin"), requirePermission("riders.view"));
registerStageOfflineAdmin(stageAdminRoutes);
registerInstallmentAdmin(stageAdminRoutes);
registerStageOptionalAdmin(stageAdminRoutes);

async function assertAdminLedgerVisible(c: Context) {
  const settings = await getVslaSettings();
  if (settings.adminLedgerVisibility === "private_per_stage") {
    return c.json({ error: "forbidden", message: "Stage ledgers are set to fully private right now." }, 403);
  }
  return null;
}

stageAdminRoutes.get("/admin/stages", async (c) => {
  const denied = await assertAdminLedgerVisible(c);
  if (denied) return denied;
  const requested = c.req.query("environment");
  const viewing = requested === "live" || requested === "sandbox" ? requested : await getPlatformEnvironment();
  const res = await db.execute({
    sql: `SELECT s.*, (SELECT COUNT(*) FROM stage_members m WHERE m.stage_id = s.id AND m.status = 'active') AS member_count
          FROM stages s WHERE ${demoPeopleFilter(viewing, "s.id")} ORDER BY s.created_at DESC LIMIT 200`,
    args: [],
  });
  return c.json({ stages: res.rows });
});

const adminCreateStageSchema = z.object({
  name: z.string().trim().min(2),
  area: z.string().trim().optional(),
  address: z.string().trim().optional(),
  description: z.string().trim().optional(),
  /** Optional — a rider to seat as founding chairman right away. Without
   * one, the stage just has no officers until its first election. */
  chairmanRiderId: z.string().optional(),
  /** Optional — distinct from chairmanRiderId. Without one, the first rider
   * to join self-assigns as group admin (see POST /stages/:id/join). */
  groupAdminRiderId: z.string().optional(),
});

/** Not gated by vslaAdminLedgerVisibility — that setting is about who can
 * *see* a stage's money, not whether admin can register one in the first
 * place. Administrative registration requires stage management permission. */
stageAdminRoutes.post("/admin/stages", requirePermission("riders.manage"), async (c) => {
  const parsed = adminCreateStageSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "validation_error", details: parsed.error.flatten() }, 400);

  const existing = await db.execute({
    sql: "SELECT id FROM stages WHERE approval_status = 'approved' AND LOWER(TRIM(name)) = LOWER(TRIM(?))",
    args: [parsed.data.name],
  });
  const existingStage = existing.rows[0] as unknown as { id: string } | undefined;
  if (existingStage) {
    return c.json({ error: "stage_exists", message: "A stage with that name already exists.", stageId: existingStage.id }, 409);
  }

  const id = newId("stage");
  const eligible = await unassignedVerifiedRider();
  const { chairmanRiderId, groupAdminRiderId } = parsed.data;
  const officers = new Map<string, StageRole>();
  if (groupAdminRiderId) officers.set(groupAdminRiderId, "member");
  if (chairmanRiderId) officers.set(chairmanRiderId, "chairman");
  if ([...officers.keys()].some(isDemoUserId)) {
    return c.json({ error: "stage_enrollment_unavailable", message: "Choose verified live riders for the founding roles." }, 409);
  }
  const guards = [...officers.keys()].map(() => ` AND EXISTS (${eligible})`).join("");
  const [created] = await executeBatch([
    {
      sql: `INSERT INTO stages (id, name, area, address, description, group_admin_id, approval_status)
            SELECT ?, ?, ?, ?, ?, ?, 'approved' WHERE 1=1 ${guards}`,
      args: [id, parsed.data.name, parsed.data.area ?? null, parsed.data.address ?? null, parsed.data.description ?? null,
        groupAdminRiderId ?? null, ...[...officers.keys()].flatMap(riderId => [riderId, id])],
    },
    ...[...officers].flatMap(([riderId, role]) => [
      {
        sql: "INSERT INTO stage_members (id, stage_id, rider_id, role) SELECT ?, id, ?, ? FROM stages WHERE id = ?",
        args: [newId("smem"), riderId, role, id],
      },
      {
        sql: "UPDATE riders SET stage_id = ? WHERE user_id = ? AND EXISTS (SELECT 1 FROM stages WHERE id = ?)",
        args: [id, riderId, id],
      },
    ]),
  ]);
  if (!created) return c.json({ error: "stage_enrollment_unavailable", message: "Founding roles require verified riders without another stage assignment." }, 409);
  return c.json({ stageId: id });
});

/** Stages a rider has proposed, awaiting review. Not gated by
 * vslaAdminLedgerVisibility — approval is a distinct concern from ledger
 * visibility, and every admin with riders.view should be able to work this
 * queue regardless of that setting. Decisions require riders.manage. */
stageAdminRoutes.get("/admin/stages/pending", async (c) => {
  const res = await db.execute({
    sql: `SELECT s.*, u.name AS proposer_name, u.phone AS proposer_phone
          FROM stages s LEFT JOIN users u ON u.id = s.created_by
          WHERE s.approval_status = 'pending' ORDER BY s.created_at ASC LIMIT 200`,
    args: [],
  });
  return c.json({ stages: res.rows });
});

stageAdminRoutes.post("/admin/stages/:id/approve", requirePermission("riders.manage"), async (c) => {
  const stageId = c.req.param("id")!;
  const admin = c.get("user");
  const stageRes = await db.execute({ sql: "SELECT id, name, created_by, approval_status FROM stages WHERE id = ?", args: [stageId] });
  const stage = stageRes.rows[0] as unknown as { id: string; name: string; created_by: string | null; approval_status: string } | undefined;
  if (!stage) return c.json({ error: "not_found", message: "That couldn't be found." }, 404);
  if (stage.approval_status !== "pending") return c.json({ error: "not_pending", message: "This has already been reviewed." }, 400);

  const dup = await db.execute({
    sql: "SELECT id FROM stages WHERE approval_status = 'approved' AND LOWER(TRIM(name)) = LOWER(TRIM(?)) AND id != ?",
    args: [stage.name, stageId],
  });
  if (dup.rows[0]) {
    return c.json({ error: "stage_exists", message: "A different stage already has this name — reject this one instead." }, 409);
  }

  const eligible = await unassignedVerifiedRider();
  const founder = stage.created_by;
  if (founder && stageIsSynthetic(stageId) !== isDemoUserId(founder)) {
    return c.json({ error: "stage_enrollment_unavailable", message: "Rider and stage must belong to the same environment." }, 409);
  }
  const [approved] = await executeBatch([
    {
      sql: `UPDATE stages SET approval_status = 'approved', reviewed_by = ?, reviewed_at = datetime('now')
            WHERE id = ? AND approval_status = 'pending' AND status = 'active'
              AND (created_by IS NULL OR EXISTS (${eligible}))`,
      args: [admin.sub, stageId, founder, stageId],
    },
    ...(founder ? [{
      sql: "UPDATE riders SET stage_id = ? WHERE user_id = ? AND changes() = 1",
      args: [stageId, founder],
    }] : []),
  ]);
  if (!approved) return c.json({ error: "stage_enrollment_unavailable", message: "The stage or its founding rider is no longer eligible." }, 409);
  if (stage.created_by) {
    await notifyUser(stage.created_by, {
      title: "Stage approved",
      body: `${stage.name} has been approved — you can now set up its RSLA.`,
      url: `/savings/${stageId}`,
      tag: `stage-approved-${stageId}`,
    }).catch(() => {});
  }
  return c.json({ ok: true });
});

const rejectStageSchema = z.object({ reason: z.string().trim().min(1) });

stageAdminRoutes.post("/admin/stages/:id/reject", requirePermission("riders.manage"), async (c) => {
  const stageId = c.req.param("id")!;
  const stageRes = await db.execute({ sql: "SELECT id, name, created_by, approval_status FROM stages WHERE id = ?", args: [stageId] });
  const stage = stageRes.rows[0] as unknown as { id: string; name: string; created_by: string | null; approval_status: string } | undefined;
  if (!stage) return c.json({ error: "not_found", message: "That couldn't be found." }, 404);
  if (stage.approval_status !== "pending") return c.json({ error: "not_pending", message: "This has already been reviewed." }, 400);

  const parsed = rejectStageSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "validation_error", details: parsed.error.flatten() }, 400);
  const admin = c.get("user");

  const rejected = await db.execute({
    sql: "UPDATE stages SET approval_status = 'rejected', rejection_reason = ?, reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ? AND approval_status = 'pending'",
    args: [parsed.data.reason, admin.sub, stageId],
  });
  if (!rejected.rowsAffected) return c.json({ error: "not_pending", message: "This has already been reviewed." }, 409);
  if (stage.created_by) {
    await notifyUser(stage.created_by, {
      title: "Stage proposal declined",
      body: `${stage.name}: ${parsed.data.reason}`,
      url: "/savings",
      tag: `stage-rejected-${stageId}`,
    }).catch(() => {});
  }
  return c.json({ ok: true });
});

stageAdminRoutes.get("/admin/stages/:id", async (c) => {
  const denied = await assertAdminLedgerVisible(c);
  if (denied) return denied;
  const stageId = c.req.param("id");
  const stageRes = await db.execute({ sql: "SELECT * FROM stages WHERE id = ?", args: [stageId] });
  if (!stageRes.rows[0]) return c.json({ error: "not_found", message: "That couldn't be found." }, 404);
  const membersRes = await db.execute({
    sql: `SELECT m.rider_id, m.role, u.name FROM stage_members m JOIN users u ON u.id = m.rider_id
          WHERE m.stage_id = ? AND m.status = 'active'`,
    args: [stageId],
  });
  const cycle = await getActiveCycle(stageId);
  return c.json({ stage: stageRes.rows[0], members: membersRes.rows, cycle: cycle ?? null });
});

stageAdminRoutes.get("/admin/stages/:id/ledger", async (c) => {
  const denied = await assertAdminLedgerVisible(c);
  if (denied) return denied;
  const stageId = c.req.param("id");
  const res = await db.execute({
    sql: `SELECT t.*, u.name AS member_name FROM stage_transactions t
          LEFT JOIN users u ON u.id = t.member_id
          WHERE t.stage_id = ? ORDER BY t.created_at DESC LIMIT 500`,
    args: [stageId],
  });
  return c.json({ transactions: res.rows });
});
