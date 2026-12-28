import assert from "node:assert/strict";
import test from "node:test";
import { setup } from "../channels/test-harness.js";
import { setD1Binding } from "../db/client.js";
import { resetSchemaCache } from "../lib/schema.js";
import { setR2Binding } from "../storage/r2.js";

test("Usernames respect the admin policy and competing claims stay unique across roles", async (t) => {
  const { client, mkUser, call } = await setup({ sandbox: false });
  t.after(() => { setD1Binding(undefined); setR2Binding(undefined); client.close(); });
  const admin = await mkUser("admin", "admin");
  const customer = await mkUser("buyer");
  const rider = await mkUser("driver", "rider");
  const practice = await mkUser("prac_username_fixture");
  const path = "/users/me/username";
  const read = (token?: string) => call(path, { token });
  const claim = (token: string, username: string) => call(path, { token, method: "PATCH", body: { username } });
  const policy = { enabled: true, minLength: 4, maxLength: 20, reserved: ["@Peebee", "support"] };
  const configure = (token: string, body: unknown) => call("/admin/account-usernames", { token, method: "PUT", body });

  assert.equal((await read()).status, 401);
  assert.equal((await read(customer)).json.canEdit, false);
  assert.equal((await claim(customer, "amina")).status, 403);
  assert.equal((await configure(customer, policy)).status, 403);
  assert.equal((await configure(admin, { ...policy, maxLength: 2 })).status, 400);
  const update = await configure(admin, policy);
  assert.equal(update.status, 200, update.text);
  assert.deepEqual(update.json.settings.reserved, ["peebee", "support"]);
  assert.equal((await claim(practice, "amina")).status, 403);
  assert.equal((await claim(customer, "abc")).status, 400);
  assert.equal((await claim(customer, "a.mina")).status, 400);
  assert.equal((await claim(customer, "@PEEBEE")).status, 409);

  const attempts = await Promise.all([claim(customer, " @Amina_1 "), claim(rider, "amina_1")]);
  assert.deepEqual(attempts.map(result => result.status).sort(), [200, 409]);
  const [owner, other] = attempts[0].status === 200 ? [customer, rider] : [rider, customer];
  assert.equal((await read(owner)).json.username, "amina_1");
  assert.equal((await read(other)).json.username, null);
  assert.equal((await claim(owner, "new_name")).status, 200);
  assert.equal((await claim(other, "amina_1")).status, 200);

  assert.equal((await configure(admin, { ...policy, enabled: false })).status, 200);
  assert.deepEqual((await read(owner)).json, { username: "new_name", canEdit: false, minLength: 4, maxLength: 20 });
  assert.equal((await claim(owner, "third_name")).status, 403);

  await client.execute("DROP INDEX users_username_unique");
  await client.execute("ALTER TABLE users DROP COLUMN username");
  resetSchemaCache();
  assert.equal((await configure(admin, policy)).status, 200);
  assert.deepEqual((await read(owner)).json, { username: null, canEdit: false, minLength: 4, maxLength: 20 });
  assert.equal((await claim(owner, "third_name")).status, 403);
});

test("Username availability endpoint checks validation, uniqueness, reserved names, policy, and rate limits", async (t) => {
  const { client, mkUser, call } = await setup({ sandbox: false });
  t.after(() => { setD1Binding(undefined); setR2Binding(undefined); client.close(); });
  const admin = await mkUser("admin", "admin");
  const customer = await mkUser("buyer");
  const other = await mkUser("seller");
  const practice = await mkUser("prac_avail_fixture");
  const check = (u: string, token?: string) =>
    call(`/users/me/username/available?u=${encodeURIComponent(u)}`, { token });
  const policy = { enabled: true, minLength: 4, maxLength: 20, reserved: ["@Peebee", "support"] };

  assert.equal((await check("amina")).status, 401);
  assert.equal((await check("amina", customer)).status, 403);

  assert.equal((await call("/admin/account-usernames", { token: admin, method: "PUT", body: policy })).status, 200);
  assert.equal((await check("amina", practice)).status, 403);

  // Validation & normalization
  assert.deepEqual((await check("abc", customer)).json, { username: "abc", available: false, reason: "invalid" });
  assert.deepEqual((await check("a.mina", customer)).json, { username: "a.mina", available: false, reason: "invalid" });
  assert.deepEqual((await check("a".repeat(21), customer)).json, { username: "a".repeat(21), available: false, reason: "invalid" });
  assert.deepEqual((await check(" @Amina_1 ", customer)).json, { username: "amina_1", available: true });

  // Reserved names
  assert.deepEqual((await check(" @PEEBEE ", customer)).json, { username: "peebee", available: false, reason: "reserved" });
  assert.deepEqual((await check("support", customer)).json, { username: "support", available: false, reason: "reserved" });

  // Case-insensitive uniqueness
  assert.equal((await call("/users/me/username", { token: other, method: "PATCH", body: { username: "amina_1" } })).status, 200);
  assert.deepEqual((await check(" @AMINA_1 ", customer)).json, { username: "amina_1", available: false, reason: "taken" });
  // Own current username is not considered taken
  assert.deepEqual((await check("AMINA_1", other)).json, { username: "amina_1", available: true });

  // Rate limiting (30/min per user; `other` already made 1 check above)
  for (let i = 0; i < 29; i++) {
    const res = await check(`user_${i}`, other);
    assert.equal(res.status, 200, `Expected 200 on request ${i + 2}, got ${res.status}`);
  }
  const limited = await check("user_31", other);
  assert.equal(limited.status, 429);
  assert.equal(limited.json.error, "rate_limited");
});
