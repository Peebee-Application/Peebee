"use client";

import type { SavedLocation } from "@peebee/shared";
import { Briefcase, History, Home, LocateFixed, MapPin, Plus, type LucideIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { writeLastSavedLocationId } from "../../lib/laundry-booking-draft";
import { loadPlaces, placeFromSaved as ridePlaceFromSaved, type Place } from "../../lib/places";
import { pickedFromSearch, placeFromSaved, type PickedPlace } from "../laundry/LaundryLocations";
import { Modal } from "../Modal";

const LocationMapPicker = dynamic(() => import("../LocationMapPicker").then((m) => m.LocationMapPicker), { ssr: false });

function savedIcon(label: string): LucideIcon {
  if (/\b(work|office)\b/i.test(label)) return Briefcase;
  if (/\bhome\b/i.test(label)) return Home;
  return MapPin;
}

const sameSpot = (a: { address?: string | null; lat?: number | null; lng?: number | null }, b: { address?: string | null; lat?: number | null; lng?: number | null }) =>
  !!(a.address && b.address && a.address === b.address) ||
  (a.lat != null && b.lat != null && Math.abs(a.lat - b.lat) < 0.0005 && Math.abs((a.lng ?? 0) - (b.lng ?? 0)) < 0.0005);

function PlaceCard({ icon: Icon, title, sub, on, onClick }: { icon: LucideIcon; title: string; sub: string; on?: boolean; onClick: () => void }) {
  return (
    <button type="button" role="option" aria-selected={!!on} onClick={onClick} className={`ride-place cl-place${on ? " is-on" : ""}`} aria-label={`${title}, ${sub}`}>
      <span className="ride-place__icon"><Icon aria-hidden /></span>
      <span className="ride-place__text"><b>{title}</b><small>{sub}</small></span>
    </button>
  );
}

/**
 * Slide 2 rows: saved places (plus Current and Add place) and the places you went to recently.
 * Both rows bleed to the screen edges, the first card sits on the 20px grid and every card snaps there.
 * Same saved / recent source as laundry and Rides (loadPlaces).
 */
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
      <div className="cl-places" role="listbox" aria-label="Saved places">
        <span className="cl-bleed-start" aria-hidden />
        <PlaceCard icon={LocateFixed} title={locating ? "Finding you…" : "Current"} sub="Near me" on={currentOn} onClick={useCurrent} />
        {saved.map((loc) => (
          <PlaceCard
            key={loc.id}
            icon={savedIcon(loc.label)}
            title={loc.label}
            sub={loc.area && loc.area !== loc.label ? loc.area : "Saved"}
            on={value.locationId === loc.id}
            onClick={() => pickSaved(loc)}
          />
        ))}
        <PlaceCard icon={Plus} title="Add place" sub="Save a new one" onClick={() => { setAdding(true); setAddError(null); setAddLabel("Home"); }} />
        <span className="cl-bleed-end" aria-hidden />
      </div>
      {recentCards.length > 0 ? (
        <div className="cl-recent" role="listbox" aria-label="Recent places">
          <span className="cl-bleed-start" aria-hidden />
          {recentCards.map((place, i) => (
            <button
              key={`r-${place.address ?? i}`}
              type="button"
              role="option"
              aria-selected={!value.locationId && sameSpot(value, place)}
              className={`cl-recent-pill${!value.locationId && sameSpot(value, place) ? " is-on" : ""}`}
              onClick={() => onChange(pickedFromSearch(place, saved))}
            >
              <span className="cl-recent__icon"><History aria-hidden /></span>
              <span className="cl-recent__text">{place.label}</span>
            </button>
          ))}
          <span className="cl-bleed-end" aria-hidden />
        </div>
      ) : null}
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
