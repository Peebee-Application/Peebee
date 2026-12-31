import { Hono } from "hono";
import { z } from "zod";
import { createHash } from "node:crypto";
import { db } from "../db/client.js";
import { inPractice } from "../db/practice-context.js";
import { requireAuth } from "../auth/middleware.js";
import { hasTable } from "../lib/schema.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { consume, tooManyRequests } from "../lib/ratelimit.js";
import { newId } from "../lib/ids.js";
import { getEnterpriseConfig, isEnterpriseGroupsEnabled } from "./config.js";

export const clarionEnterpriseGroupRoutes = new Hono();

type Row = Record<string, unknown>;
const rows = async (sql: string, args: unknown[] = []) =>
  (await db.execute({ sql, args: args as never[] })).rows as Row[];
const first = async (sql: string, args: unknown[] = []) => (await rows(sql, args))[0];

clarionEnterpriseGroupRoutes.use("/clarion/groups/:groupId/enterprise*", async (c, next) => {
  await next();
  c.header("Cache-Control", "private, no-store");
});

function hashHousehold(groupId: string, rawLabel: string): string {
  return createHash("sha256")
    .update(`${groupId}:${rawLabel.trim().toLowerCase()}`)
    .digest("hex")
    .slice(0, 32);
}

async function requireActiveGroupMember(groupId: string, userId: string): Promise<{ role: string; environment: "live" | "sandbox" } | null> {
  if (inPractice()) return null;
  const env = await getPlatformEnvironment();
  const hasProfiles = await hasTable("clarion_group_profiles");
  if (env === "sandbox" && !hasProfiles) return null;

  const m = await first(
    hasProfiles
      ? `SELECT m.role, COALESCE(p.environment, 'live') AS env
         FROM clarion_groups g
         JOIN clarion_group_members m ON m.group_id = g.id AND m.user_id = ?
         LEFT JOIN clarion_group_profiles p ON p.group_id = g.id
         WHERE g.id = ? AND g.status = 'active' AND m.status = 'active' AND COALESCE(p.environment, 'live') = ?`
      : `SELECT m.role, 'live' AS env
         FROM clarion_groups g
         JOIN clarion_group_members m ON m.group_id = g.id AND m.user_id = ?
         WHERE g.id = ? AND g.status = 'active' AND m.status = 'active'`,
    hasProfiles ? [userId, groupId, env] : [userId, groupId],
  );
  return m ? { role: String(m.role), environment: m.env === "sandbox" ? "sandbox" : "live" } : null;
}

