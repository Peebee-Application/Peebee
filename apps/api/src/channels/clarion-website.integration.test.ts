import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./test-harness.js";

test("Clarion footer links persist through Admin settings, are public, and require permission", async () => {
  const t = await setup();
  const admin = await t.mkUser("admin1", "admin");
  const customer = await t.mkUser("viewer");
  const initial = await t.call("/channels/config");
  assert.deepEqual(initial.json.website, { facebookUrl: "", instagramUrl: "", youtubeUrl: "", playStoreUrl: "", appStoreUrl: "" });
  const website = { facebookUrl: "https://www.facebook.com/example", instagramUrl: "https://www.instagram.com/example/", youtubeUrl: "https://www.youtube.com/@example", playStoreUrl: "https://play.google.com/store/apps/details?id=example", appStoreUrl: "https://apps.apple.com/app/example/id123" };
  assert.equal((await t.call("/admin/channels/config", { method: "PUT", token: customer, body: { website } })).status, 403);
  assert.equal((await t.call("/admin/channels/config", { method: "PUT", token: admin, body: { website } })).status, 200);
  assert.deepEqual((await t.call("/admin/channels/config", { token: admin })).json.config.website, website);
  assert.deepEqual((await t.call("/channels/config")).json.website, website);
  const log = await t.client.execute("SELECT COUNT(*) AS n FROM admin_activity_log WHERE action = 'channels.config.update'");
  assert.equal(Number(log.rows[0]!.n), 1);
  await t.call("/admin/channels/config", { method: "PUT", token: admin, body: { website: { facebookUrl: "javascript:alert(1)", instagramUrl: "https://user:pass@example.com", youtubeUrl: "" } } });
  const cleared = (await t.call("/channels/config")).json.website;
  assert.equal(cleared.facebookUrl, ""); assert.equal(cleared.instagramUrl, ""); assert.equal(cleared.youtubeUrl, "");
  assert.equal(cleared.playStoreUrl, website.playStoreUrl, "partial updates preserve other links");
});
