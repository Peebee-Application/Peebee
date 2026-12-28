import assert from "node:assert/strict";
import test from "node:test";
import { rideParticipantPresentation } from "./ride-participants.js";

test("self-booked ride keeps the same person for passenger, chat and payment", () => {
  const p = rideParticipantPresentation({customer_name:"  Example Booker  "});
  assert.equal(p.delegated,false);
  assert.equal(p.passenger,"Example Booker");
  assert.equal(p.contactFallback,"Call passenger");
  assert.equal(p.messageLabel,"Message passenger");
  assert.equal(p.paymentPending,"Waiting for the passenger’s payment");
});

test("a separate passenger keeps the booker responsible for payment and app confirmation", () => {
  const p = rideParticipantPresentation({customer_name:"Example Booker",passenger_name:"Example Passenger",passenger_phone:"0700000001"});
  assert.equal(p.delegated,true);
  assert.equal(p.passenger,"Example Passenger");
  assert.equal(p.booker,"Example Booker");
  assert.equal(p.passengerPhone,"0700000001");
  assert.equal(p.contactFallback,"Call booker");
  assert.equal(p.messageLabel,"Message booker");
  assert.equal(p.paymentPending,"Waiting for the booker’s payment");
  assert.equal(p.confirmationPending,"Waiting for booker confirmation");
});

test("partial delegated details never substitute the booker's name as the passenger", () => {
  const p = rideParticipantPresentation({customer_name:"Example Booker",passenger_phone:"0700000001"});
  assert.equal(p.passenger,"Passenger");
  assert.equal(p.booker,"Example Booker");
  assert.equal(p.messageLabel,"Message booker");
  const namedOnly = rideParticipantPresentation({customer_name:"Example Booker",passenger_name:"Example Passenger"});
  assert.equal(namedOnly.passengerPhone,null);
  assert.equal(namedOnly.contactFallback,"Call booker");
});
