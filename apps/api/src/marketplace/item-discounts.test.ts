import assert from "node:assert/strict";
import test from "node:test";
import { allocateItemDiscounts } from "./item-discounts.js";

test("checkout records both proportional and item-specific BOGO discounts", () => {
  assert.deepEqual(allocateItemDiscounts([{ price: 10000, quantity: 1 }, { price: 5000, quantity: 1 }], 5000, "bogo"), [
    { gross: 10000, proportional: 3333, specific: 0, freeUnits: 0 },
    { gross: 5000, proportional: 1667, specific: 5000, freeUnits: 1 },
  ]);
});

test("allocation preserves every shilling for fractional shares and repeated quantities", () => {
  const allocations = allocateItemDiscounts([{ price: 101, quantity: 2 }, { price: 99, quantity: 1 }], 100, "fixed");
  assert.equal(allocations.reduce((sum, row) => sum + row.proportional, 0), 100);
  assert.deepEqual(allocations.map((row) => row.specific), allocations.map((row) => row.proportional));
  assert.throws(() => allocateItemDiscounts([{ price: 10, quantity: 1 }], 11));
});
