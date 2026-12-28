import assert from "node:assert/strict";
import test from "node:test";
import { TAXIPRESS_DEFAULT_LUGGAGE_PRICES as DEFAULT_LUGGAGE_PRICES, type TaxipressBooking } from "@peebee/shared";
import { bookedFareBreakdown, cancellationQuote, summarizeLuggageQuote, taxipressBoardingInstruction, taxipressTicketAudience, taxipressTicketBoardingReady, taxipressTicketHandoffReady, taxipressTravelMessage, ticketPayment } from "./taxipress-disclosure";
import { emptyDraft, taxipressDraftForTaxi, taxipressTravellerDetailsValid, taxipressTravellerReady, updateTaxipressDraft } from "./taxipress-draft";

test("TaxiPress shopping quote distinguishes free and stage-assessed luggage and shows the known booking amount", () => {
  const luggage = { personal: 1, standard: 2, commercial: 3 };
  const types = ["personal", "standard", "large", "excess", "fragile", "commercial"] as const;
  const summary = summarizeLuggageQuote(true, types, DEFAULT_LUGGAGE_PRICES, luggage);
  assert.deepEqual(summary, { pricedAmount: 4000, selectedCount: 6, assessmentCount: 3 });
  assert.equal(10000 + summary.pricedAmount, 14000);
  const stagePrices = { ...DEFAULT_LUGGAGE_PRICES, standard: null };
  assert.deepEqual(summarizeLuggageQuote(true, types, stagePrices, luggage), { pricedAmount: 0, selectedCount: 6, assessmentCount: 5 });
  assert.deepEqual(summarizeLuggageQuote(false, types, stagePrices, luggage), { pricedAmount: 0, selectedCount: 0, assessmentCount: 0 });
  assert.deepEqual(summarizeLuggageQuote(true, ["personal"], stagePrices, luggage), { pricedAmount: 0, selectedCount: 1, assessmentCount: 0 });
});

test("Ticket breakdown uses saved amounts and does not invent missing or inconsistent passenger fare", () => {
  const details = { adults: 1, children: 0, childSeats: 0, luggage: { standard: 2 }, luggageAmount: 4000,
    assistance: null, language: null, forSomeoneElse: false, travellerName: null, travellerPhone: null, emergencyPhone: null };
  assert.deepEqual(bookedFareBreakdown({ amount: 15000, details, seatChoiceFee: 1000 }), { passengerFare: 10000, luggage: 4000, seatChoice: 1000 });
  assert.equal(bookedFareBreakdown({ amount: 3000, details }), null);
  assert.equal(bookedFareBreakdown({ amount: 15000, details: null }), null);
});

test("Boarding, paid status and financial settlement are displayed independently", () => {
  assert.deepEqual(ticketPayment({ status: "booked", paymentStatus: "paid", receiptRef: null }).stamp, { label: "PAID", tone: "paid" });
  assert.equal(ticketPayment({ status: "booked", paymentStatus: "pay_driver", receiptRef: null }).label, "Pay the driver");
  assert.equal(ticketPayment({ status: "boarded", paymentStatus: "pay_driver", receiptRef: null }).stamp.tone, "pending");
  assert.equal(ticketPayment({ status: "completed", paymentStatus: "pay_driver", receiptRef: null }).label, "Cash payment — no settlement receipt");
  assert.equal(ticketPayment({ status: "boarded", paymentStatus: "paid", receiptRef: "receipt-example" }).stamp.label, "SETTLED");
  assert.equal(ticketPayment({ status: "boarded", paymentStatus: "unpaid", receiptRef: null }).stamp.label, "PENDING");
  assert.equal(ticketPayment({ status: "no_show", paymentStatus: "paid", receiptRef: null }).stamp.label, "CANCELLED");
});

test("Cancelling with full retention discloses the fee and zero refund", () => {
  const free = { allowed: true, reason: null, free: true, fee: 0, refund: 10000 };
  assert.match(cancellationQuote(free), /UGX 10,000 to your wallet, no cancellation fee/);
  assert.match(cancellationQuote({ ...free, free: false, fee: 2500, refund: 7500 }), /UGX 2,500 retained; UGX 7,500 to your wallet/);
  assert.match(cancellationQuote({ ...free, free: false, fee: 10000, refund: 0 }), /UGX 10,000 retained; no wallet refund/);
  assert.match(cancellationQuote({ ...free, refund: 0 }), /No wallet refund is quoted/);
});

