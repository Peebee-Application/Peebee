import assert from "node:assert/strict";
import test from "node:test";
import { computeCauseFundingMetrics } from "./causes.js";

test("CAMP-DA04: keeps capped visual bar while exposing actualPercent and overfundedUgx", () => {
  const m = computeCauseFundingMetrics(25_000, 50_000, 0);
  assert.equal(m.percent, 100);
  assert.equal(m.actualPercent, 200);
  assert.equal(m.overfundedUgx, 25_000);
  assert.equal(m.goalBasis, "gross_donations");
  assert.equal(m.feeBasis, "gross_raised_before_fee");
  assert.equal(m.estimatedFeeUgx, 0);
  assert.equal(m.netRaisedUgx, 50_000);
});

test("CAMP-DA01: separates gross raised from platform fee using configured rate or recorded fee", () => {
  const est = computeCauseFundingMetrics(100_000, 100_000, 5);
  assert.equal(est.percent, 100);
  assert.equal(est.actualPercent, 100);
  assert.equal(est.overfundedUgx, 0);
  assert.equal(est.estimatedFeeUgx, 5_000);
  assert.equal(est.netRaisedUgx, 95_000);

  const recorded = computeCauseFundingMetrics(100_000, 100_000, 10, 5_000);
  assert.equal(recorded.estimatedFeeUgx, 5_000);
  assert.equal(recorded.netRaisedUgx, 95_000);
  assert.equal(recorded.donationCutPercent, 10);

  const noGoal = computeCauseFundingMetrics(0, 10_000, null);
  assert.equal(noGoal.percent, 0);
  assert.equal(noGoal.actualPercent, 0);
  assert.equal(noGoal.overfundedUgx, 10_000);
  assert.equal(noGoal.estimatedFeeUgx, null);
  assert.equal(noGoal.netRaisedUgx, null);
});
