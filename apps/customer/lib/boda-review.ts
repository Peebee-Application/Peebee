import type { RidePassenger, RideQuote, RideStopInput } from "@peebee/shared";
import type { Place } from "./places";

type LocatedPlace = Place & { lat: number; lng: number };
export type BodaReview = {
  kind: "standard" | "offer";
  pickup: LocatedPlace;
  destination: LocatedPlace;
  stops: LocatedPlace[];
  passenger: RidePassenger | null;
  quote: RideQuote;
  amount: number;
};

function located(place: Place | null | undefined): LocatedPlace | null {
  if (!place || place.lat == null || place.lng == null || !Number.isFinite(place.lat) || !Number.isFinite(place.lng)) return null;
  return { label: place.label, area: place.area, address: place.address, lat: place.lat, lng: place.lng };
}

/** Only open a review of the current full server quote and ordered itinerary. */
export function prepareBodaReview(input: {
  kind: BodaReview["kind"]; pickup?: Place | null; destination?: Place | null;
  stops: Place[]; passenger: RidePassenger | null; quote: RideQuote | null; offerAmount?: number | null;
}): BodaReview | null {
  const pickup = located(input.pickup), destination = located(input.destination);
  const stops = input.stops.map(located);
  const quote = input.quote;
  if (!pickup || !destination || stops.some((s) => s === null) || !quote || quote.stops !== stops.length || stops.length > quote.maxStops || !Number.isFinite(quote.quote) || quote.quote <= 0) return null;
  const amount = input.kind === "offer" ? input.offerAmount : quote.quote;
  if (amount == null || !Number.isInteger(amount) || amount <= 0) return null;
  if (input.kind === "offer" && (!quote.offers || amount < quote.offers.min || amount > quote.offers.max)) return null;
  return {
    kind: input.kind, pickup, destination, stops: stops.filter((stop): stop is LocatedPlace => stop !== null),
    passenger: input.passenger ? { name: input.passenger.name, phone: input.passenger.phone } : null,
    quote: { ...quote, offers: quote.offers ? { ...quote.offers } : null }, amount,
  };
}

function quoteTerms(quote: RideQuote) {
  return [quote.quote, quote.base, quote.stopFees, quote.stopFee, quote.stops, quote.distanceKm, quote.maxStops, quote.roundedFrom ?? null,
    quote.offers ? [quote.offers.min, quote.offers.max, quote.offers.ttlMinutes, quote.offers.maxRaises] : null];
}
export function sameBodaQuote(a: RideQuote, b: RideQuote): boolean {
  return JSON.stringify(quoteTerms(a)) === JSON.stringify(quoteTerms(b));
}
/** Keep the review bound to the displayed passenger, exact ordered coordinates and quoted terms. */
export function bodaReviewKey(review: BodaReview): string {
  return JSON.stringify([review.kind, review.pickup, review.destination, review.stops, review.passenger, quoteTerms(review.quote), review.amount]);
}
export function sameBodaReview(a: BodaReview, b: BodaReview | null): boolean {
  return b != null && bodaReviewKey(a) === bodaReviewKey(b);
}
export function reviewedStopInputs(review: BodaReview): RideStopInput[] {
  return review.stops.map((s) => ({ area: s.area ?? s.label, address: s.address ?? undefined, lat: s.lat, lng: s.lng }));
}
export function reviewedQuoteInput(review: BodaReview) {
  return { pickupLat: review.pickup.lat, pickupLng: review.pickup.lng, destinationLat: review.destination.lat, destinationLng: review.destination.lng,
    stops: review.stops.map((stop) => ({ lat: stop.lat, lng: stop.lng })) };
}

/** Build the order from the accepted review (not the editable board). The
 * expected fare is the total offered by the booker, not the app's reference quote. */
export function reviewedOfferOrder(review: BodaReview, listId: string) {
  if (review.kind !== "offer") throw new Error("A fare offer must be reviewed before submission.");
  return {
    listId, type: "parcel" as const, isRide: true, paymentRail: "escrow" as const,
    pickupArea: review.pickup.area ?? undefined, pickupAddress: review.pickup.address ?? undefined,
    pickupLat: review.pickup.lat, pickupLng: review.pickup.lng,
    destinationArea: review.destination.area ?? undefined, destinationAddress: review.destination.address ?? undefined,
    destinationLat: review.destination.lat, destinationLng: review.destination.lng,
    fareOffer: review.amount, expectedFare: review.amount,
    ...(review.stops.length ? { stops: reviewedStopInputs(review) } : {}),
    ...(review.passenger ? { passenger: review.passenger } : {}),
  };
}

/** A reviewed handoff may auto-book only the exact positive reviewed total. */
export function canAutoBookReviewedBoda(reviewed: number | null | undefined, current: number | null | undefined): boolean {
  return typeof reviewed === "number" && Number.isSafeInteger(reviewed) && reviewed > 0 && current === reviewed;
}
