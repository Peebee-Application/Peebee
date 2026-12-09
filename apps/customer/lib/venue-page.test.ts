import assert from "node:assert/strict";
import test from "node:test";
import type { MenuItem } from "@peebee/shared";
import { pickVenueDishes, venueClusterHref, venueGenericScene, venueMenuHref, venueTagline, venueTypeLabel } from "./venue-page";

const item = (id: string, extra: Partial<MenuItem> = {}): MenuItem => ({ id, restaurant_id: "r", category_id: null, name: id, description: null, price: 1000, photo_key: null, available: 1, prep_time_minutes: null, sort_order: 0, is_featured: 0, signature_rank: null, badge: null, created_at: "", updated_at: "", options: [], ...extra } as MenuItem);

test("signature dishes come first, in rank order, and sold-out ones are left out", () => {
  const picked = pickVenueDishes([item("a"), item("b", { signature_rank: 2 }), item("c", { signature_rank: 1 }), item("d", { signature_rank: 3, available: 0 })], { a: { averageRating: null, ratingCount: 0, orderCount: 99, recommendCount: 0 } });
  assert.equal(picked.source, "signature");
  assert.deepEqual(picked.items.map((i) => i.id), ["c", "b"]);
});

test("a venue with no signature dishes shows its top dishes by orders, then featured, then menu order", () => {
  const insights = { c: { averageRating: null, ratingCount: 0, orderCount: 5, recommendCount: 0 }, b: { averageRating: null, ratingCount: 0, orderCount: 9, recommendCount: 0 } };
  const picked = pickVenueDishes([item("a"), item("b"), item("c"), item("d", { is_featured: 1 }), item("e", { available: 0 })], insights);
  assert.equal(picked.source, "top");
  assert.deepEqual(picked.items.map((i) => i.id), ["b", "c", "d", "a"]);
  assert.equal(pickVenueDishes([item("x"), item("y")]).items.length, 2);
});

test("the tagline is the description (else the cuisine), cut at a word", () => {
  assert.equal(venueTagline({ description: "  Warm bread. ", cuisine: "Breads" }), "Warm bread.");
  assert.equal(venueTagline({ description: null, cuisine: "Ugandan · Grills" }), "Ugandan · Grills");
  assert.equal(venueTagline({ description: null, cuisine: null }), "");
  const long = venueTagline({ description: "Slow-cooked family recipes and fresh grills served hot from our open kitchen every single day of the week, all year", cuisine: null }, 60);
  assert.ok(long.length <= 60 && long.endsWith("…") && !long.includes("  "), long);
});

test("labels, cluster homes and generic scenes cover every venue type", () => {
  assert.equal(venueTypeLabel("street_food"), "Street food");
  assert.equal(venueTypeLabel("juices"), "Juice bar");
  assert.equal(venueTypeLabel("unknown"), "Restaurant");
  assert.equal(venueClusterHref("bakery"), "/bakeries");
  assert.equal(venueClusterHref("juices"), "/juices");
  assert.equal(venueGenericScene("juices", true), "/eat-venues/juices-dark.webp");
  assert.equal(venueGenericScene("kitchen"), "/eat-venues/kitchen-light.webp");
  assert.equal(venueMenuHref("r1"), "/restaurants/r1?view=menu");
});
