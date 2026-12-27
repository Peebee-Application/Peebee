import test from "node:test";
import assert from "node:assert/strict";
import { addVideo, setup } from "./test-harness.js";
import { namesMatch } from "./kyc.js";
import { ownMediaPath } from "./media.js";
import { cloudinaryAdapter } from "../video/adapters/cloudinary.js";
import { isPrivateHost } from "../video/url-guard.js";

test("Audit 24 unit guards: namesMatch, ownMediaPath, Cloudinary overwrite=false, IPv6 SSRF", async () => {
  // 24.3: namesMatch rejects token duplication and single-token bypass
  assert.equal(namesMatch("John John", "John Doe"), false);
  assert.equal(namesMatch("John", "John Doe"), false);
  assert.equal(namesMatch("John Doe", "John Doe"), true);
  assert.equal(namesMatch("Jane Doe John", "John Doe"), true);

  // 24.5: ownMediaPath enforces owner prefix and media kind when provided
  assert.equal(ownMediaPath("/v1/public/media/channels/u1/img_1.jpg", "u1"), "/v1/public/media/channels/u1/img_1.jpg");
  assert.equal(ownMediaPath("/v1/public/media/channels/u2/img_1.jpg", "u1"), null);
  assert.equal(ownMediaPath("/v1/public/media/channels/u1/img_1.jpg", "u1", "image"), "/v1/public/media/channels/u1/img_1.jpg");
  assert.equal(ownMediaPath("/v1/public/media/channels/u1/aud_1.mp3", "u1", "image"), null);
  assert.equal(ownMediaPath("/v1/public/media/channels/u1/aud_1.mp3", "u1", "audio"), "/v1/public/media/channels/u1/aud_1.mp3");
  assert.equal(ownMediaPath("/v1/public/media/channels/u1/img_1.jpg", "u1", "audio"), null);

  // 24.7: Cloudinary direct upload signs overwrite=false
  const upload = await cloudinaryAdapter.createUpload!(
    { cloudName: "demo", apiKey: "k", apiSecret: "s" },
    { maxDurationSeconds: 180, protectedPlayback: false }
  );
  assert.equal(upload.fields?.overwrite, "false");

  // 24.7: IPv6 NAT64 / multicast / v4-compatible ranges blocked
  assert.equal(isPrivateHost("[64:ff9b::127.0.0.1]"), true);
  assert.equal(isPrivateHost("[ff02::1]"), true);
  assert.equal(isPrivateHost("[::127.0.0.1]"), true);
});