clarionEnterpriseGroupRoutes.get("/clarion/groups/:groupId/enterprise", requireAuth, async (c) => {
  const groupId = c.req.param("groupId")!;
  const userId = c.get("user").sub as string;
  const member = await requireActiveGroupMember(groupId, userId);
  if (!member) return c.json({ error: "forbidden", message: "Active group membership required." }, 403);

  const env = member.environment;
  const cfg = await getEnterpriseConfig();
  if (!isEnterpriseGroupsEnabled(cfg, env)) {
    return c.json({ enabled: false, environment: env, schemaReady: cfg.schema.enterpriseGroups });
  }

  const profile = await first(
    `SELECT group_id, environment, preset_enabled, district_code, subcounty_label, parish_ward_label,
            sector_category, registration_status, registration_reference, checklist_json, updated_at
     FROM clarion_group_enterprise_profiles WHERE group_id = ? AND environment = ?`,
    [groupId, env],
  );

  const memberCountRow = await first(
    "SELECT COUNT(*) AS n FROM clarion_group_members WHERE group_id = ? AND status = 'active'",
    [groupId],
  );
  const activeMembers = Number(memberCountRow?.n ?? 0);

  const tagRows = await rows(
    `SELECT t.user_id, t.cohort_tags_json, t.household_code_hash, t.local_id_attested
     FROM clarion_group_member_inclusion_tags t
     JOIN clarion_group_members m ON m.group_id = t.group_id AND m.user_id = t.user_id AND m.status = 'active'
     WHERE t.group_id = ?`,
    [groupId],
  );

  const counts = { women: 0, youth: 0, general: 0, pwd: 0, older_person: 0 };
  const householdMap = new Map<string, number>();
  let localIdAttestedCount = 0;

  for (const r of tagRows) {
    if (Number(r.local_id_attested) === 1) localIdAttestedCount += 1;
    if (r.household_code_hash) {
      const h = String(r.household_code_hash);
      householdMap.set(h, (householdMap.get(h) ?? 0) + 1);
    }
    try {
      const tags = JSON.parse(String(r.cohort_tags_json ?? "[]")) as string[];
      for (const t of tags) {
        if (t in counts) counts[t as keyof typeof counts] += 1;
      }
    } catch {
      // ignore malformed tag arrays
    }
  }

  const denom = Math.max(1, activeMembers);
  const inclusionShares = {
    women: Math.round((counts.women / denom) * 100),
    youth: Math.round((counts.youth / denom) * 100),
    general: Math.round((counts.general / denom) * 100),
    pwd: Math.round((counts.pwd / denom) * 100),
    older_person: Math.round((counts.older_person / denom) * 100),
  };

  let householdsOverCap = 0;
  for (const c of householdMap.values()) {
    if (c > cfg.maxPerHousehold) householdsOverCap += 1;
  }

  const myTagRow = tagRows.find((r) => String(r.user_id) === userId);
  let myCohortTags: string[] = [];
  if (myTagRow) {
    try {
      myCohortTags = JSON.parse(String(myTagRow.cohort_tags_json ?? "[]")) as string[];
    } catch {
      myCohortTags = [];
    }
  }

  const links = await rows(
    `SELECT l.id, l.circle_id, l.status, l.created_at, l.confirmed_at, c.name AS circle_name,
            EXISTS(SELECT 1 FROM clarion_circle_members cm WHERE cm.circle_id = l.circle_id AND cm.user_id = ? AND cm.status = 'active') AS is_circle_member
     FROM clarion_group_circle_links l
     JOIN clarion_circles c ON c.id = l.circle_id
     WHERE l.group_id = ? AND l.environment = ? AND l.status IN ('pending','active')
     ORDER BY l.created_at DESC`,
    [userId, groupId, env],
  );

  // Only reveal linked circle metadata to members of that circle or group owners/moderators
  const isOfficer = member.role === "owner" || member.role === "moderator";
  const visibleLinks = links
    .filter((l) => isOfficer || Number(l.is_circle_member) === 1)
    .map((l) => ({
      id: String(l.id),
      circleId: String(l.circle_id),
      circleName: String(l.circle_name),
      status: String(l.status),
      isCircleMember: Number(l.is_circle_member) === 1,
      createdAt: String(l.created_at),
      confirmedAt: l.confirmed_at ? String(l.confirmed_at) : null,
    }));

  let checklist: Record<string, boolean> = {};
  if (profile?.checklist_json) {
    try {
      checklist = JSON.parse(String(profile.checklist_json)) as Record<string, boolean>;
    } catch {
      checklist = {};
    }
  }

  return c.json({
    enabled: true,
    environment: env,
    role: member.role,
    profile: profile
      ? {
          groupId: String(profile.group_id),
          districtCode: profile.district_code ? String(profile.district_code) : null,
          subcountyLabel: profile.subcounty_label ? String(profile.subcounty_label) : null,
          parishWardLabel: profile.parish_ward_label ? String(profile.parish_ward_label) : null,
          sectorCategory: String(profile.sector_category),
          registrationStatus: String(profile.registration_status),
          registrationReference: profile.registration_reference ? String(profile.registration_reference) : null,
          checklist,
          updatedAt: String(profile.updated_at),
        }
      : null,
    readiness: {
      activeMembers,
      groupSizeMin: cfg.groupSizeMin,
      groupSizeMax: cfg.groupSizeMax,
      sizeWithinRange: activeMembers >= cfg.groupSizeMin && activeMembers <= cfg.groupSizeMax,
      taggedMembersCount: tagRows.length,
      localIdAttestedCount,
      householdsOverCap,
      maxPerHousehold: cfg.maxPerHousehold,
      quotaTargets: cfg.quotaTargets,
      inclusionShares,
      sectors: cfg.sectors,
    },
    myInclusion: {
      cohortTags: myCohortTags,
      localIdAttested: Number(myTagRow?.local_id_attested ?? 0) === 1,
    },
    circleLinks: visibleLinks,
  });
});

