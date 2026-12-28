import test from 'node:test';
import { taxipressFarePerSeat, taxipressManifestPresentation, taxipressPassengerFare, type TaxipressManifestPassenger } from '@peebee/shared';
import assert from 'node:assert/strict';
import { priceBooking, redirectedTicketDetails, type BookingDetails } from './details.js';
import { DEFAULT_LUGGAGE_PRICES } from './settings.js';

const settings = { maxLapChildren: 2, childSeatFarePercent: 37, luggageEnabled: true, luggageOptionsShown: 6, luggagePrices: DEFAULT_LUGGAGE_PRICES };
test('a parent may buy seats for children who could travel on a lap; admin prices each seat', () => {
  const result = priceBooking({ adults: 1, children: 2, childSeats: 2, luggage: { standard: 1 } }, 5001, settings);
  assert.equal(result.error, null);
  assert.equal(result.seats, 3);
  assert.equal(result.childSeats, 2);
  assert.equal(result.fareAmount, 8701);
  assert.equal(result.amount, 10701);
});
test('older clients retain the admin lap allowance when they omit child seats', () => {
  assert.equal(priceBooking({ adults: 1, children: 3, luggage: {} }, 5000, settings).childSeats, 1);
  assert.equal(priceBooking({ adults: 1, children: 3, luggage: {} }, 5000, { ...settings, maxLapChildren: 0 }).childSeats, 3);
});
test('a requested allocation cannot exceed child count or evade the lap policy', () => {
  for (const childSeats of [-1, 0, 0.5, 4, NaN]) {
    assert.ok(priceBooking({ adults: 1, children: 3, childSeats, luggage: {} }, 5000, settings).error);
  }
});

test("Taxipress quote and booking round the child seat before multiplying", () => {
  const value = priceBooking({ adults: 1, children: 2, childSeats: 2, luggage: { standard: 1, commercial: 1 } }, 8000, {
    ...settings, childSeatFarePercent: 33.33,
  });
  assert.equal(value.fareAmount, 13332);
  assert.equal(value.luggageAmount, 2000);
  assert.equal(value.amount, 15332);
});

test("VIP per-seat markup and mixed party totals match the booking calculation", () => {
  const fare = taxipressFarePerSeat(10001, true, 20);
  const rules = { ...settings, childSeatFarePercent: 50, maxLapChildren: 0 };
  assert.equal(taxipressFarePerSeat(10001, false, 20), 10001);
  assert.equal(fare, 12001);
  assert.equal(taxipressPassengerFare(fare, 2, 1, 50), 30003);
  assert.equal(priceBooking({ adults: 2, children: 1, childSeats: 1, luggage: {} }, fare, rules).amount, 30003);
});

const manifestBooking: TaxipressManifestPassenger = {
  id: "booking-example", passengerName: "Passenger", passengerPhone: null, seats: 2, amount: 12000,
  paymentMethod: "app", paymentStatus: "paid", status: "booked",
  adults: 1, children: 1, bags: 1,
  requests: { childSeats: 1, luggage: { standard: 1 }, luggageAmount: 2000,
    assistance: "mobility", language: "sw", languageName: "Swahili" }, settlementRecorded: false,
};

test("operator manifest displays saved preparation requests as unconfirmed", () => {
  const info = taxipressManifestPresentation(manifestBooking);
  assert.equal(info.travel, "Booked");
  assert.equal(info.payment, "Paid in app");
  assert.deepEqual(info.luggage, ["1 × Standard"]);
  assert.equal(info.assistance, "Mobility support");
  assert.equal(info.language, "Swahili");
  assert.equal(info.childSeats, 1);
  assert.equal(info.luggageAmount, 2000);
  assert.equal(info.needsReview, true);
  assert.equal(taxipressManifestPresentation({ ...manifestBooking, requests: null }).requestsRecorded, false);
  assert.equal(taxipressManifestPresentation({ ...manifestBooking, status: "boarded" }).needsReview, false);
});

test("operator manifest keeps payment evidence distinct from each transport state", () => {
  const cash = { ...manifestBooking, paymentMethod: "cash" as const, paymentStatus: "pay_driver" as const };
  assert.equal(taxipressManifestPresentation(cash).payment, "Collect UGX 12,000");
  const boarded = taxipressManifestPresentation({ ...cash, status: "boarded", settlementRecorded: false });
  assert.equal(boarded.travel, "Boarded");
  assert.equal(boarded.payment, "Cash — settlement not confirmed");
  const completed = taxipressManifestPresentation({ ...cash, status: "completed", settlementRecorded: true });
  assert.equal(completed.travel, "Trip complete");
  assert.equal(completed.payment, "Settlement recorded");
  assert.equal(taxipressManifestPresentation({ ...cash, status: "no_show" }).travel, "No-show");
  assert.equal(taxipressManifestPresentation({ ...cash, status: "cancelled" }).payment, "Closed booking");
});

test("ticket handoff keeps booking options and uses only the current passenger emergency contact", () => {
  const detail: BookingDetails = {
    adults: 1, children: 0, childSeats: 0, luggage: { standard: 1 }, luggageAmount: 2000, assistance: "boarding",
    language: "en", forSomeoneElse: true, travellerName: "Example Passenger", travellerPhone: "0700000001", emergencyPhone: "0700000002",
  };
  const same = redirectedTicketDetails(detail, { name: "Example Passenger", phone: "+256 700 000 001" });
  assert.equal(same.emergencyPhone, detail.emergencyPhone);
  const different = redirectedTicketDetails(detail, { name: "New Passenger", phone: "0700000003" });
  assert.equal(different.emergencyPhone, null);
  assert.equal(different.travellerName, "New Passenger");
  assert.deepEqual([different.adults, different.luggage, different.luggageAmount, different.assistance], [1, { standard: 1 }, 2000, "boarding"]);
  assert.equal(redirectedTicketDetails(detail, { name: "New Passenger", phone: "0700000003", emergencyPhone: "0700000004" }).emergencyPhone, "0700000004");
  assert.equal(redirectedTicketDetails(detail, { name: "Example Passenger", phone: "0700000001", emergencyPhone: null }).emergencyPhone, null);
});
