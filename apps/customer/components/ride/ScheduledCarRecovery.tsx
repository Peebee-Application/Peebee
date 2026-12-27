"use client";

import { useRef, useState } from "react";
import { api, errorMessage } from "../../lib/api";

export function ScheduledCarRecovery({ orderId, driverId, canChangeDriver, canCancel, onChanged }: {
  orderId: string;
  driverId: string | null;
  canChangeDriver: boolean;
  canCancel: boolean;
  onChanged: () => void;
}) {
  // The parent keys this panel by order, driver and stage, so a changed
  // assignment closes an old confirmation rather than reusing its consent.
  const [confirming, setConfirming] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);

  async function changeDriver() {
    if (pending.current || accepted || !confirming || !canChangeDriver || !driverId) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await api.carRematch(orderId);
      setAccepted(true);
      setConfirming(false);
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <section className="home-card space-y-2" aria-label="Scheduled ride recovery">
    <h2 className="font-bold text-ink">Need to change plans?</h2>
    {accepted ? <p role="status" className="text-sm text-ink-500">Driver change accepted. Refreshing your booking; another driver is not yet guaranteed.</p>
      : canChangeDriver ? confirming ? <>
        <p className="text-sm text-ink-500">Remove your current driver and return this request to matching? The requested pickup time stays the same; an alternative driver is not guaranteed. Any payment already collected remains on the ride.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={changeDriver} className="min-h-11 flex-1 rounded-full bg-gold px-4 text-sm font-bold text-ink-gold disabled:opacity-50">{busy ? "Changing driver…" : "Confirm change driver"}</button>
          <button type="button" disabled={busy} onClick={() => setConfirming(false)} className="min-h-11 rounded-full bg-gold/15 px-4 text-sm font-bold text-ink disabled:opacity-50">Keep driver</button>
        </div>
      </> : <button type="button" onClick={() => setConfirming(true)} className="min-h-11 rounded-full bg-gold/15 px-4 text-sm font-bold text-ink">Choose another driver</button>
      : <p className="text-sm text-ink-500">{driverId ? "Changing drivers is no longer available at this stage." : "Waiting for an eligible driver to accept."}</p>}
    {canCancel && <p className="text-xs text-ink-500">Use Cancel ride below to review cancellation before confirming.</p>}
    {!canCancel && <p className="text-xs text-ink-500">If your plans change or pickup is delayed, contact Peebee support for help with this booking.</p>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
  </section>;
}
