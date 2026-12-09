"use client";

import type { Place } from "../../lib/places";
import { BookingLocationTimePrompt } from "./BookingLocationTimePrompt";
import { BookingPlaceField, BookingPlaceSuggestions } from "./BookingPlaceField";

export function DeliveryLocationPrompt({ place, onPick, onSearch, onClose, onDone }: {
  place: Place | null;
  onPick: (place: Place) => void;
  onSearch: () => void;
  onClose: () => void;
  onDone: (place: Place) => void;
}) {
  return (
    <BookingLocationTimePrompt title="Delivery location" onClose={onClose} onDone={() => { if (place) onDone(place); }} disabled={!place}>
      <BookingPlaceField label={place?.label || "Deliver to?"} onSearch={onSearch} />
      <BookingPlaceSuggestions value={place} onPick={onPick} />
    </BookingLocationTimePrompt>
  );
}
