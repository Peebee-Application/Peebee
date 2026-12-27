"use client";

import { ApiError, type SharedTrip } from "@peebee/shared";
import { MapPin, Navigation } from "lucide-react";
import { useParams } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { api } from "../../../lib/api";
import { useTranslate } from "../../../lib/i18n";
import { useLivePolling } from "../../../lib/use-live-polling";

import { passengerTripStatus } from "../../../lib/ride-passengers";

/** The passenger's page for a ride someone booked for them. Public — the link
 * itself is the credential — so it shows only the driver's first name, the
 * route and progress. */
export default function TripPage() {
  const { token } = useParams<{ token: string }>();
  const t = useTranslate();
  const [result, setResult] = useState<{ token: string; trip: SharedTrip | null; state: "ready" | "ended" | "unavailable" | "retry" } | null>(null);
  const sequence = useRef(0);

  const load = useCallback(async () => {
    const request = ++sequence.current;
    try {
      const next = await api.getSharedTrip(token);
      if (sequence.current === request) setResult({ token, trip: next.trip, state: "ready" });
    } catch (error) {
      if (sequence.current !== request) return;
      const unavailable = error instanceof ApiError && error.status === 404;
      const ended = unavailable && error.code === "trip_ended";
      setResult({ token, trip: null, state: ended ? "ended" : unavailable ? "unavailable" : "retry" });
    }
  }, [token]);
  useLivePolling(() => void load(), 10_000, [load]);

  const current = result?.token === token ? result : null;
  if (current?.state === "ended") return <p className="p-6 text-center text-ink-500">{t("trip_link_ended")}</p>;
  if (current?.state === "unavailable") return <p className="p-6 text-center text-ink-500">{t("trip_not_found")}</p>;
  if (current?.state === "retry") return <div className="space-y-3 p-6 text-center text-ink-500"><p role="status">{t("trip_retry")}</p><button type="button" onClick={() => void load()} className="min-h-11 rounded-full border px-4 font-bold text-ink">{t("trip_retry_action")}</button></div>;
  const trip = current?.trip;
  if (!trip) return <p role="status" className="p-6 text-center text-ink-500">{t("trip_loading")}</p>;

  const done = trip.stage === "Settle" || trip.stage === "Cancelled";
  const hasLocation = trip.riderLat != null && trip.riderLng != null;
  const travelling = trip.stage === "Deliver" || trip.stage === "PickedUp";
  return (
    <div className="space-y-4 px-4 py-6">
      <div className="space-y-1">
        <h1 className="page-title">{t("trip_page_title")}</h1>
        {trip.passengerName && <p className="text-base text-ink-500">{trip.passengerName}</p>}
      </div>

      <section className="home-card space-y-3">
        <p className="text-lg font-bold text-ink">{passengerTripStatus(trip.stage, Boolean(trip.driverName))}</p>
        {trip.driverName && (
          <p className="text-[15px] text-ink-500">
            {t("trip_driver")}: <span className="font-semibold text-ink">{trip.driverName}</span>
            {travelling && hasLocation && trip.etaMinutes != null && ` · ~${trip.etaMinutes} min`}
          </p>
        )}
        {!hasLocation && travelling && <p className="text-sm text-ink-500">{t("trip_location_unavailable")}</p>}
        {hasLocation && !done && (
          <a
            href={`https://www.openstreetmap.org/?mlat=${trip.riderLat}&mlon=${trip.riderLng}#map=16/${trip.riderLat}/${trip.riderLng}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-11 items-center justify-center gap-2 rounded-full border border-[var(--border-faint)] px-4 text-sm font-bold text-ink"
          >
            <Navigation className="h-4 w-4 text-gold" aria-hidden /> Driver on the map
          </a>
        )}
      </section>

      <section className="home-card space-y-2.5">
        {[
          { key: "pickup", area: trip.pickupArea, address: trip.pickupAddress },
          ...(trip.stops ?? []).map((stop) => ({
            key: `stop-${stop.position}`,
            area: `Stop ${stop.position}${stop.area ? ` · ${stop.area}` : ""}`,
            address: stop.status === "done" ? "Done" : stop.status === "arrived" ? "Driver is here" : stop.address,
          })),
          { key: "destination", area: trip.destinationArea, address: trip.destinationAddress },
        ].map((r) => (
          <p key={r.key} className="flex items-start gap-2 text-[15px] text-ink">
            <MapPin className={`mt-0.5 h-4 w-4 shrink-0 ${r.key === "pickup" ? "text-ink" : r.key.startsWith("stop") ? "text-ink-500" : "text-gold"}`} aria-hidden />
            <span className="min-w-0">
              {[r.area, r.address].filter(Boolean).join(" · ") || "—"}
            </span>
          </p>
        ))}
      </section>
    </div>
  );
}
