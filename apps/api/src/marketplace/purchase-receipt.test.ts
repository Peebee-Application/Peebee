import assert from "node:assert/strict";
import { test } from "node:test";
import { reviewedPurchaseReceipt } from "./purchase-receipt.js";
test("full receipt records exactly reviewed quantities, never defaults missing or partial counts", () => {
  const items=[{productId:"a",quantity:20},{productId:"b",quantity:5}];
  const raw=JSON.stringify(items);
  assert.deepEqual(reviewedPurchaseReceipt(raw,items),items);
  for(const bad of [undefined,[],[{productId:"a",quantity:20}], [{productId:"a",quantity:15},items[1]], [{productId:"a",quantity:21},items[1]], [{productId:"a",quantity:"20"},items[1]], [{productId:"a",quantity:0},items[1]], [...items].reverse()]) assert.equal(reviewedPurchaseReceipt(raw,bad),null);
  for(const bad of ["malformed","[]",JSON.stringify([{productId:"a",quantity:0}]),JSON.stringify([{productId:"",quantity:1}])]) assert.equal(reviewedPurchaseReceipt(bad,items),null);
});
