import assert from "node:assert/strict";
import test from "node:test";
import { computeOrderShoppingPrincipal } from "./service.js";

test("Audit 12 GRO-DA03: shopping_fee is excluded from vendor-purchase principal", () => {
  // Exact Audit 12 GRO-DA03 example: 25,000 goods + 3,000 shopping fee + 5,000 delivery = 33,000 total.
  const principal = computeOrderShoppingPrincipal({
    estimated_total: 33000,
    delivery_fee: 5000,
    shopping_fee: 3000,
  });
  assert.equal(principal, 25000, "vendor-purchase principal must remain 25,000, not 28,000");

  // Non-market orders without shopping_fee preserve existing behaviour.
  assert.equal(
    computeOrderShoppingPrincipal({ final_total: 40000, delivery_fee: 4000 }),
    36000,
  );

  // Floors at 0 if fees exceed total.
  assert.equal(
    computeOrderShoppingPrincipal({ estimated_total: 5000, delivery_fee: 4000, shopping_fee: 3000 }),
    0,
  );
});
