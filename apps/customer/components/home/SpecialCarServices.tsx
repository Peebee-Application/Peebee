"use client";

import { roundFare } from "@peebee/shared";
import type { CarCategory } from "@peebee/shared";
import { Minus, Plus } from "lucide-react";
import { useState } from "react";
import { PracticeVehiclePhoto } from "../PracticeVehiclePhoto";
import { ambulanceAvailabilityMessage } from "../../lib/ambulance-request";

const VIP_PHOTOS: Record<string, string> = { "practice-luxury-sedan": "mercedes-s-class", "practice-luxury-suv": "range-rover-vogue", "practice-luxury-limo": "lincoln-town-car-limousine", "practice-luxury-transfer": "lexus-es-300h" };

/** What a Luxury or Ambulance category costs for a trip, matching the server: distance × rate (never below the minimum), plus hours of hire for Luxury. */
export function specialFare(cat: CarCategory, distanceKm: number | null, hireHours = 0): number {
  const trip = distanceKm != null ? roundFare(distanceKm * cat.rate_per_km, cat.minimum_fare) : cat.minimum_fare;
  return trip + (cat.service_group === "luxury" ? Math.max(0, hireHours) * (cat.rate_per_hour ?? 0) : 0);
}

const money = (n: number) => `UGX ${n.toLocaleString("en-UG")}`;

type Props = {
  kind: "luxury" | "ambulance";
  categories: CarCategory[];
  selectedId: string;
  onSelect: (id: string) => void;
  distanceKm: number | null;
  hireHours: number;
  onHireHours: (hours: number) => void;
  maxHireHours: number;
  note: string;
  onNote: (note: string) => void;
  ambulanceNearby?: number | "failed" | null;
  onRetryAmbulance?: () => void;
  /** The Now / Later choice, for Luxury only. */
  schedule: React.ReactNode;
  later: boolean;
  vipNearby?: number | "failed" | null;
  retryVipNearby?: () => void;
  canScheduleVip?: boolean;
  selectedVipFare?: number | null;
};

