"use client";

import type { SavedLocation } from "@peebee/shared";
import { Briefcase, History, Home, LocateFixed, MapPin, Plus, type LucideIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { readLastSavedLocationId, writeLastSavedLocationId } from "../../lib/laundry-booking-draft";
import { loadPlaces, placeFromSaved as ridePlaceFromSaved, type Place } from "../../lib/places";
import { Modal } from "../Modal";

const LocationMapPicker = dynamic(() => import("../LocationMapPicker").then((m) => m.LocationMapPicker), { ssr: false });

export type PickedPlace = {
  locationId: string | null;
  label?: string;
  address: string;
  area: string;
  lat?: number;
  lng?: number;
};

function savedIcon(label: string): LucideIcon {
  if (/\b(work|office)\b/i.test(label)) return Briefcase;
  if (/\bhome\b/i.test(label)) return Home;
  return MapPin;
}

export function placeFromSaved(loc: SavedLocation): PickedPlace {
  return {
    locationId: loc.id,
    label: loc.label,
    address: loc.address || loc.area || loc.label,
    area: loc.area ?? "",
    lat: loc.lat ?? undefined,
    lng: loc.lng ?? undefined,
  };
}

function fromRidePlace(place: Place, locationId: string | null = null, label?: string): PickedPlace {
  return {
    locationId,
    label,
    address: place.address || place.area || place.label,
    area: place.area ?? "",
    lat: place.lat ?? undefined,
    lng: place.lng ?? undefined,
  };
}

const sameSpot = (a: { address?: string | null; lat?: number | null; lng?: number | null }, b: { address?: string | null; lat?: number | null; lng?: number | null }) =>
  !!(a.address && b.address && a.address === b.address) ||
  (a.lat != null && b.lat != null && Math.abs(a.lat - b.lat) < 0.0005 && Math.abs((a.lng ?? 0) - (b.lng ?? 0)) < 0.0005);

/** Map a PlaceFlow result back to a laundry pick, matching a saved place when it is the same spot. */
export function pickedFromSearch(place: Place, saved: SavedLocation[] = []): PickedPlace {
  const hit = saved.find((s) => sameSpot(ridePlaceFromSaved(s), place));
  return fromRidePlace(place, hit?.id ?? null, hit?.label);
}

function PlaceCard({
  icon: Icon,
  label,
  tag,
  selected,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  tag?: string;
  selected?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={!!selected}
      onClick={onClick}
      className={`ride-place shrink-0 snap-start ${selected ? "is-on" : ""}`}
      aria-label={tag ? `${label}, ${tag}` : label}
    >
      <span className="ride-place__icon"><Icon className="h-4 w-4" aria-hidden /></span>
      <span className="min-w-0 text-left">
        <span className="block max-w-[150px] truncate text-[13px] font-bold text-ink">{label}</span>
        {tag ? <span className="block max-w-[150px] truncate text-[11px] font-semibold text-ink-500">{tag}</span> : null}
      </span>
    </button>
  );
}

/**
 * Rides-style horizontally sliding place cards: compact white chip, grey
 * icon, bold name, "Saved · area" / "Recent · area" subline. Current location
 * and Add a place sit in the same row. The next card peeks at the right edge.
 */
export function LaundryLocations({
  heading,
  value,
  onChange,
}: {
  heading?: string;
  value: PickedPlace;
  onChange: (place: PickedPlace) => void;
}) {
  const [saved, setSaved] = useState<SavedLocation[]>([]);
  const [recent, setRecent] = useState<Place[]>([]);
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [addLabel, setAddLabel] = useState("Home");
  const [addError, setAddError] = useState<string | null>(null);
  const [addBusy, setAddBusy] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const railRef = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    loadPlaces(true).then((r) => {
      setSaved(r.saved);
      setRecent(r.recent);
    }).catch(() => {});
  }, []);
  useEffect(load, [load]);

  // Saved/recent arrive after the Current and Add cards, and scroll anchoring
  // would otherwise keep those later cards in view, hiding the saved row.
  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    const selected = rail.querySelector(".ride-place.is-on") as HTMLElement | null;
    if (selected) selected.scrollIntoView({ inline: "start", block: "nearest", behavior: "auto" });
    else rail.scrollLeft = 0;
  }, [saved, recent, value.locationId]);

  function pickSaved(loc: SavedLocation) {
    writeLastSavedLocationId(loc.id);
    onChange(placeFromSaved(loc));
  }

  function useCurrent() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setLocError("This device can't share a location. Pick a saved place or add one.");
      return;
    }
    setLocating(true);
    setLocError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        onChange({
          locationId: null,
          address: value.address.trim() && value.locationId == null ? value.address : "Current location",
          area: value.area,
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
      },
      () => {
        setLocating(false);
        setLocError("We couldn't get your location. Check the permission and try again, or pick a saved place.");
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  async function saveNew(point: { lat: number; lng: number; area?: string | null; address?: string | null }) {
    if (!addLabel.trim()) {
      setAddError("Give it a name, e.g. Home or Work.");
      return;
    }
    setAddBusy(true);
    setAddError(null);
    try {
      const res = await api.saveLocation({
        label: addLabel.trim(),
        area: point.area?.slice(0, 120) ?? undefined,
        address: point.address?.slice(0, 240) || `Pinned location (${point.lat.toFixed(4)}, ${point.lng.toFixed(4)})`,
        lat: point.lat,
        lng: point.lng,
      });
      setAdding(false);
      setMapOpen(false);
      load();
      pickSaved(res.location);
    } catch (err) {
      setAddError(errorMessage(err));
    } finally {
      setAddBusy(false);
    }
  }

  const currentOn = !value.locationId && value.lat != null;
  const recentCards = recent.filter((r) => r.lat != null && !saved.some((s) => sameSpot(ridePlaceFromSaved(s), r)));

  return (
    <section className="space-y-3" aria-labelledby={heading ? "lp-places-heading" : undefined}>
      {heading ? (
        <div className="ph-section-heading"><h2 id="lp-places-heading">{heading}</h2></div>
      ) : null}
      <div
        ref={railRef}
        className="edge-carousel flex snap-x snap-mandatory gap-2 overflow-x-auto pb-1"
        style={{ ["--carousel-gutter" as string]: "20px", overflowAnchor: "none" }}
        role="listbox"
        aria-label={heading ?? "Places"}
      >
        {saved.map((loc) => {
          const tag = loc.area && loc.area !== loc.label ? `Saved · ${loc.area}` : "Saved";
          return (
            <PlaceCard
              key={loc.id}
              icon={savedIcon(loc.label)}
              label={loc.label}
              tag={tag}
              selected={value.locationId === loc.id}
              onClick={() => pickSaved(loc)}
            />
          );
        })}
        {recentCards.map((place, i) => {
          const tag = place.area && place.area !== place.label ? `Recent · ${place.area}` : "Recent";
          const selected = !value.locationId && sameSpot(value, place);
          return (
            <PlaceCard
              key={`r-${place.address ?? i}`}
              icon={History}
              label={place.label}
              tag={tag}
              selected={selected}
              onClick={() => onChange(fromRidePlace(place))}
            />
          );
        })}
        <PlaceCard
          icon={LocateFixed}
          label={locating ? "Finding you…" : "Current location"}
          selected={currentOn}
          onClick={useCurrent}
        />
        <PlaceCard
          icon={Plus}
          label="Add a place"
          onClick={() => { setAdding(true); setAddError(null); setAddLabel("Home"); }}
        />
      </div>
      {locError ? <p role="status" className="text-[15px] text-ink-500">{locError}</p> : null}

      {adding && !mapOpen && (
        <Modal title="Name your saved place" onClose={() => { if (!addBusy) setAdding(false); }}>
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {["Home", "Work", "Office"].map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => setAddLabel(name)}
                  className={`min-h-12 rounded-full border px-4 text-sm font-semibold ${
                    addLabel === name ? "border-gold bg-gold/15" : "border-[var(--border-faint)]"
                  }`}
                >
                  {name}
                </button>
              ))}
            </div>
            <input
              value={addLabel}
              onChange={(e) => setAddLabel(e.target.value)}
              placeholder="Location name"
              maxLength={60}
              className="min-h-12 w-full rounded-xl border border-[var(--border-faint)] px-4 text-base outline-none focus:border-gold"
            />
            {addError ? <p role="alert" className="text-sm text-red-700">{addError}</p> : null}
            <button type="button" className="ph-primary" onClick={() => setMapOpen(true)}>
              Next
            </button>
          </div>
        </Modal>
      )}
      {adding && mapOpen && (
        <LocationMapPicker
          onCancel={() => setMapOpen(false)}
          onConfirm={(loc) => void saveNew(loc)}
        />
      )}
    </section>
  );
}

/** Preselect the last used saved place, or the first one on the list. */
export function defaultLaundryPlace(locations: SavedLocation[]): PickedPlace | null {
  if (locations.length === 0) return null;
  const last = readLastSavedLocationId();
  const loc = (last && locations.find((l) => l.id === last)) || locations[0];
  return placeFromSaved(loc);
}
