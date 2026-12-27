import assert from "node:assert/strict";
import test from "node:test";
import { canAutoBookReviewedCar, carFareContext, matchingCarFare, reviewCarFare } from "./car-fare-review";

const route = { pickupLat: 0.3, pickupLng: 32.58, destinationLat: 0.33, destinationLng: 32.58 };
const now = carFareContext(route, null)!;
const pickup = "2027-01-07T14:00:00Z";
const later = carFareContext(route, pickup)!;
const option = { size: "normal", tier: "convenient", fare: 12000, scheduledAdjustment: 2000, nearby: 2 } as const;

test("route and exact selected pickup form one price review key", () => {
  assert.notEqual(now.key, later.key);
  assert.equal(later.route.scheduledFor, "2027-01-07T14:00:00.000Z");
  assert.notEqual(carFareContext(route, "2027-01-07T14:30:00Z")?.key, later.key);
  assert.notEqual(carFareContext({ ...route, destinationLat: 0.35 }, pickup)?.key, later.key);
  assert.equal(carFareContext(route, ""), null);
  assert.equal(carFareContext({ ...route, destinationLat: null }, pickup), null);
});

test("a scheduled response binds the adjustment and stale immediate/other-context results are not reviewed", () => {
  const prior = reviewCarFare(now, { options: [{ ...option, fare: 10000, scheduledAdjustment: 0 }] });
  assert.equal(matchingCarFare(prior, later), null);
  assert.equal(reviewCarFare(later, { options: [option] }).options.length, 0);
  assert.equal(reviewCarFare(later, { scheduledFor: "2027-01-07T14:30:00.000Z", options: [option] }).options.length, 0);
  const current = reviewCarFare(later, { scheduledFor: later.route.scheduledFor, options: [option] });
  assert.deepEqual(matchingCarFare(current, later)?.options, [option]);
  assert.equal(matchingCarFare(current, now), null);
});

test("board handoff auto-books only the exact amount and selection just reviewed", () => {
  assert.equal(canAutoBookReviewedCar(12000, 12000, true), true);
  assert.equal(canAutoBookReviewedCar(10000, 12000, true), false);
  assert.equal(canAutoBookReviewedCar(12000, 12000, false), false);
  assert.equal(canAutoBookReviewedCar(undefined, 12000, true), false);
  assert.equal(canAutoBookReviewedCar(12000, null, true), false);
});
