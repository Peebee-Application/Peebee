"use client";

import { useEffect, useState } from "react";
import { api, errorMessage } from "../lib/api";
import { scheduledCarNotice } from "../lib/car-scheduled-notice";

const SWAPPABLE = ["Match", "Shop", "Substitute", "Approve"];

/** Shown on a car ride: its scheduled pickup time, and a way to choose another driver before the trip starts. */
export function CarRideNotice({ orderId, stage, hasDriver, onChanged }: { orderId: string; stage: string; hasDriver: boolean; onChanged: () => void }) {
  const [result, setResult] = useState<{ orderId: string; info: Awaited<ReturnType<typeof api.carBookingInfo>> } | null>(null);
  const info = result?.orderId === orderId ? result.info : null;
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    let loading = false;
    const load = async () => {
      if (loading) return;
      loading = true;
      try {
        const next = await api.carBookingInfo(orderId);
        if (active) setResult({ orderId, info: next });
      } catch {
        if (active) setResult(previous => previous?.orderId === orderId
          ? { orderId, info: { ...previous.info, pickupWatch: undefined } } : null);
      } finally { loading = false; }
    };
    void load();
    const timer = info?.scheduledFor && info.serviceGroup === "standard" && info.vehicleKind === "passenger" && ["Create", "Match", "Fund", "Shop", "Substitute", "Approve", "Deliver"].includes(stage)
      ? window.setInterval(load, 15000) : undefined;
    return () => { active = false; window.clearInterval(timer); };
  }, [orderId, stage, hasDriver, info?.scheduledFor, info?.serviceGroup, info?.vehicleKind]);

  if (!info) return null;
  const schedule = scheduledCarNotice(info, stage, hasDriver);
  const canSwap = hasDriver && SWAPPABLE.includes(stage);

  async function swap() {
    setBusy(true);
    setError("");
    try {
      await api.carRematch(orderId);
      setConfirm(false);
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (!schedule && !canSwap && !info.categoryName) return null;
  return (
    <section className="space-y-2 border-t border-[var(--border-faint)] pt-2">
      {info.categoryName && <div className="rounded-xl bg-[rgb(var(--surface-muted))] px-3 py-2 text-sm"><p className="font-bold">{info.categoryName}{info.vehicleName ? ` · ${info.vehicleName}` : ""}</p><p className="text-xs text-ink-500">{info.plate}{info.driverName ? ` · Driver ${info.driverName}` : ""}{info.ownerName ? ` · Owner ${info.ownerName}` : ""}</p></div>}
      {schedule && <div className="space-y-1"><p className="text-sm font-semibold text-ink">{schedule.label}</p>{schedule.detail && <p className="text-xs text-ink-500" role="status">{schedule.detail}</p>}</div>}
      {canSwap && !confirm && (
        <button type="button" onClick={() => setConfirm(true)} className="text-sm font-bold text-gold">Choose another driver</button>
      )}
      {canSwap && confirm && (
        <div className="space-y-2">
          <p className="text-xs text-ink-500">Your current driver is removed and the ride goes back to other drivers. Anything you paid stays on the ride.</p>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={swap} className="min-h-10 flex-1 rounded-full bg-gold px-4 text-sm font-bold text-ink-gold disabled:opacity-60">{busy ? "Please wait…" : "Yes, change driver"}</button>
            <button type="button" onClick={() => setConfirm(false)} className="min-h-10 rounded-full bg-gold/15 px-4 text-sm font-bold text-ink">Keep</button>
          </div>
        </div>
      )}
      {error && <p className="text-xs text-red-700">{error}</p>}
    </section>
  );
}
