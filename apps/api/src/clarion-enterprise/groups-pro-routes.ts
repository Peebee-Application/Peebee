import { Hono } from "hono";
import { z } from "zod";
import { db, executeBatch } from "../db/client.js";
import { requireAuth } from "../auth/middleware.js";
import { hasTable } from "../lib/schema.js";
import { newId } from "../lib/ids.js";
import { getEnterpriseConfig } from "./config.js";

export const clarionGroupsProRoutes = new Hono();

type Row = Record<string, unknown>;
const rows = async (sql: string, args: unknown[] = []) =>
  (await db.execute({ sql, args: args as never[] })).rows as Row[];
const first = async (sql: string, args: unknown[] = []) => (await rows(sql, args))[0];

async function groupEnv(groupId: string): Promise<"live" | "sandbox"> {
  if (!(await hasTable("clarion_group_profiles"))) return "live";
  const r = await first("SELECT environment FROM clarion_group_profiles WHERE group_id = ?", [groupId]);
  return r?.environment === "sandbox" ? "sandbox" : "live";
}

async function activeMember(groupId: string, userId: string) {
  const m = await first(
    "SELECT role, status FROM clarion_group_members WHERE group_id = ? AND user_id = ? AND status = 'active'",
    [groupId, userId],
  );
  return m ? { role: String(m.role) } : null;
}

// Public-to-authenticated pricing & payment switch status (all payments default OFF)
clarionGroupsProRoutes.get("/clarion/groups-pro/pricing", requireAuth, async (c) => {
  const cfg = await getEnterpriseConfig();
  return c.json({
    schemaReady: cfg.groupsProSchemaReady,
    groupsProEnabled: cfg.groupsProEnabled,
    paymentsEnabled: cfg.groupsProPaymentsEnabled,
    monthlyFeeUgx: cfg.groupsProMonthlyFeeUgx,
    annualFeeUgx: cfg.groupsProAnnualFeeUgx,
    trialDays: cfg.groupsProTrialDays,
    groupOwnedCirclesEnabled: cfg.groupOwnedCirclesEnabled,
    tiers: [
      { id: "standard", label: "Groups", paid: false },
      {
        id: "pro",
        label: "Groups Pro",
        paid: cfg.groupsProPaymentsEnabled,
      },
    ],
  });
});

clarionGroupsProRoutes.get("/clarion/groups/:groupId/tier", requireAuth, async (c) => {
  const groupId = c.req.param("groupId")!;
  const userId = c.get("user").sub as string;
  const mem = await activeMember(groupId, userId);
  if (!mem) return c.json({ error: "forbidden", message: "Active group membership required." }, 403);

  const cfg = await getEnterpriseConfig();
  if (!cfg.groupsProSchemaReady) {
    return c.json({
      schemaReady: false,
      groupId,
      groupTier: "standard",
      billingStatus: "free",
      paymentsEnabled: cfg.groupsProPaymentsEnabled,
      ownedCircle: null,
    });
  }

  const tierRow = await first("SELECT * FROM clarion_group_tiers WHERE group_id = ?", [groupId]);
  const owned = await first(
    `SELECT oc.circle_id, oc.environment, oc.status, oc.created_at, c.name AS circle_name,
            EXISTS(SELECT 1 FROM clarion_group_pro_rule_acceptances a WHERE a.group_id = oc.group_id AND a.circle_id = oc.circle_id AND a.user_id = ?) AS accepted_rules
     FROM clarion_group_owned_circles oc
     JOIN clarion_circles c ON c.id = oc.circle_id
     WHERE oc.group_id = ?`,
    [userId, groupId],
  );

  return c.json({
    schemaReady: true,
    groupId,
    role: mem.role,
    groupTier: tierRow ? String(tierRow.group_tier) : "standard",
    billingStatus: tierRow ? String(tierRow.billing_status) : "free",
    billingCycle: tierRow?.billing_cycle ? String(tierRow.billing_cycle) : null,
    trialEndsAt: tierRow?.trial_ends_at ? String(tierRow.trial_ends_at) : null,
    paidThroughAt: tierRow?.paid_through_at ? String(tierRow.paid_through_at) : null,
    paymentsEnabled: cfg.groupsProPaymentsEnabled,
    monthlyFeeUgx: cfg.groupsProMonthlyFeeUgx,
    annualFeeUgx: cfg.groupsProAnnualFeeUgx,
    trialDays: cfg.groupsProTrialDays,
    ownedCircle: owned
      ? {
          circleId: String(owned.circle_id),
          circleName: String(owned.circle_name),
          environment: String(owned.environment),
          status: String(owned.status),
          acceptedRules: Number(owned.accepted_rules) === 1,
          createdAt: String(owned.created_at),
        }
      : null,
  });
});

