import assert from "node:assert/strict";
import test from "node:test";
import { moveDriverReview, moveDriverLoadingInput, moveDriverUnloadingInput, isLegacyMoveDriverRead } from "../lib/move-driver-review.ts";

const stamp = "2026-12-27T10:00:00Z";
const base = { orderId: "move-1", role: "driver", orderStage: "Shop" };
const assigned = { order_id: "move-1", freight_stage: "assigned", custody_active: 0, restricted_review_required: 0 };
const collection = { ...assigned, freight_stage: "driver_at_collection", driver_arrived_collection_at: stamp };
const agreed = { ...collection, freight_stage: "manifest_agreed", manifest_sender_agreed_at: stamp, manifest_driver_agreed_at: stamp, manifest_locked_at: stamp };
const loaded = { ...agreed, freight_stage: "loaded_in_custody", loading_sender_confirmed_at: stamp, loading_driver_confirmed_at: stamp, custody_active: 1 };
const transit = { ...loaded, freight_stage: "in_transit", departed_at: stamp };
const destination = { ...transit, freight_stage: "arrived_destination", arrived_destination_at: stamp };
const review = (move, changes = {}) => moveDriverReview({ ...base, move, ...changes });

test("driver moves to collection and records physical arrival only on the applicable order stages", () => {
  assert.equal(review(assigned).canApproach, true);
  assert.equal(review(assigned, { orderStage: "Match" }).canApproach, false);
  assert.equal(review(assigned).canArriveCollection, false);
  assert.equal(review(assigned, { orderStage: "Deliver" }).canArriveCollection, true);
  assert.equal(review(collection, { orderStage: "Arrived" }).canConfirmManifest, true);
  assert.equal(review(collection, { orderStage: "Arrived" }).canConfirmLoading, false);
});

test("loading is a separate confirmation after both manifest inspections and any required review", () => {
  assert.equal(review({ ...collection, manifest_driver_agreed_at: stamp }, { orderStage: "Arrived" }).canConfirmLoading, false);
  assert.equal(review(agreed, { orderStage: "Arrived" }).canConfirmLoading, true);
  assert.equal(review({ ...agreed, restricted_review_required: 1, restricted_review_status: "pending" }, { orderStage: "Arrived" }).canConfirmLoading, false);
  assert.equal(review({ ...agreed, loading_driver_confirmed_at: stamp }, { orderStage: "Arrived" }).canConfirmLoading, false);
});

test("departure and destination arrival follow recorded dual custody, not a passenger pickup", () => {
  assert.equal(review(agreed, { orderStage: "PickedUp" }).canDepart, false);
  assert.equal(review(loaded, { orderStage: "PickedUp" }).canDepart, true);
  assert.equal(review(loaded, { orderStage: "PickedUp" }).canArriveDestination, false);
  assert.equal(review(transit, { orderStage: "PickedUp" }).canArriveDestination, true);
  assert.equal(review(transit, { orderStage: "PickedUp" }).canConfirmUnloading, false);
  assert.equal(review(destination, { orderStage: "PickedUp" }).canConfirmUnloading, true);
});

test("settlement is available only after recorded good-condition dual unloading and released custody", () => {
  assert.equal(review(destination, { orderStage: "PickedUp" }).canRequestSettlement, false);
  assert.equal(review({ ...destination, freight_stage: "exception_hold" }, { orderStage: "Handover" }).canRequestSettlement, false);
  const released = { ...destination, freight_stage: "unloaded_confirmed", custody_active: 0, unloading_condition: "good", unloading_driver_confirmed_at: stamp, unloading_recipient_confirmed_at: stamp };
  assert.equal(review(released, { orderStage: "Handover" }).canRequestSettlement, true);
  assert.equal(review(released, { orderStage: "PickedUp" }).canRequestSettlement, false);
  assert.equal(review({ ...released, unloading_recipient_confirmed_at: null }, { orderStage: "Handover" }).canRequestSettlement, false);
  assert.equal(review({ ...released, freight_stage: "completed" }, { orderStage: "Settle" }).canRequestSettlement, false);
});

test("a different role or record does not expose a driver handover action", () => {
  assert.equal(review(assigned, { role: "owner" }), null);
  assert.equal(review({ ...assigned, order_id: "move-2" }), null);
  assert.equal(review({ ...assigned, custody_active: null }).canApproach, false);
});

test("customer/recipient code is optional for off-app confirmation, never needed once that party confirmed", () => {
  assert.deepEqual(moveDriverLoadingInput("", "Loaded", false), { conditionNote: "Loaded" });
  assert.deepEqual(moveDriverLoadingInput("123456", "", false), { loadingCode: "123456" });
  assert.equal(moveDriverLoadingInput("123", "", false), null);
  assert.deepEqual(moveDriverLoadingInput("123456", "", true), {});
  assert.deepEqual(moveDriverUnloadingInput("good", "", "654321", false), { condition: "good", unloadingCode: "654321" });
  assert.deepEqual(moveDriverUnloadingInput("good", "", "654321", true), { condition: "good" });
});

test("driver identifies delivery condition explicitly and records an exception instead of releasing it", () => {
  assert.equal(moveDriverUnloadingInput("", "", "", false), null);
  assert.equal(moveDriverUnloadingInput("damaged", "", "", false), null);
  assert.deepEqual(moveDriverUnloadingInput("partial", "One carton missing", "654321", false), { condition: "partial", conditionNote: "One carton missing" });
  assert.equal(moveDriverUnloadingInput("good", "", "12", false), null);
});


test("only the verified legacy-assignment response enables original cargo controls", () => {
  assert.equal(isLegacyMoveDriverRead({ status: 409, code: "legacy_move_booking" }), true);
  assert.equal(isLegacyMoveDriverRead({ status: 404, code: "not_found" }), false);
  assert.equal(isLegacyMoveDriverRead({ status: 503, code: "migration_pending" }), false);
  assert.equal(isLegacyMoveDriverRead({ status: 409, code: "session_changed" }), false);
  assert.equal(isLegacyMoveDriverRead(new Error("Network unavailable")), false);
});
