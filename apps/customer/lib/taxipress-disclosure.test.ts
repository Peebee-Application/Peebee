import assert from "node:assert/strict";
import test from "node:test";
import { TAXIPRESS_DEFAULT_LUGGAGE_PRICES as DEFAULT_LUGGAGE_PRICES } from "@peebee/shared";
import { bookedFareBreakdown, cancellationQuote, summarizeLuggageQuote, ticketPayment } from "./taxipress-disclosure";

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
