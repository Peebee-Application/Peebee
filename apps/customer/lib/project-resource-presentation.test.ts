import assert from "node:assert/strict";
import { test } from "node:test";
import { recordedResourceOutcome } from "./project-resource-presentation";

test("a completed partial handover distinguishes the received and released quantities", () => {
  assert.equal(recordedResourceOutcome(10, 8, "delivered"), "8 of 10 received · 2 not received; no longer reserved");
});
test("full and zero guest receipts are distinct", () => {
  assert.equal(recordedResourceOutcome(10, 10, "delivered"), "10 of 10 received · complete");
  assert.equal(recordedResourceOutcome(10, 0, "delivered"), "0 of 10 received · 10 not received; no longer reserved");
});
test("cancelled means cancelled, not received", () => {
  assert.equal(recordedResourceOutcome(10, 0, "cancelled"), "10 commitment cancelled; nothing reserved or received");
  assert.equal(recordedResourceOutcome(10, 2, "cancelled"), null);
});
test("open or inconsistent records are not described as completed", () => {
  for (const state of ["pledged", "pending", "confirmed", "unknown"]) assert.equal(recordedResourceOutcome(10, 0, state), null);
  for (const count of [-1, 11, 0.5, NaN]) assert.equal(recordedResourceOutcome(10, count, "delivered"), null);
});