test("delegated passenger needs a fresh review of the selected journey and contacts", () => {
  const initial = emptyDraft("route", "taxi");
  assert.equal(taxipressTravellerReady(initial, false), true);
  const passenger = updateTaxipressDraft(initial, {
    forSomeoneElse: true, travellerName: "Example Passenger", travellerPhone: "0700000001", emergencyPhone: "0700000002",
  });
  assert.equal(taxipressTravellerDetailsValid(passenger), true);
  assert.equal(taxipressTravellerReady(passenger, true), false);
  const reviewed = updateTaxipressDraft(passenger, { travellerReviewed: true });
  assert.equal(taxipressTravellerReady(reviewed, true), true);
  assert.equal(taxipressTravellerReady(reviewed, false), false);
  assert.equal(taxipressTravellerReady(updateTaxipressDraft(reviewed, { adults: 2 }), true), false);
  assert.equal(taxipressTravellerReady(updateTaxipressDraft(reviewed, { queueId: "new-taxi" }), true), false);
  assert.equal(taxipressTravellerReady(updateTaxipressDraft(reviewed, { emergencyPhone: "0700000003" }), true), false);
  assert.equal(taxipressTravellerReady(updateTaxipressDraft(reviewed, { luggage: { standard: 1 } }), true), true);
  const changed = updateTaxipressDraft(reviewed, { travellerPhone: "0700000004" });
  assert.equal(changed.emergencyPhone, "");
  assert.equal(changed.travellerReviewed, false);
  const self = updateTaxipressDraft(reviewed, { forSomeoneElse: false });
  assert.deepEqual([self.travellerName, self.travellerPhone, self.emergencyPhone, self.travellerReviewed], ["", "", "", false]);
});

test("options step uses only a reviewed draft for the selected route and taxi", () => {
  const draft = emptyDraft("route", "taxi");
  assert.equal(taxipressDraftForTaxi(draft, "route", "taxi"), draft);
  assert.equal(taxipressDraftForTaxi(null, "route", "taxi"), null);
  assert.equal(taxipressDraftForTaxi(draft, "other", "taxi"), null);
  assert.equal(taxipressDraftForTaxi(draft, "route", "other"), null);
});

const ticket: TaxipressBooking = {
  id: "ticket", orderId: "order", status: "booked", seats: 1, farePerSeat: 5000, amount: 5000,
  paymentMethod: "app", paymentStatus: "paid", ticketCode: "ticket-example", publicViewToken: "view-example",
  createdAt: "2026-01-01", payBy: null, cancel: { allowed: true, reason: null, free: true, fee: 0, refund: 5000 },
  outcome: null, receiptRef: null, route: { id: "route", fromName: "Start", toName: "End", directionLabel: "A to B" },
  taxi: { queueId: "taxi", plate: "example", seatLayout: "14", driverName: null, driverPhone: null, status: "in_line", position: 1, seatsLeft: 7 },
  details: { adults: 1, children: 0, childSeats: 0, luggage: {}, luggageAmount: 0, assistance: null, language: null,
    forSomeoneElse: true, travellerName: "Passenger", travellerPhone: "0700000001", emergencyPhone: null },
};

test("ticket presentation distinguishes booker and actual recipient", () => {
  assert.equal(taxipressTicketAudience(ticket), "booker");
  assert.equal(taxipressTicketAudience({ ...ticket, sharedWithMe: true }), "recipient");
  assert.equal(taxipressTicketAudience({ ...ticket, details: null }), "traveller");
  assert.match(taxipressBoardingInstruction(ticket), /travelling passenger shows this ticket/);
  assert.match(taxipressTravelMessage({ ...ticket, status: "boarded" }), /passenger has boarded/);
  assert.match(taxipressTravelMessage({ ...ticket, sharedWithMe: true, status: "boarded" }), /You're on board/);
});

test("handoff waits for the ready ticket and is a booking-owner action", () => {
  assert.equal(taxipressTicketHandoffReady(ticket), true);
  assert.equal(taxipressTicketBoardingReady({ ...ticket, paymentStatus: "unpaid" }), false);
  assert.equal(taxipressTicketHandoffReady({ ...ticket, paymentStatus: "unpaid" }), false);
  assert.equal(taxipressTicketHandoffReady({ ...ticket, paymentStatus: "pay_driver" }), true);
  assert.equal(taxipressTicketHandoffReady({ ...ticket, publicViewToken: undefined }), false);
  assert.equal(taxipressTicketHandoffReady({ ...ticket, sharedWithMe: true }), false);
  assert.equal(taxipressTicketHandoffReady({ ...ticket, status: "boarded" }), false);
  assert.equal(taxipressTicketHandoffReady({ ...ticket, openTicket: { validUntil: null, expired: true } }), false);
});