const profileSchema = z.object({
  districtCode: z.string().trim().min(2).max(40).optional().nullable(),
  subcountyLabel: z.string().trim().min(2).max(80).optional().nullable(),
  parishWardLabel: z.string().trim().min(2).max(80).optional().nullable(),
  sectorCategory: z.string().trim().min(2).max(40),
  registrationStatus: z.enum(["forming", "submitted", "registered"]).default("forming"),
  registrationReference: z.string().trim().max(80).optional().nullable(),
  checklist: z.record(z.string(), z.boolean()).default({}),
}).strict();

clarionEnterpriseGroupRoutes.put("/clarion/groups/:groupId/enterprise/profile", requireAuth, async (c) => {
  const groupId = c.req.param("groupId")!;
  const userId = c.get("user").sub as string;
  const member = await requireActiveGroupMember(groupId, userId);
  if (!member || (member.role !== "owner" && member.role !== "moderator")) {
    return c.json({ error: "forbidden", message: "Group owner or moderator role required." }, 403);
  }
  const env = member.environment;
  const cfg = await getEnterpriseConfig();
  if (!isEnterpriseGroupsEnabled(cfg, env)) {
    return c.json({ error: "feature_disabled", message: "Enterprise Group workspace is disabled." }, 503);
  }
  const parsed = profileSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_input", message: parsed.error.issues[0]?.message ?? "Invalid profile." }, 400);
  if (!cfg.sectors.includes(parsed.data.sectorCategory)) {
    return c.json({ error: "invalid_sector", message: "Sector must be from the Admin-configured sector list." }, 400);
  }

  const d = parsed.data;
  await db.execute({
    sql: `INSERT INTO clarion_group_enterprise_profiles(
            group_id, environment, preset_enabled, district_code, subcounty_label, parish_ward_label,
            sector_category, registration_status, registration_reference, checklist_json, updated_by, updated_at
          ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
          ON CONFLICT(group_id) DO UPDATE SET
            district_code = excluded.district_code,
            subcounty_label = excluded.subcounty_label,
            parish_ward_label = excluded.parish_ward_label,
            sector_category = excluded.sector_category,
            registration_status = excluded.registration_status,
            registration_reference = excluded.registration_reference,
            checklist_json = excluded.checklist_json,
            updated_by = excluded.updated_by,
            updated_at = datetime('now')`,
    args: [
      groupId,
      env,
      d.districtCode ?? null,
      d.subcountyLabel ?? null,
      d.parishWardLabel ?? null,
      d.sectorCategory,
      d.registrationStatus,
      d.registrationReference ?? null,
      JSON.stringify(d.checklist),
      userId,
    ],
  });

  return c.json({ ok: true, groupId, environment: env });
});

const inclusionSchema = z.object({
  cohortTags: z.array(z.enum(["women", "youth", "general", "pwd", "older_person"])).max(5),
  householdLabel: z.string().trim().min(1).max(60).optional().nullable(),
}).strict();

