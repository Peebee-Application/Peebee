import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { activeFilterCount, addMakesNewDelivery, buildFeaturedTabs, cartStops, featuredScrollStart, featuredTabFor, fullBestsellerBlocks, pharmacyBlockedNote, pharmacySuitability, radiusKmFromFilter, typedLength } from "./buy-redesign";

test("featured tab column moves a tapped edge tab into the middle two slots", () => {
  // 7 tabs, 4 visible (0..3). Tapping the last visible slot scrolls by one so it sits in the middle.
  assert.equal(featuredScrollStart(3, 0, 7), 1);
  // Tapping the first visible slot scrolls back by one.
  assert.equal(featuredScrollStart(2, 2, 7), 1);
  // Middle taps stay put, and the start never leaves 0..count-4.
  assert.equal(featuredScrollStart(1, 0, 7), 0);
  assert.equal(featuredScrollStart(6, 3, 7), 3);
  assert.equal(featuredScrollStart(0, 0, 7), 0);
  assert.equal(featuredScrollStart(2, 0, 3), 0);
});

test("hero title types after its delay and never overflows", () => {
  assert.equal(typedLength("Fresh today", 0), 0);
  assert.equal(typedLength("Fresh today", 100_000), "Fresh today".length);
  const mid = typedLength("Fresh today", 600);
  assert.ok(mid > 0 && mid < "Fresh today".length);
});

test("distance lives in the filter sheet", () => {
  assert.equal(radiusKmFromFilter({}), null);
  assert.equal(radiusKmFromFilter({}, 10), 10);
  assert.equal(radiusKmFromFilter({ distance: ["5 km"] }), 5);
  assert.equal(radiusKmFromFilter({ distance: ["Any"] }, 10), null);
  assert.equal(activeFilterCount({ sort: ["Nearest"], distance: [] }), 1);
  assert.equal(activeFilterCount({ sort: ["Nearest"] }, { sort: ["Nearest"] }), 0);
});

test("adding from another shop is a new delivery", () => {
  const stops = cartStops([
    { storeId: "a", storeName: "Capital Shoppers", quantity: 2, price: 5000 },
    { storeId: "a", quantity: 1, price: 1000 },
    { storeId: "b", quantity: 1, price: 9000, selected: false },
  ]);
  assert.deepEqual(stops, [{ storeId: "a", storeName: "Capital Shoppers", items: 3, subtotal: 11000 }]);
  assert.equal(addMakesNewDelivery(stops, "a"), false);
  assert.equal(addMakesNewDelivery(stops, "c"), true);
  assert.equal(addMakesNewDelivery([], "c"), false);
});

test("pharmacy asks only who it is for and blocks unsuitable picks", () => {
  assert.equal(pharmacySuitability({ not_suitable_for: ["pregnant"] }, "Pregnant woman"), "blocked");
  assert.equal(pharmacySuitability({ not_suitable_for: "child, pregnant" }, "Child"), "blocked");
  assert.equal(pharmacySuitability({ not_suitable_for: ["pregnant"] }, "Adult"), "ok");
  assert.equal(pharmacySuitability({ suitable_for: ["adult"] }, "Child"), "blocked");
  // No data: safe default, the pharmacist confirms.
  assert.equal(pharmacySuitability({}, "Elderly"), "unknown");
  assert.equal(pharmacyBlockedNote("Pregnant woman"), "Not suitable for pregnancy");
  const card = readFileSync(new URL("../components/pharmacy/PharmacyFlipCard.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(card, /dose|dosage/i);
  assert.match(card, /pharmacyBlockedNote\(who\)/);
});

test("bestsellers only show full 2x2 blocks; featured tabs come from store and product categories", () => {
  const item = (id: string) => ({ id, title: id, price: 1000, image_url: null, store_id: "s", store_name: "S" });
  const blocks = fullBestsellerBlocks([
    { type: "groceries", items: [item("a"), item("b"), item("c"), item("d")] },
    { type: "hardware", items: [item("e")] },
  ] as never);
  assert.deepEqual(blocks.map((b) => b.type), ["groceries"]);
  assert.equal(featuredTabFor({ store_category: "hardware" }), "Hardware");
  const tabs = buildFeaturedTabs([{ store_category: "groceries", price: 1 }, { store_category: "hardware", price: 2 }]);
  assert.ok(tabs.length >= 2);
});
