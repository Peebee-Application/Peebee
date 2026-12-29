import assert from "node:assert/strict";
import test from "node:test";
import { relayChargeFor, relayQuoteBreakdown, type RelayLastMile, type RelayPlan } from "./service.js";

function samplePlan(overrides: Partial<RelayPlan>): RelayPlan {
  return {
    routeId: "rt1",
    routeName: "Kampala - Entebbe",
    direction: "a_to_b",
    pickupStage: { name: "Kampala", lat: 0.31, lng: 32.58 },
    dropoffStage: { name: "Entebbe", lat: 0.05, lng: 32.46 },
    dropMode: "station",
    legs: [],
    total: 15_000,
    collectTotal: 10_000,
    ...overrides,
  } as RelayPlan;
}

test("PL-DA04: relayQuoteBreakdown distinguishes unavailable collectTotal from genuine zero upgrade fee", () => {
  const withCollect = samplePlan({ dropMode: "station", total: 15_000, collectTotal: 10_000 });
  const collectView = relayQuoteBreakdown(withCollect, "collect");
  assert.equal(collectView.initialAmount, 10_000);
  assert.equal(collectView.doorTotal, 15_000);
  assert.equal(collectView.collectTotal, 10_000);
  assert.equal(collectView.collectTotalAvailable, true);
  assert.equal(collectView.lastMileUpgradeAmount, 5_000);
  assert.equal(collectView.upgradeAvailable, true);
  assert.equal(collectView.initialAmount + collectView.lastMileUpgradeAmount!, collectView.doorTotal);

  // Genuine zero upgrade (collectTotal === total)
  const zeroUpgrade = samplePlan({ dropMode: "station", total: 12_000, collectTotal: 12_000 });
  const zeroView = relayQuoteBreakdown(zeroUpgrade, "collect");
  assert.equal(zeroView.collectTotalAvailable, true);
  assert.equal(zeroView.lastMileUpgradeAmount, 0);
  assert.equal(zeroView.upgradeAvailable, true);

  // Unavailable collectTotal (undefined/null) must NOT report 0 upgrade fee
  const missingCollect = samplePlan({ dropMode: "station", total: 15_000, collectTotal: undefined });
  const missingView = relayQuoteBreakdown(missingCollect, "collect");
  assert.equal(missingView.initialAmount, 15_000);
  assert.equal(missingView.collectTotal, null);
  assert.equal(missingView.collectTotalAvailable, false);
  assert.equal(missingView.lastMileUpgradeAmount, null);
  assert.equal(missingView.upgradeAvailable, false);

  // Conservation matrix across dropMode x lastMile x collectTotal states
  for (const dropMode of ["station", "stage"] as const) {
    for (const lastMile of ["collect", "meet", "door"] as RelayLastMile[]) {
      for (const collectTotal of [undefined, 8_000, 15_000]) {
        const plan = samplePlan({ dropMode, total: 15_000, collectTotal });
        const b = relayQuoteBreakdown(plan, lastMile);
        assert.equal(b.initialAmount, relayChargeFor(plan, lastMile));
        if (b.upgradeAvailable && b.lastMileUpgradeAmount != null) {
          assert.equal(b.initialAmount + b.lastMileUpgradeAmount, b.doorTotal);
        }
      }
    }
  }
});
