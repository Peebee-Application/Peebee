import { getPlatformEnvironment } from "../lib/settings.js";
import { demoPeopleFilter, visibleInWorld } from "../practice/people.js";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { db } from "../db/client.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { requirePermission } from "../admin/permissions.js";
import { newId } from "../lib/ids.js";
import { baseMimeType, extensionForMime } from "../lib/mime.js";
import { getMediaStorage, uploadResponseHeaders } from "../storage/media.js";
import { getVslaSettings } from "../lib/settings.js";
import { isProSubscriptionCurrent } from "../riders/pro-subscription.js";
import { notifyUser } from "../lib/webpush.js";
import { findActiveUserWithRoleByIdentifier } from "../auth/roles.js";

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

const OFFICER_ROLES = ["chairman", "vice_chairman", "secretary", "treasurer", "money_counter", "mobilizer"] as const;
type OfficerRole = (typeof OFFICER_ROLES)[number];
type StageRole = "member" | OfficerRole;

type Membership = { id: string; stage_id: string; rider_id: string; role: StageRole; status: string };

async function getMembership(stageId: string, riderId: string): Promise<Membership | undefined> {
  const res = await db.execute({
    sql: "SELECT * FROM stage_members WHERE stage_id = ? AND rider_id = ? AND status = 'active'",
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

/** Sets a rider's canonical stage once they join/register an RSLA —
 * replaces the old free-text riders.stage_name as the source of truth for
 * "what stage is this rider on." Never overwrites an already-set stage_id
 * (a rider belongs to one canonical stage; switching stages is a separate,
 * deliberate action, not a side effect of joining a second circle). */
async function linkRiderToStage(riderId: string, stageId: string): Promise<void> {
  await db.execute({
    sql: "UPDATE riders SET stage_id = ? WHERE user_id = ? AND stage_id IS NULL",
    args: [stageId, riderId],
  });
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

/** "momo" is the internal/schema value (matches the MTN MoMo API this
 * mirrors) — never shown to a user as-is, since "Mobile Money" also covers
 * Airtel Money and any other network, not just MTN's own product. */
function methodLabel(method: "cash" | "momo"): string {
  return method === "momo" ? "mobile money" : "cash";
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

async function recomputeLoanStatus(loanId: string) {
  const loanRes = await db.execute({ sql: "SELECT * FROM stage_loans WHERE id = ?", args: [loanId] });
  const loan = loanRes.rows[0] as unknown as { id: string; stage_id: string; cycle_id: string; member_id: string; amount: number; status: string } | undefined;
  if (!loan || loan.status !== "pending") return;

  const workflowRes = await db.execute({
    sql: "SELECT role, approvals_required, rejections_required FROM stage_loan_approval_workflow WHERE cycle_id = ?",
    args: [loan.cycle_id],
  });
  const workflow = workflowRes.rows as unknown as { role: string; approvals_required: number; rejections_required: number }[];
  if (workflow.length === 0) return;

  let rejected = false;
  let allApproved = true;
  for (const w of workflow) {
    const tally = await db.execute({
      sql: `SELECT
              SUM(CASE WHEN v.status = 'approved' THEN 1 ELSE 0 END) AS approvals,
              SUM(CASE WHEN v.status = 'rejected' THEN 1 ELSE 0 END) AS rejections
            FROM stage_loan_votes v
            JOIN stage_members m ON m.rider_id = v.member_id AND m.stage_id = (SELECT stage_id FROM stage_loans WHERE id = ?)
            WHERE v.loan_id = ? AND m.role = ?`,
      args: [loanId, loanId, w.role],
    });
    const row = tally.rows[0] as unknown as { approvals: number | null; rejections: number | null };
    const approvals = Number(row.approvals) || 0;
    const rejections = Number(row.rejections) || 0;
    if (rejections >= w.rejections_required) rejected = true;
    if (approvals < w.approvals_required) allApproved = false;
  }

  if (rejected) {
    await db.execute({
      sql: "UPDATE stage_loans SET status = 'rejected', decided_at = datetime('now') WHERE id = ?",
      args: [loanId],
    });
    await postSystemMessage(loan.stage_id, "system", "loan_rejected", "A loan request was rejected.", loanId);
    await notifyUser(loan.member_id, {
      title: "Loan request declined",
      body: "Your loan request wasn't approved this time.",
      url: `/savings/${loan.stage_id}/loan`,
      tag: `stage-loan-decided-${loanId}`,
    }).catch(() => {});
  } else if (allApproved) {
    await db.execute({
      sql: "UPDATE stage_loans SET status = 'approved', decided_at = datetime('now') WHERE id = ?",
      args: [loanId],
    });
    await postSystemMessage(loan.stage_id, "system", "loan_approved", "A loan request was approved.", loanId);
    await notifyUser(loan.member_id, {
      title: "Loan approved",
      body: "Your loan was approved — coordinate with your treasurer to receive it.",
      url: `/savings/${loan.stage_id}/loan`,
      tag: `stage-loan-decided-${loanId}`,
    }).catch(() => {});
    for (const treasurerId of await getTreasurerIds(loan.stage_id)) {
      await notifyUser(treasurerId, {
        title: "Loan cleared to disburse",
        body: `A UGX ${loan.amount.toLocaleString("en-UG")} loan was approved — it's ready to send.`,
        url: `/savings/${loan.stage_id}/loan`,
        tag: `stage-loan-cleared-${loanId}`,
      }).catch(() => {});
    }
  }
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

// ---- Stages ----------------------------------------------------------

/** Includes each stage's current pot inline (via its active cycle) so
 * callers like the rider Home/Wallet teaser card can render in one round
 * trip instead of following up with a per-stage GET /stages/:id. */
stageRoutes.get("/stages/mine", async (c) => {
  const user = c.get("user");
  const res = await db.execute({
    sql: `SELECT s.*, m.role,
                 (SELECT id FROM stage_cycles WHERE stage_id = s.id AND status = 'active' ORDER BY created_at DESC LIMIT 1) AS active_cycle_id,
                 (SELECT COALESCE(SUM(amount), 0) FROM stage_transactions
                  WHERE cycle_id = (SELECT id FROM stage_cycles WHERE stage_id = s.id AND status = 'active' ORDER BY created_at DESC LIMIT 1)) AS pot
          FROM stages s
          JOIN stage_members m ON m.stage_id = s.id
          WHERE m.rider_id = ? AND m.status = 'active'`,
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
          WHERE s.status = 'active' AND s.approval_status = 'approved' AND ${visibleInWorld(world, "s.id")}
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

  const id = newId("stage");
  await db.execute({
    sql: `INSERT INTO stages (id, name, area, address, description, created_by, group_admin_id, approval_status)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`,
    args: [id, parsed.data.name, parsed.data.area ?? null, parsed.data.address ?? null, parsed.data.description ?? null, user.sub, user.sub],
  });
  await db.execute({
    sql: `INSERT INTO stage_members (id, stage_id, rider_id, role) VALUES (?, ?, ?, 'chairman')`,
    args: [newId("smem"), id, user.sub],
  });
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
      sql: "SELECT COALESCE(SUM(amount), 0) AS pot FROM stage_transactions WHERE cycle_id = ?",
      args: [cycle.id],
    });
    pot = Number(potRes.rows[0]?.pot) || 0;
    const loanRes = await db.execute({
      sql: `SELECT COALESCE(SUM(total_repayment), 0) AS total,
                   (SELECT COALESCE(SUM(r.amount), 0) FROM stage_repayments r
                    JOIN stage_loans l2 ON l2.id = r.loan_id WHERE l2.cycle_id = ? AND r.status = 'confirmed') AS repaid
            FROM stage_loans WHERE cycle_id = ? AND status IN ('disbursed')`,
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
  if (groupAdminId !== user.sub) return c.json({ error: "forbidden", message: "Only the group admin can assign roles." }, 403);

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
  if (!rider) return c.json({ error: "not_found", message: "No active rider found with that phone number." }, 404);

  const existing = await db.execute({ sql: "SELECT status FROM stage_members WHERE stage_id = ? AND rider_id = ?", args: [stageId, rider.id] });
  if ((existing.rows[0] as unknown as { status: string } | undefined)?.status === "active") {
    return c.json({ error: "already_member", message: `${rider.name} is already a member of this circle.` }, 400);
  }
  if (existing.rows.length > 0) {
    await db.execute({
      sql: "UPDATE stage_members SET status = 'active', joined_at = datetime('now'), left_at = NULL WHERE stage_id = ? AND rider_id = ?",
      args: [stageId, rider.id],
    });
  } else {
    await db.execute({ sql: "INSERT INTO stage_members (id, stage_id, rider_id) VALUES (?, ?, ?)", args: [newId("smem"), stageId, rider.id] });
  }
  await linkRiderToStage(rider.id, stageId);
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
  const existing = await db.execute({ sql: "SELECT 1 FROM stage_members WHERE stage_id = ? AND rider_id = ?", args: [stageId, user.sub] });
  if (existing.rows.length > 0) {
    await db.execute({
      sql: "UPDATE stage_members SET status = 'active', joined_at = datetime('now'), left_at = NULL WHERE stage_id = ? AND rider_id = ?",
      args: [stageId, user.sub],
    });
  } else {
    await db.execute({
      sql: "INSERT INTO stage_members (id, stage_id, rider_id) VALUES (?, ?, ?)",
      args: [newId("smem"), stageId, user.sub],
    });
  }
  // A stage registered by admin has no group admin yet — the first rider to
  // join one becomes it, mirroring "usually the first person to open that VSLA."
  await db.execute({
    sql: "UPDATE stages SET group_admin_id = ? WHERE id = ? AND group_admin_id IS NULL",
    args: [user.sub, stageId],
  });
  await linkRiderToStage(user.sub, stageId);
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

/** Uploads/replaces the applicant's own voice-note pitch — same private media pattern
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
  await getMediaStorage().put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type } });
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

  const object = await getMediaStorage().get(nomination.voice_note_key);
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
  await db.execute({
    sql: `INSERT INTO stage_cycles
            (id, stage_id, start_date, end_date, interest_rate, loanable_contribution_multiple, max_loan_duration_months, share_price)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      id,
      stageId,
      parsed.data.startDate,
      end.toISOString().slice(0, 10),
      settings.loanInterestEnabled ? parsed.data.interestRate ?? settings.defaultInterestRate : 0,
      parsed.data.loanableContributionMultiple ?? settings.defaultLoanableMultiple,
      parsed.data.maxLoanDurationMonths ?? settings.defaultMaxLoanMonths,
      parsed.data.sharePrice ?? settings.defaultSharePrice,
    ],
  });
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

  await db.execute({ sql: `UPDATE stage_cycles SET ${sets.join(", ")} WHERE id = ?`, args: [...args, cycleId] });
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

  await db.execute({ sql: "DELETE FROM stage_loan_approval_workflow WHERE cycle_id = ?", args: [cycleId] });
  for (const row of parsed.data.workflow) {
    await db.execute({
      sql: `INSERT INTO stage_loan_approval_workflow (id, cycle_id, role, approvals_required, rejections_required)
            VALUES (?, ?, ?, ?, ?)`,
      args: [newId("wf"), cycleId, row.role, row.approvalsRequired, row.rejectionsRequired],
    });
  }
  await postSystemMessage(stageId, user.sub, "workflow_updated", "The loan approval workflow was updated.", cycleId);
  return c.json({ ok: true });
});

// ---- Contributions (intent -> confirm) ---------------------------------

const contributionSchema = z.object({
  shares: z.number().positive(),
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

  const parsed = contributionSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "validation_error", details: parsed.error.flatten() }, 400);
  const amount = Math.round(parsed.data.shares * cycle.share_price);

  let momoRecipient: string | null = null;
  if (parsed.data.method === "momo") {
    const treasurerRes = await db.execute({
      sql: `SELECT r.momo_msisdn FROM stage_members m JOIN riders r ON r.user_id = m.rider_id
            WHERE m.stage_id = ? AND m.role = 'treasurer' AND m.status = 'active' LIMIT 1`,
      args: [stageId],
    });
    momoRecipient = (treasurerRes.rows[0]?.momo_msisdn as string | null) ?? null;
  }

  const id = newId("scontr");
  await db.execute({
    sql: `INSERT INTO stage_contributions (id, stage_id, cycle_id, member_id, amount, shares, method, momo_recipient_msisdn)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [id, stageId, cycle.id, user.sub, amount, parsed.data.shares, parsed.data.method, momoRecipient],
  });
  await postSystemMessage(
    stageId,
    user.sub,
    "contribution_intent",
    `${user.name} intends to save UGX ${amount.toLocaleString("en-UG")} (${parsed.data.shares} share${parsed.data.shares === 1 ? "" : "s"}) via ${methodLabel(parsed.data.method)}.`,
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
  if (contribution.member_id !== user.sub) return c.json({ error: "forbidden", message: "You don't have permission to do that." }, 403);

  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return c.json({ error: "missing_file", message: "Choose a photo to upload." }, 400);
  if (!ALLOWED_PROOF_MIME.has(baseMimeType(file.type))) return c.json({ error: "unsupported_file_type", message: "Use a JPEG, PNG, or WEBP image." }, 400);
  if (file.size > MAX_PROOF_BYTES) return c.json({ error: "file_too_large", message: "That image is too large." }, 400);

  const ext = extensionForMime(file.type, "jpg");
  const key = `stages/${contribution.stage_id}/contributions/${id}.${ext}`;
  await getMediaStorage().put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type } });
  await db.execute({
    sql: "UPDATE stage_contributions SET proof_photo_key = ?, proof_reminder_dismissed = 1 WHERE id = ?",
    args: [key, id],
  });
  await db.execute({
    sql: `INSERT INTO stage_messages (id, stage_id, sender_id, type, media_key, system_event_type, related_id)
          VALUES (?, ?, ?, 'image', ?, 'contribution_proof', ?)`,
    args: [newId("smsg"), contribution.stage_id, user.sub, key, id],
  });
  return c.json({ ok: true });
});

stageRoutes.post("/stages/contributions/:id/confirm", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const res = await db.execute({ sql: "SELECT * FROM stage_contributions WHERE id = ?", args: [id] });
  const contribution = res.rows[0] as unknown as
    | { id: string; stage_id: string; cycle_id: string; member_id: string; amount: number; status: string }
    | undefined;
  if (!contribution) return c.json({ error: "not_found", message: "That couldn't be found." }, 404);
  if (contribution.status !== "pending") return c.json({ error: "not_pending", message: "This has already been handled." }, 400);
  if (!(await canRecordCash(contribution.stage_id, user.sub))) return c.json({ error: "forbidden", message: "You don't have permission to do that." }, 403);

  await db.execute({
    sql: "UPDATE stage_contributions SET status = 'confirmed', confirmed_by = ?, confirmed_at = datetime('now') WHERE id = ?",
    args: [user.sub, id],
  });
  await db.execute({
    sql: `INSERT INTO stage_transactions (id, stage_id, cycle_id, member_id, type, amount, narrative, related_id)
          VALUES (?, ?, ?, ?, 'contribution', ?, 'Confirmed savings contribution', ?)`,
    args: [newId("stxn"), contribution.stage_id, contribution.cycle_id, contribution.member_id, contribution.amount, id],
  });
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
  await db.execute({
    sql: "UPDATE stage_contributions SET status = 'cancelled', cancelled_at = datetime('now') WHERE id = ?",
    args: [id],
  });
  return c.json({ ok: true });
});

stageRoutes.get("/stages/:id/contributions", async (c) => {
  const stageId = c.req.param("id");
  const user = c.get("user");
  const membership = await getMembership(stageId, user.sub);
  if (!membership) return c.json({ error: "not_a_member", message: "You're not a member of this stage circle." }, 403);
  const res = await db.execute({
    sql: `SELECT sc.*, u.name AS member_name FROM stage_contributions sc
          JOIN users u ON u.id = sc.member_id
          WHERE sc.stage_id = ? ORDER BY sc.created_at DESC LIMIT 200`,
    args: [stageId],
  });
  return c.json({ contributions: res.rows });
});

// ---- Loans ---------------------------------------------------------------

const requestLoanSchema = z.object({
  amount: z.number().int().positive(),
  reason: z.string().trim().optional(),
  numberOfInstallments: z.number().int().positive().default(1),
});

stageRoutes.post("/stages/:id/loans", async (c) => {
  const stageId = c.req.param("id");
  const user = c.get("user");
  const membership = await getMembership(stageId, user.sub);
  if (!membership) return c.json({ error: "not_a_member", message: "You're not a member of this stage circle." }, 403);
  const cycle = await getActiveCycle(stageId);
  if (!cycle) return c.json({ error: "no_active_cycle", message: "This circle hasn't started a savings cycle yet." }, 400);

  const existingLoan = await db.execute({
    sql: "SELECT 1 FROM stage_loans WHERE member_id = ? AND cycle_id = ? AND status IN ('pending', 'approved', 'disbursed')",
    args: [user.sub, cycle.id],
  });
  if (existingLoan.rows.length > 0) return c.json({ error: "existing_loan", message: "You already have a loan in progress this cycle." }, 400);

  const parsed = requestLoanSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "validation_error", details: parsed.error.flatten() }, 400);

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

  const potRes = await db.execute({ sql: "SELECT COALESCE(SUM(amount), 0) AS pot FROM stage_transactions WHERE cycle_id = ?", args: [cycle.id] });
  const pot = Number(potRes.rows[0]?.pot) || 0;
  if (parsed.data.amount > pot) return c.json({ error: "insufficient_funds", message: "The circle doesn't have enough saved right now." }, 400);

  const totalRepayment = Math.round(parsed.data.amount * (1 + cycle.interest_rate / 100));
  const due = new Date();
  due.setMonth(due.getMonth() + cycle.max_loan_duration_months);

  const id = newId("sloan");
  await db.execute({
    sql: `INSERT INTO stage_loans
            (id, stage_id, cycle_id, member_id, amount, interest_rate, number_of_installments, total_repayment, reason, due_date)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      id,
      stageId,
      cycle.id,
      user.sub,
      parsed.data.amount,
      cycle.interest_rate,
      parsed.data.numberOfInstallments,
      totalRepayment,
      parsed.data.reason ?? null,
      due.toISOString().slice(0, 10),
    ],
  });
  await postSystemMessage(stageId, user.sub, "loan_requested", `${user.name} requested a loan of UGX ${parsed.data.amount.toLocaleString("en-UG")}.`, id);

  const approverIds = await getEligibleApproverIds(stageId, cycle.id);
  for (const approverId of approverIds) {
    if (approverId === user.sub) continue;
    await notifyUser(approverId, {
      title: "Loan approval needed",
      body: `${user.name} requested UGX ${parsed.data.amount.toLocaleString("en-UG")} — your vote is needed.`,
      url: `/savings/${stageId}/loan`,
      tag: `stage-loan-vote-${id}`,
    }).catch(() => {});
  }
  for (const treasurerId of await getTreasurerIds(stageId)) {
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
  const loan = loanRes.rows[0] as unknown as { id: string; stage_id: string; status: string } | undefined;
  if (!loan) return c.json({ error: "not_found", message: "That couldn't be found." }, 404);
  if (loan.status !== "pending") return c.json({ error: "not_pending", message: "This has already been handled." }, 400);
  const membership = await getMembership(loan.stage_id, user.sub);
  // Whoever the group's workflow names as an approver may vote — not just
  // elected officers, since a cycle's workflow can also designate a pool of
  // rank-and-file members (role: "member") as approvers. A vote from
  // someone whose role isn't in the workflow simply won't count toward any
  // quorum in recomputeLoanStatus, so this only needs to gate membership.
  if (!membership) return c.json({ error: "not_a_member", message: "You're not a member of this stage circle." }, 403);

  const parsed = voteLoanSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "validation_error", details: parsed.error.flatten() }, 400);

  await db.execute({
    sql: `INSERT INTO stage_loan_votes (id, loan_id, member_id, status, comment) VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(loan_id, member_id) DO UPDATE SET status = excluded.status, comment = excluded.comment`,
    args: [newId("svote"), id, user.sub, parsed.data.status, parsed.data.comment ?? null],
  });
  await recomputeLoanStatus(id);
  return c.json({ ok: true });
});

stageRoutes.post("/stages/loans/:id/disbursement-confirm", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const loanRes = await db.execute({ sql: "SELECT * FROM stage_loans WHERE id = ?", args: [id] });
  const loan = loanRes.rows[0] as unknown as { id: string; stage_id: string; cycle_id: string; member_id: string; amount: number; status: string } | undefined;
  if (!loan) return c.json({ error: "not_found", message: "That couldn't be found." }, 404);
  if (loan.member_id !== user.sub) return c.json({ error: "forbidden", message: "You don't have permission to do that." }, 403);
  if (loan.status !== "approved") return c.json({ error: "not_approved", message: "This loan hasn't been approved yet." }, 400);

  await db.execute({
    sql: "UPDATE stage_loans SET status = 'disbursed', disbursement_confirmed_at = datetime('now') WHERE id = ?",
    args: [id],
  });
  await db.execute({
    sql: `INSERT INTO stage_transactions (id, stage_id, cycle_id, member_id, type, amount, narrative, related_id)
          VALUES (?, ?, ?, ?, 'loan_disbursement', ?, 'Loan disbursed', ?)`,
    args: [newId("stxn"), loan.stage_id, loan.cycle_id, loan.member_id, -loan.amount, id],
  });
  await postSystemMessage(loan.stage_id, user.sub, "loan_disbursed", "A loan payout was confirmed received.", id);
  return c.json({ ok: true });
});

stageRoutes.get("/stages/:id/loans", async (c) => {
  const stageId = c.req.param("id");
  const user = c.get("user");
  const membership = await getMembership(stageId, user.sub);
  if (!membership) return c.json({ error: "not_a_member", message: "You're not a member of this stage circle." }, 403);
  const res = await db.execute({
    sql: `SELECT l.*, u.name AS member_name FROM stage_loans l JOIN users u ON u.id = l.member_id
          WHERE l.stage_id = ? ORDER BY l.requested_at DESC LIMIT 200`,
    args: [stageId],
  });
  return c.json({ loans: res.rows });
});

// ---- Repayments (same intent -> confirm pattern) --------------------------

const repaymentSchema = z.object({ amount: z.number().int().positive(), method: z.enum(["cash", "momo"]) });

stageRoutes.post("/stages/loans/:id/repayments", async (c) => {
  const loanId = c.req.param("id");
  const user = c.get("user");
  const loanRes = await db.execute({ sql: "SELECT * FROM stage_loans WHERE id = ?", args: [loanId] });
  const loan = loanRes.rows[0] as unknown as { id: string; stage_id: string; member_id: string; status: string } | undefined;
  if (!loan) return c.json({ error: "not_found", message: "That couldn't be found." }, 404);
  if (loan.member_id !== user.sub) return c.json({ error: "forbidden", message: "You don't have permission to do that." }, 403);
  if (!["disbursed", "defaulted"].includes(loan.status)) return c.json({ error: "not_repayable", message: "This loan isn't in a repayable state." }, 400);

  const parsed = repaymentSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "validation_error", details: parsed.error.flatten() }, 400);

  let momoRecipient: string | null = null;
  if (parsed.data.method === "momo") {
    const treasurerRes = await db.execute({
      sql: `SELECT r.momo_msisdn FROM stage_members m JOIN riders r ON r.user_id = m.rider_id
            WHERE m.stage_id = ? AND m.role = 'treasurer' AND m.status = 'active' LIMIT 1`,
      args: [loan.stage_id],
    });
    momoRecipient = (treasurerRes.rows[0]?.momo_msisdn as string | null) ?? null;
  }

  const id = newId("srepay");
  await db.execute({
    sql: `INSERT INTO stage_repayments (id, loan_id, amount, method, momo_recipient_msisdn) VALUES (?, ?, ?, ?, ?)`,
    args: [id, loanId, parsed.data.amount, parsed.data.method, momoRecipient],
  });
  await postSystemMessage(loan.stage_id, user.sub, "repayment_intent", `${user.name} intends to repay UGX ${parsed.data.amount.toLocaleString("en-UG")}.`, id);
  return c.json({ repaymentId: id, momoRecipientMsisdn: momoRecipient });
});

stageRoutes.post("/stages/repayments/:id/proof", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const res = await db.execute({
    sql: `SELECT r.*, l.stage_id, l.member_id FROM stage_repayments r JOIN stage_loans l ON l.id = r.loan_id WHERE r.id = ?`,
    args: [id],
  });
  const repayment = res.rows[0] as unknown as { id: string; stage_id: string; member_id: string } | undefined;
  if (!repayment) return c.json({ error: "not_found", message: "That couldn't be found." }, 404);
  if (repayment.member_id !== user.sub) return c.json({ error: "forbidden", message: "You don't have permission to do that." }, 403);

  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return c.json({ error: "missing_file", message: "Choose a photo to upload." }, 400);
  if (!ALLOWED_PROOF_MIME.has(baseMimeType(file.type))) return c.json({ error: "unsupported_file_type", message: "Use a JPEG, PNG, or WEBP image." }, 400);
  if (file.size > MAX_PROOF_BYTES) return c.json({ error: "file_too_large", message: "That image is too large." }, 400);

  const ext = extensionForMime(file.type, "jpg");
  const key = `stages/${repayment.stage_id}/repayments/${id}.${ext}`;
  await getMediaStorage().put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type } });
  await db.execute({
    sql: "UPDATE stage_repayments SET proof_photo_key = ?, proof_reminder_dismissed = 1 WHERE id = ?",
    args: [key, id],
  });
  await db.execute({
    sql: `INSERT INTO stage_messages (id, stage_id, sender_id, type, media_key, system_event_type, related_id)
          VALUES (?, ?, ?, 'image', ?, 'repayment_proof', ?)`,
    args: [newId("smsg"), repayment.stage_id, user.sub, key, id],
  });
  return c.json({ ok: true });
});

stageRoutes.post("/stages/repayments/:id/confirm", async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const res = await db.execute({
    sql: `SELECT r.*, l.stage_id, l.cycle_id, l.total_repayment FROM stage_repayments r
          JOIN stage_loans l ON l.id = r.loan_id WHERE r.id = ?`,
    args: [id],
  });
  const repayment = res.rows[0] as unknown as
    | { id: string; loan_id: string; stage_id: string; cycle_id: string; amount: number; status: string; total_repayment: number }
    | undefined;
  if (!repayment) return c.json({ error: "not_found", message: "That couldn't be found." }, 404);
  if (repayment.status !== "pending") return c.json({ error: "not_pending", message: "This has already been handled." }, 400);
  if (!(await canRecordCash(repayment.stage_id, user.sub))) return c.json({ error: "forbidden", message: "You don't have permission to do that." }, 403);

  await db.execute({
    sql: "UPDATE stage_repayments SET status = 'confirmed', confirmed_by = ?, confirmed_at = datetime('now') WHERE id = ?",
    args: [user.sub, id],
  });
  await db.execute({
    sql: `INSERT INTO stage_transactions (id, stage_id, cycle_id, member_id, type, amount, narrative, related_id)
          VALUES (?, ?, ?, (SELECT member_id FROM stage_loans WHERE id = ?), 'repayment', ?, 'Loan repayment received', ?)`,
    args: [newId("stxn"), repayment.stage_id, repayment.cycle_id, repayment.loan_id, repayment.amount, id],
  });

  const totalRepaidRes = await db.execute({
    sql: "SELECT COALESCE(SUM(amount), 0) AS total FROM stage_repayments WHERE loan_id = ? AND status = 'confirmed'",
    args: [repayment.loan_id],
  });
  if ((Number(totalRepaidRes.rows[0]?.total) || 0) >= repayment.total_repayment) {
    await db.execute({ sql: "UPDATE stage_loans SET status = 'repaid' WHERE id = ?", args: [repayment.loan_id] });
  }
  await postSystemMessage(repayment.stage_id, user.sub, "repayment_confirmed", "A loan repayment was confirmed received.", id);
  return c.json({ ok: true });
});

// ---- Ledger --------------------------------------------------------------

stageRoutes.get("/stages/:id/ledger", async (c) => {
  const stageId = c.req.param("id");
  const user = c.get("user");
  const membership = await getMembership(stageId, user.sub);
  if (!membership) return c.json({ error: "not_a_member", message: "You're not a member of this stage circle." }, 403);
  const res = await db.execute({
    sql: `SELECT t.*, u.name AS member_name FROM stage_transactions t
          LEFT JOIN users u ON u.id = t.member_id
          WHERE t.stage_id = ? ORDER BY t.created_at DESC LIMIT 200`,
    args: [stageId],
  });
  return c.json({ transactions: res.rows });
});

const reconcileTransactionSchema = z.object({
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

  const parsed = reconcileTransactionSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "validation_error", details: parsed.error.flatten() }, 400);

  if (parsed.data.memberId) {
    const target = await getMembership(stageId, parsed.data.memberId);
    if (!target) return c.json({ error: "not_a_member", message: "That rider isn't an active member of this circle." }, 400);
  }

  const id = newId("stxn");
  await db.execute({
    sql: `INSERT INTO stage_transactions (id, stage_id, cycle_id, member_id, type, amount, narrative, related_id)
          VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`,
    args: [id, stageId, cycle.id, parsed.data.memberId ?? null, parsed.data.type, parsed.data.amount, `Reconciled by ${user.name}: ${parsed.data.narrative}`],
  });
  await postSystemMessage(stageId, user.sub, "transaction_reconciled", `A ${parsed.data.type.replace("_", " ")} was manually recorded by ${user.name}.`, id);
  return c.json({ transactionId: id });
});

// ---- Reports / analytics --------------------------------------------------

stageRoutes.get("/stages/:id/reports", async (c) => {
  const stageId = c.req.param("id");
  const user = c.get("user");
  const membership = await getMembership(stageId, user.sub);
  if (!membership) return c.json({ error: "not_a_member", message: "You're not a member of this stage circle." }, 403);

  const cycle = await getActiveCycle(stageId);

  const savedRes = await db.execute({
    sql: "SELECT COALESCE(SUM(amount), 0) AS total FROM stage_contributions WHERE stage_id = ? AND status = 'confirmed' AND (? IS NULL OR cycle_id = ?)",
    args: [stageId, cycle?.id ?? null, cycle?.id ?? null],
  });
  const totalSaved = Number(savedRes.rows[0]?.total) || 0;

  const disbursedRes = await db.execute({
    sql: "SELECT COALESCE(SUM(amount), 0) AS total FROM stage_loans WHERE stage_id = ? AND status IN ('disbursed', 'repaid', 'defaulted') AND (? IS NULL OR cycle_id = ?)",
    args: [stageId, cycle?.id ?? null, cycle?.id ?? null],
  });
  const totalDisbursed = Number(disbursedRes.rows[0]?.total) || 0;

  const repaidRes = await db.execute({
    sql: `SELECT COALESCE(SUM(r.amount), 0) AS total FROM stage_repayments r
          JOIN stage_loans l ON l.id = r.loan_id
          WHERE l.stage_id = ? AND r.status = 'confirmed' AND (? IS NULL OR l.cycle_id = ?)`,
    args: [stageId, cycle?.id ?? null, cycle?.id ?? null],
  });
  const totalRepaid = Number(repaidRes.rows[0]?.total) || 0;

  const loansCountRes = await db.execute({
    sql: "SELECT status, COUNT(*) AS n FROM stage_loans WHERE stage_id = ? GROUP BY status",
    args: [stageId],
  });
  const loansCount = { pending: 0, approved: 0, disbursed: 0, repaid: 0, rejected: 0, defaulted: 0 };
  for (const row of loansCountRes.rows as unknown as { status: keyof typeof loansCount; n: number }[]) {
    if (row.status in loansCount) loansCount[row.status] = Number(row.n) || 0;
  }

  const topSaversRes = await db.execute({
    sql: `SELECT sc.member_id AS rider_id, u.name, COALESCE(SUM(sc.amount), 0) AS saved, COALESCE(SUM(sc.shares), 0) AS shares
          FROM stage_contributions sc JOIN users u ON u.id = sc.member_id
          WHERE sc.stage_id = ? AND sc.status = 'confirmed' AND (? IS NULL OR sc.cycle_id = ?)
          GROUP BY sc.member_id ORDER BY saved DESC LIMIT 10`,
    args: [stageId, cycle?.id ?? null, cycle?.id ?? null],
  });

  const cycleHistoryRes = await db.execute({
    sql: `SELECT sc.id, sc.start_date, sc.end_date, sc.status, sc.share_price,
                 (SELECT COALESCE(SUM(amount), 0) FROM stage_contributions WHERE cycle_id = sc.id AND status = 'confirmed') AS total_saved
          FROM stage_cycles sc WHERE sc.stage_id = ? ORDER BY sc.created_at DESC LIMIT 20`,
    args: [stageId],
  });

  const outstandingRes = await db.execute({
    sql: `SELECT COALESCE(SUM(total_repayment), 0) AS total,
                 (SELECT COALESCE(SUM(r.amount), 0) FROM stage_repayments r
                  JOIN stage_loans l2 ON l2.id = r.loan_id WHERE l2.stage_id = ? AND r.status = 'confirmed') AS repaid
          FROM stage_loans WHERE stage_id = ? AND status = 'disbursed'`,
    args: [stageId, stageId],
  });
  const outstandingTotal = Number(outstandingRes.rows[0]?.total) || 0;
  const outstandingRepaid = Number(outstandingRes.rows[0]?.repaid) || 0;

  const memberCountRes = await db.execute({
    sql: "SELECT COUNT(*) AS n FROM stage_members WHERE stage_id = ? AND status = 'active'",
    args: [stageId],
  });
  const totalMembers = Number(memberCountRes.rows[0]?.n) || 0;

  // Interest is only "earned" once a loan is fully repaid — this counts
  // realized interest (repaid loans' total_repayment minus principal), not
  // interest still outstanding on active loans.
  const interestRes = await db.execute({
    sql: "SELECT COALESCE(SUM(total_repayment - amount), 0) AS total FROM stage_loans WHERE stage_id = ? AND status = 'repaid'",
    args: [stageId],
  });
  const totalInterestEarned = Number(interestRes.rows[0]?.total) || 0;

  const activeContributorsRes = await db.execute({
    sql: `SELECT strftime('%Y-%m', created_at) AS month, COUNT(DISTINCT member_id) AS n
          FROM stage_contributions WHERE stage_id = ? AND status = 'confirmed'
            AND created_at >= date('now', '-11 months', 'start of month')
          GROUP BY month`,
    args: [stageId],
  });
  const activeContributorsMap = new Map(
    (activeContributorsRes.rows as unknown as { month: string; n: number }[]).map((r) => [r.month, Number(r.n) || 0]),
  );

  const [contribByMonth, loansByMonth, repayByMonth] = await Promise.all([
    db.execute({
      sql: `SELECT strftime('%Y-%m', created_at) AS month, COALESCE(SUM(amount), 0) AS total
            FROM stage_contributions WHERE stage_id = ? AND status = 'confirmed'
              AND created_at >= date('now', '-11 months', 'start of month')
            GROUP BY month`,
      args: [stageId],
    }),
    db.execute({
      sql: `SELECT strftime('%Y-%m', requested_at) AS month, COALESCE(SUM(amount), 0) AS total
            FROM stage_loans WHERE stage_id = ? AND status IN ('disbursed', 'repaid', 'defaulted')
              AND requested_at >= date('now', '-11 months', 'start of month')
            GROUP BY month`,
      args: [stageId],
    }),
    db.execute({
      sql: `SELECT strftime('%Y-%m', r.created_at) AS month, COALESCE(SUM(r.amount), 0) AS total
            FROM stage_repayments r JOIN stage_loans l ON l.id = r.loan_id
            WHERE l.stage_id = ? AND r.status = 'confirmed'
              AND r.created_at >= date('now', '-11 months', 'start of month')
            GROUP BY month`,
      args: [stageId],
    }),
  ]);
  const byMonth = (rows: { month: string; total: number }[]) =>
    new Map(rows.map((r) => [r.month, Number(r.total) || 0]));
  const contribMap = byMonth(contribByMonth.rows as unknown as { month: string; total: number }[]);
  const loansMap = byMonth(loansByMonth.rows as unknown as { month: string; total: number }[]);
  const repayMap = byMonth(repayByMonth.rows as unknown as { month: string; total: number }[]);
  const monthlySeries: { month: string; contributions: number; loans: number; repayments: number; activeContributors: number }[] = [];
  const cursor = new Date();
  cursor.setDate(1);
  for (let i = 11; i >= 0; i--) {
    const d = new Date(cursor);
    d.setMonth(d.getMonth() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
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
    totalMembers,
    totalSaved,
    totalDisbursed,
    totalRepaid,
    totalInterestEarned,
    outstandingLoans: Math.max(0, outstandingTotal - outstandingRepaid),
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
  return c.json({ messages: res.rows });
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
 * place. This is the only way to create a stage while
 * vslaStageCreationMode is "admin_only" (the default), since the rider-
 * facing POST /stages is deliberately rider-role-only. */
stageAdminRoutes.post("/admin/stages", async (c) => {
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
  await db.execute({
    sql: `INSERT INTO stages (id, name, area, address, description, group_admin_id, approval_status) VALUES (?, ?, ?, ?, ?, ?, 'approved')`,
    args: [id, parsed.data.name, parsed.data.area ?? null, parsed.data.address ?? null, parsed.data.description ?? null, parsed.data.groupAdminRiderId ?? null],
  });
  if (parsed.data.chairmanRiderId) {
    await db.execute({
      sql: `INSERT INTO stage_members (id, stage_id, rider_id, role) VALUES (?, ?, ?, 'chairman')`,
      args: [newId("smem"), id, parsed.data.chairmanRiderId],
    });
    await linkRiderToStage(parsed.data.chairmanRiderId, id);
  }
  if (parsed.data.groupAdminRiderId && parsed.data.groupAdminRiderId !== parsed.data.chairmanRiderId) {
    await db.execute({
      sql: `INSERT INTO stage_members (id, stage_id, rider_id) VALUES (?, ?, ?)
            ON CONFLICT(stage_id, rider_id) DO NOTHING`,
      args: [newId("smem"), id, parsed.data.groupAdminRiderId],
    });
    await linkRiderToStage(parsed.data.groupAdminRiderId, id);
  }
  return c.json({ stageId: id });
});

/** Stages a rider has proposed, awaiting review. Not gated by
 * vslaAdminLedgerVisibility — approval is a distinct concern from ledger
 * visibility, and every admin with riders.view should be able to work this
 * queue regardless of that setting. */
stageAdminRoutes.get("/admin/stages/pending", async (c) => {
  const res = await db.execute({
    sql: `SELECT s.*, u.name AS proposer_name, u.phone AS proposer_phone
          FROM stages s LEFT JOIN users u ON u.id = s.created_by
          WHERE s.approval_status = 'pending' ORDER BY s.created_at ASC LIMIT 200`,
    args: [],
  });
  return c.json({ stages: res.rows });
});

stageAdminRoutes.post("/admin/stages/:id/approve", async (c) => {
  const stageId = c.req.param("id");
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

  await db.execute({
    sql: "UPDATE stages SET approval_status = 'approved', reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?",
    args: [admin.sub, stageId],
  });
  if (stage.created_by) {
    await linkRiderToStage(stage.created_by, stageId);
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

stageAdminRoutes.post("/admin/stages/:id/reject", async (c) => {
  const stageId = c.req.param("id");
  const stageRes = await db.execute({ sql: "SELECT id, name, created_by, approval_status FROM stages WHERE id = ?", args: [stageId] });
  const stage = stageRes.rows[0] as unknown as { id: string; name: string; created_by: string | null; approval_status: string } | undefined;
  if (!stage) return c.json({ error: "not_found", message: "That couldn't be found." }, 404);
  if (stage.approval_status !== "pending") return c.json({ error: "not_pending", message: "This has already been reviewed." }, 400);

  const parsed = rejectStageSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "validation_error", details: parsed.error.flatten() }, 400);
  const admin = c.get("user");

  await db.execute({
    sql: "UPDATE stages SET approval_status = 'rejected', rejection_reason = ?, reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?",
    args: [parsed.data.reason, admin.sub, stageId],
  });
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
