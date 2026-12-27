import assert from "node:assert/strict";
import test from "node:test";
import { moveCustomerHandoverReview, moveUnloadingReview } from "../lib/move-handover-review.ts";

const stamp = "2026-12-27T10:00:00Z";
const base = { orderId: "move-1", role: "customer", orderStage: "Arrived", assigned: true, paymentConfirmed: true };
const collection = { order_id: "move-1", freight_stage: "driver_at_collection", driver_arrived_collection_at: stamp, custody_active: 0, restricted_review_required: 0 };
const review = (move, changes = {}) => moveCustomerHandoverReview({ ...base, move, ...changes });
const agreed = { ...collection, freight_stage: "manifest_agreed", manifest_sender_agreed_at: stamp, manifest_driver_agreed_at: stamp, manifest_locked_at: stamp };
const destination = { ...agreed, freight_stage: "arrived_destination", loading_sender_confirmed_at: stamp, loading_driver_confirmed_at: stamp, custody_active: 1, arrived_destination_at: stamp };

test("a customer can confirm the manifest at collection, not loading before both sides agree", () => {
  const first = review(collection);
  assert.equal(first.canConfirmManifest, true);
  assert.equal(first.canConfirmLoading, false);
  const senderOnly = review({ ...collection, manifest_sender_agreed_at: stamp });
  assert.equal(senderOnly.senderManifest, true);
  assert.equal(senderOnly.manifestAgreed, false);
  assert.equal(senderOnly.canConfirmManifest, false);
  assert.equal(senderOnly.canConfirmLoading, false);
  assert.equal(review(agreed).canConfirmLoading, true);
});

test("loading waits for recorded payment, assignment and any necessary operations approval", () => {
  assert.equal(review(agreed, { paymentConfirmed: false }).canConfirmLoading, false);
  assert.equal(review(agreed, { assigned: false }).canConfirmLoading, false);
  assert.equal(review({ ...agreed, restricted_review_required: 1, restricted_review_status: "pending" }).canConfirmLoading, false);
  assert.equal(review({ ...agreed, restricted_review_required: 1, restricted_review_status: "approved" }).canConfirmLoading, true);
  assert.equal(review({ ...agreed, loading_sender_confirmed_at: stamp }).canConfirmLoading, false);
});

test("unloading becomes reviewable only when recorded cargo custody has reached the destination", () => {
  assert.equal(review({ ...destination, freight_stage: "in_transit" }, { orderStage: "PickedUp" }).canConfirmUnloading, false);
  assert.equal(review(destination, { orderStage: "PickedUp" }).canConfirmUnloading, true);
  assert.equal(review({ ...destination, unloading_recipient_confirmed_at: stamp }, { orderStage: "PickedUp" }).canConfirmUnloading, false);
  assert.equal(review({ ...destination, freight_stage: "exception_hold" }, { orderStage: "PickedUp" }).canConfirmUnloading, false);
});

test("released custody is distinct from a single unloading confirmation", () => {
  const one = review({ ...destination, unloading_recipient_confirmed_at: stamp }, { orderStage: "PickedUp" });
  assert.equal(one.released, false);
  assert.equal(one.custodyLabel, "Recorded in driver custody");
  const both = review({ ...destination, unloading_recipient_confirmed_at: stamp, unloading_driver_confirmed_at: stamp, freight_stage: "unloaded_confirmed", custody_active: 0 }, { orderStage: "Handover" });
  assert.equal(both.released, true);
  assert.equal(both.canConfirmUnloading, false);
  assert.equal(review({ ...destination, custody_active: null }, { orderStage: "PickedUp" }).custodyLabel, "Custody status unavailable");
});

test("customer action panel is not presented on a different role or an unrelated booking", () => {
  assert.equal(review(collection, { role: "driver" }), null);
  assert.equal(review({ ...collection, order_id: "move-2" }), null);
  assert.equal(review(collection, { orderStage: "Cancelled" }).canConfirmManifest, false);
});

test("unloading condition must be selected explicitly; exceptions require a useful note", () => {
  assert.equal(moveUnloadingReview("", ""), null);
  assert.equal(moveUnloadingReview("damaged", " "), null);
  assert.deepEqual(moveUnloadingReview("partial", " One carton missing "), { condition: "partial", conditionNote: "One carton missing" });
  assert.deepEqual(moveUnloadingReview("good", ""), { condition: "good" });
  assert.equal(moveUnloadingReview("refused", "x".repeat(501)), null);
});
