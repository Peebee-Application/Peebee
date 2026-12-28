import assert from "node:assert/strict";
import test from "node:test";
import type { VipBookingQuote } from "@peebee/shared";
import { canSubmitVipReview, vipReviewState } from "./vip-quote-review";

const now = Date.parse("2026-12-27T20:00:00Z");
const quote: VipBookingQuote = {
  quoteId: "fixture-reviewed-transfer", fare: 25000, tripAmount: 25000, hireAmount: 0, hireHours: 0,
  expiresAt: "2026-12-27T20:05:00Z", scheduledFor: null, estimatedEndAt: null,
  distanceKm: 8, distanceBasis: "straight_line", termsVersion: 1, passengerCapacity: 4, extras: [],
};
const review = { key: "fixture-itinerary-a", quote };

test("returning without the in-memory VIP review requires reviewing the current details", () => {
  assert.equal(vipReviewState(null, review.key, now), "missing");
  assert.equal(vipReviewState(review, "fixture-itinerary-b", now), "changed");
  assert.equal(canSubmitVipReview(null, review.key, quote.quoteId, now), false);
  assert.equal(canSubmitVipReview(review, "fixture-itinerary-b", quote.quoteId, now), false);
});

test("VIP assent applies to the individual valid quote, including a fresh quote for the same itinerary", () => {
  assert.equal(vipReviewState(review, review.key, now), "ready");
  assert.equal(canSubmitVipReview(review, review.key, null, now), false);
  assert.equal(canSubmitVipReview(review, review.key, quote.quoteId, now), true);
  const refreshed = { ...review, quote: { ...quote, quoteId: "fixture-new-quote" } };
  assert.equal(canSubmitVipReview(refreshed, review.key, quote.quoteId, now), false);
  assert.equal(canSubmitVipReview(refreshed, review.key, refreshed.quote.quoteId, now), true);
});

test("VIP expiry is exact and an invalid expiry cannot present a current review", () => {
  const expiry = Date.parse(quote.expiresAt);
  assert.equal(vipReviewState(review, review.key, expiry - 1), "ready");
  assert.equal(vipReviewState(review, review.key, expiry), "expired");
  assert.equal(canSubmitVipReview(review, review.key, quote.quoteId, expiry), false);
  assert.equal(vipReviewState({ ...review, quote: { ...quote, expiresAt: "" } }, review.key, now), "expired");
});
