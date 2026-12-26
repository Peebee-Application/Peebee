"use client";

import { VIP_EXTRA_LABELS, type VipInventory } from "@peebee/shared";
import { useState } from "react";
import { api, errorMessage } from "../lib/api";

const field = "w-full rounded-xl border border-[var(--border-faint)] p-3";
const button = "min-h-12 rounded-full bg-gold/15 px-4 font-bold text-ink disabled:opacity-50";
const time = (iso: string) => new Date(iso).toLocaleString("en-UG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Kampala" });

export function VipVehicleInventory({ vehicleId, seats }: { vehicleId: string; seats?: number | null }) {
  const [fleet, setFleet] = useState<Awaited<ReturnType<typeof api.vipFleet>> | null>(null);
  const [draft, setDraft] = useState<VipInventory>({ passengerSeats: seats ?? 1, luggagePieces: 0, wheelchairAccessible: false, extras: [] });
  const [blackout, setBlackout] = useState({ startsAt: "", endsAt: "", reason: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(action?: () => Promise<unknown>) {
    setBusy(true); setError("");
    try {
      if (action) await action();
      const next = await api.vipFleet(vehicleId);
      setFleet(next);
      if (next.profile) setDraft({
        passengerSeats: next.profile.passenger_seats, luggagePieces: next.profile.luggage_pieces,
        wheelchairAccessible: Boolean(next.profile.wheelchair_accessible), extras: JSON.parse(next.profile.extras_json),
      });
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }

  return <div className="space-y-3">
    {!fleet && <button type="button" className={button} disabled={busy} onClick={() => void run()}>VIP inventory and calendar</button>}
    {fleet && <>
      <h3 className="font-bold">VIP inventory and calendar</h3>
      <p>{fleet.profile?.verification_expires_at ? `Verification expiry ${time(fleet.profile.verification_expires_at)} EAT` : "Verification pending"}</p>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void run(() => api.updateVipInventory(vehicleId, draft)); }}>
        <div className="grid grid-cols-2 gap-3">
          <label>Passenger seats<input type="number" min={1} max={60} required value={draft.passengerSeats} onChange={(e) => setDraft({ ...draft, passengerSeats: e.target.valueAsNumber })} className={field} /></label>
          <label>Luggage pieces<input type="number" min={0} max={60} required value={draft.luggagePieces} onChange={(e) => setDraft({ ...draft, luggagePieces: e.target.valueAsNumber })} className={field} /></label>
        </div>
        <label className="flex items-center gap-2"><input type="checkbox" checked={draft.wheelchairAccessible} onChange={(e) => setDraft({ ...draft, wheelchairAccessible: e.target.checked })} /> Verified wheelchair access requested</label>
        {(Object.keys(VIP_EXTRA_LABELS) as Array<keyof typeof VIP_EXTRA_LABELS>).map((kind) => {
          const extra = draft.extras.find((item) => item.kind === kind) ?? { kind, quantity: 0, unitPrice: 0 };
          return <fieldset key={kind} className="grid grid-cols-2 gap-3">
            <legend className="font-bold">{VIP_EXTRA_LABELS[kind]}</legend>
            <label>Quantity<input type="number" min={0} max={60} value={extra.quantity} onChange={(e) => setDraft({ ...draft, extras: [...draft.extras.filter((item) => item.kind !== kind), { ...extra, quantity: e.target.valueAsNumber }] })} className={field} /></label>
            <label>Unit price (UGX)<input type="number" min={0} max={10000000} value={extra.unitPrice} onChange={(e) => setDraft({ ...draft, extras: [...draft.extras.filter((item) => item.kind !== kind), { ...extra, unitPrice: e.target.valueAsNumber }] })} className={field} /></label>
          </fieldset>;
        })}
        <button disabled={busy} className={button}>Submit for verification</button>
      </form>
      {fleet.reservations.map((r) => <p key={r.order_id}>Reserved · {time(r.reserve_from)}–{time(r.reserve_until)} EAT</p>)}
      {fleet.blackouts.map((b) => <p key={b.id}>{b.reason} · {time(b.starts_at)}–{time(b.ends_at)} EAT</p>)}
      <form className="space-y-3" onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          await api.addVipBlackout(vehicleId, { startsAt: new Date(`${blackout.startsAt}+03:00`).toISOString(), endsAt: new Date(`${blackout.endsAt}+03:00`).toISOString(), reason: blackout.reason });
          setBlackout({ startsAt: "", endsAt: "", reason: "" });
        });
      }}>
        <h4 className="font-bold">Block a maintenance interval</h4>
        <label className="block">Start (EAT)<input type="datetime-local" required value={blackout.startsAt} onChange={(e) => setBlackout({ ...blackout, startsAt: e.target.value })} className={field} /></label>
        <label className="block">End (EAT)<input type="datetime-local" required value={blackout.endsAt} onChange={(e) => setBlackout({ ...blackout, endsAt: e.target.value })} className={field} /></label>
        <label className="block">Reason<input required maxLength={200} value={blackout.reason} onChange={(e) => setBlackout({ ...blackout, reason: e.target.value })} className={field} /></label>
        <button disabled={busy} className={button}>Add blackout</button>
      </form>
    </>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
