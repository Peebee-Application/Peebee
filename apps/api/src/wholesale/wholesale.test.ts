import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  WHOLESALE_UNITS,
  assessWholesaleDelivery,
  computeCorridorTransitCheck,
  computeHarvestRescueMarkdown,
  computeImpliedUnitRate,
  evaluatePoolProgress,
  evaluateSettlementVariance,
  evaluateWholesaleMoq,
  parseUssdLotDraft,
  resolveWholesaleTierPrice,
  splitRelayFreightByLeg,
} from "@peebee/shared";

describe("Peebee Wholesale Marketplace — Phases 1, 2 & 3", () => {
  it("exposes all 13 canonical trade units", () => {
    assert.equal(WHOLESALE_UNITS.length, 13);
    assert.ok(WHOLESALE_UNITS.some((u) => u.id === "basin_30kg"));
    assert.ok(WHOLESALE_UNITS.some((u) => u.id === "jerrycan_20l"));
  });

  it("computes implied per-kg and per-L rates accurately", () => {
    assert.deepEqual(computeImpliedUnitRate("sack_50kg", 150000), { rateUgx: 3000, measure: "kg" });
    assert.deepEqual(computeImpliedUnitRate("jerrycan_20l", 120000), { rateUgx: 6000, measure: "l" });
  });

  it("resolves tiered bulk price breaks", () => {
    const tiers = [
      { minQty: 5, unitPriceUgx: 28000 },
      { minQty: 10, unitPriceUgx: 25000 },
    ];
    assert.equal(resolveWholesaleTierPrice(30000, tiers, 3), 30000);
    assert.equal(resolveWholesaleTierPrice(30000, tiers, 5), 28000);
    assert.equal(resolveWholesaleTierPrice(30000, tiers, 12), 25000);
  });

  it("applies Harvest Rescue and Clearance markdown schedules", () => {
    assert.deepEqual(computeHarvestRescueMarkdown(100000, "harvest_rescue"), {
      discountPct: 20,
      effectivePriceUgx: 80000,
    });
    assert.deepEqual(computeHarvestRescueMarkdown(100000, "clearance"), {
      discountPct: 35,
      effectivePriceUgx: 65000,
    });
  });

  it("evaluates MOQ quantity, value, and availability", () => {
    assert.equal(evaluateWholesaleMoq({ qty: 2, unitPriceUgx: 40000, moqQty: 2, minOrderValueUgx: 80000 }).ok, true);
    assert.equal(evaluateWholesaleMoq({ qty: 1, unitPriceUgx: 40000, moqQty: 2 }).ok, false);
    assert.equal(evaluateWholesaleMoq({ qty: 2, unitPriceUgx: 30000, moqQty: 2, minOrderValueUgx: 80000 }).ok, false);
    assert.equal(evaluateWholesaleMoq({ qty: 5, unitPriceUgx: 30000, moqQty: 2, availableQty: 3 }).ok, false);
  });

  it("gates matatu relay by weight and perishability dwell hours", () => {
    const heavy = assessWholesaleDelivery({
      unit: "sack_100kg",
      qty: 2,
      distanceKm: 40,
      perishability: "ambient",
      shelfLifeHours: 720,
      relayEnabled: true,
    });
    assert.equal(heavy.relayAllowed, false);

    const freshOk = assessWholesaleDelivery({
      unit: "crate",
      qty: 2,
      distanceKm: 35,
      perishability: "semi_perishable",
      shelfLifeHours: 96,
      relayEnabled: true,
      matatuSpeedKmh: 30,
      relayDwellHours: 2,
    });
    assert.equal(freshOk.relayAllowed, true);
    assert.equal(freshOk.recommendedMode, "matatu_relay");
  });

  it("validates settlement moisture-weight variance tolerance", () => {
    const ok = evaluateSettlementVariance({ orderedQty: 100, receivedQty: 98, unitPriceUgx: 1000, acceptableVariancePct: 3 });
    assert.equal(ok.ok, true);
    assert.equal(ok.payableUgx, 98000);

    const review = evaluateSettlementVariance({ orderedQty: 100, receivedQty: 92, unitPriceUgx: 1000, acceptableVariancePct: 3 });
    assert.equal(review.ok, false);
    assert.equal(review.requiresReview, true);
  });

  it("Phase 2: evaluates Pooled Group MOQ progress and expiry", () => {
    const open = evaluatePoolProgress({ targetQty: 10, pledgedQty: 4, expiresAt: "2099-01-01T00:00:00.000Z" }, "2027-01-01T00:00:00.000Z");
    assert.equal(open.fillPct, 40);
    assert.equal(open.isFilled, false);
    assert.equal(open.isExpired, false);

    const expired = evaluatePoolProgress({ targetQty: 10, pledgedQty: 4, expiresAt: "2026-01-01T00:00:00.000Z" }, "2027-01-01T00:00:00.000Z");
    assert.equal(expired.isExpired, true);
  });

  it("Phase 2: parses USSD lot submission strings", () => {
    const ok = parseUssdLotDraft("LOT|produce|Sweet Potatoes|sack_50kg|10|95000|Masaka|rescue");
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.draft.unit, "sack_50kg");
      assert.equal(ok.draft.freshnessTier, "harvest_rescue");
    }
    const bad = parseUssdLotDraft("INVALID|TEXT");
    assert.equal(bad.ok, false);
  });

  it("Phase 3: checks intercity regional bus corridor transit vs shelf life", () => {
    const corridor = {
      id: "cor_1",
      code: "MSK-KLA",
      name: "Masaka -> Kampala",
      originDistrict: "Masaka",
      destinationDistrict: "Kampala",
      operatorName: "Regional Express",
      distanceKm: 130,
      avgSpeedKmh: 50,
      dwellHours: 3,
      maxPayloadKg: 1000,
      baseFeeUgx: 15000,
      perKgFeeUgx: 300,
      active: true,
    };
    const feasible = computeCorridorTransitCheck({ corridor, weightKg: 200, shelfLifeHours: 48 });
    assert.equal(feasible.feasible, true);
    assert.equal(feasible.estimatedFeeUgx, 75000);

    const tooPerishable = computeCorridorTransitCheck({ corridor, weightKg: 200, shelfLifeHours: 6 });
    assert.equal(tooPerishable.feasible, false);
  });

  it("Phase 3: splits relay freight by leg with zero rounding drift", () => {
    for (const total of [0, 15001, 47533, 125000]) {
      const splits = splitRelayFreightByLeg(total);
      const sum = splits.reduce((acc, s) => acc + s.amountUgx, 0);
      assert.equal(sum, total);
      assert.equal(splits.length, 3);
    }
  });
});
