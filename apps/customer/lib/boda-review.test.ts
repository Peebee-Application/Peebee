import assert from "node:assert/strict";
import test from "node:test";
import type { RideQuote } from "@peebee/shared";
import { canAutoBookReviewedBoda, prepareBodaReview, reviewedStopInputs, reviewedQuoteInput, reviewedOfferOrder, sameBodaReview, sameBodaQuote } from "./boda-review.js";

const place = (label: string, lat: number) => ({label, lat, lng: 32, area: label, address: null});
const pickup = place("Pickup", 0.1), destination = place("Destination", 0.4);
const a = place("First stop", 0.2), b = place("Second stop", 0.3);
const quote: RideQuote = { quote: 10000, base: 8000, stopFees: 2000, stopFee: 1000, stops: 2, distanceKm: 30, maxStops: 3, offers: {min:7000,max:14000,ttlMinutes:3,maxRaises:2} };
const input = {kind:"offer" as const,pickup,destination,stops:[a,b],passenger:{name:"Example passenger",phone:"0700000001"},quote,offerAmount:9000};

test("offer review retains delegated rider, ordered stops and total as separate from the app quote", () => {
  const review = prepareBodaReview(input)!;
  assert.equal(review.amount,9000);
  assert.equal(review.quote.quote,10000);
  assert.equal(review.passenger?.name,"Example passenger");
  assert.deepEqual(reviewedStopInputs(review).map(s=>s.area), ["First stop","Second stop"]);
  assert.deepEqual(reviewedQuoteInput(review).stops,[{lat:0.2,lng:32},{lat:0.3,lng:32}]);
});

test("review requires the current complete itinerary, supported stops and reported offer band", () => {
  assert.equal(prepareBodaReview({...input,quote:null}),null);
  assert.equal(prepareBodaReview({...input,stops:[a]}),null);
  assert.equal(prepareBodaReview({...input,stops:[a,{...b,lat:null}]}),null);
  assert.equal(prepareBodaReview({...input,quote:{...quote,maxStops:1}}),null);
  assert.equal(prepareBodaReview({...input,quote:{...quote,offers:null}}),null);
  assert.equal(prepareBodaReview({...input,offerAmount:15000}),null);
  assert.equal(prepareBodaReview({...input,kind:"standard"})?.amount,10000);
});

test("edited order, passenger, amount or quote terms do not silently retain an earlier review", () => {
  const review = prepareBodaReview(input)!;
  assert.equal(sameBodaReview(review,prepareBodaReview(input)),true);
  assert.equal(sameBodaReview(review,prepareBodaReview({...input,stops:[b,a]})),false);
  assert.equal(sameBodaReview(review,prepareBodaReview({...input,passenger:null})),false);
  assert.equal(sameBodaReview(review,prepareBodaReview({...input,offerAmount:9500})),false);
  assert.equal(sameBodaQuote(quote,{...quote}),true);
  assert.equal(sameBodaQuote(quote,{...quote,base:7500,stopFees:2500}),false);
  assert.equal(sameBodaQuote(quote,{...quote,offers:{...quote.offers!,max:13000}}),false);
});


test("the ordinary booking payload uses the reviewed offered total and exact ordered passenger itinerary", () => {
  const review = prepareBodaReview(input)!;
  const order = reviewedOfferOrder(review,"example-list");
  assert.equal(order.listId,"example-list");
  assert.equal(order.fareOffer,9000);
  assert.equal(order.expectedFare,9000);
  assert.deepEqual(order.passenger,input.passenger);
  assert.deepEqual(order.stops?.map(stop=>stop.area), ["First stop","Second stop"]);
  assert.equal(order.pickupLat,0.1);
  assert.equal(order.destinationLat,0.4);
  assert.throws(()=>reviewedOfferOrder(prepareBodaReview({...input,kind:"standard"})!,"example-list"));
});


test("a reviewed standard ride auto-books only its exact positive total, never a changed or missing quote", () => {
  const reviewed = prepareBodaReview({...input,kind:"standard"})!;
  assert.equal(canAutoBookReviewedBoda(reviewed.amount, 10000), true);
  assert.equal(canAutoBookReviewedBoda(reviewed.amount, 10500), false);
  assert.equal(canAutoBookReviewedBoda(reviewed.amount, 9500), false);
  assert.equal(canAutoBookReviewedBoda(reviewed.amount, null), false);
  assert.equal(canAutoBookReviewedBoda(undefined, 10000), false);
  assert.equal(canAutoBookReviewedBoda(0, 0), false);
});
