"use client";

import type { Place } from "../../lib/places";
import { BookingLocationTimePrompt } from "./BookingLocationTimePrompt";
import { BookingPlaceField, BookingPlaceSuggestions } from "./BookingPlaceField";

export function DeliveryLocationPrompt({ place, onPick, onSearch, onClose }: {
  place: Place | null;
  onPick: (place: Place) => void;
  onSearch: () => void;
  onClose: () => void;
}) {
  return (
    <BookingLocationTimePrompt title="Delivery location" onClose={onClose} onDone={onClose} disabled={!place}>
      <BookingPlaceField label={place?.label || "Deliver to?"} onSearch={onSearch} />
      <BookingPlaceSuggestions value={place} onPick={onPick} />
    </BookingLocationTimePrompt>
  );
}
