import assert from "node:assert/strict";
import test from "node:test";
import { addUser, anonymous, app, freshDatabase } from "../test-support/db.js";
import { invalidateSettingsCache, setPlatformEnvironment, setSetting } from "../lib/settings.js";
import { resetSchemaCache } from "../lib/schema.js";

test("product reviews need a delivered purchase, saved items are per customer, and both hide before the migration", async () => {
  const client = await freshDatabase();
  invalidateSettingsCache();
  await setPlatformEnvironment("live");
  await client.execute("INSERT INTO merchants (id, legal_name, display_name, status, environment) VALUES ('m1', 'Shop Ltd', 'Shop', 'active', 'live')");
  await client.execute("INSERT INTO stores (id, merchant_id, name, slug, category, status, environment, pro_tier, elite_tier) VALUES ('s1', 'm1', 'Shoreline', 'shoreline', 'stores', 'active', 'live', 'pro_live', 'elite')");
  await client.execute("INSERT INTO store_products (id, store_id, title, price, status) VALUES ('p1', 's1', 'Linen shirt', 85000, 'active'), ('p2', 's1', 'Other', 1000, 'active'), ('pd', 's1', 'Draft', 1000, 'draft')");
  const buyer = await addUser(client, "buyer");
  await client.execute("UPDATE users SET name = 'Amina Nakitto' WHERE id = 'buyer'");
  const other = await addUser(client, "other");
  const rider = await addUser(client, "rider", "rider");
  await client.execute("INSERT INTO lists (id, customer_id, title) VALUES ('l1', 'buyer', 'Shop'), ('l2', 'buyer', 'Shop'), ('l3', 'other', 'Shop')");
  await client.execute("INSERT INTO list_items (id, list_id, name, quantity, unit_price, source_product_id) VALUES ('i1', 'l1', 'Linen shirt', 1, 85000, 'p1'), ('i2', 'l2', 'Linen shirt', 1, 85000, 'p1'), ('i3', 'l3', 'Other', 1, 1000, 'p2')");
  await client.execute("INSERT INTO orders (id, list_id, customer_id, stage, environment) VALUES ('o_done', 'l1', 'buyer', 'Settle', 'live'), ('o_open', 'l2', 'buyer', 'Shop', 'live'), ('o_other', 'l3', 'other', 'Settle', 'live')");
  const as = (token: string, path: string, method = "GET", body?: object) => app.request(`/v1${path}`, {
    method, headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}),
  });

  // Public summary, empty at first; a guest has nothing to review.
  let res = await anonymous("/marketplace/products/p1/reviews");
  assert.equal(res.status, 200);
  let summary = await res.json() as any;
  assert.equal(summary.available, true);
  assert.equal(summary.ratingCount, 0);
  assert.equal(summary.eligibleOrderId, null);
  assert.equal((await anonymous("/marketplace/products/pd/reviews")).status, 404);
  assert.equal((await anonymous("/marketplace/products/missing/reviews")).status, 404);

  // Only a delivered order of this exact product counts.
  summary = await (await as(buyer, "/marketplace/products/p1/reviews")).json();
  assert.equal(summary.eligibleOrderId, "o_done");
  assert.equal((await as(buyer, "/marketplace/products/p1/review", "PUT", { orderId: "o_open", rating: 5 })).status, 403);
  assert.equal((await as(other, "/marketplace/products/p1/review", "PUT", { orderId: "o_other", rating: 5 })).status, 403);
  assert.equal((await as(other, "/marketplace/products/p1/review", "PUT", { orderId: "o_done", rating: 5 })).status, 403);
  assert.equal((await as(rider, "/marketplace/products/p1/review", "PUT", { orderId: "o_done", rating: 5 })).status, 403);
  assert.equal((await anonymous("/marketplace/products/p1/review", "PUT", { orderId: "o_done", rating: 5 })).status, 401);
  assert.equal((await as(buyer, "/marketplace/products/p1/review", "PUT", { orderId: "o_done", rating: 6 })).status, 400);
  assert.equal((await as(buyer, "/marketplace/products/p1/review", "PUT", { orderId: "o_done", rating: 5, comment: "Lovely" })).status, 200);
  assert.equal((await as(buyer, "/marketplace/products/p1/review", "PUT", { orderId: "o_done", rating: 4, comment: "Lovely fabric" })).status, 200);
  summary = await (await anonymous("/marketplace/products/p1/reviews")).json();
  assert.equal(summary.ratingCount, 1);
  assert.equal(summary.averageRating, 4);
  assert.deepEqual(summary.distribution, [0, 1, 0, 0, 0]);
  assert.equal(summary.reviews[0].authorName, "Amina");
  assert.equal(summary.reviews[0].comment, "Lovely fabric");
  assert.equal(summary.myReview, null);
  const text = JSON.stringify(summary);
  assert(!text.includes("Nakitto") && !text.includes("buyer") && !text.includes("elite") && !text.includes("pro_live"));

  // Saved items.
  assert.equal((await anonymous("/marketplace/products/p1/saved")).status, 401);
  assert.deepEqual(await (await as(buyer, "/marketplace/products/p1/saved")).json(), { available: true, saved: false });
  assert.equal((await as(buyer, "/marketplace/products/p1/saved", "PUT", { saved: true })).status, 200);
  assert.equal((await as(buyer, "/marketplace/products/p1/saved", "PUT", { saved: true })).status, 200);
  assert.equal((await as(buyer, "/marketplace/products/pd/saved", "PUT", { saved: true })).status, 404);
  assert.deepEqual(await (await as(buyer, "/marketplace/products/p1/saved")).json(), { available: true, saved: true });
  assert.deepEqual(await (await as(other, "/marketplace/products/p1/saved")).json(), { available: true, saved: false });
  const list = await (await as(buyer, "/marketplace/saved-products")).json() as any;
  assert.deepEqual(list.products.map((p: any) => p.id), ["p1"]);
  assert.equal((await as(buyer, "/marketplace/products/p1/saved", "PUT", { saved: false })).status, 200);
  assert.deepEqual(await (await as(buyer, "/marketplace/products/p1/saved")).json(), { available: true, saved: false });

  // Admin switches hide each feature.
  await setSetting("shopping_features", JSON.stringify({ productReviewsEnabled: false, savedProductsEnabled: false }));
  invalidateSettingsCache();
  assert.equal(((await (await anonymous("/marketplace/products/p1/reviews")).json()) as any).available, false);
  assert.equal((await as(buyer, "/marketplace/products/p1/review", "PUT", { orderId: "o_done", rating: 5 })).status, 503);
  assert.equal(((await (await as(buyer, "/marketplace/products/p1/saved")).json()) as any).available, false);
  await setSetting("shopping_features", JSON.stringify({}));
  invalidateSettingsCache();

  // Before migration 0189 is applied, everything degrades to "not available" and checkout still works.
  await client.execute("DROP TABLE store_product_reviews");
  await client.execute("DROP TABLE saved_products");
  await client.execute("DROP INDEX idx_list_items_source_product");
  await client.execute("ALTER TABLE list_items DROP COLUMN source_product_id");
  resetSchemaCache();
  res = await anonymous("/marketplace/products/p1/reviews");
  assert.equal(res.status, 200);
  assert.equal(((await res.json()) as any).available, false);
  assert.equal(((await (await as(buyer, "/marketplace/products/p1/saved")).json()) as any).available, false);
  assert.equal((await as(buyer, "/marketplace/products/p1/saved", "PUT", { saved: true })).status, 503);
});
