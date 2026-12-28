"use client";

import { BottomDrawer } from "../BottomDrawer";
import { formatUgx } from "../../lib/ride-home";
import type { BodaReview } from "../../lib/boda-review";

export function BodaReviewDrawer({ review, current, busy, error, onClose, onConfirm }: {
  review: BodaReview; current: boolean; busy: boolean; error: string | null; onClose: () => void; onConfirm: () => void;
}) {
  const offer = review.kind === "offer";
  const places = [{ type: "Pickup", place: review.pickup }, ...review.stops.map((place, i) => ({ type: `Stop ${i + 1}`, place })), { type: "Drop-off", place: review.destination }];
  return <BottomDrawer isOpen title={offer ? "Review your Boda offer" : "Review your Boda ride"} onClose={onClose} overlayClassName="z-[85]">
    <div className="space-y-4" aria-busy={busy}>
      <section className="home-card space-y-2" aria-label="Passenger and booking account">
        <p className="text-sm font-bold text-ink">Passenger: {review.passenger?.name ?? "You"}</p>
        {review.passenger && <p className="text-xs text-ink-500">{review.passenger.phone} · You manage the booking and payment.</p>}
      </section>
      <ol className="home-card space-y-3" aria-label="Ordered itinerary">
        {places.map(({type,place},i) => <li key={`${i}-${place.lat}-${place.lng}`} className="space-y-0.5">
          <p className="text-xs font-semibold text-ink-500">{type}</p>
          <p className="break-words text-sm font-bold text-ink">{place.label}</p>
          {place.address && place.address !== place.label && <p className="break-words text-xs text-ink-500">{place.address}</p>}
        </li>)}
      </ol>
      <dl className="home-card space-y-2 text-sm">
        <div className="flex justify-between gap-3"><dt>App fare before stop fees</dt><dd className="font-semibold">{formatUgx(review.quote.base)}</dd></div>
        {review.stops.length > 0 && <div className="flex justify-between gap-3"><dt>Stop fees ({review.stops.length})</dt><dd className="font-semibold">{formatUgx(review.quote.stopFees)}</dd></div>}
        <div className="flex justify-between gap-3"><dt>App fare for this route</dt><dd>{formatUgx(review.quote.quote)}</dd></div>
        {offer && <div className="flex justify-between gap-3 border-t border-[var(--border-faint)] pt-2 font-bold text-ink"><dt>Your total offer</dt><dd>{formatUgx(review.amount)}</dd></div>}
      </dl>
      <p className="text-xs leading-5 text-ink-500">{offer ? "Your offer is the proposed total for this itinerary, including the listed stops. Riders may accept, counter or decline. Review the agreed fare before paying." : "This quote includes the listed stops in order. Check with the passenger before booking for someone else. Review the fare again if it changes."}</p>
      {!current && <p role="status" className="text-sm font-semibold text-ink">The itinerary or quote changed. Return and review the latest details.</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={onClose} disabled={busy} className="min-h-12 flex-1 rounded-full border border-[var(--border-faint)] px-3 text-sm font-bold text-ink disabled:opacity-50">Edit details</button>
        <button type="button" onClick={onConfirm} disabled={busy || !current} className="min-h-12 flex-1 rounded-full bg-gold px-3 text-sm font-bold text-ink-gold disabled:opacity-50">{busy ? "Checking fare…" : offer ? `Send ${formatUgx(review.amount)} offer` : `Book ${formatUgx(review.amount)}`}</button>
      </div>
    </div>
  </BottomDrawer>;
}