test("Audit 24 integration: causes approval, escrow lock, goal lock, payout custody, bank settle, paywall, premiere, live & ads", async () => {
  const { client, call, mkUser, fund } = await setup();
  const admin = await mkUser("a1", "admin");
  const creator = await mkUser("c1");
  const viewer = await mkUser("v1");
  const attacker = await mkUser("v2");

  // Enable Channels, Monetization, Causes, KYC, Withdrawals, Live, Video (mock), and Ads
  await call("/admin/video/config", { method: "PUT", token: admin, body: { enabled: true, platformProvider: "mock", byoEnabled: true } });
  await call("/admin/ads/config", { method: "PUT", token: admin, body: { enabled: true, prerollEnabled: true, viewerCapPerHour: 1, maxAdsPerView: 1, creatorSharePercent: 55 } });
  await call("/admin/channels/config", {
    method: "PUT",
    token: admin,
    body: {
      enabled: true,
      moderation: { reviewFirstPosts: 0 },
      monetization: { enabled: true, memberships: true, payPerView: true, tips: true, gifts: true, earningsToWalletEnabled: true },
      causes: { enabled: true, requireApproval: true, reviewEditsAfterApproval: true, allowAllOrNothing: true, allowWalletPayment: true, allowCardPayment: true, holdDays: 0 },
      kyc: { required: true, withdrawalsEnabled: true, minWithdrawUgx: 5000, maxWithdrawUgx: 1000000, dailyCapUgx: 500000, payoutAccountCooldownDays: 0 },
      live: { enabled: true, broadcastsEnabled: true, premieresEnabled: true, minLeadMinutes: 1 },
      rewards: { enabled: true, countAnonymousViews: true, qualifiedViewSeconds: 10, qualifiedViewsPerViewerPerHour: 1, minCashoutPoints: 100 },
    },
  });

  // Open creator channel
  const chRes = await call("/channels", { token: creator, body: { handle: "studio_a24", displayName: "Studio A24", ageConfirmed: true } });
  assert.equal(chRes.status, 201, JSON.stringify(chRes.json));
  const channelId = chRes.json.channel.id as string;

  // --- 24.1: Causes rejected cannot self-publish & live all_or_nothing goal cannot lower ---
  const cauRes = await call("/creator/causes", {
    token: creator,
    body: { title: "Community Clinic Roof", story: "Replacing the leaking roof at our local health clinic before rainy season.", goalUgx: 500000, days: 10, fundingMode: "all_or_nothing" },
  });
  assert.equal(cauRes.status, 201);
  assert.equal(cauRes.json.cause.status, "live", "Clarion immediate launch preserved");
  const causeId = cauRes.json.cause.id as string;
  const causeSlug = cauRes.json.cause.slug as string;

  // Material edit routes to review -> Admin rejects -> creator submitting again must go to submitted, NOT live
  const matEdit = await call(`/creator/causes/${causeId}`, {
    method: "PATCH",
    token: creator,
    body: { story: "Updated story: replacing the leaking roof and gutters at our local health clinic before rainy season." },
  });
  assert.equal(matEdit.status, 200);
  assert.equal(matEdit.json.cause.status, "submitted");
  const rej = await call(`/admin/channels/causes/${causeId}/review`, { token: admin, body: { decision: "reject", reason: "Need budget breakdown" } });
  assert.equal(rej.status, 200);
  const resubmit = await call(`/creator/causes/${causeId}/submit`, { token: creator });
  assert.equal(resubmit.status, 200);
  assert.equal(resubmit.json.cause.status, "submitted", "rejected cause must never self-publish directly to live");

  // Admin approves cause -> now live
  const appr = await call(`/admin/channels/causes/${causeId}/review`, { token: admin, body: { decision: "approve" } });
  assert.equal(appr.status, 200);

  // Lowering live all_or_nothing goal must be rejected
  const lower = await call(`/creator/causes/${causeId}`, { method: "PATCH", token: creator, body: { goalUgx: 200000 } });
  assert.equal(lower.status, 409, "live all_or_nothing goal cannot be lowered");
  assert.equal(lower.json.error, "goal_locked");

  // Fund viewer wallet and make two anonymous donations -> repeat must be false (no anonymous correlation)
  await fund("v1", 500000);
  await fund("v2", 500000);
  for (let i = 0; i < 2; i++) {
    const don = await call(`/public/causes/${causeSlug}/donate`, {
      token: viewer,
      body: { amountUgx: 25000, method: "wallet", anonymous: true },
    });
    assert.equal(don.status, 201, JSON.stringify(don.json));
  }
  const pubCause = await call(`/public/causes/${causeSlug}`);
  assert.equal(pubCause.status, 200);
  assert.equal(pubCause.json.cause.donors.every((d: { repeat: boolean }) => d.repeat === false), true, "anonymous donors must not be correlated");

  // Admin refund-all sets refunding_at and refunds donors; releaseCause cannot race/release after refund-all
  const refAll = await call(`/admin/channels/causes/${causeId}/refund-all`, { token: admin, body: { reason: "Audit test refund" } });
  assert.equal(refAll.status, 200);
  assert.equal(refAll.json.refunded, 2);
  const relAfter = await call(`/creator/causes/${causeId}/release`, { method: "POST", token: creator });
  assert.equal(relAfter.status, 409, JSON.stringify(relAfter.json));

  // --- 24.5: Paywall on like/vote & Premiere early-playback blocked via /video/assets/:id/playback ---
  // Create a locked PPV poll post
  const ppvPoll = await call("/posts", {
    token: creator,
    body: {
      publisherType: "channel",
      publisherId: channelId,
      type: "text",
      caption: "VIP poll",
      poll: { question: "Next topic?", options: ["A", "B"] },
      access: "pay_per_view",
      priceUgx: 5000,
      publish: true,
    },
  });
  assert.equal(ppvPoll.status, 201);
  const pollId = ppvPoll.json.post.id as string;
  assert.equal((await call(`/posts/${pollId}/like`, { token: attacker })).status, 403, "locked post cannot be liked");
  assert.equal((await call(`/posts/${pollId}/vote`, { token: attacker, body: { option: 0 } })).status, 403, "locked poll cannot be voted");

  // Create a ready mock video + scheduled premiere
  const vidId = await addVideo(client, "c1", { duration: 120 });
  const premPost = await call("/posts", {
    token: creator,
    body: { publisherType: "channel", publisherId: channelId, type: "video", caption: "Premiere Night", videoAssetId: vidId, publish: false },
  });
  assert.equal(premPost.status, 201);
  const premRes = await call("/airings/premiere", {
    token: creator,
    body: { postId: premPost.json.post.id, startsAt: new Date(Date.now() + 30 * 60_000).toISOString() },
  });
  assert.equal(premRes.status, 201, JSON.stringify(premRes.json));
  // Non-owner must NOT see videoAssetId in serialized post AND must be blocked on /video/assets/:id/playback
  const viewedPrem = await call(`/posts/${premPost.json.post.id}`, { token: attacker });
  assert.equal(viewedPrem.status, 200);
  assert.equal(viewedPrem.json.post.media.videoAssetId, null, "scheduled premiere must hide videoAssetId from non-authors");
  const directPlay = await call(`/video/assets/${vidId}/playback`, { token: attacker });
  assert.equal(directPlay.status, 403, "scheduled premiere must be blocked on /video/assets/:id/playback");
  assert.equal(directPlay.json.error, "premiere_not_started");

  // --- 24.6: Store Live bypass blocked on POST /v1/live/start ---
  const storeLiveBypass = await call("/live/start", { token: creator, body: { publisherType: "store", publisherId: "sto_fake", title: "Bypass" } });
  assert.equal(storeLiveBypass.status, 403);
  assert.equal(storeLiveBypass.json.error, "store_live_route_required");

  // --- 24.3: Creator withdrawal Idempotency-Key & Admin Bank Transfer Settlement ---
  // Approve creator KYC + credit earnings + add bank payout account
  await client.execute({
    sql: "INSERT INTO creator_kyc (user_id, full_name, id_type, id_number, date_of_birth, id_front_key, status, reviewed_at) VALUES (?, 'Studio Creator', 'national_id', 'CM12345678', '1995-01-01', 'kyc/c1/doc.jpg', 'approved', datetime('now'))",
    args: ["c1"],
  });
  await client.execute({
    sql: "INSERT INTO creator_balances (user_id, environment, available_ugx, lifetime_ugx) VALUES (?, 'sandbox', 100000, 100000) ON CONFLICT(user_id, environment) DO UPDATE SET available_ugx = 100000",
    args: ["c1"],
  });
  const acct = await call("/creator/payout-accounts", {
    token: creator,
    body: { type: "bank", bankName: "Stanbic Bank", accountNumber: "9030012345678", accountName: "Studio Creator" },
  });
  assert.equal(acct.status, 201, JSON.stringify(acct.json));
  const acctId = acct.json.account.id as string;

  // Idempotent withdrawal: same Idempotency-Key returns same withdrawalId without double debit
  const w1 = await call("/creator/withdrawals", {
    token: creator,
    headers: { "Idempotency-Key": "idem-wd-1" },
    body: { amountUgx: 40000, payoutAccountId: acctId },
  });
  assert.equal(w1.status, 201, JSON.stringify(w1.json));
  const w2 = await call("/creator/withdrawals", {
    token: creator,
    headers: { "Idempotency-Key": "idem-wd-1" },
    body: { amountUgx: 40000, payoutAccountId: acctId },
  });
  assert.equal(w2.status, 201);
  assert.equal(w2.json.withdrawalId, w1.json.withdrawalId, "duplicate Idempotency-Key must return same withdrawal");

  // Reusing same Idempotency-Key with a different amount must return 409 idempotency_conflict
  const wConflict = await call("/creator/withdrawals", {
    token: creator,
    headers: { "Idempotency-Key": "idem-wd-1" },
    body: { amountUgx: 50000, payoutAccountId: acctId },
  });
  assert.equal(wConflict.status, 409, "mismatched Idempotency-Key payload must fail with 409");
  assert.equal(wConflict.json.error, "idempotency_conflict");

  // Admin sees bank details and can fail & refund the bank withdrawal
  const adminWds = await call("/admin/channels/withdrawals", { token: admin });
  assert.equal(adminWds.status, 200);
  const wdRow = adminWds.json.withdrawals.find((x: { id: string }) => x.id === w1.json.withdrawalId);
  assert.equal(wdRow.provider, "bank_transfer");
  assert.equal(wdRow.accountNumber, "9030012345678");
  assert.equal(wdRow.accountName, "Studio Creator");

  const failSettle = await call(`/admin/channels/withdrawals/${w1.json.withdrawalId}/settle`, {
    token: admin,
    body: { decision: "failed", notes: "Account closed" },
  });
  assert.equal(failSettle.status, 200);
  assert.equal(failSettle.json.status, "failed");
  const balAfterRefund = (await client.execute({ sql: "SELECT available_ugx FROM creator_balances WHERE user_id = ? AND environment = 'sandbox'", args: ["c1"] })).rows[0] as Record<string, unknown>;
  assert.equal(Number(balAfterRefund.available_ugx), 100000, "failed bank withdrawal must restore creator balance");

  // --- 24.4: Ad pre-minting cap bypass blocked ---
  const camp = await call("/admin/ads/campaigns", {
    token: admin,
    body: { name: "Test Campaign", advertiserName: "Acme", pricingModel: "cpm", rateUgx: 10000, budgetUgx: 100000 },
  });
  assert.equal(camp.status, 201);
  const campId = camp.json.id as string;
  await call(`/admin/ads/campaigns/${campId}/creatives`, {
    token: admin,
    body: { kind: "image", mediaUrl: "https://cdn.example.com/ad.jpg", durationSeconds: 5, clickUrl: "https://acme.example.com" },
  });
  await call(`/admin/ads/campaigns/${campId}/status`, { method: "PUT", token: admin, body: { status: "active" } });

  // Pre-mint two serve tokens before firing any impression
  const d1 = await call(`/ads/decision?asset=${vidId}&slot=preroll`, { token: viewer });
  const d2 = await call(`/ads/decision?asset=${vidId}&slot=preroll`, { token: viewer });
  assert.ok(d1.json.ad?.token);
  assert.ok(d2.json.ad?.token);
  // Fire both impressions: maxAdsPerView = 1 so second impression must NOT record/charge
  await call(`/ads/e/${d1.json.ad.token}/impression`, { method: "POST" });
  await call(`/ads/e/${d2.json.ad.token}/impression`, { method: "POST" });
  const impCount = Number(((await client.execute({ sql: "SELECT COUNT(*) AS n FROM ad_events WHERE campaign_id = ? AND event = 'impression'", args: [campId] })).rows[0] as Record<string, unknown>).n);
  assert.equal(impCount, 1, "pre-minted serve tokens must not bypass maxAdsPerView/viewerCapPerHour");

  // --- Audit 24 Pass-2 regression checks ---
  // 1. PPV price_changed guard + retaining PPV unlock after switching post to members
  const ppvBadPrice = await call(`/posts/${pollId}/unlock`, { token: viewer, body: { expectedPriceUgx: 1000 } });
  assert.equal(ppvBadPrice.status, 409, "stale expectedPriceUgx must return 409 price_changed");
  assert.equal(ppvBadPrice.json.error, "price_changed");
  const ppvOk = await call(`/posts/${pollId}/unlock`, { token: viewer, body: { expectedPriceUgx: 5000 } });
  assert.equal(ppvOk.status, 200);
  await call(`/posts/${pollId}`, { method: "PATCH", token: creator, body: { access: "members" } });
  const afterSwitch = await call(`/posts/${pollId}`, { token: viewer });
  assert.equal(afterSwitch.status, 200);
  assert.equal(afterSwitch.json.post.locked, null, "prior PPV buyer must retain access after post switches to members");

  // 2. Protected video rejected in free broadcast & store broadcast blocked
  const protVid = await addVideo(client, "c1", { duration: 60, protectedVideo: true });
  const protBcast = await call("/airings/broadcast", {
    token: creator,
    body: { publisherType: "channel", publisherId: channelId, title: "Protected Leak Test", assetIds: [protVid], startsAt: new Date(Date.now() + 20 * 60_000).toISOString() },
  });
  assert.equal(protBcast.status, 400);
  assert.equal(protBcast.json.error, "protected_video_not_allowed");
  const storeBcast = await call("/airings/broadcast", {
    token: creator,
    body: { publisherType: "store", publisherId: "sto_fake", title: "Store Bypass", assetIds: [vidId], startsAt: new Date(Date.now() + 20 * 60_000).toISOString() },
  });
  assert.equal(storeBcast.status, 403);
  assert.equal(storeBcast.json.error, "store_live_route_required");

  // 3. Admin badge 404 on unknown channel & channel link label fallback to hostname + avatar IDOR blocked
  const badBadge = await call("/admin/channels/chn_missing/badge", { token: admin, body: { verified: true } });
  assert.equal(badBadge.status, 404);
  const patchedCh = await call("/channels/me", {
    method: "PATCH",
    token: creator,
    body: { avatarPath: "/v1/public/media/channels/v1/img_stolen.jpg", links: [{ label: "", url: "https://example.org/studio" }] },
  });
  assert.equal(patchedCh.status, 200);
  assert.equal(patchedCh.json.channel.avatarUrl, null, "other user avatarPath must be rejected");
  assert.equal(patchedCh.json.channel.links[0].label, "example.org", "blank link label must fall back to hostname");
});
