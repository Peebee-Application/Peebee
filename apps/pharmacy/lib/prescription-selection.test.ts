import assert from "node:assert/strict";
import test from "node:test";
import { prescriptionInbox } from "./prescription-selection.js";

const first = { pharmacyId: "sample-a", id: "first" };
const chosen = { pharmacyId: "sample-a", id: "chosen" };
const elsewhere = { pharmacyId: "sample-b", id: "elsewhere" };
const cases = [first, chosen, elsewhere];

test("opening the second fictional case selects it instead of the head of the queue", () => {
  assert.deepEqual(prescriptionInbox(cases, "sample-a", "chosen"), { cases: [first, chosen], active: chosen });
});

test("a missing case, inbox-only navigation and another store never select a substitute", () => {
  for (const id of [null, "", "missing", "elsewhere"]) {
    assert.equal(prescriptionInbox(cases, "sample-a", id).active, null);
  }
  assert.deepEqual(prescriptionInbox([], "sample-a", "chosen"), { cases: [], active: null });
  assert.equal(prescriptionInbox(cases, "sample-b", "chosen").active, null);
});
