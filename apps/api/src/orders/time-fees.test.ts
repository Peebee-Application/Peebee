import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_TIME_FEES, timeFeeNotice, timeFeePolicy } from "@peebee/shared";

test("default cancellation and waiting fees are simple UGX 500 charges", () => {
  const policy = timeFeePolicy(DEFAULT_TIME_FEES, 2_102);
  assert.deepEqual(policy, { cancellationFee: 500, waitingFee: 500, freeWaitingMinutes: 5, waitingWarningMinutes: 2 });
  assert.match(timeFeeNotice(policy, true), /UGX 500/);
  assert.match(timeFeeNotice(policy, true), /5 minutes/);
});

test("percentage fees still resolve to a whole UGX 500 denomination", () => {
  const policy = timeFeePolicy({
    ...DEFAULT_TIME_FEES,
    cancellationType: "percent",
    cancellationValue: 10,
    waitingType: "percent",
    waitingValue: 20,
  }, 2_351);
  assert.equal(policy.cancellationFee, 500);
  assert.equal(policy.waitingFee, 500);
  assert.equal(policy.cancellationFee % 500, 0);
  assert.equal(policy.waitingFee % 500, 0);
});

test("enabled time fees configured as 0 resolve to UGX 0 (free) instead of forcing UGX 500", () => {
  const policy = timeFeePolicy({
    ...DEFAULT_TIME_FEES,
    cancellationEnabled: true,
    cancellationType: "flat",
    cancellationValue: 0,
    waitingEnabled: true,
    waitingType: "percent",
    waitingValue: 0,
  }, 10_000);
  assert.equal(policy.cancellationFee, 0);
  assert.equal(policy.waitingFee, 0);
  assert.equal(timeFeeNotice(policy, true), "");
});

test("disabled time fees resolve to UGX 0 regardless of configured value", () => {
  const policy = timeFeePolicy({
    ...DEFAULT_TIME_FEES,
    cancellationEnabled: false,
    cancellationValue: 2_000,
    waitingEnabled: false,
    waitingValue: 1_500,
  }, 10_000);
  assert.equal(policy.cancellationFee, 0);
  assert.equal(policy.waitingFee, 0);
  assert.equal(timeFeeNotice(policy, true), "");
});

