"use client";

import type { SavedLocation } from "@peebee/shared";
import { Briefcase, Home, LocateFixed, MapPin, Plus } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { readLastSavedLocationId, writeLastSavedLocationId } from "../../lib/laundry-booking-draft";
import { Modal } from "../Modal";

const LocationMapPicker = dynamic(() => import("../LocationMapPicker").then((m) => m.LocationMapPicker), { ssr: false });

export type PickedPlace = {
  locationId: string | null;
  address: string;
  area: string;
  lat?: number;
  lng?: number;
};

function savedIcon(label: string) {
  const l = label.toLowerCase();
  if (l.includes("work") || l.includes("office")) return Briefcase;
  if (l.includes("home")) return Home;
  return MapPin;
}

function placeFromSaved(loc: SavedLocation): PickedPlace {
  return {
    locationId: loc.id,
    address: loc.address || loc.area || loc.label,
    area: loc.area ?? "",
    lat: loc.lat ?? undefined,
    lng: loc.lng ?? undefined,
  };
}

/**
 * Same source and big tile style as other delivery-location screens (Home, Work, …).
 * Saved places come first, one-tap, with current location and add new beside them.
 */
export function LaundryLocations({
  heading,
  value,
  onChange,
}: {
  heading: string;
  value: PickedPlace;
  onChange: (place: PickedPlace) => void;
}) {
  const [saved, setSaved] = useState<SavedLocation[]>([]);
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [addLabel, setAddLabel] = useState("Home");
  const [addError, setAddError] = useState<string | null>(null);
  const [addBusy, setAddBusy] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);

  const load = useCallback(() => {
    api.getLocations().then((r) => setSaved(r.locations)).catch(() => {});
  }, []);
  useEffect(load, [load]);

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
      const loc = res.location;
      setAdding(false);
      setMapOpen(false);
      load();
      pickSaved(loc);
    } catch (err) {
      setAddError(errorMessage(err));
    } finally {
      setAddBusy(false);
    }
  }

  const many = saved.length > 1;

  return (
    <section className="space-y-3" aria-labelledby="lp-places-heading">
      <div className="ph-section-heading"><h2 id="lp-places-heading">{heading}</h2></div>
      {saved.length > 0 && (
        <div className="edge-carousel edge-carousel-flush flex snap-x snap-mandatory gap-3 overflow-x-auto pb-1" role="listbox" aria-label="Saved places">
          {saved.map((loc) => {
            const Icon = savedIcon(loc.label);
            const on = value.locationId === loc.id;
            const sub = [loc.area, loc.address].filter(Boolean).join(" · ");
            return (
              <button
                key={loc.id}
                type="button"
                role="option"
                aria-selected={on}
                onClick={() => pickSaved(loc)}
                className={`flex shrink-0 snap-start items-center gap-3 rounded-2xl border px-3.5 py-3 text-left ${
                  many ? "w-[70%]" : "w-full"
                } ${on ? "border-gold bg-gold/10" : "border-[var(--border-faint)] glass-panel"}`}
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--surface-muted))] text-ink">
                  <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-bold text-ink">{loc.label}</span>
                  {sub ? <span className="block truncate text-xs text-ink-500">{sub}</span> : null}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={useCurrent}
          disabled={locating}
          className={`flex min-h-14 items-center gap-2 rounded-2xl border px-3 py-3 text-left text-sm font-bold disabled:opacity-60 ${
            !value.locationId && value.lat != null ? "border-gold bg-gold/10" : "border-[var(--border-faint)]"
          }`}
        >
          <LocateFixed className="h-5 w-5 shrink-0 text-gold" aria-hidden />
          {locating ? "Finding you…" : "Current location"}
        </button>
        <button
          type="button"
          onClick={() => { setAdding(true); setAddError(null); setAddLabel("Home"); }}
          className="flex min-h-14 items-center gap-2 rounded-2xl border border-[var(--border-faint)] px-3 py-3 text-left text-sm font-bold"
        >
          <Plus className="h-5 w-5 shrink-0 text-gold" aria-hidden />
          Add a place
        </button>
      </div>

      {value.address ? (
        <p className="flex items-start gap-2 text-sm text-ink-500">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-gold" aria-hidden />
          <span className="min-w-0">{[value.area, value.address].filter(Boolean).join(" · ")}</span>
        </p>
      ) : (
        <p className="text-sm text-ink-500">Pick a saved place, use your current location, or add a new one.</p>
      )}
      {locError ? <p role="status" className="text-sm text-ink-500">{locError}</p> : null}

      {adding && !mapOpen && (
        <Modal title="Name your saved place" onClose={() => { if (!addBusy) setAdding(false); }}>
          <div className="space-y-4">
            <p className="text-sm text-ink-500">Choose a name, then drop a pin on the map.</p>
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
            <button type="button" className="lp-store-cart w-full" onClick={() => setMapOpen(true)}>
              Next: pick on the map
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
