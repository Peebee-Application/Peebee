"use client";

import { formatCarpoolDeparture, type CarpoolSeatHold } from "@peebee/shared";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { formatUgx } from "../lib/order-display";

export function useCarpoolSeatHold(orderId: string, isRide: boolean, orderStage?: string) {
  const [result, setResult] = useState<{ orderId: string; hold: CarpoolSeatHold | null } | null>(null);
  useEffect(() => {
    if (!isRide) return;
    let active = true;
    const refresh = () => {
      void api.carpoolMySeats(orderId).then(({ holds }) => {
        if (active) setResult({ orderId, hold: holds[0] ?? null });
      }).catch(() => {});
    };
    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", refresh);
    return () => { active = false; window.removeEventListener("focus", refresh); window.removeEventListener("pageshow", refresh); };
  }, [orderId, isRide, orderStage]);
  const current=isRide&&result?.orderId===orderId?result.hold:null;
  const needsRefresh=current?.status==="awaiting_payment"||current?.status==="payment_pending";
  useEffect(()=>{
    if(!needsRefresh)return;
    let active=true;
    const refresh=()=>{if(document.visibilityState==="visible")void api.carpoolMySeats(orderId).then(({holds})=>{if(active)setResult({orderId,hold:holds[0]??null});}).catch(()=>{});};
    const timer=window.setInterval(refresh,8000);
    return()=>{active=false;window.clearInterval(timer);};
  },[orderId,needsRefresh]);
  return current;
}

export function CarpoolSeatSummary({ hold }: { hold: CarpoolSeatHold }) {
  return (
    <section className="home-card space-y-1" aria-label="Rideshare reservation">
      <p className="font-bold text-ink">{hold.originLabel} → {hold.destLabel}</p>
      <p className="text-sm text-ink-500">Departs {formatCarpoolDeparture(hold.departAt)} Kampala time</p>
      <p className="text-sm text-ink-500">{hold.seats} seat{hold.seats === 1 ? "" : "s"} × {formatUgx(hold.seatPrice)} · {formatUgx(hold.amount)} before any payment fees</p>
      {hold.status === "awaiting_payment" && <p className="text-sm text-ink-500">Seat hold ends {formatCarpoolDeparture(hold.payBy)} Kampala time.</p>}
      {hold.status === "cash_confirmed" && <p role="status">Booked · Pay cash to your driver at the end of the ride.</p>}
      {hold.status === "paid" && <p>Meet your driver at {hold.originLabel}. Use chat to confirm the meeting point.</p>}
      {hold.status === "paid" && <p role="status" className="text-sm font-semibold text-ink">Payment confirmed · seats booked.</p>}
      {hold.status === "payment_pending" && <p role="status" className="text-sm text-ink-500">Payment is still being checked. Do not pay again.</p>}
      {hold.status === "cancelled" && <p role="status" className="text-sm text-ink-500">This seat hold has ended. Search again to book available seats.</p>}
    </section>
  );
}
