import "../../../packages/shared/src/practice-eat-quote.test";
import "./food-nearby-menu.test";
import { foodCartCheckoutTarget } from "./food-cart-checkout";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FoodNearbyItem } from "@peebee/shared";
import { EAT_RADII, deliveryEstimate, dishHref, eatSections, kmLabel, nearestStop, radiusValueText, railIndex } from "./eat-home";

const mk = (id: string, isFeatured: boolean, distanceKm: number | null) => ({ id, restaurantId: "r", name: id, isFeatured, distanceKm }) as FoodNearbyItem;

test("featured dishes fill the slider; the rest are split nearest first", () => {
  const s = eatSections([mk("f1", true, 3), mk("a", false, 4), mk("b", false, 1), mk("c", false, 2), mk("d", false, 5), mk("e", false, 0.5)]);
  assert.deepEqual(s.slider.map((i) => i.id), ["f1"]);
  assert.deepEqual(s.best.map((i) => i.id), ["e", "b", "c", "a"]);
  assert.deepEqual(s.more.map((i) => i.id), ["d"]);
});

test("featured dishes with a photo lead the slider", () => {
  const s = eatSections([mk("a", true, 1), mk("b", true, 2)], (i) => i.id === "b");
  assert.deepEqual(s.slider.map((i) => i.id), ["b", "a"]);
});

test("without featured dishes the first few lead the slider", () => {
  assert.deepEqual(eatSections([mk("a", false, 1), mk("b", false, 2)]).slider.map((i) => i.id), ["a", "b"]);
  assert.deepEqual(eatSections([]), { slider: [], best: [], more: [] });
});

test("distance and links", () => {
  assert.equal(kmLabel(null), null);
  assert.equal(kmLabel(0), "< 0.1 km");
  assert.equal(kmLabel(2), "2.0 km");
  assert.equal(dishHref({ restaurantId: "a b", id: "x" }), "/restaurants/a%20b/items/x");
});

test("distance stops snap to the nearest of 2, 5 and 10 km", () => {
  assert.deepEqual([...EAT_RADII], [2, 5, 10]);
  assert.equal(nearestStop(0), 2);
  assert.equal(nearestStop(3.4), 2);
  assert.equal(nearestStop(3.6), 5);
  assert.equal(nearestStop(7.4), 5);
  assert.equal(nearestStop(8), 10);
  assert.equal(nearestStop(25), 10);
});

test("estimated delivery: km x rate, never below the minimum, shared rounding", () => {
  assert.equal(deliveryEstimate(2, 1000, 2000), 2000);
  assert.equal(deliveryEstimate(5, 1000, 2000), 5000);
  assert.equal(deliveryEstimate(10, 1000, 2000), 10000);
  assert.equal(deliveryEstimate(1, 1000, 2000), 2000);
  assert.equal(deliveryEstimate(5, 1250, 2000), 6500);
  assert.equal(deliveryEstimate(5, null, 2000), null);
  assert.equal(radiusValueText(5, 5000), "5 kilometres, estimated delivery UGX 5,000");
  assert.equal(radiusValueText(2, null), "2 kilometres");
});

test("rail dots follow the card in front", () => {
  assert.equal(railIndex(0, 200, 12, 4), 0);
  assert.equal(railIndex(100, 200, 12, 4), 0);
  assert.equal(railIndex(110, 200, 12, 4), 1);
  assert.equal(railIndex(424, 200, 12, 4), 2);
  assert.equal(railIndex(5000, 200, 12, 4), 3);
  assert.equal(railIndex(50, 0, 12, 4), 0);
  assert.equal(railIndex(50, 200, 12, 0), 0);
});

test("combined Eat cart continues with either remaining restaurant but never an empty cart", () => {
  const other = { id: "lakeview", name: "Lakeview Kitchen", lines: [{}] };
  assert.deepEqual(foodCartCheckoutTarget("brick", 0, other), { id: "lakeview", continueWith: "Lakeview Kitchen" });
  assert.deepEqual(foodCartCheckoutTarget("brick", 1, { ...other, lines: [] }), { id: "brick", continueWith: undefined });
  assert.deepEqual(foodCartCheckoutTarget("brick", 1, other), { id: "brick", continueWith: undefined });
  assert.equal(foodCartCheckoutTarget("brick", 0, { ...other, lines: [] }), null);
  assert.equal(foodCartCheckoutTarget("brick", 0, null), null);
});
