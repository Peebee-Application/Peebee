"use client";

import { DateTimePicker } from "@peebee/shared/date-time-picker";
import {formatCarpoolDeparture, type CarpoolMyTrip} from "@peebee/shared";
type TripView = Omit<CarpoolMyTrip,"passengers">&{passengers:Array<CarpoolMyTrip["passengers"][number]&{payment_status?:"paid"|"pending"|"unpaid"}>};
import { Bus, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { TabBar } from "../../components/TabBar";
import { ActiveRide } from "../../components/ActiveRide";
import { PlaceSearch, type FoundPlace } from "../../components/PlaceSearch";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { providerHosted } from "@peebee/shared/provider-path";
import { PageHeader } from "@peebee/shared/provider-ui";

const ugx = (n: number) => `UGX ${Number(n).toLocaleString("en-UG")}`;
const field = "min-h-12 w-full rounded-xl border border-[var(--border-faint)] px-3";

export default function TripsPage() {
  const { me, mode } = useAuth();
  const [config, setConfig] = useState<{ maxRepeatWeeks: number } | null | undefined>(undefined);
  const [trips, setTrips] = useState<TripView[]>([]);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "failed">("loading");
  const [origin, setOrigin] = useState<FoundPlace | null>(null);
  const [dest, setDest] = useState<FoundPlace | null>(null);
  const [departAt, setDepartAt] = useState("");
  const [seats, setSeats] = useState("3");
  const [price, setPrice] = useState("");
  const [repeat, setRepeat] = useState("0");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [tab, setTab] = useState<"trips" | "publish">("trips");

  const load = useCallback(() => {
    api.carpoolMyTrips()
      .then((r) => { setTrips(r.trips); setLoadState("ready"); })
      .catch(() => setLoadState("failed"));
  }, []);
  useEffect(() => {
    api.getCarConfig().then((c) => setConfig(c.carpool)).catch(() => setConfig(null));
    load();
    const timer = window.setInterval(load, 8000);
    return () => window.clearInterval(timer);
  }, [load]);

  if (mode !== "driver") return <p className="px-4 py-5 text-lg text-ink-500">Switch to Driver (top right) to publish carpool trips.</p>;
  if (config === undefined) return null;
  if (config === null) return <p className="px-4 py-5 text-lg text-ink-500">Carpool isn&apos;t available right now.</p>;
  if (me?.driverStatus !== "approved") return <p className="px-4 py-5 text-lg text-ink-500">Become an approved driver first (Home).</p>;

  async function publish(e: React.FormEvent) {
    e.preventDefault();
    if (!origin || !dest) {
      setError("Choose where from and where to.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await api.carpoolPublish({
        originLabel: origin.label,
        originLat: origin.lat,
        originLng: origin.lng,
        destLabel: dest.label,
        destLat: dest.lat,
        destLng: dest.lng,
        departAt:new Date(departAt+"+03:00").toISOString(),
        seats: Number(seats),
        seatPrice: Number(price),
        repeatWeeks: Number(repeat) || undefined,
      });
      setNotice(res.ids.length > 1 ? `${res.ids.length} trips published.` : "Trip published.");
      setTab("trips");
      setPrice("");
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(id: string, status: "departed" | "completed" | "cancelled") {
    if (busy) return;
    setBusy(true); setError("");
    try {
      await api.carpoolSetStatus(id, status);
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally { setBusy(false); }
  }

  async function cancelPassenger(tripId: string, orderId: string) {
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const res = await api.carpoolCancelPassenger(tripId, orderId, "Driver cancelled seat");
      setNotice(res.refunded ? "Passenger seat cancelled and payment returned to their wallet." : "Passenger seat cancelled.");
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally { setBusy(false); }
  }

  async function markNoShow(tripId: string, orderId: string) {
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await api.carpoolMarkNoShow(tripId, orderId, "Passenger no-show at pickup stop");
      setNotice("Passenger marked as no-show and seat resolved.");
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally { setBusy(false); }
  }

  async function arriveStop(tripId: string, stopId: string, stopLabel: string) {
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const gps = await new Promise<{ lat: number; lng: number; accuracyMeters?: number } | null>((resolve) => {
        if (typeof navigator === "undefined" || !navigator.geolocation) { resolve(null); return; }
        navigator.geolocation.getCurrentPosition(
          (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracyMeters: Math.round(pos.coords.accuracy) }),
          () => resolve(null),
          { enableHighAccuracy: true, timeout: 4000, maximumAge: 15_000 },
        );
      });
      const res = await api.carpoolArriveStop(
        tripId,
        stopId,
        gps ? gps : { offlineFallback: true },
      );
      setNotice(
        res.evidenceSource === "gps_verified"
          ? `GPS-verified arrival at ${stopLabel}${res.distanceMeters != null ? ` (${res.distanceMeters}m)` : ""}.`
          : `Manual arrival recorded at ${stopLabel} (GPS unavailable).`,
      );
      load();
    } catch (err) {
      setError(errorMessage(err));
    } finally { setBusy(false); }
  }

  return (
    <div className={providerHosted ? "pz-page pc-trips" : "space-y-5 px-4 py-5"}>
      {providerHosted && <PageHeader kicker="Car · Driver" title="Trips" />}
      <TabBar label="Carpool" active={tab} onChange={setTab} tabs={[{ id: "trips", label: "My trips", icon: Bus, count: trips.length }, { id: "publish", label: "Publish", icon: Plus }]} />
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-base text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
      {notice && <p className="text-lg font-medium text-green">{notice}</p>}

      {tab === "publish" && <form onSubmit={publish} className="home-card space-y-3">
        <PlaceSearch label="From" value={origin} onPick={setOrigin} />
        <PlaceSearch label="To" value={dest} onPick={setDest} />
        <div className="space-y-1">
          <label className="text-base font-semibold text-ink-500">Departure (Kampala time)</label>
          <DateTimePicker required value={departAt} onValueChange={(__val) => setDepartAt(__val)} className={field} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-base font-semibold text-ink-500">Seats offered</label>
            <input required inputMode="numeric" value={seats} onChange={(e) => setSeats(e.target.value.replace(/\D/g, ""))} className={field} />
          </div>
          <div className="space-y-1">
            <label className="text-base font-semibold text-ink-500">Price per seat (UGX)</label>
            <input required inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ""))} className={field} />
          </div>
        </div>
        {config.maxRepeatWeeks > 0 && (
          <div className="space-y-1">
            <label className="text-base font-semibold text-ink-500">Repeat every week for (up to {config.maxRepeatWeeks} more weeks)</label>
            <input inputMode="numeric" value={repeat} onChange={(e) => setRepeat(e.target.value.replace(/\D/g, ""))} className={field} />
          </div>
        )}
        <button disabled={busy || !departAt || !price} className="min-h-16 w-full rounded-full bg-gold text-xl font-extrabold text-ink-gold disabled:opacity-50">{busy ? "Please wait…" : "Publish"}</button>
      </form>}

      {tab === "trips" && loadState === "loading" && <p role="status" className="home-card py-8 text-center text-lg text-ink-500">Loading trips…</p>}
      {tab === "trips" && loadState === "failed" && (
        <div className="home-card flex items-center justify-between gap-3 p-4">
          <p role="status" className="text-base text-ink-500">Couldn&apos;t refresh your trips.</p>
          <button type="button" onClick={load} className="min-h-11 rounded-full px-3 text-sm font-bold text-gold">Retry</button>
        </div>
      )}
      {tab === "trips" && loadState === "ready" && trips.length === 0 && <p className="home-card py-8 text-center text-lg text-ink-500">No trips yet</p>}
      {tab === "trips" && trips.map((t) => (
        <section key={t.id} className="home-card space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xl font-bold text-ink">{t.origin_label} → {t.dest_label}</p>
              <p className="text-base text-ink-500">{formatCarpoolDeparture(t.depart_at)} Kampala time · {t.seats_taken}/{t.seats_total} seats · {ugx(t.seat_price)} each</p>
            </div>
            <span className="shrink-0 rounded-full bg-gold/15 px-3 py-1 text-sm font-black uppercase text-ink">{t.status}</span>
          </div>
          {t.disruption_status && t.disruption_status !== "none" && (
            <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-700 dark:bg-red-950/40 dark:text-red-300">
              Trip disruption ({t.disruption_status}){t.disruption_reason ? `: ${t.disruption_reason}` : ""} — new bookings paused.
            </p>
          )}
          {t.stops && t.stops.length > 0 && ["open", "full", "departed"].includes(t.status) && (
            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-faint)] pt-2">
              <span className="text-xs font-semibold uppercase text-ink-500">Stops:</span>
              {t.stops.map((st) => {
                const isHere = t.current_stop_id === st.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    disabled={busy || isHere}
                    onClick={() => void arriveStop(t.id, st.id, st.label)}
                    className={`rounded-full px-3 py-1 text-xs font-bold ${isHere ? "bg-green/20 text-green" : "bg-gold/15 text-ink"} disabled:opacity-60`}
                  >
                    {isHere ? `At ${st.label}` : `Arrive: ${st.label}`}
                  </button>
                );
              })}
            </div>
          )}
          {t.passengers.map((p) => (
            <div key={p.order_id} className="border-t border-[var(--border-faint)] pt-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <p className="text-base text-ink-500">
                  {p.seats} seat{p.seats === 1 ? "" : "s"} · {ugx(p.amount)}{" "}
                  <span className="ml-2 rounded-full bg-gold/15 px-2 py-1 text-xs font-semibold text-ink">
                    {p.payment_status === "paid" ? "Paid" : p.payment_status === "pending" ? "Payment pending" : p.payment_status === "unpaid" ? "Awaiting payment" : p.stage}
                  </span>
                  {p.boarding_status && p.boarding_status !== "scheduled" && (
                    <span className="ml-1 rounded-full bg-ink/10 px-2 py-1 text-xs font-semibold text-ink">{p.boarding_status}</span>
                  )}
                  {p.assigned === false && (
                    <span className="ml-1 rounded-full bg-red-100 px-2 py-1 text-xs font-semibold text-red-700">Unassigned — resolve</span>
                  )}
                </p>
                {!["PickedUp", "Handover", "Settle", "Cancelled"].includes(p.stage) && (
                  <div className="flex gap-2">
                    <button type="button" disabled={busy} onClick={() => void markNoShow(t.id, p.order_id)} className="rounded-full bg-ink/10 px-3 py-1 text-xs font-bold text-ink disabled:opacity-50">No-show</button>
                    <button type="button" disabled={busy} onClick={() => void cancelPassenger(t.id, p.order_id)} className="rounded-full bg-red-50 px-3 py-1 text-xs font-bold text-red-700 disabled:opacity-50">Cancel &amp; refund</button>
                  </div>
                )}
              </div>
              <ActiveRide
                onChange={load}
                ride={{
                  id: p.order_id,
                  stage: p.stage,
                  estimated_total: p.estimated_total,
                  final_total: null,
                  pickup_address: p.pickup_address,
                  pickup_lat: p.pickup_lat,
                  pickup_lng: p.pickup_lng,
                  destination_address: p.destination_address,
                  destination_lat: p.destination_lat,
                  destination_lng: p.destination_lng,
                  customer_name: p.name,
                }}
              />
            </div>
          ))}
          {(t.status==="open"||t.status==="full")&&t.passengers.some(p=>p.payment_status==="pending"||(["Create","Match","Fund"].includes(p.stage)&&p.payment_status==="unpaid"))&&<p className="text-sm text-ink-500">Resolve outstanding passenger payments to depart.</p>}
          {t.status==="departed"&&t.passengers.some(p=>p.payment_status==="pending"||!["Settle","Cancelled"].includes(p.stage))&&<p className="text-sm text-ink-500">Resolve each passenger booking and payment before finishing the trip.</p>}
          <div className="flex gap-2">
            {(t.status === "open" || t.status === "full") && (
              <button type="button" disabled={busy||t.passengers.some(p=>p.payment_status==="pending"||(["Create","Match","Fund"].includes(p.stage)&&p.payment_status==="unpaid"))} onClick={() => setStatus(t.id, "departed")} className="min-h-14 flex-1 rounded-full bg-gold px-3 text-lg font-bold text-ink-gold">We&apos;ve left</button>
            )}
            {t.status === "departed" && (
              <button type="button" disabled={busy||t.passengers.some(p=>p.payment_status==="pending"||!["Settle","Cancelled"].includes(p.stage))} onClick={() => setStatus(t.id, "completed")} className="min-h-14 flex-1 rounded-full bg-gold px-3 text-lg font-bold text-ink-gold">Trip finished</button>
            )}
            {(t.status === "open" || t.status === "full") && t.seats_taken === 0 && (
              <button type="button" disabled={busy} onClick={() => setStatus(t.id, "cancelled")} className="min-h-14 rounded-full bg-gold/15 px-4 text-lg font-bold text-ink">Cancel trip</button>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}
