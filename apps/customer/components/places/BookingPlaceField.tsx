"use client";

import { Briefcase, CalendarClock, ChevronDown, Clock, History, Home, MapPin, Search, type LucideIcon } from "lucide-react";
import { useEffect, useState, type ReactNode, type Ref } from "react";
import { loadPlaces, placeFromSaved, type Place, type PlacesBootstrap } from "../../lib/places";

export function BookingPlaceField({
  label, onSearch, whenLabel, whenOpen, onToggleWhen, whenControls, disabled,
}: {
  label: string;
  onSearch: () => void;
  whenLabel?: string;
  whenOpen?: boolean;
  onToggleWhen?: () => void;
  whenControls?: string;
  disabled?: boolean;
}) {
  return (
    <div className="ride-where flex items-center gap-2 rounded-[18px] p-1.5 pl-4">
      <button type="button" onClick={onSearch} disabled={disabled} className="flex min-h-12 min-w-0 flex-1 items-center gap-3 text-left">
        <Search className="h-[22px] w-[22px] shrink-0 text-ink" strokeWidth={2.2} aria-hidden />
        <span className="truncate text-[19px] font-bold tracking-tight text-ink">{label}</span>
      </button>
      {whenLabel && onToggleWhen ? (
        <button type="button" onClick={onToggleWhen} disabled={disabled} aria-expanded={whenOpen} aria-controls={whenControls} className="ride-when-btn flex h-11 shrink-0 items-center gap-1.5 rounded-[13px] px-3 text-[13px] font-bold text-ink">
          <Clock className="h-4 w-4" aria-hidden /> {whenLabel}
          <ChevronDown className={`h-3.5 w-3.5 transition-transform motion-reduce:transition-none ${whenOpen ? "rotate-180" : ""}`} aria-hidden />
        </button>
      ) : null}
    </div>
  );
}

export function bookingPlaceIcon(label: string) {
  if (/\b(work|office)\b/i.test(label)) return Briefcase;
  if (/\bhome\b/i.test(label)) return Home;
  return MapPin;
}

export function BookingPlaceRail({ children, railRef }: { children: ReactNode; railRef?: Ref<HTMLDivElement> }) {
  return <div ref={railRef} className="edge-carousel flex snap-x gap-2 overflow-x-auto pb-0.5" role="group" aria-label="Suggested places">{children}</div>;
}

export function BookingPlaceChip({
  label, tag, icon: Icon, hot, selected, upcoming, disabled, onClick,
}: {
  label: string;
  tag?: string;
  icon: LucideIcon;
  hot?: boolean;
  selected?: boolean;
  upcoming?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-pressed={selected} className={`ride-place shrink-0 snap-start ${upcoming ? "is-upcoming" : ""} ${hot ? "is-hot" : ""} ${selected ? "is-on" : ""}`} aria-label={tag ? `${label}, ${tag}` : label}>
      <span className="ride-place__icon"><Icon className="h-4 w-4" aria-hidden /></span>
      <span className="min-w-0 text-left">
        <span className="block max-w-[150px] truncate text-[13px] font-bold text-ink">{label}</span>
        {tag ? <span className="block max-w-[150px] truncate text-[11px] font-semibold text-ink-500">{tag}</span> : null}
      </span>
    </button>
  );
}

export function sameBookingSpot(a: Place, b: Place): boolean {
  return !!(a.address && b.address && a.address === b.address)
    || (a.lat != null && a.lng != null && b.lat != null && b.lng != null && Math.abs(a.lat - b.lat) < 0.0005 && Math.abs(a.lng - b.lng) < 0.0005);
}

export function BookingPlaceSuggestions({ onPick, value, disabled }: { onPick: (place: Place) => void; value?: Place | null; disabled?: boolean }) {
  const [places, setPlaces] = useState<PlacesBootstrap | null>(null);
  useEffect(() => {
    let active = true;
    void loadPlaces().then((result) => { if (active) setPlaces(result); });
    return () => { active = false; };
  }, []);
  if (!places) return null;
  const saved = places.saved.map((location) => ({ key: location.id, place: placeFromSaved(location), tag: "Saved", icon: bookingPlaceIcon(location.label) }));
  const recent = places.recent
    .filter((place) => place.lat != null && place.lng != null && !saved.some((item) => sameBookingSpot(item.place, place)))
    .slice(0, Math.max(0, 7 - saved.length))
    .map((place, index) => ({ key: `recent-${index}`, place, tag: "Recent", icon: History }));
  if (saved.length + recent.length === 0) return null;
  return (
    <BookingPlaceRail>
      {[...saved, ...recent].map(({ key, place, tag, icon }) => (
        <BookingPlaceChip key={key} label={place.label} icon={icon}
          tag={place.area && place.area !== place.label ? `${tag} · ${place.area}` : tag}
          selected={value ? sameBookingSpot(value, place) : undefined}
          disabled={disabled} onClick={() => onPick(place)} />
      ))}
    </BookingPlaceRail>
  );
}

export function BookingTimeChoices({
  id, choices, value, onPick, custom,
}: {
  id: string;
  choices: { id: string; label: string; at: string | null }[];
  value: string | null;
  onPick: (value: string | null) => void;
  custom?: { min?: string; max?: string; onChange: (value: string) => void };
}) {
  return (
    <div id={id} className="space-y-2">
      <div role="radiogroup" aria-label="When" className="edge-carousel flex gap-2 overflow-x-auto pb-0.5">
        {choices.map((choice) => (
          <button key={choice.id} type="button" role="radio" aria-checked={value === choice.at} onClick={() => onPick(choice.at)}
            className={`ride-chip shrink-0 ${value === choice.at ? "is-on" : ""}`}>
            {choice.label}
          </button>
        ))}
      </div>
      {custom ? (
        <label className="flex items-center gap-2 text-xs font-semibold text-ink-500">
          <CalendarClock className="h-4 w-4" aria-hidden /> Or pick a time
          <input type="datetime-local" value={value ?? ""} min={custom.min} max={custom.max}
            onChange={(event) => custom.onChange(event.target.value)}
            className="min-h-10 flex-1 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-2 text-sm text-ink" />
        </label>
      ) : null}
    </div>
  );
}
