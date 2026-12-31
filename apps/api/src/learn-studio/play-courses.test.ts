import assert from "node:assert/strict";
import { test } from "node:test";
import { parsePlayPriceTiers, pickPlaySkuForPrice } from "./play-courses.js";
import { parsePlayCoursePurchase, parsePlayPurchase } from "./play-verifier.js";

const BINDING = "a".repeat(64);
const NOW = Date.parse("2026-12-31T12:00:00Z");

function validRaw(overrides: Record<string, unknown> = {}) {
  return {
    orderId: "GPA.1234-5678-9012-34567",
    obfuscatedExternalAccountId: BINDING,
    purchaseCompletionTime: "2026-12-31T11:55:00Z",
    acknowledgementState: "ACKNOWLEDGEMENT_STATE_PENDING",
    purchaseStateContext: { purchaseState: "PURCHASED" },
    productLineItem: [
      {
        productId: "learn_course_tier_2",
        productOfferDetails: {
          quantity: 1,
          refundableQuantity: 1,
          consumptionState: "CONSUMPTION_STATE_YET_TO_BE_CONSUMED",
        },
      },
    ],
    ...overrides,
  };
}

test("parsePlayPriceTiers sorts by ceiling and ignores invalid entries", () => {
  const tiers = parsePlayPriceTiers([
    "50000:learn_course_tier_2",
    "bad-entry",
    "15000:learn_course_tier_1",
    "0:invalid_zero",
    "150000:learn_course_tier_3",
  ]);
  assert.deepEqual(tiers, [
    { maxPriceUgx: 15000, productId: "learn_course_tier_1" },
    { maxPriceUgx: 50000, productId: "learn_course_tier_2" },
    { maxPriceUgx: 150000, productId: "learn_course_tier_3" },
  ]);
  assert.equal(pickPlaySkuForPrice(10000, tiers), "learn_course_tier_1");
  assert.equal(pickPlaySkuForPrice(15000, tiers), "learn_course_tier_1");
  assert.equal(pickPlaySkuForPrice(25000, tiers), "learn_course_tier_2");
  assert.equal(pickPlaySkuForPrice(150001, tiers), null);
  assert.equal(pickPlaySkuForPrice(0, tiers), null);
});

test("parsePlayCoursePurchase validates SKU, binding, and admin-gated test purchases", () => {
  const live = parsePlayCoursePurchase(validRaw(), "learn_course_tier_2", BINDING, NOW);
  assert.equal(live.state, "purchased");

  const testBlocked = parsePlayCoursePurchase(
    validRaw({ testPurchaseContext: { fopType: "TEST" } }),
    "learn_course_tier_2",
    BINDING,
    NOW,
  );
  assert.equal(testBlocked.state, "invalid");

  const testAllowed = parsePlayCoursePurchase(
    validRaw({ testPurchaseContext: { fopType: "TEST" } }),
    "learn_course_tier_2",
    BINDING,
    NOW,
    { allowTestPurchases: true },
  );
  assert.equal(testAllowed.state, "purchased");

  assert.equal(parsePlayCoursePurchase(validRaw(), "wrong_sku", BINDING, NOW).state, "invalid");
  assert.equal(parsePlayCoursePurchase(validRaw(), "learn_course_tier_2", "b".repeat(64), NOW).state, "invalid");
  assert.equal(
    parsePlayCoursePurchase(validRaw({ purchaseStateContext: { purchaseState: "PENDING" } }), "learn_course_tier_2", BINDING, NOW).state,
    "pending",
  );
  assert.equal(
    parsePlayCoursePurchase(validRaw({ purchaseStateContext: { purchaseState: "CANCELLED" } }), "learn_course_tier_2", BINDING, NOW).state,
    "canceled",
  );
});

test("parsePlayPurchase preserves Deep Learn default rejection of test purchases", () => {
  const product = { productId: "learn_course_tier_2", durationDays: 30 };
  assert.equal(
    parsePlayPurchase(validRaw({ testPurchaseContext: { fopType: "TEST" } }), product, BINDING, NOW).state,
    "invalid",
  );
  const optedIn = parsePlayPurchase(
    validRaw({ testPurchaseContext: { fopType: "TEST" } }),
    product,
    BINDING,
    NOW,
    { allowTestPurchases: true },
  );
  assert.equal(optedIn.state, "purchased");
});