/** The Luxury (weddings, parties, red carpet) and Ambulance (emergency) panels of the ride screen. */
export function SpecialCarServices(p: Props) {
  const selected = p.categories.find((c) => c.id === p.selectedId) ?? p.categories[0];
  const [pendingTripOnlyId, setPendingTripOnlyId] = useState<string | null>(null);

  if (!selected) return null;

  if (p.kind === "ambulance") {
    return (
      <div className="space-y-3">
        {p.categories.length > 1 && (
          <div role="group" aria-label="Choose an ambulance" className="grid grid-cols-1 gap-2">
            {p.categories.map((cat) => (
              <button key={cat.id} type="button" aria-pressed={cat.id === selected.id} onClick={() => p.onSelect(cat.id)}
                className="select-card text-left">
                <span className="select-card__title text-sm text-ink">{cat.name}</span>
                {cat.description && <span className="select-card__sub">Intended category scope: {cat.description}</span>}
                <span className="select-card__title mt-1 text-sm text-ink">Estimated transport fare: {money(specialFare(cat, p.distanceKm))}</span>
              </button>
            ))}
          </div>
        )}
        {p.categories.length === 1 && (
          <p className="text-xs text-ink-500">{selected.name}{selected.description ? ` · Intended category scope: ${selected.description}` : ""} · <span className="font-bold text-ink">Estimated transport fare: {money(specialFare(selected, p.distanceKm))}</span></p>
        )}
        <p className="text-xs text-ink-500">Categories and transport fare estimates do not confirm the crew’s qualifications, available equipment or suitability for the patient. Do not wait for an app request in an emergency.</p>
        <div className="space-y-1">
          <label htmlFor="amb-note" className="block text-xs font-semibold text-ink-500">What does the crew need to know? (optional)</label>
          <textarea id="amb-note" rows={3} maxLength={300} value={p.note} onChange={(e) => p.onNote(e.target.value)} placeholder="Share only what the assigned crew needs for this pickup"
            className="w-full resize-none rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 py-2.5 text-[15px] outline-none focus:border-gold" />
        </div>
        <p className="text-xs text-ink-500" role="status">
          {ambulanceAvailabilityMessage(p.ambulanceNearby)}
        </p>
        {(p.ambulanceNearby === 0 || p.ambulanceNearby === "failed") &&
          <button type="button" onClick={p.onRetryAmbulance} className="min-h-10 text-sm font-bold text-ink">Retry availability</button>}

      </div>
    );
  }

  const hourly = p.selectedId === selected.id && Number(selected.rate_per_hour ?? 0) > 0;
  const pendingTripOnly = p.categories.find((category) => category.id === pendingTripOnlyId);
  return (
    <div className="space-y-3">
      {p.schedule}
      <div role="group" aria-label="Choose a luxury car" className="grid grid-cols-1 gap-2">
        {p.categories.map((cat) => {
          const trip = specialFare(cat, p.distanceKm);
          const rate = Math.max(0, cat.rate_per_hour ?? 0);
          const displayedFare = specialFare(cat, p.distanceKm, p.hireHours);
          const total = cat.id === p.selectedId && p.selectedVipFare != null ? p.selectedVipFare : displayedFare;
          return (
          <button key={cat.id} type="button" aria-pressed={cat.id === p.selectedId} onClick={() => {
            if (p.hireHours > 0 && rate === 0) { setPendingTripOnlyId(cat.id); return; }
            setPendingTripOnlyId(null);
            p.onSelect(cat.id);
          }}
            className="select-card text-left">
            {VIP_PHOTOS[cat.id] && <PracticeVehiclePhoto name={VIP_PHOTOS[cat.id]} alt="" className="mb-2 h-32 w-full" />}
            <span className="flex w-full min-w-0 items-center justify-between gap-2">
              <span className="select-card__title min-w-0 flex-1 text-sm text-ink">{cat.name}</span>
              <span className="shrink-0 whitespace-nowrap text-sm font-bold text-ink">{money(total)}</span>
            </span>
            {rate === 0 ? <span className="select-card__sub">Trip only · hourly hire not offered</span> : p.hireHours > 0 && total === displayedFare && <span className="select-card__sub">{money(trip)} trip + {p.hireHours} h × {money(rate)}</span>}
            {cat.description && <span className="select-card__sub">{cat.description}</span>}
            <span className="select-card__sub">{cat.seats ? `${cat.seats} seats · ` : ""}{cat.size_label ?? "Chauffeur driven"}</span>
          </button>
          );
        })}
      </div>
      {pendingTripOnly && p.hireHours > 0 && (
        <div className="space-y-2 rounded-xl border border-[var(--border-faint)] p-3" aria-label="Confirm trip-only booking">
          <p role="status" className="text-sm text-ink">{pendingTripOnly.name} is trip only. Switch and remove the {p.hireHours} hours of hire?</p>
          <div className="flex gap-3">
            <button type="button" className="min-h-10 font-bold text-ink" onClick={() => setPendingTripOnlyId(null)}>Keep current car</button>
            <button type="button" className="min-h-10 rounded-full bg-gold px-3 font-bold text-ink-gold" onClick={() => { p.onHireHours(0); p.onSelect(pendingTripOnly.id); setPendingTripOnlyId(null); }}>Switch to trip only</button>
          </div>
        </div>
      )}
      {hourly && (
        <div className="space-y-1 rounded-2xl border border-[var(--border-faint)] p-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-bold text-ink">Keep the car for the event</p>
              <p className="text-[11px] text-ink-500">{money(selected.rate_per_hour ?? 0)} per hour on top of the trip. 0 hours is just the trip.</p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button type="button" aria-label="Fewer hours" disabled={p.hireHours <= 0} onClick={() => p.onHireHours(Math.max(0, p.hireHours - 1))}
                className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border-faint)] text-ink disabled:opacity-40"><Minus className="h-4 w-4" aria-hidden /></button>
              <span className="w-8 text-center text-base font-bold text-ink" aria-live="polite">{p.hireHours}</span>
              <button type="button" aria-label="More hours" disabled={p.hireHours >= p.maxHireHours} onClick={() => p.onHireHours(Math.min(p.maxHireHours, p.hireHours + 1))}
                className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border-faint)] text-ink disabled:opacity-40"><Plus className="h-4 w-4" aria-hidden /></button>
            </div>
          </div>
        </div>
      )}
      <div className="space-y-1">
        <label htmlFor="lux-note" className="block text-xs font-semibold text-ink-500">What is the occasion? (optional)</label>
        <input id="lux-note" type="text" maxLength={300} value={p.note} onChange={(e) => p.onNote(e.target.value)} placeholder="e.g. Wedding, red carpet arrival, birthday party"
          className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 py-2.5 text-[15px] outline-none focus:border-gold" />
      </div>
      {!p.selectedId ? <p role="status" className="text-xs text-ink-500">Choose an available VIP car to continue.</p> : p.later ? (
        <p className="text-xs text-ink-500">This reserves the pickup time. A driver has not yet accepted the booking.</p>
      ) : (
        <div className="space-y-1">
          <p className="text-xs text-ink-500" role="status">
            {p.vipNearby === "failed" ? "We couldn’t check availability. Try checking again." : p.vipNearby == null ? "Checking for this car near you…" : p.vipNearby > 0 ? `${p.vipNearby} ${selected.name.toLowerCase()} available near you.` : `No ${selected.name.toLowerCase()} is free near you right now.${p.canScheduleVip ? " Try Later to schedule a pickup." : ""}`}
          </p>
          {(p.vipNearby === "failed" || p.vipNearby === 0) && <button className="min-h-10 text-sm font-bold text-ink" type="button" onClick={p.retryVipNearby}>Retry availability</button>}
        </div>
      )}
    </div>
  );
}
