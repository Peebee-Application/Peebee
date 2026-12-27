"use client";

import { VIP_EXTRA_LABELS, ambulanceRequestedScope, ambulanceTransportStatus, type CarDriverActive } from "@peebee/shared";
import { MessageCircle, Navigation, Phone } from "lucide-react";
import { useState } from "react";
import { api, errorMessage } from "../lib/api";
import { useAuth } from "../lib/auth-context";
import { useRideLocation } from "../lib/use-ride-location";
import { RideChat } from "./RideChat";
import { MoveDriverHandover } from "./MoveDriverHandover";

const ugx = (n: number | null) => `UGX ${Number(n ?? 0).toLocaleString("en-UG")}`;

/** The driver's ride in progress, with the one action that's next for its stage. */
export function ActiveRide({ ride, onChange }: { ride: NonNullable<CarDriverActive["active"]>; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [chatOpen, setChatOpen] = useState(false);
  const [pickupCode, setPickupCode] = useState("");
  const [changeKind, setChangeKind] = useState<"extension" | "break" | "early_end" | "dispute" | null>(null);
  const [extensionHours, setExtensionHours] = useState(1);
  const [breakMinutes, setBreakMinutes] = useState(15);
  const [changeReason, setChangeReason] = useState("");
  const { user } = useAuth();
  useRideLocation(ride.stage === "Create" ? null : ride.id);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await fn();
      onChange();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const stage = ride.stage;
  const cargo = ride.category_kind === "cargo";
  const ambulance = ride.category_kind === "ambulance";
  const transportStatus = ambulance ? ambulanceTransportStatus(stage, true) : null;
  let hint = "";
  let action: { label: string; go: () => Promise<unknown> } | null = null;
  if (stage === "Create" || stage === "Match") hint = "Waiting for the customer to pay.";
  else if (["Shop", "Substitute", "Approve"].includes(stage)) action = { label: "Start", go: () => api.deliverOrder(ride.id) };
  else if (stage === "Deliver") action = { label: "I'm here", go: () => api.arrivedOrder(ride.id) };
  else if (stage === "Arrived") action = { label: ride.vip_contract ? "Verify pickup" : "On board", go: () => api.pickedUpOrder(ride.id, ride.vip_contract ? pickupCode : undefined) };
  else if (stage === "PickedUp") {
    const hire = ride.hire;
    if (!hire?.startedAt) hint = "The customer confirms arrival at the destination.";
    else if (hire.driverConfirmedAt) hint = "Waiting for the customer to confirm chauffeur service.";
    else if (hire.adjustment) hint = hire.adjustment.status === "review" ? "Service change under review" : "Waiting for the customer to review the service change";
    else if (hire.pausedUntil) hint = `Agreed break until ${new Date(hire.pausedUntil).toLocaleTimeString("en-UG", { timeStyle: "short", timeZone: "Africa/Kampala" })} EAT`;
    else if (hire.remainingSeconds > 0) hint = `Retained service · ${Math.ceil(hire.remainingSeconds / 60)} min remaining`;
    else action = { label: "Confirm chauffeur service delivered", go: () => api.confirmChauffeurCompletion(ride.id) };
  }
  else if (stage === "Handover") action = { label: "Get paid", go: () => api.settleOrder(ride.id) };

  if (ambulance && action) {
    if (["Shop", "Substitute", "Approve"].includes(stage)) action.label = "Record departure to pickup";
    else if (stage === "Deliver") action.label = "Record pickup arrival";
    else if (stage === "Arrived") action.label = "Record transport pickup";
  }
  if (ambulance && stage === "PickedUp") hint = "Awaiting the customer’s transport-arrival record. This does not confirm medical handover.";

  const actionButton = action && (
    <button disabled={busy || (ride.vip_contract && stage === "Arrived" && pickupCode.length !== 4)} onClick={() => run(action!.go)} className="min-h-16 w-full rounded-full bg-gold text-xl font-extrabold text-ink-gold shadow-[0_6px_16px_rgba(201,162,39,0.35)] disabled:opacity-50">
      {busy ? "Please wait…" : action.label}
    </button>
  );
  const toDestination = stage === "PickedUp" || stage === "Handover";
  const navLat = toDestination ? ride.destination_lat : ride.pickup_lat;
  const navLng = toDestination ? ride.destination_lng : ride.pickup_lng;
  const who = ride.passenger_name ?? ride.customer_name;
  const place = (toDestination ? ride.destination_address : ride.pickup_address) ?? "—";
  return (
    <section className="home-card space-y-4 border-l-4 border-l-gold">
      <div className="flex items-center justify-between gap-3">
        <span className="inline-flex min-h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full bg-gold/15 px-4 text-base font-bold text-ink">
          <Navigation className="h-5 w-5 text-gold" aria-hidden /> {toDestination ? "To destination" : stage === "Arrived" ? "At pickup" : "To pickup"}
        </span>
        <strong className="min-w-0 text-right text-xl font-black tabular-nums text-ink">{ugx(ride.estimated_total)}</strong>
      </div>
      <p className="break-words text-3xl font-extrabold leading-tight text-ink">{place}</p>
      {transportStatus && <section aria-label="Ambulance transport status" className="space-y-1 rounded-xl bg-red-50 p-3 text-red-700 dark:bg-red-950/40 dark:text-red-300">
        <p className="text-base font-bold">{transportStatus.title}</p>
        <p className="text-sm font-semibold">{ambulanceRequestedScope(ride.category_name)}</p>
        <p role="status" className="text-sm">{transportStatus.detail}</p>
      </section>}
      {ride.trip_note && <p className="text-lg text-ink">{ride.trip_note}</p>}
      {ride.vip_requirements && <div className="space-y-1 text-sm">
        <p>{ride.vip_requirements.passengers} passengers · {ride.vip_requirements.luggage} luggage pieces{ride.vip_requirements.wheelchairAccessible ? " · wheelchair access required" : ""}</p>
        {ride.vip_requirements.instructions && <p>{ride.vip_requirements.instructions}</p>}
        {ride.vip_extras?.map((extra) => <p key={extra.kind}>{VIP_EXTRA_LABELS[extra.kind]} × {extra.quantity}</p>)}
      </div>}
      {ride.hire_hours ? <p className="text-lg font-bold text-gold">Hired {ride.hire_hours} h after the trip</p> : null}
      <div className="flex items-center gap-3">
        <p className="min-w-0 flex-1 truncate text-xl font-bold text-ink">{who}</p>
        {ride.passenger_phone && ride.category_kind !== "luxury" && (
          <a href={`tel:${ride.passenger_phone}`} aria-label={`Call ${who}`} className="flex h-14 w-14 items-center justify-center rounded-full bg-[rgb(var(--surface-muted))] text-ink">
            <Phone className="h-6 w-6" aria-hidden />
          </a>
        )}
        {navLat != null && navLng != null && (
          <a
            href={`https://www.google.com/maps/dir/?api=1&destination=${navLat},${navLng}&travelmode=driving`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Navigate to ${toDestination ? "destination" : "pickup"}`}
            className="flex h-14 w-14 items-center justify-center rounded-full bg-[rgb(var(--surface-muted))] text-ink"
          >
            <Navigation className="h-6 w-6" aria-hidden />
          </a>
        )}
        <button type="button" onClick={() => setChatOpen((v) => !v)} aria-label={chatOpen ? "Hide chat" : "Chat"} className="flex h-14 w-14 items-center justify-center rounded-full bg-[rgb(var(--surface-muted))] text-ink">
          <MessageCircle className="h-6 w-6" aria-hidden />
        </button>
      </div>
      {chatOpen && user && <RideChat orderId={ride.id} myId={user.id} />}
      {!cargo && hint && <p className="text-lg text-ink-500">{hint}</p>}
      {ride.vip_contract && ["Match", "Shop"].includes(stage) && <button type="button" disabled={busy} className="min-h-12 rounded-full bg-gold/15 px-4 font-bold text-ink" onClick={() => {
        if (window.confirm("Release this reservation so the customer can request a replacement or refund?")) void run(() => api.declineVipRequest(ride.id));
      }}>Release reservation</button>}
      {ride.vip_contract && stage === "Arrived" && <label className="block font-bold">
        Passenger pickup code
        <input value={pickupCode} onChange={(e) => setPickupCode(e.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" className="mt-2 min-h-14 w-full rounded-xl px-3" />
      </label>}
      {ride.vip_contract && stage === "PickedUp" && ride.hire?.startedAt && !ride.hire.driverConfirmedAt && !ride.hire.adjustment && !ride.hire.pausedUntil && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            {(["extension", "break", "early_end", "dispute"] as const).map((kind) => <button type="button" key={kind} aria-pressed={changeKind === kind} onClick={() => setChangeKind(kind)} className="min-h-12 rounded-xl bg-gold/15 px-3 font-bold text-ink">{kind === "extension" ? "Offer extension" : kind === "break" ? "Ask for a break" : kind === "early_end" ? "Propose early end" : "Report an issue"}</button>)}
          </div>
          {changeKind && <form className="space-y-2" onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await api.proposeVipAdjustment(ride.id, { kind: changeKind, reason: changeReason,
                ...(changeKind === "extension" ? { hours: extensionHours } : changeKind === "break" ? { minutes: breakMinutes } : {}) });
              setChangeKind(null);
              setChangeReason("");
            });
          }}>
            {changeKind === "extension" && <label className="block">Additional hours<input type="number" min={1} value={extensionHours} required onChange={(e) => setExtensionHours(e.target.valueAsNumber)} className="w-full rounded-xl p-3" /></label>}
            {changeKind === "break" && <label className="block">Break minutes<input type="number" min={1} value={breakMinutes} required onChange={(e) => setBreakMinutes(e.target.valueAsNumber)} className="w-full rounded-xl p-3" /></label>}
            <label className="block">Reason<input required maxLength={300} value={changeReason} onChange={(e) => setChangeReason(e.target.value)} className="w-full rounded-xl p-3" /></label>
            <button type="submit" disabled={busy} className="min-h-12 rounded-xl bg-gold px-4 font-bold text-ink-gold">Send for review</button>
          </form>}
        </div>
      )}
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-base text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
      {cargo ? <MoveDriverHandover key={ride.id} orderId={ride.id} orderStage={stage} onChanged={onChange} legacyControls={<>{hint && <p className="text-lg text-ink-500">{hint}</p>}{actionButton}</>} /> : actionButton}
    </section>
  );
}
