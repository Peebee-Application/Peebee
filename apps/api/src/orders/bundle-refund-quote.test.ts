import assert from "node:assert/strict";
import test from "node:test";
import { bundleRefundQuote } from "./bundle-refund-quote.js";

test("a BOGO refund uses the selected discount policy", () => {
  const items = [
    { id: "dress", unitPrice: 10000, quantity: 1, proportionalDiscount: 3333, specificDiscount: 0, specificFreeUnits: 0 },
    { id: "trousers", unitPrice: 5000, quantity: 1, proportionalDiscount: 1667, specificDiscount: 5000, specificFreeUnits: 1 },
  ];
  assert.deepEqual(bundleRefundQuote({ items, merchandiseTotal: 10000, policy: "proportional", itemId: "trousers", quantity: 1 }), { amount: 3333 });
  assert.deepEqual(bundleRefundQuote({ items, merchandiseTotal: 10000, policy: "item_discount", itemId: "trousers", quantity: 1 }), { amount: 0 });
  assert.deepEqual(bundleRefundQuote({ items, merchandiseTotal: 10000, policy: "proportional" }), { amount: 10000 });
});

test("older discounted orders use proportional allocation or require review for specific discounts", () => {
  const items = [{ id: "a", unitPrice: 10000, quantity: 1 }, { id: "b", unitPrice: 5000, quantity: 1 }];
  assert.deepEqual(bundleRefundQuote({ items, merchandiseTotal: 10000, policy: "proportional", itemId: "b", quantity: 1 }), { amount: 3333 });
  assert.ok("support" in bundleRefundQuote({ items, merchandiseTotal: 10000, policy: "item_discount", itemId: "b", quantity: 1 }));
});

test("partial quantities preserve free-unit and proportional semantics", () => {
  const item = { id: "a", unitPrice: 5000, quantity: 2, proportionalDiscount: 5000, specificDiscount: 5000, specificFreeUnits: 1 };
  assert.deepEqual(bundleRefundQuote({ items: [item], merchandiseTotal: 5000, policy: "proportional", itemId: "a", quantity: 1 }), { amount: 2500 });
  assert.deepEqual(bundleRefundQuote({ items: [item], merchandiseTotal: 5000, policy: "item_discount", itemId: "a", quantity: 1 }), { amount: 0 });
  assert.deepEqual(bundleRefundQuote({ items: [item], merchandiseTotal: 5000, policy: "item_discount", itemId: "a", quantity: 2 }), { amount: 5000 });
  assert.ok("support" in bundleRefundQuote({ items: [item], merchandiseTotal: 5000, policy: "proportional", itemId: "a", quantity: 3 }));
  assert.ok("support" in bundleRefundQuote({ items: [{ ...item, specificFreeUnits: 2 }], merchandiseTotal: 5000, policy: "item_discount", itemId: "a", quantity: 1 }), "corrupt free-unit records cannot create a quote");
  assert.ok("support" in bundleRefundQuote({ items: [{ ...item, proportionalDiscount: 4999 }], merchandiseTotal: 5000, policy: "proportional", itemId: "a", quantity: 1 }), "discount records must reconcile to the amount paid");
  assert.ok("support" in bundleRefundQuote({ items: [{ id: "a", unitPrice: 10, quantity: 1, proportionalDiscount: -10 }, { id: "b", unitPrice: 10, quantity: 1, proportionalDiscount: 20 }], merchandiseTotal: 10, policy: "proportional" }), "invalid allocations require review even if they sum correctly");
});
