import assert from "node:assert/strict";
import test from "node:test";
import {
  computeFare,
  computeWaterfall,
  DEFAULT_PRICING_CONFIG,
  DEFAULT_MONEY_FLOW_CONFIG,
  splitWalletPayment,
  waterfallBalances,
} from "@peebee/shared";

test("Audit Wave 3 math and pricing fixes", async (t) => {
  await t.test("M14: computeWaterfall balances unconditionally when promo > gross or provider deductions exceed gross, and charges gateway fee on net collected", () => {
    const cfg = structuredClone(DEFAULT_MONEY_FLOW_CONFIG);
    cfg.providerFees.push({
      id: "yo-momo",
      provider: "yo",
      direction: "collection",
      network: "mtn",
      type: "percent",
      percent: 3,
      flat: 0,
      min: 0,
      max: 0,
      effectiveFrom: "2020-01-01",
      enabled: true,
    });
    cfg.modules.ride_boda.commission = { type: "percent", percent: 20, flat: 0, min: 0, max: 0, base: "gross", tiers: [] };
    cfg.modules.ride_boda.gatewayFeeBearer = "provider";

    // Promo exceeds gross: customerPays is 0, gatewayFee must be 0, and waterfallBalances must hold.
    const overPromo = computeWaterfall(cfg, {
      module: "ride_boda",
      rail: "mobile_money",
      provider: "yo",
      network: "mtn",
      gross: 10_000,
      platformFundedDiscount: 25_000,
    });
    assert.equal(overPromo.promoCost, 10_000);
    assert.equal(overPromo.customerPays, 0);
    assert.equal(overPromo.gatewayFee, 0, "100%-discounted order must not incur an external gateway fee");
    assert.equal(waterfallBalances(overPromo), true, "waterfall must balance when promo > gross");

    // Provider deductions exceed gross (100% commission + provider-borne gateway fee)
    cfg.modules.ride_boda.commission = { type: "percent", percent: 100, flat: 0, min: 0, max: 0, base: "gross", tiers: [] };
    const overDeducted = computeWaterfall(cfg, {
      module: "ride_boda",
      rail: "mobile_money",
      provider: "yo",
      network: "mtn",
      gross: 10_000,
    });
    assert.equal(overDeducted.providerShare, 0);
    assert.equal(waterfallBalances(overDeducted), true, "waterfall must balance when provider deductions exceed gross");
  });

  await t.test("M15: splitWalletPayment handles negative cash balances without blocking 100%-credit payments", () => {
    const creditFirst = splitWalletPayment({
      amount: 1_000,
      cash: -500,
      credit: 2_000,
      creditAllowedAmount: 1_000,
      order: "credit_first",
    });
    assert.deepEqual(creditFirst, { credit: 1_000, cash: 0, shortfall: 0 });

    const cashFirst = splitWalletPayment({
      amount: 1_000,
      cash: -500,
      credit: 2_000,
      creditAllowedAmount: 1_000,
      order: "cash_first",
    });
    assert.deepEqual(cashFirst, { credit: 1_000, cash: 0, shortfall: 0 });
  });

  await t.test("M16: computeFare return-trip discount applies to travel fare without discounting pass-through tolls/parking", () => {
    const cfg = structuredClone(DEFAULT_PRICING_CONFIG);
    cfg.profiles.boda.baseFare = 2_000;
    cfg.fees.returnTripDiscountPercent = 50;
    cfg.fees.bookingFee = { enabled: true, amount: 2_000 };
    const now = new Date("2026-05-01T10:00:00Z");

    const oneWay = computeFare(cfg, {
      service: "boda",
      distanceKm: 4,
      rates: { ratePerKm: 1_000, minimumFare: 2_000 },
      now,
      passThrough: 4_000,
      returnTrip: false,
    });
    const returnTrip = computeFare(cfg, {
      service: "boda",
      distanceKm: 4,
      rates: { ratePerKm: 1_000, minimumFare: 2_000 },
      now,
      passThrough: 4_000,
      returnTrip: true,
    });

    // Travel fare is 2000 + 4*1000 = 6000. 50% off travel = -3000 (not -6000 which would discount bookingFee + passThrough).
    assert.equal(oneWay.total - returnTrip.total, 3_000, "return discount must only discount travel fare, not tolls/parking or booking fee");
  });
});
