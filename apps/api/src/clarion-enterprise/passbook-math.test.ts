import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildPassbookSummary, calculateInterestUgx } from "./passbook-math.js";

describe("External Loan Passbook math", () => {
  it("computes pro-rated 6% p.a. interest for 3-year tenor with 2-year grace", () => {
    const summary = buildPassbookSummary({
      principalUgx: 1_000_000,
      annualInterestBps: 600,
      interestMode: "simple_prorated_days",
      tenorDays: 1095,
      graceDays: 730,
      installmentCount: 12,
      disbursedDate: "2026-01-01",
      asOfDate: "2027-01-01",
      confirmedRepaidUgx: 0,
      pendingRepaidUgx: 0,
      unplannedDeductionsUgx: 200_000,
    });

    assert.equal(summary.inGracePeriod, true);
    assert.equal(summary.accruedInterestUgx, 60_000);
    assert.equal(summary.fullTermInterestUgx, 180_000);
    assert.equal(summary.effectiveWorkingCapitalUgx, 800_000);
    assert.equal(summary.remainingBalanceUgx, 1_060_000);
    assert.equal(summary.graceEndDate, "2028-01-01");
    assert.equal(summary.maturityDate, "2028-12-31");

    const sumPrincipal = summary.installments.reduce((s, i) => s + i.principalUgx, 0);
    const sumInterest = summary.installments.reduce((s, i) => s + i.interestUgx, 0);
    assert.equal(sumPrincipal, 1_000_000);
    assert.equal(sumInterest, 180_000);
    assert.equal(summary.installments.length, 12);
  });

  it("supports flat one-time interest mode", () => {
    assert.equal(calculateInterestUgx(500_000, 1000, 90, "flat_one_time"), 50_000);
  });
});
