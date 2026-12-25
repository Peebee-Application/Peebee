import { randomUUID } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./test-harness.js";
import { invalidateSettingsCache, setSetting } from "../lib/settings.js";
import { resetSchemaCache } from "../lib/schema.js";
import { sweepCauses } from "./causes.js";

async function fixture(approval = false) {
  const t = await setup();
  const creator = await t.mkUser("creator");
  const admin = await t.mkUser("admin", "admin");
  const donor = await t.mkUser("donor");
  const other = await t.mkUser("other");
  await t.configure(admin, { enabled: true, causes: { enabled: true, requireApproval: approval, reviewEditsAfterApproval: true, holdDays: 0 } });
  const made = await t.call("/creator/causes", { token: creator, body: { title: "Fictional test campaign", story: "Synthetic scenario for testing campaign payment protections with no real funds.", goalUgx: 500_000, days: 30 } });
  assert.equal(made.status, 201, made.text);
  return { ...t, creator, admin, donor, other, cause: made.json.cause };
}

test("campaign wallet request is atomic, account/environment-scoped and repeat-safe", async () => {
  const t = await fixture(true);
  const path = "/public/causes/" + t.cause.slug;
  const review = "/admin/channels/causes/" + t.cause.id;
  assert.equal(t.cause.status, "submitted");
  assert.equal((await t.call(path)).status, 404);
  assert.equal((await t.call(review + "/review", { token: t.admin, body: { decision: "approve" } })).status, 200);
  await t.fund("donor", 50_000);
  const requestKey = randomUUID();
  const body = { requestKey, amountUgx: 5_000, method: "wallet", anonymous: true, message: "My private name" };
  const post = (b: unknown = body) => t.call(path + "/donate", { token: t.donor, body: b });
  const both = await Promise.all([post(), post()]);
  for (const r of both) { assert.equal(r.status, 201, r.text); assert.equal(r.json.status, "successful"); }
  assert.equal(both[0].json.code, both[1].json.code);
  assert.equal(await t.wallet("donor"), 45_000);
  const code = both[0].json.code;
  const replay = await post();
  assert.equal(replay.json.code, code);
  assert.equal(await t.wallet("donor"), 45_000);
  assert.equal((await post({ ...body, amountUgx: 6_000 })).json.error, "idempotency_conflict");
  assert.equal((await post({ ...body, requestKey: randomUUID(), amountUgx: 100_000 })).status, 409);
  assert.equal(await t.wallet("donor"), 45_000);
  assert.equal((await t.call(path + "/donation-lookup", { token: t.donor, body: { requestKey } })).json.donation.code, code);
  assert.equal((await t.call(path + "/donation-lookup", { token: t.other, body: { requestKey } })).json.donation, null);
  const page = await t.call(path);
  assert.equal(page.json.cause.raisedUgx, 5_000);
  assert.equal(page.json.cause.donorCount, 1);
  assert.ok(!page.text.includes("My private name"));
  assert.equal(Number((await t.client.execute("SELECT SUM(amount) AS total FROM ledger_entries")).rows[0].total), 0);
  assert.equal(Number((await t.client.execute("SELECT COUNT(*) AS n FROM wallet_ledger WHERE type = 'transfer_out'")).rows[0].n), 1);

  await setSetting("platform_environment", "live"); invalidateSettingsCache();
  assert.equal((await t.call(path, { token: t.creator })).status, 404);
  assert.equal((await t.call(path + "/donation-lookup", { token: t.donor, body: { requestKey } })).status, 404);
  assert.equal((await t.call("/public/donations/" + code)).status, 404);
  assert.equal((await post({ ...body, requestKey: randomUUID() })).status, 409);
  assert.deepEqual((await t.call("/creator/causes", { token: t.creator })).json.causes, []);
  assert.deepEqual((await t.call("/admin/channels/causes?status=live", { token: t.admin })).json.causes, []);
  assert.equal((await t.call("/creator/causes/" + t.cause.id + "/release", { token: t.creator, body: {} })).status, 404);
  assert.equal(await t.wallet("donor"), 45_000);

  await setSetting("platform_environment", "sandbox"); invalidateSettingsCache();
  const repeated = await post({ ...body, requestKey: randomUUID() });
  assert.equal(repeated.status, 201, repeated.text);
  assert.notEqual(repeated.json.code, code);
  assert.equal(await t.wallet("donor"), 40_000);
  const refund = await t.call(review + "/refund-all", { token: t.admin, body: { reason: "Synthetic refund exercise" } });
  assert.equal(refund.status, 200, refund.text);
  assert.deepEqual(refund.json, { refunded: 2, pending: 0 });
  assert.equal(await t.wallet("donor"), 50_000);
  assert.equal((await t.call("/public/donations/" + code)).json.status, "refunded");
  assert.equal((await t.call(review + "/refund-all", { token: t.admin, body: { reason: "Synthetic refund retry" } })).json.refunded, 0);
  assert.equal(await t.wallet("donor"), 50_000);
  assert.equal((await t.call(review + "/freeze", { token: t.admin, body: { frozen: false } })).status, 409);
  assert.equal((await t.call(review + "/refunds", { token: t.donor })).status, 403);
  assert.equal((await t.call(review + "/refunds", { token: t.admin })).json.refunds.length, 2);
  assert.equal(Number((await t.client.execute("SELECT SUM(amount) AS total FROM ledger_entries")).rows[0].total), 0);
});

