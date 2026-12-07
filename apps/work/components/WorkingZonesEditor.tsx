"use client";

import { UGANDA_WORK_ZONES, WORK_RADIUS_OPTIONS } from "@peebee/shared";
import { Check, LocateFixed, MapPin, Plus, X } from "lucide-react";
import { useState } from "react";

type Props = {
  baseArea: string;
  workingZones: string[];
  serviceRadiusKm: number;
  lat: number | null;
  lng: number | null;
  onBaseAreaChange: (val: string) => void;
  onZonesChange: (next: string[]) => void;
  onRadiusChange: (km: number) => void;
  onCoordsChange: (lat: number, lng: number) => void;
};

export function WorkingZonesEditor({
  baseArea,
  workingZones,
  serviceRadiusKm,
  lat,
  lng,
  onBaseAreaChange,
  onZonesChange,
  onRadiusChange,
  onCoordsChange,
}: Props) {
  const [customZone, setCustomZone] = useState("");
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);

  function toggleZone(zone: string) {
    if (workingZones.includes(zone)) {
      onZonesChange(workingZones.filter((z) => z !== zone));
    } else if (workingZones.length < 15) {
      onZonesChange([...workingZones, zone]);
    }
  }

  function addCustomZone() {
    const clean = customZone.trim().slice(0, 60);
    if (!clean) return;
    if (!workingZones.some((z) => z.toLowerCase() === clean.toLowerCase()) && workingZones.length < 15) {
      onZonesChange([...workingZones, clean]);
    }
    setCustomZone("");
  }

  function locateMe() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setLocError("Location is not available on this device.");
      return;
    }
    setLocating(true);
    setLocError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        onCoordsChange(pos.coords.latitude, pos.coords.longitude);
        setLocating(false);
      },
      () => {
        setLocError("Couldn't read your GPS location. Allow location access or enter your base area below.");
        setLocating(false);
      },
      { enableHighAccuracy: false, timeout: 10_000 },
    );
  }

  return (
    <div className="space-y-4">
      <div className="home-card space-y-3 p-4">
        <div className="space-y-1">
          <span className="text-sm font-black uppercase tracking-wider text-ink-500">Base area &amp; GPS pin</span>
          <p className="text-xs font-medium text-ink-500">Where you usually start your day. Helps match you with nearby jobs.</p>
        </div>

        <label className="block space-y-1">
          <span className="text-sm font-bold text-ink-500">Base neighbourhood or town</span>
          <input
            value={baseArea}
            onChange={(e) => onBaseAreaChange(e.target.value)}
            maxLength={80}
            placeholder="e.g. Ntinda, Kampala"
            className="w-full text-base font-medium text-ink outline-none"
          />
        </label>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={locating}
            onClick={locateMe}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-[var(--border-faint)] px-3.5 text-sm font-bold text-ink transition active:scale-95 disabled:opacity-50"
          >
            <LocateFixed className="h-4 w-4 text-gold" aria-hidden />
            {locating ? "Pinning location…" : lat != null && lng != null ? "Update GPS pin" : "Use my current location"}
          </button>
          {lat != null && lng != null && (
            <span className="inline-flex items-center gap-1 text-xs font-bold text-gold">
              <MapPin className="h-3.5 w-3.5" aria-hidden />
              Pinned ({lat.toFixed(3)}, {lng.toFixed(3)})
            </span>
          )}
        </div>
        {locError && <p className="text-xs font-bold text-red-600">{locError}</p>}
      </div>

      <div className="home-card space-y-3 p-4">
        <div className="space-y-1">
          <span className="text-sm font-black uppercase tracking-wider text-ink-500">Service radius</span>
          <p className="text-xs font-medium text-ink-500">How far from your base you are willing to travel for jobs.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {WORK_RADIUS_OPTIONS.map((km) => {
            const on = serviceRadiusKm === km;
            return (
              <button
                key={km}
                type="button"
                aria-pressed={on}
                onClick={() => onRadiusChange(km)}
                className={`rounded-full border px-3.5 py-1.5 text-sm font-bold transition active:scale-95 ${
                  on ? "border-gold bg-gold text-ink-gold" : "border-[var(--border-faint)] text-ink"
                }`}
              >
                {km} km
              </button>
            );
          })}
        </div>
      </div>

      <div className="home-card space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-black uppercase tracking-wider text-ink-500">Working zones</span>
          <span className="rounded-full bg-gold/15 px-2.5 py-0.5 text-xs font-black text-gold">
            {workingZones.length} / 15 selected
          </span>
        </div>
        <p className="text-xs font-medium text-ink-500">Pick all neighbourhoods or towns where you actively accept work.</p>

        {workingZones.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {workingZones.map((zone) => (
              <button
                key={zone}
                type="button"
                onClick={() => toggleZone(zone)}
                className="inline-flex items-center gap-1 rounded-full bg-gold px-3 py-1 text-xs font-black text-ink-gold"
              >
                {zone}
                <X className="h-3 w-3" aria-hidden />
              </button>
            ))}
          </div>
        )}

        <div className="field-box flex items-center gap-2 rounded-2xl px-3">
          <input
            value={customZone}
            onChange={(e) => setCustomZone(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addCustomZone();
              }
            }}
            maxLength={60}
            placeholder="Add another area (e.g. Seeta, Lubowa…)"
            className="min-h-11 flex-1 text-sm font-medium text-ink outline-none"
          />
          <button
            type="button"
            onClick={addCustomZone}
            disabled={!customZone.trim() || workingZones.length >= 15}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gold text-ink-gold disabled:opacity-40"
            aria-label="Add zone"
          >
            <Plus className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5 pt-1">
          {UGANDA_WORK_ZONES.map((zone) => {
            const on = workingZones.includes(zone);
            return (
              <button
                key={zone}
                type="button"
                aria-pressed={on}
                onClick={() => toggleZone(zone)}
                className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-bold transition active:scale-95 ${
                  on
                    ? "border-gold bg-gold/15 text-ink"
                    : "border-[var(--border-faint)] text-ink-500"
                }`}
              >
                {on && <Check className="h-3 w-3 text-gold" aria-hidden />}
                {zone}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
