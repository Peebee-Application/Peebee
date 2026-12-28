import test from "node:test";
import assert from "node:assert/strict";
import { moveIncidentInput, moveIncidentReview } from "../src/move-incident-review.ts";

const active = { role:"customer", assigned:true, orderStage:"PickedUp", freightStage:"in_transit", custody:1, claims:[] };
test("normal incident input records only facts and selected affected items", () => {
  assert.deepEqual(moveIncidentInput("vehicle_failure", " Engine stopped at roadside ", [" Box ", "Box"]), {
    kind:"vehicle_failure", description:"Engine stopped at roadside", affectedItems:["Box"],
  });
});
test("new issue needs a recognized type and meaningful description", () => {
  assert.equal(moveIncidentInput("", "Engine stopped", []), null);
  assert.equal(moveIncidentInput("other", "bad", []), null);
  assert.equal(moveIncidentInput("other", "x".repeat(1001), []), null);
});
test("affected items stay within existing API limits", () => {
  assert.equal(moveIncidentInput("missing","Missing declared pieces", ["x".repeat(121)]), null);
  assert.equal(moveIncidentInput("missing","Missing declared pieces", Array.from({length:31}, (_,i)=>String(i))), null);
});
test("assigned active sender and driver have ordinary report option", () => {
  assert.equal(moveIncidentReview(active).canReport, true);
  assert.equal(moveIncidentReview({...active, role:"driver"}).canReport, true);
  assert.equal(moveIncidentReview({...active, freightStage:"driver_at_collection", orderStage:"Arrived", custody:0}).canReport, true);
});
test("terminal or unavailable freight status remains read-only", () => {
  for (const change of [{orderStage:"Settle"},{freightStage:"returned"},{freightStage:"completed"},{custody:null},{assigned:false}]) {
    assert.equal(moveIncidentReview({...active,...change}).canReport, false);
  }
});
test("claim statuses distinguish operations recommendations and recorded decisions", () => {
  const states = ["open","under_review","approved_for_finance","resolved","rejected","unknown"];
  const {records} = moveIncidentReview({...active, claims:states.map((status,i)=>({id:String(i),kind:"damaged",description:"Damaged box",status,claimed_amount:5000,approved_payout_amount:5000,resolution_note:"Internal review",created_at:"2026-12-27 10:00:00"}))});
  assert.deepEqual(records.map(r=>r.status), ["Received · awaiting support review","Support reviewing","Recommended for independent Finance review","Claim decision recorded","Claim not approved","Review status unavailable"]);
  assert.equal("approved_payout_amount" in records[3],false);
  assert.equal("resolution_note" in records[3],false);
  assert.equal(records[0].date,"2026-12-27");
});
test("exception hold keeps recorded custody explicit even after claim decision", () => {
  const view = moveIncidentReview({...active, freightStage:"exception_hold", claims:[{status:"resolved"}]});
  assert.match(view.recoveryMessage,/Cargo remains in recorded custody/);
  assert.match(view.recoveryMessage,/does not release cargo/);
  assert.match(moveIncidentReview({...active, freightStage:"exception_hold", custody:0}).recoveryMessage,/does not confirm a replacement driver or refund/);
});
test("return is separate from financial recovery", () => {
  assert.match(moveIncidentReview({...active, freightStage:"returned", custody:0}).recoveryMessage,/Payment or compensation recovery is separate/);
});
