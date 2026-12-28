import assert from "node:assert/strict";
import { test } from "node:test";
import { enteredRegistrationPlate, vehiclePhotoPolicy, vehicleReviewSummary } from "./vehicle-readiness.ts";

test("photo requirements use current valid policy, never a fabricated default", () => {
  for (const value of [null, undefined, { max: 8, minRequired: undefined }, { max: 2, minRequired: 4 }, { max: -1, minRequired: 0 }]) assert.equal(vehiclePhotoPolicy(value), null);
  assert.deepEqual(vehiclePhotoPolicy({ max: 8, minRequired: 6 }), { max: 8, minRequired: 6 });
  assert.match(vehicleReviewSummary("pending", 4, null).photos, /unavailable/);
});
test("actual review and submitted-photo count remain independent", () => {
  const policy = { max: 8, minRequired: 6 };
  assert.equal(vehicleReviewSummary("pending", 4, policy).missing, 2);
  assert.equal(vehicleReviewSummary("pending", 6, policy).review, "Pending vehicle review");
  assert.match(vehicleReviewSummary("pending", 6, policy).photos, /not approval/);
  assert.equal(vehicleReviewSummary("approved", 5, policy).review, "Vehicle approved");
  assert.equal(vehicleReviewSummary("rejected", 6, policy).review, "Vehicle not approved");
  assert.equal(vehicleReviewSummary("suspended", 6, policy).review, "Vehicle paused");
});
test("registration uses only the entered plate, never a catalogue suggestion", () => {
  for (const value of ["", "  ", "A", "01234567890123456"]) assert.equal(enteredRegistrationPlate(value), null);
  assert.equal(enteredRegistrationPlate(" test 123 "), "TEST 123");
});
