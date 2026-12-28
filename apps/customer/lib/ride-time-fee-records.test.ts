import assert from "node:assert/strict";
import test from "node:test";
import type { OrderTimeFees } from "@peebee/shared";
import { rideTimeFeeRecords } from "./ride-time-fee-records";

const pending: OrderTimeFees = {
  cancellationFee: 500, waitingFee: 1000, freeWaitingMinutes: 5, waitingWarningMinutes: 2,
  canCancel: true, cancellationDue: 500, waitingStartedAt: null, waitingEndsAt: null, waitingDue: 1000, charged: [],
};

test("fee quotations, due amounts and unknown data are not recorded wallet fees", () => {
  assert.deepEqual(rideTimeFeeRecords(undefined), []);
  assert.deepEqual(rideTimeFeeRecords(pending), []);
});

test("records preserve separate waiting and cancellation amounts, even for successive stops", () => {
  const fees: OrderTimeFees = { ...pending, charged: [
    { id: "waiting-1", kind: "waiting", amount: 1000, note: "First stop" },
    { id: "waiting-2", kind: "waiting", amount: 500, note: "Second stop" },
    { id: "cancel-1", kind: "cancellation", amount: 500, note: "Cancellation" },
  ] };
  assert.deepEqual(rideTimeFeeRecords(fees), [
    { id: "waiting-1", label: "Waiting fee", amount: 1000, note: "First stop" },
    { id: "waiting-2", label: "Waiting fee", amount: 500, note: "Second stop" },
    { id: "cancel-1", label: "Cancellation fee", amount: 500, note: "Cancellation" },
  ]);
});

test("malformed or nonpositive rows do not masquerade as charges", () => {
  assert.deepEqual(rideTimeFeeRecords({ ...pending, charged: [
    { id: "zero", kind: "waiting", amount: 0, note: "" },
    { id: "negative", kind: "cancellation", amount: -500, note: "" },
    { id: "nan", kind: "waiting", amount: NaN, note: "" },
  ] }), []);
});
