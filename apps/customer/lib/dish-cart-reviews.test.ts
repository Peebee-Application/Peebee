import assert from "node:assert/strict";
import { test } from "node:test";
import { concentricRadius, findAddedLine, revealOrder } from "./dish-cart-reveal";
import { demoCanReview, demoFoodItemFeedback, reviewAge } from "./dish-feedback-demo";

test("the cart reveal highlights the line an add touched", () => {
  const before = [{ key: "a", quantity: 1 }];
  assert.equal(findAddedLine(before, [{ key: "a", quantity: 1 }, { key: "b", quantity: 1 }])?.key, "b");
  assert.equal(findAddedLine(before, [{ key: "a", quantity: 3 }])?.key, "a");
  assert.equal(findAddedLine(before, [{ key: "a", quantity: 1 }]), null);
  assert.deepEqual(revealOrder([{ key: "a", quantity: 1 }, { key: "b", quantity: 1 }, { key: "c", quantity: 1 }], "a").map((l) => l.key), ["a", "c", "b"]);
});

test("the review send button nests concentrically inside the field", () => {
  assert.equal(concentricRadius(26, 6), 20);
  assert.equal(concentricRadius(4, 6), 0);
});

test("practice dishes have steady review data and both review states", () => {
  const now = Date.parse("2026-12-09T12:00:00Z");
  const pilau = demoFoodItemFeedback("demo-food-lakeview-item-1", now);
  assert.deepEqual(pilau, demoFoodItemFeedback("demo-food-lakeview-item-1", now));
  assert.equal(pilau.canReview, true);
  assert.equal(demoCanReview("demo-food-lakeview-item-2"), false);
  assert.equal(demoFoodItemFeedback("demo-food-lakeview-item-2", now).eligibleOrderId, null);
  assert.equal(pilau.reviews.length, 4);
  assert.ok(pilau.recommendCount <= pilau.likeCount && pilau.likeCount <= pilau.orderCount);
  assert.equal(reviewAge("2026-12-09 08:00:00", now), "Today");
  assert.equal(reviewAge("2026-12-06T12:00:00Z", now), "3 days ago");
  assert.equal(reviewAge("2026-11-25T12:00:00Z", now), "2 weeks ago");
});
