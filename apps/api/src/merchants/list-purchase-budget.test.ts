import assert from "node:assert/strict";
import test from "node:test";
import { summarizeListPurchaseBudget } from "./list-purchase-budget.js";

test("list merchant budget separates recorded allocations, refunds, and pending reservations", () => {
  const awaiting = {status:"awaiting_confirmation", amount:2000};
  const held = {status:"held", amount:21000};
  const cancelled = {status:"cancelled", amount:9000};
  assert.deepEqual(summarizeListPurchaseBudget({principal_funded:25000,principal_allocated:21000,principal_refunded:1000}, [awaiting, held, cancelled]), {funded:25000, allocated:21000, refunded:1000, reserved:2000, remaining:1000});
  assert.deepEqual(summarizeListPurchaseBudget({principal_funded:25000, principal_allocated:21000, principal_refunded:4000}, [held]), {funded:25000, allocated:21000, refunded:4000, reserved:0, remaining:0});
  assert.deepEqual(summarizeListPurchaseBudget(undefined, []), {funded:0, allocated:0, refunded:0, reserved:0, remaining:0});
  assert.equal(summarizeListPurchaseBudget({principal_funded:1000, principal_allocated:900}, [awaiting]).remaining,0);
});
