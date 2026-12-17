import test from "node:test";
import assert from "node:assert/strict";
import { setup, addVideo, type Json } from "./test-harness.js";

/** A creator with a channel, a store run by someone else with two items, a restaurant, and a live cause. */
async function world() {
  const t = await setup();
  const admin = await t.mkUser("admin1", "admin");
  const creator = await t.mkUser("creator", "customer", "Amina Nakato");
  const fan = await t.mkUser("fan", "customer", "Joseph Okello");
  const seller = await t.mkUser("seller", "customer", "Sarah Namubiru");
  await t.configure(admin, { enabled: true, moderation: { reviewFirstPosts: 0 }, live: { enabled: true } });
  const ch = await t.call("/channels", { token: creator, body: { handle: "amina", displayName: "Amina's Kitchen", ageConfirmed: true } });
  assert.equal(ch.status, 201, ch.text);
  await t.client.execute("INSERT INTO merchants (id, legal_name, display_name, business_kind, status, environment) VALUES ('m_seller', 'Shop Ltd', 'Shop', 'business', 'active', 'sandbox')");
  await t.client.execute("INSERT INTO merchant_members (merchant_id, user_id, role, status) VALUES ('m_seller', 'seller', 'owner', 'active')");
  assert.equal((await t.call("/merchants/me/store", { token: seller, body: { name: "SneakerHub", category: "stores", sub_category: "fashion", address: "Kampala" } })).status, 200);
  const item = async (title: string, price: number) => {
    const r = await t.call("/merchants/me/store/items", { token: seller, body: { title, description: "", category_name: "Shoes", images: ["https://example.com/a.jpg"], price, inventory_quantity: 5, show_in_app: true, show_in_shop: true } });
    assert.equal(r.status, 201, r.text);
    return r.json.productId as string;
  };
  const a = await item("Canvas sneakers", 85000);
  const b = await item("Retro runners", 140000);
  await t.client.execute("INSERT INTO restaurants (id, owner_id, name, status, environment) VALUES ('rest1', 'seller', 'Mama Rose Kitchen', 'active', 'sandbox')");
  await t.client.execute("INSERT INTO menu_items (id, restaurant_id, name, price, available) VALUES ('dish1', 'rest1', 'Chicken pilau', 12000, 1)");
  const video = await addVideo(t.client, "creator");
  const post = await t.call("/posts", { token: creator, body: { publisherType: "channel", publisherId: ch.json.channel.id, type: "video", videoAssetId: video, caption: "Weekend picks", publish: true } });
  assert.equal(post.status, 201, post.text);
  return { ...t, admin, creator, fan, seller, channelId: ch.json.channel.id as string, a, b, postId: post.json.post.id as string };
}

const put = (w: Awaited<ReturnType<typeof world>>, path: string, token: string, items: Json[]) => w.call(path, { method: "PUT", token, body: { items } });

