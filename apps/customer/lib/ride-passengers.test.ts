import assert from "node:assert/strict";
import test from "node:test";
import { prepareRidePassenger, confirmRidePassenger, canSharePassengerTrip, passengerTripStatus } from "./ride-passengers.js";

test("a delegated passenger is trimmed and validated before review", () => {
  assert.deepEqual(prepareRidePassenger("  Example Rider  ", " +256 700 000001 "), { name: "Example Rider", phone: "+256 700 000001" });
  assert.equal(prepareRidePassenger(" ", "+256700000001"), null);
  assert.equal(prepareRidePassenger("Example Rider", "12345"), null);
});

test("both saved and newly entered passenger details need an explicit booker acknowledgement", () => {
  const saved = { name: "Example Rider", phone: "0700000001" };
  const entered = { name: " New Passenger ", phone: " +256700000002 " };
  assert.equal(confirmRidePassenger(saved, false), null);
  assert.equal(confirmRidePassenger(entered, false), null);
  assert.deepEqual(confirmRidePassenger(saved, true), saved);
  assert.deepEqual(confirmRidePassenger(entered, true), { name: "New Passenger", phone: "+256700000002" });
});

test("share actions are shown only for an available trip link before settlement or cancellation", () => {
  for (const stage of ["Create", "Match", "Shop", "Deliver", "Arrived", "PickedUp", "Handover"]) {
    assert.equal(canSharePassengerTrip(stage, true), true);
    assert.equal(canSharePassengerTrip(stage, false), false);
  }
  for (const stage of ["Settle", "Cancelled"]) assert.equal(canSharePassengerTrip(stage, true), false);
});


test("passenger tracking labels distinguish matching, preparation, actual travel and arrival confirmation", () => {
  assert.equal(passengerTripStatus("Match", true), "Driver matched · booking confirmation pending");
  assert.equal(passengerTripStatus("Match", false), "Looking for a driver");
  assert.equal(passengerTripStatus("Shop", true), "Ride confirmed · driver preparing for pickup");
  assert.equal(passengerTripStatus("Shop", false), "Looking for a driver");
  assert.equal(passengerTripStatus("Deliver", true), "Driver heading to pickup");
  assert.equal(passengerTripStatus("PickedUp", true), "Trip in progress");
  assert.equal(passengerTripStatus("Handover", true), "Arrival confirmed in the booking app");
});
