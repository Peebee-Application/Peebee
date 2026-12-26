import { randomUUID } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { setup, type Json } from "./test-harness.js";
import { publicName } from "./clarion-engagement.js";

async function liveCause(commentPolicy?: "public" | "supporters_only") {
  const t = await setup();
  const admin = await t.mkUser("admin1", "admin");
  const creator = await t.mkUser("creator", "customer", "Amina Nakato");
  const donor = await t.mkUser("donor", "customer", "Joseph Okello");
  const neighbour = await t.mkUser("neighbour", "customer", "Sarah Namuli");
  await t.configure(admin, { enabled: true, moderation: { reviewFirstPosts: 0 }, causes: { enabled: true } });
  const ch = await t.call("/channels", { token: creator, body: { handle: "amina", displayName: "Lakeshore Neighbours", ageConfirmed: true } });
  assert.equal(ch.status, 201, ch.text);
  const made = await t.call("/creator/causes", { token: creator, body: { title: "Clean up Kigungu beach", story: "Gloves, sacks and a skip for a Saturday sweep of the beach by the landing site.", goalUgx: 1_000_000, days: 30, ...(commentPolicy ? { commentPolicy } : {}) } });
  assert.equal(made.status, 201, made.text);
  const cause = made.json.cause as Json;
  await t.call(`/creator/causes/${cause.id}/submit`, { token: creator });
  await t.call(`/admin/channels/causes/${cause.id}/review`, { method: "POST", token: admin, body: { decision: "approve" } });
  return { ...t, admin, creator, donor, neighbour, cause };
}

test("clarion engagement: likes, shares and public comments", async () => {
  const w = await liveCause();
  assert.equal(w.cause.commentPolicy, "public", "new calls default to anyone on Peebee");
  const base = `/clarion/engagement/cause/${w.cause.id}`;

  const guest = await w.call(base);
  assert.equal(guest.status, 200, guest.text);
  assert.deepEqual({ likes: guest.json.engagement.likes, comments: guest.json.engagement.comments, shares: guest.json.engagement.shares, canComment: guest.json.engagement.canComment }, { likes: 0, comments: 0, shares: 0, canComment: false });

  assert.equal((await w.call(`${base}/like`)).status, 401, "likes need a Peebee account");
  const liked = await w.call(`${base}/like`, { token: w.neighbour });
  assert.deepEqual(liked.json, { liked: true, likes: 1 });
  assert.deepEqual((await w.call(`${base}/like`, { token: w.neighbour })).json, { liked: false, likes: 0 }, "a second tap takes the like back");
  await w.call(`${base}/like`, { token: w.neighbour });

  assert.equal((await w.call(`${base}/share`, { method: "POST" })).json.shares, 1, "guests can share");
  assert.equal((await w.call(`/clarion/engagement/cause/${w.cause.slug}/share`, { method: "POST", token: w.donor })).json.shares, 2, "found by slug too");

  assert.equal((await w.call(`${base}/comments`, { body: { body: "Count me in" } })).status, 401);
  assert.equal((await w.call(`${base}/comments`, { token: w.neighbour, body: { body: "   " } })).json.error, "invalid_body");
  const posted = await w.call(`${base}/comments`, { token: w.neighbour, body: { body: "Can we join with the kids?" } });
  assert.equal(posted.status, 201, posted.text);
  assert.equal(posted.json.comment.authorName, "Sarah N.");
  assert.equal(posted.json.comment.badge, null);

  const mine = (await w.call(base, { token: w.neighbour })).json.engagement;
  assert.deepEqual({ likes: mine.likes, comments: mine.comments, shares: mine.shares, liked: mine.liked, canComment: mine.canComment }, { likes: 1, comments: 1, shares: 2, liked: true, canComment: true });
  const list = await w.call(`${base}/comments`);
  assert.equal(list.json.comments.length, 1);
  assert.equal(list.json.comments[0].body, "Can we join with the kids?");
  assert.equal((await w.call("/clarion/engagement/cause/nope")).status, 404);
  assert.equal((await w.call(`/clarion/engagement/bogus/${w.cause.id}`)).status, 404);
});

test("clarion engagement: supporters-only comments", async () => {
  const w = await liveCause("supporters_only");
  assert.equal(w.cause.commentPolicy, "supporters_only");
  const base = `/clarion/engagement/cause/${w.cause.id}`;

  const blocked = await w.call(`${base}/comments`, { token: w.neighbour, body: { body: "Hello" } });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.json.error, "comments_supporters_only");
  assert.equal((await w.call(base, { token: w.neighbour })).json.engagement.canComment, false);
  assert.equal((await w.call(`${base}/like`, { token: w.neighbour })).json.liked, true, "likes stay open to everyone signed in");

  const own = await w.call(`${base}/comments`, { token: w.creator, body: { body: "See you Saturday at 7." } });
  assert.equal(own.status, 201, "the creator can always comment");
  assert.equal(own.json.comment.creator, true);

  await w.fund("donor", 20_000);
  const gift = await w.call(`/public/causes/${w.cause.slug}/donate`, { token: w.donor, body: { requestKey: randomUUID(), amountUgx: 10_000, method: "wallet", name: "Joseph" } });
  assert.equal(gift.json.status, "successful", gift.text);
  assert.equal((await w.call(base, { token: w.donor })).json.engagement.canComment, true);
  const donated = await w.call(`${base}/comments`, { token: w.donor, body: { body: "Donated. Happy to help our lake shore." } });
  assert.equal(donated.status, 201, donated.text);
  assert.equal(donated.json.comment.badge, "Donated");

  const read = await w.call(`${base}/comments`);
  assert.equal(read.status, 200, "restricted comments are still readable");
  assert.equal(read.json.comments.length, 2);

  // The creator can open comments to everyone, and that is not a material edit.
  const opened = await w.call(`/creator/causes/${w.cause.id}`, { method: "PATCH", token: w.creator, body: { commentPolicy: "public" } });
  assert.equal(opened.json.cause.commentPolicy, "public");
  assert.equal(opened.json.cause.status, "live");
  assert.equal((await w.call(`${base}/comments`, { token: w.neighbour, body: { body: "Thank you!" } })).status, 201);
});

test("clarion engagement: public names", () => {
  assert.equal(publicName("Amina Nakato"), "Amina N.");
  assert.equal(publicName("Brian"), "Brian");
  assert.equal(publicName(""), "Peebee member");
});
