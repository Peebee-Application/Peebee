import { randomUUID } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { setup, type Json } from "./test-harness.js";

async function world() {
  const t = await setup();
  const admin = await t.mkUser("admin1", "admin");
  const creator = await t.mkUser("creator", "customer", "Amina Nakato");
  const fan = await t.mkUser("fan", "customer", "Joseph Okello");
  await t.configure(admin, { enabled: true, moderation: { reviewFirstPosts: 0 } });
  const ch = await t.call("/channels", { token: creator, body: { handle: "amina", displayName: "Amina Cleans", bio: "Beach clean-ups", ageConfirmed: true } });
  assert.equal(ch.status, 201, ch.text);
  await t.configure(admin, { causes: { enabled: true, requireApproval: false, updatesEnabled: true } });
  return { ...t, admin, creator, fan };
}

const story = "Kigungu beach is covered in plastic. We are buying gloves, sacks and a skip so volunteers can clean it every month.";
const media = (n: number) => "/v1/public/media/channels/creator/pic" + n + ".webp";

test("clarion updates: milestones, photo, video and gallery updates, and emoji reactions", async () => {
  const w = await world();
  const created = await w.call("/creator/causes", { token: w.creator, body: { title: "Clean up Kigungu beach", story, goalUgx: 1_000_000, days: 30, milestones: { mode: "both", percents: [50, 25, 25, 140], amounts: [300_000, 5_000_000] } } });
  assert.equal(created.status, 201, created.text);
  const cause = created.json.cause as Json;
  assert.deepEqual(cause.milestones, { mode: "both", percents: [25, 50], amounts: [300_000] }, "cleaned: no duplicates, nothing over 100% or above the goal");
  const submitted = await w.call("/creator/causes/" + cause.id + "/submit", { token: w.creator });
  if (submitted.json.cause?.status !== "live") {
    assert.equal((await w.call("/admin/channels/causes/" + cause.id + "/review", { method: "POST", token: w.admin, body: { decision: "approve" } })).status, 200);
  }

  const empty = await w.call("/public/clarion/cause/" + cause.slug + "/updates");
  assert.equal(empty.status, 200, empty.text);
  assert.deepEqual(empty.json.updates, []);
  assert.ok(empty.json.reactions.includes("🌿"), "a beach clean-up gets nature emoji");
  assert.equal(empty.json.canPost, false);
  assert.equal((await w.call("/public/clarion/petition/x/updates")).status, 404);

  // Only the creator posts.
  const post = (token: string, body: Json) => w.call("/creator/clarion/cause/" + cause.id + "/updates", { token, body });
  assert.equal((await post(w.fan, { kind: "announcement", title: "Hi there" })).status, 404);
  assert.equal((await post(w.creator, { kind: "media", title: "Walkthrough" })).json.error, "invalid_media");
  assert.equal((await post(w.creator, { kind: "gallery", title: "Pics", media: [{ mediaType: "image", path: media(1) }] })).json.error, "invalid_media");
  assert.equal((await post(w.creator, { kind: "gallery", title: "Pics", media: [{ mediaType: "image", path: "https://evil.example/x.png" }, { mediaType: "image", path: media(2) }] })).json.error, "invalid_media");
  assert.equal((await post(w.creator, { kind: "announcement", title: "Saturday clean-up", body: "7 a.m. at the landing site." })).status, 201);
  assert.equal((await post(w.creator, { kind: "media", title: "Site walkthrough", body: "Where the skip goes.", mediaPath: media(9), mediaType: "video", mediaDurationSec: 42 })).status, 201);
  const gallery = await post(w.creator, { kind: "gallery", title: "Clean-up day in pictures", body: "Photos and clips.", media: [
    { mediaType: "image", path: media(1), caption: "Nets stacked and tied" },
    { mediaType: "video", path: media(2), caption: "Sorting plastic", durationSec: 42 },
    { mediaType: "image", path: media(3) },
  ] });
  assert.equal(gallery.status, 201, gallery.text);

  // A donation crosses 25% and the UGX 300,000 milestone.
  await w.fund("fan", 400_000);
  const gift = await w.call("/public/causes/" + cause.slug + "/donate", { token: w.fan, body: { requestKey: randomUUID(), amountUgx: 320_000, method: "wallet", name: "Joseph" } });
  assert.equal(gift.json.status, "successful", gift.text);

  const list = await w.call("/public/clarion/cause/" + cause.id + "/updates", { token: w.creator });
  assert.equal(list.json.canPost, true);
  const ups = list.json.updates as Json[];
  assert.deepEqual(ups.filter((u) => u.kind === "milestone").map((u) => u.milestoneLabel).sort(), ["25% Goal Reached", "UGX 300,000 Raised"]);
  assert.equal(ups[0]!.kind, "milestone", "milestones lead the timeline");
  const g = ups.find((u) => u.kind === "gallery")!;
  assert.equal(g.media.length, 3);
  assert.equal(g.media[0].caption, "Nets stacked and tied");
  assert.equal(g.media[1].mediaType, "video");
  assert.equal(g.media[1].durationSec, 42);
  assert.ok(String(g.media[0].url).endsWith(media(1)));
  const v = ups.find((u) => u.kind === "media")!;
  assert.equal(v.mediaType, "video");
  assert.equal(v.mediaDurationSec, 42);

  // Reactions toggle, per update and per gallery photo.
  const react = (token: string, targetType: string, targetId: string, emoji: string) => w.call("/clarion/reactions", { token, body: { targetType, targetId, emoji } });
  assert.equal((await w.call("/clarion/reactions", { body: { targetType: "update", targetId: g.id, emoji: "👍" } })).status, 401);
  assert.equal((await react(w.fan, "update", g.id, "🍕")).json.error, "invalid_reaction");
  assert.equal((await react(w.fan, "update", g.id, "📚")).json.error, "invalid_reaction", "education emoji do not belong on a beach clean-up");
  assert.equal((await react(w.fan, "update", "nope", "👍")).status, 404);
  assert.deepEqual((await react(w.fan, "update", g.id, "❤️")).json, { reacted: true, reactions: [{ emoji: "❤️", count: 1 }], mine: ["❤️"] });
  await react(w.creator, "update", g.id, "❤️");
  assert.deepEqual((await react(w.fan, "media", g.media[1].id, "🌿")).json.mine, ["🌿"]);
  const again = await w.call("/public/clarion/cause/" + cause.slug + "/updates", { token: w.fan });
  const g2 = (again.json.updates as Json[]).find((u) => u.id === g.id)!;
  assert.deepEqual(g2.reactions, [{ emoji: "❤️", count: 2 }]);
  assert.deepEqual(g2.mine, ["❤️"]);
  assert.deepEqual(g2.media[1].reactions, [{ emoji: "🌿", count: 1 }]);
  assert.deepEqual((await react(w.fan, "update", g.id, "❤️")).json, { reacted: false, reactions: [{ emoji: "❤️", count: 1 }], mine: [] }, "tapping again takes it back");
  const ms = ups.find((u) => u.kind === "milestone")!;
  assert.equal((await react(w.fan, "update", ms.id, "🎉")).json.reacted, true, "milestones can be celebrated");
});

test("clarion updates: a missing migration answers 503, never a crash", async () => {
  const t = await setup();
  await t.client.execute("DROP TABLE clarion_update_reactions");
  const admin = await t.mkUser("admin1", "admin");
  const creator = await t.mkUser("creator");
  await t.configure(admin, { enabled: true, causes: { enabled: true, requireApproval: false } });
  await t.call("/channels", { token: creator, body: { handle: "amina", displayName: "Amina", ageConfirmed: true } });
  const cause = (await t.call("/creator/causes", { token: creator, body: { title: "Clean up Kigungu beach", story, goalUgx: 1_000_000, days: 30 } })).json.cause as Json;
  assert.equal((await t.call("/public/clarion/cause/" + cause.id + "/updates", { token: creator })).status, 503);
});