clarionEnterpriseGroupRoutes.put("/clarion/groups/:groupId/enterprise/my-inclusion", requireAuth, async (c) => {
  const groupId = c.req.param("groupId")!;
  const userId = c.get("user").sub as string;
  const member = await requireActiveGroupMember(groupId, userId);
  if (!member) return c.json({ error: "forbidden", message: "Active group membership required." }, 403);
  const env = member.environment;
  const cfg = await getEnterpriseConfig();
  if (!isEnterpriseGroupsEnabled(cfg, env)) {
    return c.json({ error: "feature_disabled", message: "Enterprise Group workspace is disabled." }, 503);
  }
  const parsed = inclusionSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_input", message: "Invalid inclusion tags." }, 400);

  const uniqueTags = [...new Set(parsed.data.cohortTags)];
  const hhProvided = parsed.data.householdLabel !== undefined;
  const hhHash = parsed.data.householdLabel ? hashHousehold(groupId, parsed.data.householdLabel) : null;

  await db.execute({
    sql: hhProvided
      ? `INSERT INTO clarion_group_member_inclusion_tags(group_id, user_id, cohort_tags_json, household_code_hash, consented_at, updated_at)
         VALUES (?, ?, ?, ?, datetime('now'), datetime('now'))
         ON CONFLICT(group_id, user_id) DO UPDATE SET
           cohort_tags_json = excluded.cohort_tags_json,
           household_code_hash = excluded.household_code_hash,
           updated_at = datetime('now')`
      : `INSERT INTO clarion_group_member_inclusion_tags(group_id, user_id, cohort_tags_json, household_code_hash, consented_at, updated_at)
         VALUES (?, ?, ?, NULL, datetime('now'), datetime('now'))
         ON CONFLICT(group_id, user_id) DO UPDATE SET
           cohort_tags_json = excluded.cohort_tags_json,
           updated_at = datetime('now')`,
    args: hhProvided ? [groupId, userId, JSON.stringify(uniqueTags), hhHash] : [groupId, userId, JSON.stringify(uniqueTags)],
  });

  return c.json({ ok: true, cohortTags: uniqueTags });
});

