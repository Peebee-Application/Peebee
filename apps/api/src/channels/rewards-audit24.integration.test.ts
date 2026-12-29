import assert from "node:assert/strict";
import test from "node:test";
import { setup } from "./test-harness.js";
import { rewardsSummary, settleAdShare } from "./rewards.js";

async function seedWorld() {
  const t = await setup();
  const admin = await t.mkUser("admin1", "admin");
  const creator = await t.mkUser("creator", "customer", "Amina Nakato");
  await t.configure(admin, { enabled: true, moderation: { reviewFirstPosts: 0 }, rewards: { adShareEnabled: true } });
  const ch = await t.call("/channels", { token: creator, body: { handle: "amina", displayName: "Amina's Kitchen", bio: "Cooking", ageConfirmed: true } });
  assert.equal(ch.status, 201, ch.text);
  await t.client.execute("INSERT INTO ad_campaigns (id, advertiser_name, name, status, environment) VALUES ('cmp1', 'A', 'N', 'active', 'sandbox')");
  await t.client.execute("INSERT INTO ad_creatives (id, campaign_id, media_url, status) VALUES ('crv1', 'cmp1', 'https://ads.example.com/a.mp4', 'approved')");
  return { ...t, admin, creator };
}

test("STU-DA01: two 1,500 milli-UGX batches conserve 3,000 milli-UGX via durable carry", async () => {
  const w = await seedWorld();

  await w.client.execute(
    "INSERT INTO ad_events (id, serve_id, event, campaign_id, creative_id, creator_id, viewer_key, cost_milli, creator_share_milli, environment) VALUES ('e1', 's1', 'impression', 'cmp1', 'crv1', 'creator', 'v', 3000, 1500, 'sandbox')"
  );
  assert.equal(await settleAdShare("creator"), 1);
  const s1 = await rewardsSummary("creator");
  assert.equal(s1.adShareCarryMilli, 500);
  assert.equal(s1.adSharePendingMilli, 0);
  assert.equal(s1.adShareCarryPolicy, "carry_forward");
  assert.equal(await settleAdShare("creator"), 0, "repeat settlement is idempotent");

  await w.client.execute(
    "INSERT INTO ad_events (id, serve_id, event, campaign_id, creative_id, creator_id, viewer_key, cost_milli, creator_share_milli, environment) VALUES ('e2', 's2', 'impression', 'cmp1', 'crv1', 'creator', 'v', 3000, 1500, 'sandbox')"
  );
  assert.equal(await settleAdShare("creator"), 2, "500 carry + 1,500 new = 2,000 milli-UGX = 2 UGX");
  const s2 = await rewardsSummary("creator");
  assert.equal(s2.adShareCarryMilli, 0);
  const earnings = await w.call("/creator/earnings", { token: w.creator });
  assert.equal(earnings.json.availableUgx, 3, "exact 3 UGX conserved across two 1,500 milli-UGX batches");
});

test("STU-DA01: sub-UGX events stay pending until combined with carry >= 1,000 milli-UGX and concurrent settle never double-credits", async () => {
  const w = await seedWorld();

  await w.client.execute(
    "INSERT INTO ad_events (id, serve_id, event, campaign_id, creative_id, creator_id, viewer_key, cost_milli, creator_share_milli, environment) VALUES ('e1', 's1', 'impression', 'cmp1', 'crv1', 'creator', 'v', 1000, 600, 'sandbox')"
  );
  assert.equal(await settleAdShare("creator"), 0);
  assert.equal((await rewardsSummary("creator")).adSharePendingMilli, 600);

  await w.client.execute(
    "INSERT INTO ad_events (id, serve_id, event, campaign_id, creative_id, creator_id, viewer_key, cost_milli, creator_share_milli, environment) VALUES ('e2', 's2', 'impression', 'cmp1', 'crv1', 'creator', 'v', 1000, 500, 'sandbox')"
  );
  const results = await Promise.all([settleAdShare("creator"), settleAdShare("creator")]);
  assert.equal(results.reduce((a, b) => a + b, 0), 1);
  assert.equal((await rewardsSummary("creator")).adShareCarryMilli, 100);
  assert.equal((await rewardsSummary("creator")).adSharePendingMilli, 0);
});
