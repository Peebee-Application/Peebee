"use client";

import { VIP_EXTRA_LABELS, type VipInventory } from "@peebee/shared";
import { useRef, useState } from "react";
import { api, errorMessage } from "../lib/api";
import { openVipReservations, vipMaintenanceReview, vipReservationLabel, vipVerificationLabel, vipCalendarFailureMessage } from "../lib/vip-fleet-calendar";

const field = "w-full rounded-xl border border-[var(--border-faint)] p-3";
const button = "min-h-12 rounded-full bg-gold/15 px-4 font-bold text-ink disabled:opacity-50";
const time = (iso: string) => Number.isFinite(Date.parse(iso)) ? new Date(iso).toLocaleString("en-UG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Kampala" }) : "Time unavailable";

export function VipVehicleInventory({ vehicleId, seats }: { vehicleId: string; seats?: number | null }) {
  const [fleet, setFleet] = useState<Awaited<ReturnType<typeof api.vipFleet>> | null>(null);
  const [draft, setDraft] = useState<VipInventory>({ passengerSeats: seats ?? 1, luggagePieces: 0, wheelchairAccessible: false, extras: [] });
  const [blackout, setBlackout] = useState({ startsAt: "", endsAt: "", reason: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const [notice, setNotice] = useState("");
  const [stale, setStale] = useState(false);
  const [checkedAt, setCheckedAt] = useState(0);
  const inFlight = useRef(false);
  const active = openVipReservations(fleet?.reservations ?? []);
  const inventoryLocked = active.length > 0;
  const verification = vipVerificationLabel(fleet?.profile?.verification_expires_at, checkedAt);
  const maintenance = vipMaintenanceReview(blackout, active, Date.now(), fleet?.blackouts ?? []);
  const hasMaintenanceInput = !!(blackout.startsAt && blackout.endsAt && blackout.reason);

  async function run(action?: () => Promise<unknown>, success?: string) {
    if (inFlight.current || (action && stale)) return;
    inFlight.current = true;
    setBusy(true); setError("");
    if (action) setNotice("");
    let saved = false;
    try {
      if (action) {
        await action();
        saved = true;
        setNotice(success ?? "Saved.");
      }
      const next = await api.vipFleet(vehicleId);
      if (next.profile) {
        const extras: VipInventory["extras"] = JSON.parse(next.profile.extras_json);
        setDraft({
          passengerSeats: next.profile.passenger_seats, luggagePieces: next.profile.luggage_pieces,
          wheelchairAccessible: Boolean(next.profile.wheelchair_accessible), extras,
        });
      }
      setFleet(next);
      setCheckedAt(Date.now());
      setStale(false);
    } catch (e) {
      setStale(true);
      setError(vipCalendarFailureMessage(saved ? "write-confirmed" : action ? "write-unconfirmed" : "read", errorMessage(e)));
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }

  return <div className="space-y-3">
    {!fleet && <button type="button" className={button} disabled={busy} onClick={() => void run()}>VIP inventory and calendar</button>}
    {fleet && <>
      <h3 className="font-bold">VIP inventory and calendar</h3>
      <div className="space-y-2">
        <p>{verification === "current" && fleet.profile?.verification_expires_at
          ? `Inventory verification expiry ${time(fleet.profile.verification_expires_at)} EAT`
          : verification === "expired" && fleet.profile?.verification_expires_at
            ? `Inventory verification expired ${time(fleet.profile.verification_expires_at)} EAT. Request review again.`
            : "Inventory verification pending."}</p>
        <p className="text-sm text-ink-500">Verification of inventory is not a guarantee of vehicle or chauffeur availability.</p>
        <p className="text-sm text-ink-500">{stale ? "Last loaded details may be out of date." : `Last checked ${time(new Date(checkedAt).toISOString())} EAT`}</p>
        <button type="button" className={button} disabled={busy} onClick={() => void run()}>Reload saved inventory and calendar</button>
      </div>
      {inventoryLocked && <p role="status" className="rounded-xl bg-gold/10 p-3 text-sm">Equipment and capacity cannot be changed while {active.length} reservation{active.length === 1 ? " is" : "s are"} still open. Operations must resolve the reservations first.</p>}
      <form className="space-y-3" onSubmit={(e) => {
        e.preventDefault();
        if (inventoryLocked || stale) return;
        void run(() => api.updateVipInventory(vehicleId, draft), "Inventory saved and awaiting independent verification.");
      }}>
        <fieldset disabled={busy || stale || inventoryLocked} className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <label>Passenger seats<input type="number" min={1} max={60} required value={draft.passengerSeats} onChange={(e) => setDraft({ ...draft, passengerSeats: e.target.valueAsNumber })} className={field} /></label>
          <label>Luggage pieces<input type="number" min={0} max={60} required value={draft.luggagePieces} onChange={(e) => setDraft({ ...draft, luggagePieces: e.target.valueAsNumber })} className={field} /></label>
        </div>
        <label className="flex items-center gap-2"><input type="checkbox" checked={draft.wheelchairAccessible} onChange={(e) => setDraft({ ...draft, wheelchairAccessible: e.target.checked })} /> Wheelchair-accessible vehicle (subject to verification)</label>
        {(Object.keys(VIP_EXTRA_LABELS) as Array<keyof typeof VIP_EXTRA_LABELS>).map((kind) => {
          const extra = draft.extras.find((item) => item.kind === kind) ?? { kind, quantity: 0, unitPrice: 0 };
          return <fieldset key={kind} className="grid grid-cols-2 gap-3">
            <legend className="font-bold">{VIP_EXTRA_LABELS[kind]}</legend>
            <label>Quantity<input type="number" min={0} max={60} value={extra.quantity} onChange={(e) => setDraft({ ...draft, extras: [...draft.extras.filter((item) => item.kind !== kind), { ...extra, quantity: e.target.valueAsNumber }] })} className={field} /></label>
            <label>Unit price (UGX)<input type="number" min={0} max={10000000} value={extra.unitPrice} onChange={(e) => setDraft({ ...draft, extras: [...draft.extras.filter((item) => item.kind !== kind), { ...extra, unitPrice: e.target.valueAsNumber }] })} className={field} /></label>
          </fieldset>;
        })}
        <p className="text-sm text-ink-500">Saving inventory changes requires fresh verification before use for VIP requests.</p>
        <button disabled={busy || stale || inventoryLocked} className={button}>Submit for verification</button>
        </fieldset>
      </form>
      <section aria-label="VIP reservations" className="space-y-2">
        <h4 className="font-bold">Open reservations</h4>
        {active.length === 0 ? <p className="text-sm text-ink-500">No open reservations in the last loaded calendar.</p>
          : active.map((r) => <div key={r.order_id} className="rounded-xl border border-[var(--border-faint)] p-3 text-sm"><p className="font-bold">{vipReservationLabel(r, checkedAt)}</p><p>Reserved window: {time(r.reserve_from)}–{time(r.reserve_until)} EAT</p></div>)}
      </section>
      <section aria-label="Maintenance blackouts" className="space-y-2">
        <h4 className="font-bold">Maintenance blackouts</h4>
        {fleet.blackouts.length === 0 ? <p className="text-sm text-ink-500">No current or upcoming blackouts in the last loaded calendar.</p>
          : fleet.blackouts.map((b) => <p key={b.id}>{b.reason} · {time(b.starts_at)}–{time(b.ends_at)} EAT</p>)}
      </section>
      <form className="space-y-3" onSubmit={(e) => {
        e.preventDefault();
        const input = vipMaintenanceReview(blackout, active, Date.now(), fleet.blackouts).input;
        if (!input || stale) return;
        void run(async () => {
          await api.addVipBlackout(vehicleId, input);
          setBlackout({ startsAt: "", endsAt: "", reason: "" });
        }, "Maintenance blackout saved.");
      }}>
        <h4 className="font-bold">Block a maintenance interval</h4>
        <fieldset disabled={busy || stale} className="space-y-3">
        <label className="block">Start (EAT)<input type="datetime-local" required value={blackout.startsAt} onChange={(e) => setBlackout({ ...blackout, startsAt: e.target.value })} className={field} /></label>
        <label className="block">End (EAT)<input type="datetime-local" required value={blackout.endsAt} onChange={(e) => setBlackout({ ...blackout, endsAt: e.target.value })} className={field} /></label>
        <label className="block">Reason<input required maxLength={200} value={blackout.reason} onChange={(e) => setBlackout({ ...blackout, reason: e.target.value })} className={field} /></label>
        {hasMaintenanceInput && maintenance.issue && <p role="status" className="text-sm text-ink-500">{maintenance.issue}</p>}
        <p className="text-sm text-ink-500">Availability is checked again by the server before saving.</p>
        <button disabled={busy || stale || !maintenance.input} className={button}>Add blackout</button>
        </fieldset>
      </form>
    </>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
