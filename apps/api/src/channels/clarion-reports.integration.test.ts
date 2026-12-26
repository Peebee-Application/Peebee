import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";
import { invalidateSettingsCache, setSetting } from "../lib/settings.js";
import { setup } from "./test-harness.js";

async function fixture() {
  const t = await setup();
  const admin = await t.mkUser("admin", "admin");
  const finance = await t.mkUser("finance", "admin");
  const creator = await t.mkUser("creator");
  await t.client.execute("UPDATE users SET admin_role = 'finance_manager' WHERE id = 'finance'");
  await t.configure(admin, { enabled: true, causes: { enabled: true } });
  assert.equal((await t.call("/channels", { token: creator, body: { handle: "reader", displayName: "Example reader", ageConfirmed: true } })).status, 201);
  const creation = await t.call("/creator/causes", { token: creator, body: {
    title: "Books for a school", story: "We are collecting books to build a shared school reading library.", goalUgx: 1_000_000, days: 30,
  } });
  assert.equal(creation.status, 201, creation.text);
  const cause = creation.json.cause;
  assert.equal((await t.call(`/admin/channels/causes/${cause.id}/review`, { token: admin, body: { decision: "approve" } })).status, 200);
  return { ...t, admin, finance, creator, cause, report: "/public/causes/" + cause.slug + "/report", queue: "/admin/channels/cause-reports" };
}

test("guest fundraiser report appears only in the authorized staff queue and resolution does not change the fundraiser", async () => {
  const t = await fixture();
  assert.equal((await t.call(t.report, { body: { reason: "Misleading information", details: "Example note" } })).status, 200);
  assert.equal((await t.call(t.queue)).status, 401);
  assert.equal((await t.call(t.queue, { token: t.creator })).status, 403);
  const list = await t.call(t.queue, { token: t.admin });
  assert.equal(list.status, 200);
  assert.equal(list.json.reports.length, 1);
  const row = list.json.reports[0];
  assert.equal(row.details, "Example note");
  assert.equal(row.cause.id, t.cause.id);
  assert.equal("reporterId" in row, false);
  assert.equal((await t.call("/admin/channels", { token: t.admin })).json.stats.openReports, 1);
  const url = t.queue + "/" + row.id + "/resolve";
  assert.equal((await t.call(url, { token: t.finance, body: { action: "reviewed" } })).status, 403);
  await setSetting("platform_environment", "live");
  invalidateSettingsCache();
  assert.deepEqual((await t.call(t.queue, { token: t.admin })).json.reports, []);
  assert.equal((await t.call(url, { token: t.admin, body: { action: "reviewed" } })).status, 404);
  assert.equal((await t.call(t.report, { body: { reason: "Misleading information" } })).status, 404);
  await setSetting("platform_environment", "sandbox");
  invalidateSettingsCache();
  assert.equal((await t.call(url, { token: t.admin, body: { action: "reviewed" } })).status, 200);
  assert.equal((await t.call(url, { token: t.admin, body: { action: "dismissed" } })).status, 404);
  assert.deepEqual((await t.call(t.queue, { token: t.admin })).json.reports, []);
  assert.equal((await t.call("/public/causes/" + t.cause.slug)).json.cause.status, "live");
  const decision = (await t.client.execute({ sql: "SELECT status, reviewed_by, reviewed_at FROM cause_reports WHERE id = ?", args: [row.id] })).rows[0]!;
  assert.equal(decision.status, "reviewed");
  assert.equal(decision.reviewed_by, "admin");
  assert.ok(decision.reviewed_at);
});

test("an unavailable report store never claims acceptance; migration recovers old reports once", async () => {
  const t = await fixture();
  await t.client.execute("DROP TABLE cause_reports");
  resetSchemaCache();
  assert.equal((await t.call(t.report, { body: { reason: "Misleading information" } })).status, 503);
  assert.equal((await t.call(t.queue, { token: t.admin })).status, 503);
  await t.client.execute({
    sql: "INSERT INTO security_audit_log (id,event,details_json) VALUES ('good','cause.report',?), ('bad','cause.report','{')",
    args: [JSON.stringify({ causeId: t.cause.id, reason: "Historical report", details: "For review", ip: "private-fixture" })],
  });
  const statements = splitSqlStatements(readFileSync("src/db/migrations/0225_clarion_cause_reports.sql", "utf8"));
  for (let i = 0; i < 2; i++) for (const sql of statements) await t.client.execute(sql);
  resetSchemaCache();
  const list = await t.call(t.queue, { token: t.admin });
  assert.equal(list.status, 200);
  assert.equal(list.json.reports.length, 1);
  assert.equal(list.json.reports[0].reason, "Historical report");
  assert.equal(list.json.reports[0].details, "For review");
  assert.ok(!list.text.includes("private-fixture"));
});
