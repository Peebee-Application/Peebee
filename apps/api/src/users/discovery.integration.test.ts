import assert from "node:assert/strict";
import test from "node:test";
import { setup } from "../channels/test-harness.js";
import { signToken } from "../auth/jwt.js";
import { setD1Binding } from "../db/client.js";
import { resetSchemaCache } from "../lib/schema.js";
import { setR2Binding } from "../storage/r2.js";

test("Username discovery exposes only safe profile fields to signed-in members", async (t) => {
  const { client, mkUser, call } = await setup({ sandbox: false });
  t.after(() => { setD1Binding(undefined); setR2Binding(undefined); client.close(); });
  const viewer = await mkUser("viewer");
  const reader = await mkUser("reader");
  const staff = await mkUser("staff", "admin");
  await mkUser("amina", "customer", "Amina Okello");
  await mkUser("sam", "customer", "samsecret");
  await mkUser("unsafe", "customer", "Call +256770000099");
  await mkUser("marked");
  await mkUser("prac_hidden");
  await mkUser("suspended");
  await mkUser("phonehandle");

  await client.batch([
    "UPDATE users SET username = 'amina_one', email = 'amina@example.test' WHERE id = 'amina'",
    "UPDATE users SET username = 'amina_two', email = 'samsecret@example.test' WHERE id = 'sam'",
    "UPDATE users SET username = 'aminaother' WHERE id = 'unsafe'",
    "UPDATE users SET username = 'amina_demo', is_demo = 1 WHERE id = 'marked'",
    "UPDATE users SET username = 'amina_practice' WHERE id = 'prac_hidden'",
    "UPDATE users SET username = 'amina_gone', status = 'suspended' WHERE id = 'suspended'",
    "UPDATE users SET username = '256770000099', phone = '+256770000099' WHERE id = 'phonehandle'",
  ], "write");

  const read = (q: string, token?: string) => call(`/users/discovery/search?q=${encodeURIComponent(q)}`, { token });
  const open = (q: string, token?: string) => call(`/users/discovery/profiles/${encodeURIComponent(q)}`, { token });
  const policy = { enabled: true, minLength: 3, maxLength: 30, reserved: ["peebee"] };
  const setPolicy = (discovery?: { enabled: boolean; minPrefixLength: number; resultLimit: number; requestsPerMinute: number }) =>
    call("/admin/account-usernames", { token: staff, method: "PUT", body: { ...policy, ...(discovery ? { discovery } : {}) } });

  assert.equal((await read("amina")).status, 401);
  assert.equal((await open("amina_one")).status, 401);
  assert.equal((await read("amina", viewer)).status, 403);
  const discovery = { enabled: true, minPrefixLength: 3, resultLimit: 2, requestsPerMinute: 30 };
  const update = await setPolicy(discovery);
  assert.equal(update.status, 200, update.text);
  assert.deepEqual((await setPolicy()).json.settings.discovery, discovery, "older Admin clients preserve discovery settings");

  const result = await read(" @AMINA_ ", viewer);
  const amina = { username: "amina_one", displayName: "Amina Okello" };
  assert.equal(result.status, 200, result.text);
  assert.equal(result.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(result.json, {
    profiles: [amina, { username: "amina_two", displayName: null }],
    minPrefixLength: 3,
  });
  assert.deepEqual((await read("am", viewer)).json.profiles, []);
  assert.deepEqual((await read("amina", viewer)).json.profiles, result.json.profiles, "result limit is enforced");
  assert.equal((await read("amina@example.test", viewer)).status, 400);
  assert.deepEqual((await open("@AMINA_ONE", viewer)).json, { profile: amina });
  assert.deepEqual((await open("aminaother", viewer)).json, { profile: { username: "aminaother", displayName: null } });
  for (const hidden of ["amina_demo", "amina_gone", "amina_practice", "256770000099"]) {
    assert.equal((await open(hidden, viewer)).status, 404);
  }
  const practice = await signToken({ sub: "viewer", role: "customer", practice: true });
  assert.equal((await read("amina", practice)).status, 403);
  assert.equal((await open("amina_one", practice)).status, 404);

  assert.equal((await setPolicy({ ...discovery, requestsPerMinute: 1 })).status, 200);
  assert.equal((await read("amina", reader)).status, 200);
  const limited = await open("amina_one", reader);
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get("retry-after")) > 0);

  await client.execute("DROP INDEX users_username_unique");
  await client.execute("ALTER TABLE users DROP COLUMN username");
  resetSchemaCache();
  assert.equal((await read("amina", viewer)).status, 403);
  assert.equal((await open("amina_one", viewer)).status, 404);
});