test("unverified provider results never become failed or refunded merely because time passed", async () => {
  const t = await fixture();
  const path = "/public/causes/" + t.cause.slug;
  const options = { token: t.donor, body: { requestKey: randomUUID(), amountUgx: 5_000, method: "momo", msisdn: "0772123456" } };
  const pending = await t.call(path + "/donate", options);
  assert.equal(pending.status, 201, pending.text);
  const repeated = await t.call(path + "/donate", options);
  assert.equal(repeated.json.code, pending.json.code);
  // An ambiguous dispatch may have reached the provider without a reference.
  await t.client.execute({ sql: "UPDATE donations SET provider_ref = NULL, created_at = datetime('now', '-2 days') WHERE code = ?", args: [pending.json.code] });
  await sweepCauses();
  assert.equal((await t.call("/public/donations/" + pending.json.code)).json.status, "pending");
  assert.equal((await t.call(path)).json.cause.raisedUgx, 0);
  // Legacy orphaned wallet records cannot create an unearned refund.
  await t.client.execute({ sql: "INSERT INTO donations (id,cause_id,code,donor_id,amount_ugx,method,status,environment,created_at) VALUES ('orphan',?,'ORPHAN','donor',5000,'wallet','pending','sandbox',datetime('now','-2 days'))", args: [t.cause.id] });
  await t.fund("donor", 10_000);
  await sweepCauses();
  assert.equal(await t.wallet("donor"), 10_000);
  // No migration => no new payments, not silent insecure fallback.
  await t.client.execute("DROP TABLE campaign_refund_cases");
  resetSchemaCache();
  assert.equal((await t.call(path + "/donate", { token: t.donor, body: { requestKey: randomUUID(), amountUgx: 5_000, method: "wallet" } })).status, 503);
  assert.equal(await t.wallet("donor"), 10_000);
});

test("card collection is gated and legacy-style unsupported mobile-money refunds remain under review", async () => {
  const t = await fixture();
  await setSetting("payments_active_providers", JSON.stringify(["flutterwave"])); invalidateSettingsCache();
  const path = "/public/causes/" + t.cause.slug;
  assert.equal((await t.call(path + "/donate", { body: { requestKey: randomUUID(), amountUgx: 5_000, method: "card" } })).json.error, "card_unavailable");
  assert.equal(Number((await t.client.execute("SELECT COUNT(*) AS n FROM donations")).rows[0].n), 0);
  let code = "";
  for (let i = 0; i < 8; i++) {
    const r = await t.call(path + "/donate", { body: { requestKey: randomUUID(), amountUgx: 5_000, method: "momo", msisdn: "0772123456" } });
    assert.equal(r.status, 201, r.text);
    await t.client.execute({ sql: "UPDATE donations SET created_at = datetime('now', '-1 minute') WHERE code = ?", args: [r.json.code] });
    const status = await t.call("/public/donations/" + r.json.code);
    if (status.json.status === "successful") { code = r.json.code; break; }
    assert.equal(status.json.status, "failed");
  }
  assert.ok(code, "simulated external collector settled");
  const result = await t.call("/admin/channels/causes/" + t.cause.id + "/refund-all", { token: t.admin, body: { reason: "Synthetic card refund evidence" } });
  assert.equal(result.status, 200, result.text);
  assert.deepEqual(result.json, { refunded: 0, pending: 1 });
  const receipt = await t.call("/public/donations/" + code);
  assert.equal(receipt.json.status, "successful");
  assert.equal(receipt.json.refundStatus, "manual_review");
  assert.ok(!receipt.text.includes("Synthetic card refund evidence"));
  const row = (await t.client.execute("SELECT refunded_ugx,raised_ugx FROM causes")).rows[0];
  assert.equal(Number(row.refunded_ugx), 0);
  assert.equal(Number(row.raised_ugx), 5_000);
});
