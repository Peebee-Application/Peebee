import assert from "node:assert/strict";
import test from "node:test";
import { createRentalReview, renterDocumentsReady, reviewedRentalRequest } from "./selfdrive-booking-review";

const vehicle = {
  id: "review-car", dailyPrice: 100_000, deposit: 50_000,
  hourlyPrice: 5_000, halfDayPrice: 60_000,
  hourlyEnabled: true, halfDayEnabled: true, fullDayEnabled: true, quoteVersion: "review-price-v3",
};
const policy = { termsVersion: "review-terms-v4", minRenterAge: 25 };
const start = "2027-01-09T08:00:00.000Z";
const input = (hours: number, periodType: "hourly" | "half_day" | "full_day") => ({
  startsAt: start, endsAt: new Date(Date.parse(start) + hours * 3_600_000).toISOString(), periodType,
});
const acceptance = { licenceNumber: "  REVIEW123  ", licenceExpiry: "2030-01-01", termsAccepted: true, ageConfirmed: true };

test("the manage payment review uses the exact selected interval, current rental terms and quoted listing amount", () => {
  for (const [hours, period, expectedRent] of [[4, "hourly", 20_000], [6, "half_day", 60_000], [48, "full_day", 200_000]] as const) {
    const review = createRentalReview(vehicle, input(hours, period), policy);
    assert.equal(review.rent, expectedRent);
    assert.equal(review.deposit, 50_000);
    assert.equal(review.expectedTotal, expectedRent + 50_000);
    assert.equal(review.minRenterAge, 25);
    const request = reviewedRentalRequest(review, acceptance, "review-request-001");
    assert.deepEqual(request, {
      vehicleId: vehicle.id, ...input(hours, period), expectedTotal: expectedRent + 50_000,
      quoteVersion: vehicle.quoteVersion, termsVersion: policy.termsVersion,
      licenceNumber: "REVIEW123", licenceExpiry: "2030-01-01",
      termsAccepted: true, ageConfirmed: true, requestIdempotencyKey: "review-request-001",
    });
  }
});

test("the accepted review remains unchanged if a newer listing is loaded separately", () => {
  const review = createRentalReview(vehicle, input(24, "full_day"), policy);
  const refreshed = createRentalReview({ ...vehicle, dailyPrice: 120_000, quoteVersion: "review-price-v4" }, input(24, "full_day"), { ...policy, termsVersion: "review-terms-v5" });
  assert.equal(reviewedRentalRequest(review, acceptance, "review-request-001").expectedTotal, 150_000);
  assert.equal(reviewedRentalRequest(refreshed, acceptance, "review-request-002").expectedTotal, 170_000);
  assert.equal(review.termsVersion, "review-terms-v4");
  assert.equal(refreshed.termsVersion, "review-terms-v5");
  assert.deepEqual(reviewedRentalRequest(review, acceptance, "review-request-001"), reviewedRentalRequest(review, acceptance, "review-request-001"));
});

test("unavailable periods and incomplete price review details need a fresh review", () => {
  assert.throws(() => createRentalReview({ ...vehicle, hourlyEnabled: false }, input(3, "hourly"), policy), /no longer offers/);
  assert.throws(() => createRentalReview(vehicle, input(5, "half_day"), policy), /valid whole-hour/);
  assert.throws(() => createRentalReview(vehicle, input(1.5, "hourly"), policy), /valid whole-hour/);
  assert.throws(() => createRentalReview({ ...vehicle, quoteVersion: undefined }, input(24, "full_day"), policy), /quote or terms/);
  assert.throws(() => createRentalReview(vehicle, input(24, "full_day"), { minRenterAge: 25 }), /quote or terms/);
});

test("request creation requires the renter's explicit review and age confirmation", () => {
  const review = createRentalReview(vehicle, input(24, "full_day"), policy);
  assert.throws(() => reviewedRentalRequest(review, { ...acceptance, termsAccepted: false }, "review-request-001"), /Confirm the rental terms/);
  assert.throws(() => reviewedRentalRequest(review, { ...acceptance, ageConfirmed: false }, "review-request-001"), /Confirm the rental terms/);
});

test("ordinary document review distinguishes identity approval from readiness to rent", () => {
  assert.equal(renterDocumentsReady(null), false);
  assert.equal(renterDocumentsReady({ status: "pending", permitVerified: false }), false);
  assert.equal(renterDocumentsReady({ status: "approved", hasPermitPhoto: true, permitVerified: true, permitExpiry: "2030-01-01", dateOfBirth: "1990-01-01" }), true);
  assert.equal(renterDocumentsReady({ status: "approved", hasPermitPhoto: false }), false);
  assert.equal(renterDocumentsReady({ status: "approved", isSimulated: true }), true);
});

test("the existing Practice catalogue can preview simulated amounts without fake live versions", () => {
  const review = createRentalReview({ ...vehicle, quoteVersion: undefined }, input(6, "half_day"), { simulation: true });
  assert.equal(review.simulation, true);
  assert.equal(review.expectedTotal, 110_000);
  assert.equal(review.termsVersion, undefined);
  assert.equal(review.quoteVersion, undefined);
  assert.equal(reviewedRentalRequest(review, acceptance, "practice-review").termsAccepted, true);
});
