import test from "node:test";
import assert from "node:assert/strict";
import { foodOrderStatus, foodOrderAwaitingConfirmation } from "@peebee/shared";

test("seller queue distinguishes payment, preparation, delivery and collection states", () => {
  assert.equal(foodOrderAwaitingConfirmation("Fund"), true);
  assert.equal(foodOrderAwaitingConfirmation("Shop", false), true);
  assert.equal(foodOrderAwaitingConfirmation("Shop", true), false);
  assert.equal(foodOrderAwaitingConfirmation("Cancelled", false), false);
  assert.equal(foodOrderStatus("Fund"), "Awaiting payment confirmation");
  assert.equal(foodOrderStatus("Create"), "Awaiting a rider");
  assert.equal(foodOrderStatus("Create", { fulfillmentMode: "collection" }), "Awaiting confirmation");
  assert.equal(foodOrderStatus("Shop", { funded: false, sellerStatus: "accepted" }), "Awaiting payment confirmation");
  assert.equal(foodOrderStatus("Shop", { funded: true, sellerStatus: "pending_acceptance" }), "Awaiting seller acceptance");
  assert.equal(foodOrderStatus("Shop", { funded: true, sellerStatus: "accepted" }), "Accepted");
  assert.equal(foodOrderStatus("Shop", { funded: true, sellerStatus: "preparing" }), "Preparing");
  assert.equal(foodOrderStatus("Approve", { funded: true, sellerStatus: "ready", fulfillmentMode: "delivery" }), "Ready for rider pickup");
  assert.equal(foodOrderStatus("Approve", { funded: true, sellerStatus: "ready", fulfillmentMode: "collection" }), "Ready for customer collection");
  assert.equal(foodOrderStatus("Shop", { funded: true, sellerStatus: "picked_up", fulfillmentMode: "collection" }), "Customer collection confirmed");
  assert.equal(foodOrderStatus("Substitute", { funded: true, sellerStatus: "ready" }), "Item change requested");
  assert.equal(foodOrderStatus("Handover", { fulfillmentMode: "collection" }), "Collected · settlement pending");
  assert.equal(foodOrderStatus("Handover", { fulfillmentMode: "delivery" }), "Delivered · settlement pending");
  assert.equal(foodOrderStatus("Settle", { sellerStatus: "ready" }), "Completed");
  assert.equal(foodOrderStatus("Cancelled", { sellerStatus: "preparing" }), "Cancelled");
});
