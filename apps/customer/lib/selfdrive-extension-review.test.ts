import assert from "node:assert/strict";
import { test } from "node:test";
import { extensionEnd, matchesExtensionReview, extensionStatus } from "./selfdrive-extension-review";
const rental = { id: "rental-a", ends_at: "2026-12-28T09:00:00.000Z", status: "active" };
const quote = { rentalId: rental.id, currentEndsAt: rental.ends_at, requestedEndsAt: "2026-12-28T11:00:00.000Z", additionalRent: 12000, termsVersion: "current-v2" };

test("review binds exact rental, return time, charge and terms", () => {
  assert.equal(matchesExtensionReview(quote, rental, "2"), true);
  assert.equal(matchesExtensionReview(quote, rental, "3"), false);
  assert.equal(matchesExtensionReview(quote, {...rental, ends_at: "2026-12-28T10:00:00Z"}, "2"), false);
  assert.equal(matchesExtensionReview(quote, {...rental, status: "completed"}, "2"), false);
  assert.equal(matchesExtensionReview(quote, {...rental, id: "rental-b"}, "2"), false);
  assert.equal(matchesExtensionReview({...quote, termsVersion: ""}, rental, "2"), false);
});

test("whole extra hours maintain exact return time across timezone offsets", () => {
  assert.equal(extensionEnd("2026-12-28T12:00:00+03:00", "2"), quote.requestedEndsAt);
  for (const value of ["", "0", "1.5", "73", "NaN"]) assert.equal(extensionEnd(rental.ends_at, value), null);
});

test("pending and expired requests do not indicate new return time accepted", () => {
  const expiry = "2026-12-28T10:00:00Z";
  assert.match(extensionStatus("requested", expiry, Date.parse(rental.ends_at)), /original return time still applies/);
  assert.match(extensionStatus("requested", expiry, Date.parse(expiry)), /Expired/);
  assert.equal(extensionStatus("approved", expiry, Date.parse(expiry)), "Approved");
  assert.equal(extensionStatus("declined", expiry, Date.parse(expiry)), "Declined");
});
