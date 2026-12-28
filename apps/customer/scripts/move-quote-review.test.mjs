import assert from "node:assert/strict";
import test from "node:test";
import { matchingMoveQuote, moveReviewFor, moveQuoteExpired, moveHelperRequest, moveQuoteReviewKey, pendingMoveOrder } from "../lib/move-quote-review.ts";

const old = { key: "original manifest", quote: { id: "old", totalFare: 25000 } };

test("a changed route, manifest or refreshed request cannot display a previous server quote", () => {
  assert.equal(matchingMoveQuote("original manifest", old), old.quote);
  assert.equal(matchingMoveQuote("changed manifest", old), null);
  assert.equal(matchingMoveQuote("original manifest:refresh", old), null);
  assert.equal(matchingMoveQuote(null, old), null);
});

test("a replacement quote requires a new manifest and terms confirmation, even when the fare is unchanged", () => {
  const accepted = { quoteId: "old", fits: true, terms: true };
  assert.equal(moveReviewFor("old", accepted), accepted);
  assert.deepEqual(moveReviewFor("new", accepted), { quoteId: "new", fits: false, terms: false });
  assert.deepEqual(moveReviewFor("new", null), { quoteId: "new", fits: false, terms: false });
});

test("the quote expires at the displayed deadline; an invalid timestamp is not payable", () => {
  const until = "2026-12-27T19:30:00Z";
  const time = Date.parse(until);
  assert.equal(moveQuoteExpired(until, time - 1), false);
  assert.equal(moveQuoteExpired(until, time), true);
  assert.equal(moveQuoteExpired(until, time + 1000), true);
  assert.equal(moveQuoteExpired("", time), true);
});

test("helper display and request use the selected category's allowance", () => {
  assert.equal(moveHelperRequest(4, true, 6), 4);
  assert.equal(moveHelperRequest(4, true, 2), 2);
  assert.equal(moveHelperRequest(4, false, 6), 0);
  assert.equal(moveHelperRequest(0, true, 6), 0);
  assert.equal(moveHelperRequest(1, true, 0), 0);
  assert.equal(moveHelperRequest(-1, true, 6), 0);
  assert.equal(moveHelperRequest(Number.NaN, true, 6), 0);
});


test("quote review key follows the complete manifest, recipient and explicit refresh", () => {
  const input = { categoryId: "van", helpersRequested: 2, manifest: { packageCount: 5, estimatedWeightKg: 90 } };
  const base = moveQuoteReviewKey(input, 1, "customer", "Recipient", "");
  assert.equal(moveQuoteReviewKey({ ...input }, 1, "customer", "Recipient", ""), base);
  assert.notEqual(moveQuoteReviewKey({ ...input, helpersRequested: 1 }, 1, "customer", "Recipient", ""), base);
  assert.notEqual(moveQuoteReviewKey({ ...input, manifest: { ...input.manifest, packageCount: 6 } }, 1, "customer", "Recipient", ""), base);
  assert.notEqual(moveQuoteReviewKey(input, 1, "customer", "Another recipient", ""), base);
  assert.notEqual(moveQuoteReviewKey(input, 2, "customer", "Recipient", ""), base);
  assert.equal(moveQuoteReviewKey(null, 1, "customer", "Recipient", ""), null);
});

test("the quote step resumes an existing saved order instead of opening a new payment request", () => {
  assert.equal(pendingMoveOrder("quote", "existing-order"), "existing-order");
  assert.equal(pendingMoveOrder("quote", null), null);
  assert.equal(pendingMoveOrder("booked", "existing-order"), null);
});
