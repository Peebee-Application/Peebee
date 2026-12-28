import assert from "node:assert/strict";
import test from "node:test";
import { ambulanceAvailabilityMessage } from "./ambulance-request";

test("availability states do not confirm clinical acceptance", () => {
  assert.match(ambulanceAvailabilityMessage(null), /Checking/);
  assert.match(ambulanceAvailabilityMessage("failed"), /couldn’t be verified/);
  assert.match(ambulanceAvailabilityMessage(0), /No matching vehicle/);
  assert.match(ambulanceAvailabilityMessage(2), /has not accepted/);
  assert.match(ambulanceAvailabilityMessage(2), /equipment and service availability are not confirmed/);
});
