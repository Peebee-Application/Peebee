import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { createClient, type InArgs } from "@libsql/client/node";
import { Hono } from "hono";
import { signToken } from "../auth/jwt.js";
import { setD1Binding, type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";
import { invalidateSettingsCache, setPlatformEnvironment, setSetting } from "../lib/settings.js";
import { saveChannelsConfig } from "../channels/settings.js";
import { clarionGroupsRoutes } from "../clarion-groups/routes.js";
import { clarionGroupsProRoutes, hasActiveProTier } from "./groups-pro-routes.js";
import { clarionEnterpriseGroupRoutes } from "./group-routes.js";
import { clarionEnterpriseAdminRoutes } from "./admin-routes.js";

test("Groups Pro & Enterprise audit regressions: trial lock, Circle re-entry, env isolation, duplicates, inclusion, admin guard", async () => {
  process.env.JWT_SECRET = "synthetic-groups-pro-audit-secret";
  const client = createClient({ url: "file::memory:" });
  const folder = new URL("../db/migrations/", import.meta.url);
  for (const file of readdirSync(folder).filter(f => f.endsWith(".sql")).sort()) {
    for (const sql of splitSqlStatements(readFileSync(new URL(file, folder), "utf8"))) {
      await client.execute(sql);
    }
  }
  setD1Binding({
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          return {
            sql,
            args,
            async all() {
              const r = await client.execute({ sql, args: args as InArgs });
              return { results: r.rows, success: true, meta: { changes: r.rowsAffected, last_row_id: 0 } };
            },
          };
        },
      };
    },
    async batch(statements: { sql: string; args: InArgs }[]) {
      const rows = await client.batch(statements, "write");
      return rows.map(r => ({ results: r.rows, success: true, meta: { changes: r.rowsAffected, last_row_id: 0 } }));
    },
  } as unknown as D1Database);
  resetSchemaCache();
  invalidateSettingsCache();

  await client.execute(`
    INSERT INTO users(id,phone,name,password_hash,role,admin_role) VALUES
      ('owner','+256700010001','Owner','h','customer',NULL),
      ('member','+256700010002','Member','h','customer',NULL),
      ('stranger','+256700010003','Stranger','h','customer',NULL),
      ('admin','+256700010099','Admin','h','admin','super_admin')
  `);
  const tokens: Record<string, string> = {};
  for (const u of ["owner", "member", "stranger"]) tokens[u] = await signToken({ sub: u, role: "customer" });
  tokens.admin = await signToken({ sub: "admin", role: "admin" });

  const app = new Hono()
    .route("/v1", clarionGroupsRoutes)
    .route("/v1", clarionGroupsProRoutes)
    .route("/v1", clarionEnterpriseGroupRoutes)
    .route("/v1", clarionEnterpriseAdminRoutes);

  const call = (path: string, method = "GET", user?: string, body?: unknown) =>
    app.request("/v1" + path, {
      method,
      headers: { ...(user ? { Authorization: `Bearer ${tokens[user]}` } : {}), "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  await setPlatformEnvironment("live");
  await saveChannelsConfig({
    groups: {
      enabled: true,
      allowedAdmissions: ["open", "approval", "private"],
      allowedPublishRoles: ["owner", "moderator", "publisher", "member"],
      allowComments: true,
    },
  });
  await setSetting("clarion_groups_pro_enabled", "1");
  await setSetting("clarion_groups_pro_payments_enabled", "1");
  await setSetting("clarion_groups_pro_trial_days", "30");
  await setSetting("clarion_group_owned_circles_enabled", "1");
  await setSetting("clarion_enterprise_groups_live_enabled", "1");
  await setSetting("clarion_enterprise_groups_sandbox_enabled", "1");

  const gRes = await call("/clarion/groups", "POST", "owner", { name: "Pro Audit Group", admission: "approval" });
  assert.equal(gRes.status, 201);
  const { id: groupId } = (await gRes.json()) as { id: string };

  // F-01: Trial granted once; repeat call preserves trial window; expired trial returns 402; active paid status preserved
  const t1 = await call(`/clarion/groups/${groupId}/tier`, "PUT", "owner", { groupTier: "pro", billingCycle: "monthly" });
  assert.equal(t1.status, 200);
  const t1Data = (await t1.json()) as { billingStatus: string; trialEndsAt: string };
  assert.equal(t1Data.billingStatus, "trial");
  assert.equal(await hasActiveProTier(groupId), true);

  const t1Repeat = await call(`/clarion/groups/${groupId}/tier`, "PUT", "owner", { groupTier: "pro", billingCycle: "monthly" });
  assert.equal(t1Repeat.status, 200);
  assert.equal(((await t1Repeat.json()) as { trialEndsAt: string }).trialEndsAt, t1Data.trialEndsAt);

  // Backdate trial so it expired -> cannot reset trial
  await client.execute({ sql: "UPDATE clarion_group_tiers SET trial_ends_at = datetime('now', '-2 days') WHERE group_id = ?", args: [groupId] });
  assert.equal(await hasActiveProTier(groupId), false);
  const tExpired = await call(`/clarion/groups/${groupId}/tier`, "PUT", "owner", { groupTier: "pro", billingCycle: "monthly" });
  assert.equal(tExpired.status, 402);
  assert.equal(((await tExpired.json()) as { error: string }).error, "trial_expired");

  // Active paid status must not be overwritten by repeat PUT /tier
  const futurePaid = new Date(Date.now() + 20 * 86_400_000).toISOString();
  await client.execute({ sql: "UPDATE clarion_group_tiers SET billing_status='active', paid_through_at=? WHERE group_id=?", args: [futurePaid, groupId] });
  const tPaid = await call(`/clarion/groups/${groupId}/tier`, "PUT", "owner", { groupTier: "pro", billingCycle: "annual" });
  assert.equal(tPaid.status, 200);
  assert.equal(((await tPaid.json()) as { billingStatus: string }).billingStatus, "active");
  assert.equal(await hasActiveProTier(groupId), true);

  // F-02: Owned circle creation, removed-member cannot self-reinstate, cannot switch group to open while circle active
  const ocRes = await call(`/clarion/groups/${groupId}/owned-circle`, "POST", "owner", {});
  assert.equal(ocRes.status, 201);
  const { circleId } = (await ocRes.json()) as { circleId: string };

  const switchOpenBlocked = await call(`/clarion/groups/${groupId}/settings`, "POST", "owner", { name: "Pro Audit Group", description: "", admission: "open" });
  assert.equal(switchOpenBlocked.status, 409);

  await call(`/clarion/groups/${groupId}/join`, "POST", "member");
  await call(`/clarion/groups/${groupId}/members/member`, "POST", "owner", { action: "approve" });
  const acc1 = await call(`/clarion/groups/${groupId}/owned-circle/accept-rules`, "POST", "member");
  assert.equal(acc1.status, 200);

  await client.execute({ sql: "UPDATE clarion_circle_members SET status='removed', removed_at=datetime('now'), removed_by='owner' WHERE circle_id=? AND user_id='member'", args: [circleId] });
  const accRemoved = await call(`/clarion/groups/${groupId}/owned-circle/accept-rules`, "POST", "member");
  assert.equal(accRemoved.status, 403);
  assert.equal(((await accRemoved.json()) as { error: string }).error, "circle_member_removed");

  // F-05: Environment isolation & Cache-Control header
  const liveTierRes = await call(`/clarion/groups/${groupId}/tier`, "GET", "owner");
  assert.equal(liveTierRes.status, 200);
  assert.equal(liveTierRes.headers.get("Cache-Control"), "private, no-store");

  await setPlatformEnvironment("sandbox");
  assert.equal((await call(`/clarion/groups/${groupId}/tier`, "GET", "owner")).status, 403);
  assert.equal((await call(`/clarion/groups/${groupId}/enterprise`, "GET", "owner")).status, 403);
  await setPlatformEnvironment("live");

  // F-12: Duplicate circle link returns 409 (not 500) and archived circle link returns 404
  const link1 = await call(`/clarion/groups/${groupId}/enterprise/circle-links`, "POST", "owner", { circleId });
  assert.equal(link1.status, 201);
  const linkDup = await call(`/clarion/groups/${groupId}/enterprise/circle-links`, "POST", "owner", { circleId });
  assert.equal(linkDup.status, 409);
  assert.equal(((await linkDup.json()) as { error: string }).error, "link_exists");

  await client.execute("INSERT INTO clarion_circles(id,name,created_by,status) VALUES('circ_arch','Archived','owner','archived')");
  await client.execute("INSERT INTO clarion_circle_profiles(circle_id,environment) VALUES('circ_arch','live')");
  assert.equal((await call(`/clarion/groups/${groupId}/enterprise/circle-links`, "POST", "owner", { circleId: "circ_arch" })).status, 404);

  // F-13: Removed member excluded from Enterprise inclusion metrics & null householdLabel clears hash
  assert.equal((await call(`/clarion/groups/${groupId}/enterprise/my-inclusion`, "PUT", "member", { cohortTags: ["women"], householdLabel: "HH-1" })).status, 200);
  assert.equal((await call(`/clarion/groups/${groupId}/enterprise/my-inclusion`, "PUT", "owner", { cohortTags: ["youth"], householdLabel: "HH-2" })).status, 200);
  assert.equal((await call(`/clarion/groups/${groupId}/enterprise/my-inclusion`, "PUT", "owner", { cohortTags: ["youth"], householdLabel: null })).status, 200);
  const ownerTagRow = (await client.execute({ sql: "SELECT household_code_hash FROM clarion_group_member_inclusion_tags WHERE group_id=? AND user_id='owner'", args: [groupId] })).rows[0];
  assert.equal(ownerTagRow.household_code_hash, null);

  await call(`/clarion/groups/${groupId}/members/member`, "POST", "owner", { action: "remove" });
  const entAfterRemove = (await (await call(`/clarion/groups/${groupId}/enterprise`, "GET", "owner")).json()) as { readiness: { activeMembers: number; taggedMembersCount: number; inclusionShares: { women: number; youth: number } } };
  assert.equal(entAfterRemove.readiness.activeMembers, 1);
  assert.equal(entAfterRemove.readiness.taggedMembersCount, 1);
  assert.equal(entAfterRemove.readiness.inclusionShares.women, 0);
  assert.equal(entAfterRemove.readiness.inclusionShares.youth, 100);

  // F-05: Closed group rejected
  await client.execute({ sql: "UPDATE clarion_groups SET status='closed' WHERE id=?", args: [groupId] });
  assert.equal((await call(`/clarion/groups/${groupId}/tier`, "PUT", "owner", { groupTier: "standard" })).status, 403);
  assert.equal((await call(`/clarion/groups/${groupId}/enterprise`, "GET", "owner")).status, 403);

  // F-15: Admin rejects enabling groupsProEnabled when migration 0380 table is missing
  await client.execute("DROP TABLE clarion_group_pro_rule_acceptances");
  resetSchemaCache();
  const adminRes = await call("/admin/clarion/enterprise/config", "PUT", "admin", { groupsProEnabled: true });
  assert.equal(adminRes.status, 503);
  assert.equal(((await adminRes.json()) as { error: string }).error, "migration_pending");
});
