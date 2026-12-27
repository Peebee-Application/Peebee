import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const appDir = join(process.cwd(), "app");
const componentsDir = join(process.cwd(), "components");

test("RET-DA01 & RET-DA05: /stores uses department-first directory, 4 approved departments, effective minimums, retryable errors, and no cross-store live pins", () => {
  const storesPage = readFileSync(join(appDir, "stores/page.tsx"), "utf8");
  // Approved departments including Home & Kitchen
  assert.match(storesPage, /Fashion & Boutiques/);
  assert.match(storesPage, /Beauty & Cosmetics/);
  assert.match(storesPage, /Electronics/);
  assert.match(storesPage, /Home & Kitchen/);
  // No invented UGX 10,000 minimum or hardcoded Same Day Delivery
  assert.doesNotMatch(storesPage, /min_order_amount \?\? 10000/);
  assert.doesNotMatch(storesPage, /Same Day Delivery/);
  // Distinct retrieval failure with Retry vs empty state
  assert.match(storesPage, /role="alert"[\s\S]*void loadData\(\)/);
  assert.match(storesPage, /No verified stores nearby in this department yet/);
  // Never borrow another store's product in live selling
  assert.doesNotMatch(storesPage, /\|\| featuredProducts\[0\]/);
  // Physical mall grouping disclaimer
  assert.match(storesPage, /Location grouping · independent merchants/);
  // Pagination supported (not capped at 12)
  assert.match(storesPage, /handleLoadMore/);
});

test("RET-DA02 & RET-DA05: /cart surfaces server quote refusal messages and per-store promo/minimum breakdown", () => {
  const cartPage = readFileSync(join(appDir, "cart/page.tsx"), "utf8");
  assert.match(cartPage, /bagQuote\.failedMessage/);
  assert.match(cartPage, /Per-store minimums are calculated on each store&apos;s catalogue subtotal before discounts/);
  assert.match(cartPage, /appliedDiscounts\.map/);
});

test("Groceries separate directory design is preserved intact", () => {
  const groceriesPage = readFileSync(join(appDir, "groceries/page.tsx"), "utf8");
  assert.match(groceriesPage, /GroceryServiceCards/);
  assert.match(groceriesPage, /groceries-hub/);
});

test("Nearby & Deals collections distinguish retrieval failure with Retry from empty state", () => {
  const collections = readFileSync(join(componentsDir, "buy/InBuyCollection.tsx"), "utf8");
  assert.match(collections, /loadError/);
  assert.match(collections, /Distance unavailable/);
  assert.match(collections, /compare-at catalogue prices/);
});