test("attach to stream: any seller's items, up to the admin's max, shown to viewers with the right button", async () => {
  const w = await world();
  const config = await w.call("/channels/config");
  assert.deepEqual(config.json.attachments, { maxStreamAttachments: 2, productCtaLabel: "buy", attachableSellerScope: "any", allowPrivateCircles: false });

  const picker = await w.call("/creator/attachables", { token: w.creator });
  assert.equal(picker.status, 200, picker.text);
  const kinds = new Set((picker.json.items as Json[]).map((i) => i.itemType));
  assert.ok(kinds.has("product") && kinds.has("dish"), "another seller's products and dishes are listed");
  assert.equal((picker.json.items as Json[]).find((i) => i.itemType === "dish")!.ctaLabel, "Order");
  assert.deepEqual(((await w.call("/creator/attachables?category=food&q=pilau", { token: w.creator })).json.items as Json[]).map((i) => i.title), ["Chicken pilau"]);

  const three = await put(w, `/posts/${w.postId}/attachments`, w.creator, [{ type: "product", id: w.a }, { type: "product", id: w.b }, { type: "dish", id: "dish1" }]);
  assert.equal(three.status, 422);
  assert.equal(three.json.error, "too_many_attachments");
  assert.equal((await put(w, `/posts/${w.postId}/attachments`, w.fan, [{ type: "product", id: w.a }])).status, 403, "only the author");
  const circle = await put(w, `/posts/${w.postId}/attachments`, w.creator, [{ type: "circle", id: "c1" }]);
  assert.equal(circle.json.error, "private_circles_off");

  const saved = await put(w, `/posts/${w.postId}/attachments`, w.creator, [{ type: "dish", id: "dish1" }, { type: "product", id: w.a }]);
  assert.equal(saved.status, 200, saved.text);
  assert.deepEqual((saved.json.attachments as Json[]).map((i) => [i.itemType, i.ctaLabel]), [["dish", "Order"], ["product", "Buy"]]);

  const feed = (await w.call("/spotlight/feed", { token: w.fan })).json.posts as Json[];
  const shown = feed.find((p) => p.id === w.postId)!.attachments as Json[];
  assert.deepEqual(shown.map((i) => i.title), ["Chicken pilau", "Canvas sneakers"]);
  assert.equal(shown[1]!.targetUrl, `/product/${w.a}`);
  assert.ok(shown.every((i) => i.title && i.subtitle && i.itemId && i.itemType && i.ctaLabel && i.targetUrl));

  // The admin changes the rules: product button and the limit follow at once.
  const rules = await w.call("/admin/channels/attachments", { method: "PUT", token: w.admin, body: { productCtaLabel: "add_to_cart", maxStreamAttachments: 1 } });
  assert.equal(rules.status, 200, rules.text);
  assert.equal(rules.json.rules.maxStreamAttachments, 1);
  const after = (await w.call(`/posts/${w.postId}`, { token: w.fan })).json.post.attachments as Json[];
  assert.equal(after.length, 1, "never more than the current max");
  assert.equal((await put(w, `/posts/${w.postId}/attachments`, w.creator, [{ type: "product", id: w.a }, { type: "product", id: w.b }])).json.error, "too_many_attachments");
  assert.equal((await put(w, `/posts/${w.postId}/attachments`, w.creator, [{ type: "product", id: w.b }])).json.attachments[0].ctaLabel, "Add to cart");
  assert.equal((await w.call("/admin/channels/attachments", { method: "PUT", token: w.admin, body: { maxStreamAttachments: 50 } })).json.rules.maxStreamAttachments, 10, "clamped to 10");

  // Only their own: someone else's product is refused and left out of the picker.
  await w.call("/admin/channels/attachments", { method: "PUT", token: w.admin, body: { attachableSellerScope: "own" } });
  assert.equal((await put(w, `/posts/${w.postId}/attachments`, w.creator, [{ type: "product", id: w.a }])).json.error, "attachment_not_yours");
  assert.ok(!((await w.call("/creator/attachables", { token: w.creator })).json.items as Json[]).some((i) => i.itemType === "product"));

  assert.equal((await put(w, `/posts/${w.postId}/attachments`, w.creator, [])).json.attachments.length, 0, "an empty list clears them");
});

test("attach to stream: the host changes items during a live and viewers see it on the next poll", async () => {
  const w = await world();
  const s = await w.call("/live/start", { token: w.creator, body: { publisherType: "channel", publisherId: w.channelId, title: "Market morning" } });
  assert.equal(s.status, 200, s.text);
  const id = s.json.live.id as string;
  await w.call(`/live/${id}/go`, { token: w.creator, method: "POST" });
  assert.equal((await put(w, `/live/${id}/attachments`, w.fan, [{ type: "product", id: w.a }])).status, 403);
  assert.equal((await put(w, `/live/${id}/attachments`, w.creator, [{ type: "product", id: w.a }])).status, 200);
  assert.deepEqual(((await w.call(`/live/${id}/state`, { token: w.fan })).json.attachments as Json[]).map((i) => i.itemId), [w.a]);
  await put(w, `/live/${id}/attachments`, w.creator, [{ type: "product", id: w.b }, { type: "dish", id: "dish1" }]);
  assert.deepEqual(((await w.call(`/live/${id}/state`, { token: w.fan })).json.attachments as Json[]).map((i) => i.ctaLabel), ["Buy", "Order"]);
  await w.call(`/live/${id}/end`, { token: w.creator, method: "POST" });
  assert.equal((await put(w, `/live/${id}/attachments`, w.creator, [])).json.error, "live_ended");
});
