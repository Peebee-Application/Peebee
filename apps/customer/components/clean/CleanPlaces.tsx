"use client";

import type { SavedLocation } from "@peebee/shared";
import { History, LocateFixed, Plus } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { writeLastSavedLocationId } from "../../lib/laundry-booking-draft";
import { loadPlaces, placeFromSaved as ridePlaceFromSaved, type Place } from "../../lib/places";
import { pickedFromSearch, placeFromSaved, type PickedPlace } from "../laundry/LaundryLocations";
import { Modal } from "../Modal";
import { BookingPlaceChip, BookingPlaceRail, bookingPlaceIcon } from "../places/BookingPlaceField";

const LocationMapPicker = dynamic(() => import("../LocationMapPicker").then((m) => m.LocationMapPicker), { ssr: false });

const sameSpot = (a: { address?: string | null; lat?: number | null; lng?: number | null }, b: { address?: string | null; lat?: number | null; lng?: number | null }) =>
  !!(a.address && b.address && a.address === b.address) ||
  (a.lat != null && b.lat != null && Math.abs(a.lat - b.lat) < 0.0005 && Math.abs((a.lng ?? 0) - (b.lng ?? 0)) < 0.0005);

export function CleanPlaces({
  value,
  onChange,
  onSaved,
}: {
  value: PickedPlace;
  onChange: (place: PickedPlace) => void;
  /** Told once the saved list is known, so the home can preselect the last used place. */
  onSaved?: (saved: SavedLocation[]) => void;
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

  const load = useCallback(() => {
    loadPlaces(true).then((r) => {
      setSaved(r.saved);
      setRecent(r.recent);
      onSaved?.(r.saved);
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
        onChange({ locationId: null, address: "Current location", area: "", lat: pos.coords.latitude, lng: pos.coords.longitude });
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

  const currentOn = !value.locationId && value.lat != null && value.address === "Current location";
  const recentCards = recent.filter((r) => r.lat != null && !saved.some((s) => sameSpot(ridePlaceFromSaved(s), r)));

  return (
    <>
      <BookingPlaceRail>
        {saved.map((loc) => (
          <BookingPlaceChip key={loc.id} icon={bookingPlaceIcon(loc.label)} label={loc.label}
            tag={loc.area && loc.area !== loc.label ? `Saved · ${loc.area}` : "Saved"}
            selected={value.locationId === loc.id} onClick={() => pickSaved(loc)} />
        ))}
        {recentCards.map((place, i) => (
          <BookingPlaceChip key={`r-${i}`} icon={History} label={place.label}
            tag={place.area && place.area !== place.label ? `Recent · ${place.area}` : "Recent"}
            selected={!value.locationId && sameSpot(value, place)} onClick={() => onChange(pickedFromSearch(place, saved))} />
        ))}
        <BookingPlaceChip icon={LocateFixed} label={locating ? "Finding you…" : "Current location"} selected={currentOn} onClick={useCurrent} />
        <BookingPlaceChip icon={Plus} label="Add place" onClick={() => { setAdding(true); setAddError(null); setAddLabel("Home"); }} />
      </BookingPlaceRail>
      {locError ? <p role="status" className="cl-pad text-[15px] text-ink-500">{locError}</p> : null}

      {adding && !mapOpen && (
        <Modal title="Name your saved place" onClose={() => { if (!addBusy) setAdding(false); }}>
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {["Home", "Work", "Office"].map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => setAddLabel(name)}
                  className={`min-h-12 rounded-full border px-4 text-sm font-semibold ${addLabel === name ? "border-gold bg-gold/15" : "border-[var(--border-faint)]"}`}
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
            <button type="button" className="ph-primary" onClick={() => setMapOpen(true)}>Next</button>
          </div>
        </Modal>
      )}
      {adding && mapOpen && <LocationMapPicker onCancel={() => setMapOpen(false)} onConfirm={(loc) => void saveNew(loc)} />}
    </>
  );
}
