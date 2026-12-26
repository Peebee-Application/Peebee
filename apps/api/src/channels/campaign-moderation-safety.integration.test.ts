import { randomUUID } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./test-harness.js";

async function fixture() {
  const t = await setup();
  const creator = await t.mkUser("creator");
  const admin = await t.mkUser("admin", "admin");
  const donor = await t.mkUser("donor");
  await t.configure(admin, { enabled: true, causes: { enabled: true, requireApproval: false, holdDays: 0 }, kyc: { required: false } });
  const made = await t.call("/creator/causes", { token: creator, body: { title: "Fictional campaign safety", story: "Synthetic campaign to verify moderation and release safety.", goalUgx: 500_000, days: 30 } });
  assert.equal(made.status, 201, made.text);
  await t.fund("donor", 50_000);
  const cause = made.json.cause;
  const donate = () => t.call("/public/causes/" + cause.slug + "/donate", { token: donor, body: { requestKey: randomUUID(), amountUgx: 5_000, method: "wallet" } });
  return { ...t, creator, admin, donor, cause, donate };
}

test("moderation cannot reopen a voluntarily closed campaign", async () => {
  const t = await fixture();
  const adminPath = "/admin/channels/causes/" + t.cause.id + "/freeze";
  assert.equal((await t.call(adminPath, { token: t.admin, body: { frozen: true, reason: "Synthetic temporary hold" } })).status, 200);
  assert.equal((await t.call(adminPath, { token: t.admin, body: { frozen: false } })).status, 200);
  assert.equal((await t.call("/public/causes/" + t.cause.slug)).json.cause.status, "live");
  assert.equal((await t.call("/creator/causes/" + t.cause.id + "/close", { token: t.creator, body: {} })).status, 200);
  assert.equal((await t.call(adminPath, { token: t.admin, body: { frozen: true, reason: "Synthetic moderation hold" } })).status, 200);
  assert.equal((await t.call(adminPath, { token: t.admin, body: { frozen: false } })).status, 200);
  const page = await t.call("/public/causes/" + t.cause.slug);
  assert.equal(page.json.cause.status, "closed");
  assert.equal((await t.donate()).status, 409);
  assert.equal(await t.wallet("donor"), 50_000);
});

test("malformed release requests never default to releasing the full balance", async () => {
  const t = await fixture();
  assert.equal((await t.donate()).status, 201);
  const path = "/creator/causes/" + t.cause.id + "/release";
  for (const body of [{ amountUgx: "5000" }, { amount: 5000 }, { amountUgx: -1 }, { amountUgx: 1.5 }, null]) {
    const result = await t.call(path, { token: t.creator, body });
    assert.equal(result.status, 400, result.text);
  }
  const app = (await import("../app.js")).default;
  const malformed = await app.request("/v1" + path, { method: "POST", headers: { Authorization: `Bearer ${t.creator}`, "Content-Type": "application/json" }, body: "{" });
  assert.equal(malformed.status, 400);
  assert.equal(Number((await t.client.execute({ sql: "SELECT released_ugx FROM causes WHERE id = ?", args: [t.cause.id] })).rows[0].released_ugx), 0);
  const valid = await t.call(path, { token: t.creator, body: { amountUgx: 1000 } });
  assert.equal(valid.status, 200, valid.text);
  assert.equal(valid.json.releasedUgx, 1000);
  const remainder = await t.call(path, { token: t.creator, body: {} });
  assert.equal(remainder.status, 200, remainder.text);
  assert.equal(remainder.json.releasedUgx, 4000);
});