clarionGroupsProRoutes.put("/clarion/groups/:groupId/tier", requireAuth, async (c) => {
  const groupId = c.req.param("groupId")!;
  const userId = c.get("user").sub as string;
  const mem = await activeMember(groupId, userId);
  if (!mem || mem.role !== "owner") {
    return c.json({ error: "forbidden", message: "Only the Group owner can change the Group type." }, 403);
  }
  const cfg = await getEnterpriseConfig();
  if (!cfg.groupsProSchemaReady) {
    return c.json({ error: "migration_pending", message: "Apply migration 0380 first." }, 503);
  }
  const parsed = z.object({
    groupTier: z.enum(["standard", "pro"]),
    billingCycle: z.enum(["monthly", "annual"]).optional(),
  }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_input", message: "Invalid group tier." }, 400);

  if (parsed.data.groupTier === "pro" && !cfg.groupsProEnabled) {
    return c.json({ error: "groups_pro_disabled", message: "Groups Pro is currently switched off in Admin." }, 503);
  }

  // Payments default OFF: when OFF, Groups Pro activates free without charging.
  let billingStatus: "free" | "trial" | "active" = "free";
  let trialEndsAt: string | null = null;
  if (parsed.data.groupTier === "pro" && cfg.groupsProPaymentsEnabled) {
    if (cfg.groupsProTrialDays > 0) {
      billingStatus = "trial";
      trialEndsAt = new Date(Date.now() + cfg.groupsProTrialDays * 86_400_000).toISOString();
    } else {
      return c.json({
        error: "payment_required",
        message: "Groups Pro payments are active. Complete Group checkout before upgrading.",
        monthlyFeeUgx: cfg.groupsProMonthlyFeeUgx,
        annualFeeUgx: cfg.groupsProAnnualFeeUgx,
      }, 402);
    }
  }

  await db.execute({
    sql: `INSERT INTO clarion_group_tiers(group_id, group_tier, billing_status, billing_cycle, trial_ends_at, updated_by, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
          ON CONFLICT(group_id) DO UPDATE SET
            group_tier = excluded.group_tier,
            billing_status = excluded.billing_status,
            billing_cycle = excluded.billing_cycle,
            trial_ends_at = excluded.trial_ends_at,
            updated_by = excluded.updated_by,
            updated_at = datetime('now')`,
    args: [groupId, parsed.data.groupTier, billingStatus, parsed.data.billingCycle ?? null, trialEndsAt, userId],
  });

  return c.json({
    ok: true,
    groupId,
    groupTier: parsed.data.groupTier,
    billingStatus,
    trialEndsAt,
    paymentsEnabled: cfg.groupsProPaymentsEnabled,
  });
});

// Start a Group-Owned Circle right inside an Approval/Private Group (no second invite list!)
clarionGroupsProRoutes.post("/clarion/groups/:groupId/owned-circle", requireAuth, async (c) => {
  const groupId = c.req.param("groupId")!;
  const userId = c.get("user").sub as string;
  const mem = await activeMember(groupId, userId);
  if (!mem || mem.role !== "owner") {
    return c.json({ error: "forbidden", message: "Only the Group owner can start a Group Circle." }, 403);
  }
  const cfg = await getEnterpriseConfig();
  if (!cfg.groupsProSchemaReady) {
    return c.json({ error: "migration_pending", message: "Apply migration 0380 first." }, 503);
  }
  if (!cfg.groupOwnedCirclesEnabled) {
    return c.json({ error: "feature_disabled", message: "Group-owned Circles are disabled in Admin." }, 503);
  }

  const group = await first("SELECT id, name, admission, status FROM clarion_groups WHERE id = ?", [groupId]);
  if (!group || group.status !== "active") {
    return c.json({ error: "not_found", message: "Active Group not found." }, 404);
  }
  if (group.admission === "open") {
    return c.json({
      error: "admission_not_eligible",
      message: "Switch this Group to Approval or Private membership before starting a built-in Savings Circle.",
    }, 409);
  }

  const existing = await first("SELECT circle_id FROM clarion_group_owned_circles WHERE group_id = ?", [groupId]);
  if (existing) {
    return c.json({ error: "circle_exists", message: "This Group already has a Savings Circle.", circleId: String(existing.circle_id) }, 409);
  }

  const parsed = z.object({
    name: z.string().trim().min(2).max(80).optional(),
    description: z.string().trim().max(400).default(""),
    meetingCadence: z.string().trim().max(60).default("Weekly"),
  }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_input", message: "Invalid Circle details." }, 400);

  const env = await groupEnv(groupId);
  const circleId = newId("circ");
  const circleName = parsed.data.name ?? `${String(group.name)} Savings Circle`;
  const hasCircleProfiles = await hasTable("clarion_circle_profiles");

  await executeBatch([
    {
      sql: "INSERT INTO clarion_circles(id, name, description, meeting_cadence, created_by, status) VALUES(?, ?, ?, ?, ?, 'active')",
      args: [circleId, circleName, parsed.data.description, parsed.data.meetingCadence, userId],
    },
    ...(hasCircleProfiles
      ? [{ sql: "INSERT INTO clarion_circle_profiles(circle_id, environment) VALUES(?, ?)", args: [circleId, env] }]
      : []),
    {
      sql: "INSERT INTO clarion_circle_members(id, circle_id, user_id, role, status) VALUES(?, ?, ?, 'admin', 'active')",
      args: [newId("cmem"), circleId, userId],
    },
    {
      sql: "INSERT INTO clarion_group_owned_circles(group_id, circle_id, environment, created_by, status) VALUES(?, ?, ?, ?, 'active')",
      args: [groupId, circleId, env, userId],
    },
    {
      sql: "INSERT OR IGNORE INTO clarion_group_pro_rule_acceptances(group_id, circle_id, user_id) VALUES(?, ?, ?)",
      args: [groupId, circleId, userId],
    },
  ]);

  return c.json({ ok: true, groupId, circleId, circleName, environment: env }, 201);
});

// One-tap rule acceptance for active Group members (no second invitation required!)
clarionGroupsProRoutes.post("/clarion/groups/:groupId/owned-circle/accept-rules", requireAuth, async (c) => {
  const groupId = c.req.param("groupId")!;
  const userId = c.get("user").sub as string;
  const mem = await activeMember(groupId, userId);
  if (!mem) return c.json({ error: "forbidden", message: "Active Group membership required." }, 403);

  const cfg = await getEnterpriseConfig();
  if (!cfg.groupsProSchemaReady) {
    return c.json({ error: "migration_pending", message: "Apply migration 0380 first." }, 503);
  }
  const owned = await first("SELECT circle_id, status FROM clarion_group_owned_circles WHERE group_id = ?", [groupId]);
  if (!owned || owned.status !== "active") {
    return c.json({ error: "not_found", message: "This Group does not have an active Savings Circle." }, 404);
  }
  const circleId = String(owned.circle_id);

  await executeBatch([
    {
      sql: "INSERT OR IGNORE INTO clarion_group_pro_rule_acceptances(group_id, circle_id, user_id) VALUES(?, ?, ?)",
      args: [groupId, circleId, userId],
    },
    {
      sql: `INSERT INTO clarion_circle_members(id, circle_id, user_id, role, status)
            VALUES(?, ?, ?, 'member', 'active')
            ON CONFLICT(circle_id, user_id) DO UPDATE SET status = 'active'`,
      args: [newId("cmem"), circleId, userId],
    },
  ]);

  return c.json({ ok: true, groupId, circleId, acceptedRules: true });
});
