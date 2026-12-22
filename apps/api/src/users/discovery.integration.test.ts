import assert from "node:assert/strict";
import test from "node:test";
import { setup } from "../channels/test-harness.js";
import { signToken } from "../auth/jwt.js";
import { setD1Binding } from "../db/client.js";
import { resetSchemaCache } from "../lib/schema.js";
import { setR2Binding } from "../storage/r2.js";

test("Username discovery exposes only safe profile fields to signed-in members", async (t) => {
  const { client, mkUser, call, bucket } = await setup({ sandbox: false });
  t.after(() => {
    setD1Binding(undefined);
    setR2Binding(undefined);
    client.close();
  });
  const viewer = await mkUser("viewer");
  const reader = await mkUser("reader");
  const staff = await mkUser("staff", "admin");
  const owner = await mkUser("amina", "customer", "Amina Okello");
  await mkUser("sam", "customer", "samsecret");
  await mkUser("unsafe", "customer", "Call +256770000099");
  await mkUser("marked");
  await mkUser("prac_hidden");
  await mkUser("suspended");
  await mkUser("phonehandle");

  await client.batch(
    [
      "UPDATE users SET username = 'amina_one', email = 'amina@example.test' WHERE id = 'amina'",
      "UPDATE users SET username = 'amina_two', email = 'samsecret@example.test' WHERE id = 'sam'",
      "UPDATE users SET username = 'aminaother' WHERE id = 'unsafe'",
      "UPDATE users SET username = 'amina_demo', is_demo = 1 WHERE id = 'marked'",
      "UPDATE users SET username = 'amina_practice' WHERE id = 'prac_hidden'",
      "UPDATE users SET username = 'amina_gone', status = 'suspended' WHERE id = 'suspended'",
      "UPDATE users SET username = '256770000099', phone = '+256770000099' WHERE id = 'phonehandle'",
    ],
    "write",
  );

  const read = (q: string, token?: string) =>
    call(`/users/discovery/search?q=${encodeURIComponent(q)}`, { token });
  const open = (q: string, token?: string) =>
    call(`/users/discovery/profiles/${encodeURIComponent(q)}`, { token });
  const policy = { enabled: true, minLength: 3, maxLength: 30, reserved: ["peebee"] };
  const setPolicy = (discovery?: {
    enabled: boolean;
    minPrefixLength: number;
    resultLimit: number;
    requestsPerMinute: number;
  }) =>
    call("/admin/account-usernames", {
      token: staff,
      method: "PUT",
      body: { ...policy, ...(discovery ? { discovery } : {}) },
    });

  assert.equal((await read("amina")).status, 401);
  assert.equal((await open("amina_one")).status, 401);
  assert.equal((await read("amina", viewer)).status, 403);
  const discovery = { enabled: true, minPrefixLength: 3, resultLimit: 2, requestsPerMinute: 30 };
  const update = await setPolicy(discovery);
  assert.equal(update.status, 200, update.text);
  assert.deepEqual(
    (await setPolicy()).json.settings.discovery,
    discovery,
    "older Admin clients preserve discovery settings",
  );

  const save = (token: string, discoverable: boolean, showPhoto: boolean) =>
    call("/users/discovery/settings", { token, method: "PUT", body: { discoverable, showPhoto } });
  assert.deepEqual((await read("amina", viewer)).json.profiles, []);
  assert.equal((await open("amina_one", viewer)).status, 404);
  assert.equal((await save(owner, true, false)).status, 200);
  await client.execute("UPDATE users SET discovery_visibility=1 WHERE id!='amina' AND username IS NOT NULL");
  await client.execute("UPDATE users SET profile_photo_key='private' WHERE id='amina'");
  const result = await read(" @AMINA_ ", viewer);
  const amina = { id: "amina", hasPhoto: false, username: "amina_one", displayName: "Amina Okello" };
  assert.equal(result.status, 200, result.text);
  assert.equal(result.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(result.json, {
    profiles: [amina, { id: "sam", hasPhoto: false, username: "amina_two", displayName: null }],
    minPrefixLength: 3,
  });
  assert.deepEqual((await read("am", viewer)).json.profiles, []);
  assert.deepEqual((await read("amina", viewer)).json.profiles, result.json.profiles, "result limit is enforced");
  assert.equal((await read("amina@example.test", viewer)).status, 400);
  assert.deepEqual((await open("@AMINA_ONE", viewer)).json, { profile: amina });
  assert.deepEqual((await open("aminaother", viewer)).json, {
    profile: { id: "unsafe", hasPhoto: false, username: "aminaother", displayName: null },
  });
  for (const hidden of ["amina_demo", "amina_gone", "amina_practice", "256770000099"]) {
    assert.equal((await open(hidden, viewer)).status, 404);
  }
  await bucket.put("private", "photo", { httpMetadata: { contentType: "image/jpeg" } });
  const photo = () => call("/users/discovery/photo/amina", { token: viewer });
  assert.equal((await photo()).status, 404);
  await save(owner, true, true);
  assert.equal((await photo()).text, "photo");
  assert.equal((await photo()).headers.get("cache-control"), "private, no-store");
  assert.deepEqual((await open("amina_one", viewer)).json.profile, { ...amina, hasPhoto: true });
  assert.equal((await read("amina", viewer)).json.profiles[0].hasPhoto, true);
  await client.execute("UPDATE users SET username='myviewer', discovery_visibility=1 WHERE id='viewer'");
  const send = () =>
    call("/users/discovery/messages", { token: viewer, method: "POST", body: { peer: "amina", body: "Hello" } });
  assert.equal((await send()).status, 200);
  const inbox = () => call("/users/discovery/messages", { token: owner });
  assert.equal((await inbox()).json.messages[0].username, "myviewer");
  assert.deepEqual((await save(owner, false, true)).json, { discoverable: false, showPhoto: false });
  assert.equal((await open("amina_one", viewer)).status, 404);
  assert.equal((await send()).status, 403);
  assert.deepEqual((await inbox()).json.messages, []);
  assert.equal((await photo()).status, 404);
  await save(owner, true, false);
  assert.equal((await photo()).status, 404);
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
