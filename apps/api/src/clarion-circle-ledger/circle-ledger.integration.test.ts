import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { createClient, type InArgs } from "@libsql/client/node";
import { Hono } from "hono";
import { signToken } from "../auth/jwt.js";
import { setD1Binding, type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";
import { invalidateSettingsCache, setSetting } from "../lib/settings.js";
import { circleLedgerRoutes } from "./routes.js";

test("Circle cash: own statement, once-only record, independent review and append-only corrections", async () => {
  process.env.JWT_SECRET = "synthetic-circle-cash-secret";
  const client = createClient({ url: "file::memory:" });
  const folder = new URL("../db/migrations/", import.meta.url);
  for (const file of readdirSync(folder).filter(f => f.endsWith(".sql")).sort()) {
    if(file.startsWith("0254_")){
      await client.execute("INSERT INTO users(id,phone,name,password_hash,role) VALUES ('legacy','+256700000088','Legacy synthetic','h','customer')");
      await client.execute("INSERT INTO clarion_circles(id,name,created_by) VALUES('legacy_circle','Legacy synthetic','legacy')");
      await client.execute("INSERT INTO clarion_circle_cash_entries(id,circle_id,member_id,submitted_by,kind,delta_ugx,idempotency_key,note) VALUES('legacy1','legacy_circle','legacy','legacy','record',888,'legacy_key','Unscoped before migration')");
    }
    for (const sql of splitSqlStatements(readFileSync(new URL(file, folder), "utf8"))) await client.execute(sql);
  }

  setD1Binding({
    prepare(sql: string) { return { bind(...args: unknown[]) { return { sql, args, async all() {
      const r = await client.execute({ sql, args: args as InArgs });
      return { results: r.rows, success: true, meta: { changes: r.rowsAffected, last_row_id: 0 } };
    } }; } }; },
    async batch(statements: { sql: string; args: InArgs }[]) {
      const rows = await client.batch(statements, "write");
      return rows.map(r => ({ results: r.rows, success: true, meta: { changes: r.rowsAffected, last_row_id: 0 } }));
    },
  } as unknown as D1Database);
  resetSchemaCache(); invalidateSettingsCache();
  await client.execute("INSERT INTO users(id,phone,name,password_hash,role,admin_role) VALUES ('admin1','+256700000001','Admin 1','h','customer',NULL),('admin2','+256700000002','Admin 2','h','customer',NULL),('member','+256700000003','Member','h','customer',NULL),('outsider','+256700000004','Outsider','h','customer',NULL),('platform','+256700000099','Platform','h','admin','super_admin')");
  await client.execute("INSERT INTO clarion_circles(id,name,created_by) VALUES('circle_one','Synthetic Circle','admin1')");
  await client.execute("INSERT INTO clarion_circle_members(id,circle_id,user_id,role,status) VALUES ('m1','circle_one','admin1','admin','active'),('m2','circle_one','admin2','admin','active'),('m3','circle_one','member','member','active')");
  await client.execute("INSERT INTO clarion_circle_member_invitations(id,circle_id,inviter_id,target_id,role,status) VALUES ('i2','circle_one','admin1','admin2','admin','accepted')");
  await client.execute("INSERT INTO clarion_circle_finance_officers(circle_id,user_id,invitation_id) VALUES ('circle_one','admin2','i2')");
  const tokens: Record<string, string> = {};
  for (const user of ["admin1", "admin2", "member", "outsider"]) tokens[user] = await signToken({ sub: user, role: "customer" });
  tokens.platform = await signToken({ sub: "platform", role: "admin" });
  const app = new Hono().route("/v1", circleLedgerRoutes);
  const call = (path: string, method = "GET", user?: string, body?: unknown) => app.request("/v1" + path, {
    method, headers: { ...(user ? { Authorization: `Bearer ${tokens[user]}` } : {}), "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const path = "/clarion/circles/circle_one/cash";
  try {
    assert.equal((await call(path + "/statement", "GET", "member")).status, 503, "flag defaults off");
    assert.equal((await call(path + "/statement")).status, 401);
    assert.equal((await call("/admin/clarion/circle-cash/config", "GET", "member")).status, 403);
    await setSetting("platform_environment","live");
    assert.equal((await call("/admin/clarion/circle-cash/config","PUT","platform",{enabled:true,maxCashUgx:5000,allowCorrections:true})).status,409);
    assert.equal((await (await call("/admin/clarion/circle-cash/config","GET","platform")).json()).legacyUnscopedCount,1);
    assert.equal((await client.execute("SELECT environment FROM clarion_circle_cash_entries WHERE id='legacy1'")).rows[0].environment,"legacy_review");
    await setSetting("platform_environment","sandbox");
    const configured = await call("/admin/clarion/circle-cash/config", "PUT", "platform", { enabled: true, maxCashUgx: 5000, allowCorrections: true });
    assert.equal(configured.status, 200);
    assert.equal((await call(path + "/statement", "GET", "outsider")).status, 403);
    const recordBody = { amountUgx: 1000, handoverReference:"CASH-001", idempotencyKey: "synthetic_record_001", note: "Cash handed to treasurer" };
    const retried = await Promise.all([call(path + "/records", "POST", "member", recordBody), call(path + "/records", "POST", "member", recordBody)]);
    const results = await Promise.all(retried.map(r => r.json()));
    assert.equal(results[0].id, results[1].id);
    const recordId = results[0].id as string;
    assert.equal((await call(path + "/records", "POST", "member", { ...recordBody, amountUgx: 2000 })).status, 409);
    assert.equal((await call(path + "/records", "POST", "member", { ...recordBody, amountUgx: 6000, idempotencyKey: "over_limit" })).status, 400);
    const hardRetry=await call(path+"/records","POST","member",{...recordBody,idempotencyKey:"hard_reload_001"});
    assert.equal((await hardRetry.json()).id,recordId);
    const memberStatement = await call(path + "/statement", "GET", "member");
    const before = await memberStatement.json();
    assert.equal(before.confirmedTotalUgx, 0);
    assert.equal(before.recordedPendingUgx, 1000);
    assert.equal(before.entries.length, 1);
    const adminStatement = await call(path + "/statement", "GET", "admin1");
    assert.equal((await adminStatement.json()).entries.length, 0, "admins only see their own statement");
    assert.equal((await call(path + "/review-queue", "GET", "member")).status, 403);
    assert.equal((await (await call(path + "/review-queue", "GET", "admin1")).json()).entries.length, 1);
    assert.equal((await call(path + `/entries/${recordId}/review`, "POST", "member", { decision: "confirmed", note:"Synthetic evidence checked" })).status, 403);
    assert.equal((await call(path + `/entries/${recordId}/review`, "POST", "admin1", { decision: "confirmed", note:"Synthetic evidence checked" })).status, 200);
    assert.equal((await call(path + `/entries/${recordId}/review`, "POST", "admin2", { decision: "confirmed", note:"Synthetic evidence checked" })).status, 409);
    const corrected = await call(path + "/corrections", "POST", "member", { deltaUgx: -400, referenceEntryId: recordId, idempotencyKey: "synthetic_correction_001", note: "Counted twice in handover" });
    assert.equal(corrected.status, 201);
    const correctionId = (await corrected.json()).id as string;
    assert.equal((await call(path + `/entries/${correctionId}/review`, "POST", "admin1", { decision: "confirmed", note:"Synthetic evidence checked" })).status, 200);
    const finalStatement = await call(path + "/statement", "GET", "member");
    const final = await finalStatement.json();
    assert.equal(final.confirmedTotalUgx, 600);
    assert.equal(final.entries.length, 2);
    assert.equal(final.entries.find((e: { id: string }) => e.id === correctionId).reference_entry_id, recordId);
    const overCorrection = await call(path + "/corrections", "POST", "member", { deltaUgx: -1000, referenceEntryId: correctionId, idempotencyKey: "synthetic_correction_002", note: "Overcorrect" });
    assert.equal(overCorrection.status, 201);
    const overId = (await overCorrection.json()).id as string;
    assert.equal((await call(path + `/entries/${overId}/review`, "POST", "admin1", { decision: "confirmed", note:"Synthetic evidence checked" })).status, 409, "cannot confirm negative total");
    const negativeA = await call(path + "/corrections", "POST", "member", { deltaUgx: -400, referenceEntryId: recordId, idempotencyKey: "synthetic_correction_003", note: "First adjustment" });
    const negativeB = await call(path + "/corrections", "POST", "member", { deltaUgx: -400, referenceEntryId: recordId, idempotencyKey: "synthetic_correction_004", note: "Second adjustment" });
    const negativeAId = (await negativeA.json()).id as string, negativeBId = (await negativeB.json()).id as string;
    const concurrentReviews = await Promise.all([
      call(path + `/entries/${negativeAId}/review`, "POST", "admin1", { decision: "confirmed", note:"Synthetic evidence checked" }),
      call(path + `/entries/${negativeBId}/review`, "POST", "admin2", { decision: "confirmed", note:"Synthetic evidence checked" }),
    ]);
    assert.deepEqual(concurrentReviews.map(r => r.status).sort(), [200, 409]);
    assert.equal((await (await call(path + "/statement", "GET", "member")).json()).confirmedTotalUgx, 200);
    await assert.rejects(client.execute({ sql: "UPDATE clarion_circle_cash_entries SET delta_ugx=999 WHERE id=?", args: [recordId] }));
    await assert.rejects(client.execute({ sql: "DELETE FROM clarion_circle_cash_reviews WHERE entry_id=?", args: [recordId] }));
    await client.execute("UPDATE clarion_circle_members SET status='removed' WHERE user_id='member' AND circle_id='circle_one'");
    const former=await call(path+"/statement","GET","member");assert.equal(former.status,200);assert.equal((await former.json()).former,true);
    assert.equal((await call(path+"/records","POST","member",recordBody)).status,403);
    const snapshot=await call(path+"/reconciliation","POST","admin1",{period:"2026-12",countedCashUgx:250,note:"Synthetic count"});
    assert.equal(snapshot.status,200,await snapshot.clone().text());assert.equal((await snapshot.json()).snapshot.discrepancy_ugx,50);
    await setSetting("clarion_circle_cash_config", JSON.stringify({ enabled: false, maxCashUgx: 5000, allowCorrections: true }));
    assert.equal((await call(path + "/statement", "GET", "admin1")).status, 503, "rollback flag closes reads");
  } finally {
    setD1Binding(undefined); client.close();
  }
});
