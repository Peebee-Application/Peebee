import test from "node:test";
import assert from "node:assert/strict";
import { ambulanceRequestedScope, ambulanceTransportStatus } from "./ambulance-transport-status.js";

test("requested scope preserves the actual record and does not invent an ICU category", () => {
  assert.equal(ambulanceRequestedScope("Ambulance"), "Requested category: Ambulance");
  assert.equal(ambulanceRequestedScope("ICU ambulance"), "Requested category: ICU ambulance");
  assert.equal(ambulanceRequestedScope(null), "Requested ambulance category not available");
  assert.equal(ambulanceRequestedScope(" "), "Requested ambulance category not available");
});

test("transport stages describe recording, not clinical acceptance or delivery", () => {
  assert.match(ambulanceTransportStatus("Match", false).detail, /not an emergency call/);
  assert.equal(ambulanceTransportStatus("Match", true).title, "Transport provider assigned");
  assert.match(ambulanceTransportStatus("Match", true).detail, /does not establish clinical suitability/);
  assert.match(ambulanceTransportStatus("Shop", true).detail, /does not establish clinical suitability/);
  assert.match(ambulanceTransportStatus("Deliver", true).detail, /not verified emergency dispatch/);
  assert.equal(ambulanceTransportStatus("Arrived", true).title, "Provider reported arrival");
  assert.match(ambulanceTransportStatus("PickedUp", true).detail, /not verified/);
  assert.match(ambulanceTransportStatus("Handover", true).detail, /does not confirm a medical handover/);
  assert.match(ambulanceTransportStatus("Settle", true).detail, /does not confirm clinical care/);
  assert.equal(ambulanceTransportStatus("Cancelled", true).title, "Transport request cancelled");
});
