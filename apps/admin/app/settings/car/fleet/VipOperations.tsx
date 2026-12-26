"use client";

import { VIP_EXTRA_LABELS, type VipPricedExtra } from "@peebee/shared";
import { useEffect, useState } from "react";
import { api, errorMessage } from "../../../../lib/api";

const field = "w-full rounded-xl border border-[var(--border-faint)] p-2.5";
const action = "min-h-10 rounded-full bg-gold/15 px-4 text-sm font-bold text-ink disabled:opacity-50";
const time = (iso: string) => new Date(/[TZ]/.test(iso) ? iso : iso.replace(" ", "T") + "Z").toLocaleString("en-UG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Kampala" });

export function VipOperations() {
  const [data, setData] = useState<Awaited<ReturnType<typeof api.adminVipOperations>> | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reviewId, setReviewId] = useState("");
  const [evidence, setEvidence] = useState("");
  const [expiry, setExpiry] = useState("");

  useEffect(() => {
    let active = true;
    api.adminVipOperations().then((next) => { if (active) setData(next); }).catch((err) => { if (active) setError(errorMessage(err)); });
    return () => { active = false; };
  }, []);

  async function apply(fn: () => Promise<unknown>) {
    setBusy(true); setError("");
    try {
      await fn();
      setReviewId(""); setEvidence(""); setExpiry("");
      setData(await api.adminVipOperations());
    } catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }

  return <div className="space-y-4">
    {error && <p role="alert">{error}</p>}
    {!data && !error && <p role="status">Loading VIP operations…</p>}
    {data?.ready === false && <p role="status">VIP operations require the booking and fleet migration.</p>}
    {data?.ready && <>
      <section className="space-y-2">
        <h2 className="font-bold">VIP fleet verification</h2>
        {data.inventory.length === 0 && <p>No fleet profiles submitted.</p>}
        {data.inventory.map((vehicle) => <article className="home-card space-y-2" key={vehicle.vehicle_id}>
          <h3 className="font-bold">{vehicle.plate} · {vehicle.category}</h3>
          <p>{vehicle.passenger_seats} passenger seats · {vehicle.luggage_pieces} luggage pieces{vehicle.wheelchair_accessible ? " · wheelchair access" : ""}</p>
          <p>{vehicle.verification_expires_at ? `Verification expiry ${time(vehicle.verification_expires_at)} EAT` : "Awaiting verification"}</p>
          {(JSON.parse(vehicle.extras_json) as VipPricedExtra[]).filter((item) => item.quantity).map((item) => <p key={item.kind}>{VIP_EXTRA_LABELS[item.kind]} × {item.quantity} · UGX {item.unitPrice.toLocaleString("en-UG")} each</p>)}
          {reviewId !== vehicle.vehicle_id ? <button type="button" className={action} onClick={() => { setReviewId(vehicle.vehicle_id); setEvidence(""); }}>Review vehicle</button> :
            <form className="space-y-2" onSubmit={(e) => {
              e.preventDefault();
              void apply(() => api.adminVerifyVipInventory(vehicle.vehicle_id, { revision: vehicle.updated_at, expiresAt: new Date(`${expiry}+03:00`).toISOString(), evidence }));
            }}>
              <label className="block">Verification expiry (EAT)<input type="datetime-local" className={field} required value={expiry} onChange={(e) => setExpiry(e.target.value)} /></label>
              <label className="block">Inspection and equipment evidence<input className={field} required maxLength={500} value={evidence} onChange={(e) => setEvidence(e.target.value)} /></label>
              <button disabled={busy} className={action}>Record verification</button>
            </form>}
        </article>)}
      </section>
      <section className="space-y-2">
        <h2 className="font-bold">VIP reservations and service reviews</h2>
        {data.bookings.length === 0 && <p>No VIP booking requests.</p>}
        {data.bookings.map((booking) => <article className="home-card space-y-2" key={booking.id}>
          <h3 className="font-bold">{booking.category} · {booking.stage}</h3>
          <p>{booking.plate ?? "Awaiting chauffeur"} · {time(booking.starts_at)}–{time(booking.ends_at)} EAT</p>
          <p className="break-all text-sm">{booking.id}</p>
          {booking.service_started_at && <p>Retained service started {time(booking.service_started_at)} EAT</p>}
          {booking.service_confirmed_at && <p>Service confirmed {time(booking.service_confirmed_at)} EAT</p>}
          {booking.adjustment_id && <div className="space-y-2">
            <p>{booking.adjustment_kind === "early_end" ? `Early-end refund review · UGX ${Number(booking.adjustment_amount).toLocaleString("en-UG")}` : "Service dispute requires review"}</p>
            {reviewId !== booking.adjustment_id ? <button type="button" className={action} onClick={() => { setReviewId(booking.adjustment_id!); setEvidence(""); }}>Review adjustment</button> :
              <>
                <label className="block">Finance review note<input className={field} value={evidence} maxLength={500} onChange={(e) => setEvidence(e.target.value)} /></label>
                {booking.adjustment_kind === "early_end" && <button type="button" disabled={busy || !evidence.trim()} className={action} onClick={() => void apply(() => api.reviewVipAdjustment(booking.adjustment_id!, { approve: true, reason: evidence }))}>Approve wallet refund</button>}
                <button type="button" disabled={busy || !evidence.trim()} className={action} onClick={() => void apply(() => api.reviewVipAdjustment(booking.adjustment_id!, { approve: false, reason: evidence }))}>Close review with note</button>
              </>}
          </div>}
        </article>)}
      </section>
    </>}
  </div>;
}
