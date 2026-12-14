"use client";

import { UGANDA_WORK_ZONES, WORK_RADIUS_OPTIONS } from "@peebee/shared";
import { Check, LocateFixed, MapPin, Plus, Route, X } from "lucide-react";
import { CardHead, Field } from "./ui/WorkUI";
import { useState } from "react";

type Props = {
  baseArea: string;
  workingZones: string[];
  serviceRadiusKm: number;
  lat: number | null;
  lng: number | null;
  /** Shows the error border on the base area field (its validation message is shown by the screen). */
  baseAreaError?: boolean;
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
  baseAreaError,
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

  const pinned = lat != null && lng != null;

  return (
    <div className="wk-stack" style={{ gap: 22 }}>
      <div className="pv-card pv-card--pad pv-card--stack">
        <CardHead
          icon={<MapPin className="h-5 w-5" aria-hidden />}
          title="Base area & GPS pin"
          caption="Where you usually start your day. Helps match you with nearby jobs."
        />

        <Field label="Base neighbourhood or town" error={baseAreaError}>
          <input
            value={baseArea}
            onChange={(e) => onBaseAreaChange(e.target.value)}
            maxLength={80}
            placeholder="e.g. Ntinda, Kampala"
            aria-invalid={baseAreaError || undefined}
          />
        </Field>

        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={locating} onClick={locateMe} className="pv-button pv-button--block auto">
            <LocateFixed className="h-[19px] w-[19px]" strokeWidth={2.2} style={{ color: "var(--wk-goldtext)" }} aria-hidden />
            {locating ? "Pinning location…" : pinned ? "Update GPS pin" : "Use my current location"}
          </button>
          {pinned && (
            <span className="inline-flex items-center gap-1.5 text-sm font-bold wk-gold-text">
              <MapPin className="h-4 w-4" strokeWidth={2.4} aria-hidden />
              Pinned ({lat.toFixed(3)}, {lng.toFixed(3)})
            </span>
          )}
        </div>
        {locError && <p className="text-sm font-bold" style={{ color: "var(--wk-danger)" }} role="alert">{locError}</p>}
      </div>

      <div className="pv-card pv-card--pad pv-card--stack">
        <CardHead
          icon={<Route className="h-5 w-5" aria-hidden />}
          title="Service radius"
          caption="How far from your base you are willing to travel for jobs."
        />
        <div className="pv-pills">
          {WORK_RADIUS_OPTIONS.map((km) => {
            const on = serviceRadiusKm === km;
            return (
              <button key={km} type="button" aria-pressed={on} onClick={() => onRadiusChange(km)} className={`pv-pill ${on ? "fill" : ""}`}>
                {km} km
              </button>
            );
          })}
        </div>
      </div>

      <div className="pv-card pv-card--pad pv-card--stack">
        <div className="wk-sh">
          <h3>Working zones</h3>
          <span className="wk-count" aria-live="polite">{workingZones.length} / 15 selected</span>
        </div>
        <p className="wk-cap">Pick all neighbourhoods or towns where you actively accept work.</p>

        {workingZones.length > 0 && (
          <div className="pv-pills">
            {workingZones.map((zone) => (
              <button key={zone} type="button" onClick={() => toggleZone(zone)} className="pv-pill pv-pill--sm fill" aria-label={`Remove ${zone}`}>
                {zone}
                <X className="h-3.5 w-3.5 opacity-80" strokeWidth={3} aria-hidden />
              </button>
            ))}
          </div>
        )}

        <div className="pv-field-box">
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
            aria-label="Add another area"
            style={{ fontSize: 15 }}
          />
          <button
            type="button"
            onClick={addCustomZone}
            disabled={!customZone.trim() || workingZones.length >= 15}
            className="wk-send"
            style={{ width: 42, height: 42 }}
            aria-label="Add zone"
          >
            <Plus className="h-5 w-5" strokeWidth={2.8} aria-hidden />
          </button>
        </div>

        <div className="pv-pills" style={{ gap: 7 }}>
          {UGANDA_WORK_ZONES.map((zone) => {
            const on = workingZones.includes(zone);
            return (
              <button key={zone} type="button" aria-pressed={on} onClick={() => toggleZone(zone)} className="pv-pill pv-pill--sm">
                {on && <Check className="h-4 w-4 wk-gold-text" strokeWidth={2.8} aria-hidden />}
                {zone}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
