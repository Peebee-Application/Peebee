import assert from "node:assert/strict";
import { test } from "node:test";
import { dealRequestOutcome, splitDealRequests } from "./deal-history.ts";

test("waiting vs decided applications retain server-provided terms and history", () => {
  const requests = ["pending", "accepted", "declined", "withdrawn"].map((status, index) => ({ id: String(index), status, terms: { feeType: "rent", rentAmount: index + 1 } }));
  const result = splitDealRequests(requests);
  assert.deepEqual(result.waiting, [requests[0]]);
  assert.deepEqual(result.history, requests.slice(1));
  assert.equal(result.history[0].terms.rentAmount, 2);
});
test("accepted request status is not presented as a current agreement", () => {
  assert.match(dealRequestOutcome("accepted"), /see current agreements separately/);
  assert.match(dealRequestOutcome("declined"), /declined/);
  assert.match(dealRequestOutcome("withdrawn"), /withdrawn/);
  assert.match(dealRequestOutcome("pending"), /Waiting/);
  assert.match(dealRequestOutcome("unknown"), /unavailable/);
});
