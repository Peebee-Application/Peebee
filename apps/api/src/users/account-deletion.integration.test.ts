import assert from "node:assert/strict";
import test from "node:test";
import bcrypt from "bcryptjs";
import { signToken } from "../auth/jwt.js";
import { setup } from "../channels/test-harness.js";
import { setD1Binding } from "../db/client.js";
import { setSetting } from "../lib/settings.js";
import { setR2Binding } from "../storage/r2.js";
import { deletionBlocker } from "./account-deletion.js";

test("Customer closure is discoverable, blocks commitments, and only closes the confirmed account", async (t) => {
  const { client, mkUser, call, bucket } = await setup({ sandbox: false });
  t.after(() => { setD1Binding(undefined); setR2Binding(undefined); client.close(); });
  const own = await mkUser("closure-customer");
  const another = await mkUser("other-customer");
  const second = await signToken({ sub: "closure-customer", role: "customer" });
  const get = (token = own) => call("/users/me/deletion", { token, method: "GET" });
  const close = (body: Record<string, unknown>, token = own) => call("/users/me/delete", { token, method: "POST", body });
  const count = async (table: string) => Number((await client.execute(`SELECT COUNT(*) AS n FROM ${table}`)).rows[0].n);
  const initial = await get();
  assert.equal(initial.status, 200, initial.text);
  assert.equal(initial.json.blocker, null);

  await client.execute("INSERT INTO lists(id, customer_id, title) VALUES('fixture-list', 'closure-customer', 'Fixture order')");
  await client.execute("INSERT INTO orders(id,list_id,customer_id,stage) VALUES('fixture-order','fixture-list','closure-customer','Fund')");
  assert.match((await get()).json.blocker, /active bookings and orders/);
  assert.equal((await close({ confirm: "DELETE" })).status, 409);
  await client.execute("UPDATE orders SET stage = 'Settle' WHERE id = 'fixture-order'");
  assert.equal((await get()).json.blocker, null);
  await client.execute("INSERT INTO payments(id,order_id,type,amount) VALUES('fixture-payment','fixture-order','refund',1000)");
  assert.match((await get()).json.blocker, /payment or refund/);
  await client.execute("UPDATE payments SET status = 'successful' WHERE id = 'fixture-payment'");
  await client.execute("INSERT INTO wallets (id, owner_id, name, balance) VALUES ('fixture-wallet', 'closure-customer', 'Reserve', 1000)");
  assert.match((await get()).json.blocker, /money in it/);
  await client.execute("UPDATE wallets SET balance=0 WHERE id='fixture-wallet'");
  await client.execute("INSERT INTO wallet_topups(id,user_id,amount,provider,status,environment) VALUES('fixture-topup','closure-customer',1000,'yo','pending','live')");
  assert.match((await get()).json.blocker, /payment or refund/);
  await client.execute("UPDATE wallet_topups SET status='failed' WHERE id='fixture-topup'");
  await client.execute("INSERT INTO user_roles(user_id, role) VALUES('closure-customer','rider')");
  assert.match(await deletionBlocker("closure-customer", "customer", 0) ?? "", /support/);
  await client.execute("DELETE FROM user_roles WHERE user_id='closure-customer' AND role='rider'");

  const hash = await bcrypt.hash("fixture-password", 5);
  await client.execute({
    sql: "UPDATE users SET password_hash=?, password_set_at=datetime('now'), profile_photo_key='fixture-photo', phone_verified_at=datetime('now'), username='closure_handle' WHERE id='closure-customer'",
    args: [hash],
  });
  await bucket.put("fixture-photo", "image fixture");
  await client.execute("INSERT INTO saved_locations(id,user_id,label) VALUES('closure-location','closure-customer','Home'),('other-location','other-customer','Work')");
  await client.execute("INSERT INTO account_contact_changes (id,user_id,channel,target,code_hash,expires_at) VALUES ('fixture-change','closure-customer','email','sample@example.test','fixture',datetime('now','+1 minute'))");
  assert.equal((await close({ confirm: "DELETE", password: "not-the-password" })).status, 400);
  assert.equal(await count("saved_locations"), 2);
  assert.ok(await bucket.get("fixture-photo"));
  await setSetting("account_deletion_enabled", "0");
  assert.equal((await get()).json.enabled, false);
  assert.equal((await close({ confirm: "DELETE", password: "fixture-password" })).status, 403);
  await setSetting("account_deletion_enabled", "1");

  const result = await close({ confirm: "DELETE", password: "fixture-password" });
  assert.equal(result.status, 200, result.text);
  const row = (await client.execute("SELECT name,phone,email,status,profile_photo_key,phone_verified_at,username FROM users WHERE id='closure-customer'")).rows[0];
  assert.deepEqual([row.name, row.phone, row.email, row.status, row.profile_photo_key, row.phone_verified_at, row.username],
    ["Deleted account", null, null, "suspended", null, null, null]);
  assert.equal(await count("saved_locations"), 1, "the other account keeps its place");
  assert.equal(await count("account_contact_changes"), 0);
  assert.equal(await bucket.get("fixture-photo"), null);
  assert.equal(await count("orders"), 1);
  assert.equal(await count("payments"), 1);
  assert.equal((await get(own)).status, 403);
  assert.equal((await get(second)).status, 403, "another device token is revoked");
  assert.equal((await close({ confirm: "DELETE", password: "fixture-password" })).status, 403, "retry has no side effects");
  assert.equal((await get(another)).status, 200);
});

test("Google-style passwordless fixture closes only its own account; failed reads give a recoverable error", async (t) => {
  const { client, mkUser, call } = await setup({ sandbox: false });
  t.after(() => { setD1Binding(undefined); setR2Binding(undefined); client.close(); });
  const token = await mkUser("closure-passwordless");
  const old = (await client.execute("SELECT password_set_at FROM users WHERE id='closure-passwordless'")).rows[0];
  assert.equal(old?.password_set_at, null);
  await client.execute("ALTER TABLE orders RENAME COLUMN stage TO fixture_missing_stage");
  const failed = await call("/users/me/deletion", { token, method: "GET" });
  assert.equal(failed.status, 503);
  assert.equal(failed.json.error, "deletion_status_unavailable");
  const attempt = await call("/users/me/delete", { token, method: "POST", body: { confirm: "DELETE" } });
  assert.equal(attempt.status, 503);
  await client.execute("ALTER TABLE orders RENAME COLUMN fixture_missing_stage TO stage");
  assert.equal((await call("/users/me/delete", { token, method: "POST", body: { confirm: "DELETE" } })).status, 200);
});