clarionEnterpriseGroupRoutes.post("/clarion/groups/:groupId/enterprise/members/:targetUserId/attest-local-id", requireAuth, async (c) => {
  const groupId = c.req.param("groupId")!;
  const targetUserId = c.req.param("targetUserId")!;
  const actorId = c.get("user").sub as string;
  const member = await requireActiveGroupMember(groupId, actorId);
  if (!member || (member.role !== "owner" && member.role !== "moderator")) {
    return c.json({ error: "forbidden", message: "Group owner or moderator role required." }, 403);
  }
  if (targetUserId === actorId) {
    return c.json({ error: "self_attestation_blocked", message: "Another group officer must record local verification." }, 409);
  }
  const env = member.environment;
  const cfg = await getEnterpriseConfig();
  if (!isEnterpriseGroupsEnabled(cfg, env)) {
    return c.json({ error: "feature_disabled", message: "Enterprise Group workspace is disabled." }, 503);
  }
  const targetMember = await requireActiveGroupMember(groupId, targetUserId);
  if (!targetMember) return c.json({ error: "not_found", message: "Target member not found." }, 404);

  const parsed = z.object({ attested: z.boolean() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_input", message: "Boolean attested field required." }, 400);

  await db.execute({
    sql: `INSERT INTO clarion_group_member_inclusion_tags(group_id, user_id, local_id_attested, attested_by, attested_at, updated_at)
          VALUES (?, ?, ?, ?, datetime('now'), datetime('now'))
          ON CONFLICT(group_id, user_id) DO UPDATE SET
            local_id_attested = excluded.local_id_attested,
            attested_by = excluded.attested_by,
            attested_at = datetime('now'),
            updated_at = datetime('now')`,
    args: [groupId, targetUserId, parsed.data.attested ? 1 : 0, actorId],
  });

  return c.json({ ok: true, targetUserId, attested: parsed.data.attested });
});

// Dual-handshake Group <-> Circle link enforcing matching environment isolation
clarionEnterpriseGroupRoutes.post("/clarion/groups/:groupId/enterprise/circle-links", requireAuth, async (c) => {
  const groupId = c.req.param("groupId")!;
  const userId = c.get("user").sub as string;
  const member = await requireActiveGroupMember(groupId, userId);
  if (!member || member.role !== "owner") {
    return c.json({ error: "forbidden", message: "Only the Group owner can propose a Circle link." }, 403);
  }
  const env = member.environment;
  const cfg = await getEnterpriseConfig();
  if (!isEnterpriseGroupsEnabled(cfg, env)) {
    return c.json({ error: "feature_disabled", message: "Enterprise Group workspace is disabled." }, 503);
  }
  const limit = await consume(`clarion-circle-link:${userId}`, 10, 3600);
  if (!limit.allowed) return tooManyRequests(c, limit, "Too many Circle link requests. Try again shortly.");
  const parsed = z.object({ circleId: z.string().min(1) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_input", message: "circleId required." }, 400);

  const circle = await first(
    "SELECT status FROM clarion_circles WHERE id = ?",
    [parsed.data.circleId],
  );
  if (!circle || circle.status !== "active") {
    return c.json({ error: "not_found", message: "Active Circle not found." }, 404);
  }

  const circleProfile = await first(
    "SELECT environment FROM clarion_circle_profiles WHERE circle_id = ?",
    [parsed.data.circleId],
  );
  if (!circleProfile || circleProfile.environment !== env) {
    return c.json({
      error: "environment_mismatch",
      message: "Circle must be explicitly assigned to the same environment (live/sandbox) before linking.",
    }, 409);
  }

  const existing = await first(
    "SELECT id, status FROM clarion_group_circle_links WHERE group_id = ? AND circle_id = ? AND status IN ('pending','active')",
    [groupId, parsed.data.circleId],
  );
  if (existing) {
    return c.json({ error: "link_exists", message: "A link to this Circle already exists.", id: String(existing.id), status: String(existing.status) }, 409);
  }

  const id = newId("gcl");
  await db.execute({
    sql: `INSERT INTO clarion_group_circle_links(id, group_id, circle_id, environment, linked_by_group_owner, status)
          VALUES (?, ?, ?, ?, ?, 'pending')`,
    args: [id, groupId, parsed.data.circleId, env, userId],
  });

  return c.json({ id, groupId, circleId: parsed.data.circleId, environment: env, status: "pending" }, 201);
});

clarionEnterpriseGroupRoutes.post("/clarion/groups/:groupId/enterprise/circle-links/:linkId/confirm", requireAuth, async (c) => {
  const groupId = c.req.param("groupId")!;
  const linkId = c.req.param("linkId")!;
  const userId = c.get("user").sub as string;
  if (inPractice()) return c.json({ error: "unavailable", message: "Unavailable in practice mode." }, 404);
  const env = await getPlatformEnvironment();
  const link = await first(
    `SELECT l.id, l.circle_id, l.environment, l.status
     FROM clarion_group_circle_links l
     JOIN clarion_groups g ON g.id = l.group_id
     JOIN clarion_circles c ON c.id = l.circle_id
     WHERE l.id = ? AND l.group_id = ? AND l.environment = ? AND g.status = 'active' AND c.status = 'active'`,
    [linkId, groupId, env],
  );
  if (!link) return c.json({ error: "not_found", message: "Link proposal not found." }, 404);
  if (link.status !== "pending") return c.json({ error: "invalid_state", message: "Link is not pending." }, 409);

  const isCircleAdmin = await first(
    "SELECT 1 FROM clarion_circle_members WHERE circle_id = ? AND user_id = ? AND role = 'admin' AND status = 'active'",
    [String(link.circle_id), userId],
  );
  if (!isCircleAdmin) {
    return c.json({ error: "forbidden", message: "Active Circle admin must confirm this link." }, 403);
  }

  await db.execute({
    sql: `UPDATE clarion_group_circle_links
          SET status = 'active', confirmed_by_circle_admin = ?, confirmed_at = datetime('now')
          WHERE id = ? AND status = 'pending'`,
    args: [userId, linkId],
  });

  return c.json({ id: linkId, status: "active" });
});
