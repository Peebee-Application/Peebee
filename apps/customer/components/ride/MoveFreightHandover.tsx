"use client";

import { MoveIncidentPanel } from "@peebee/shared/move-incident-panel";
import { useEffect, useRef, useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { moveCustomerHandoverReview, moveUnloadingReview } from "../../lib/move-handover-review";

const buttonClass = "min-h-11 rounded-full bg-gold/15 px-4 text-sm font-bold disabled:opacity-50";

type MoveDetail = Awaited<ReturnType<typeof api.getMoveBooking>>;

/** An independent customer acknowledgement, never a substitute for a driver's confirmation. */
function FreightConfirmation({ title, note, busy, onConfirm }: { title: string; note: string; busy: boolean; onConfirm: () => void }) {
  const [checked, setChecked] = useState(false);
  return <form className="space-y-2 border-t border-[var(--border-faint)] pt-3" onSubmit={(e) => { e.preventDefault(); if (checked && !busy) onConfirm(); }}>
    <label className="flex min-h-11 items-center gap-2 text-sm text-ink">
      <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} disabled={busy} required />
      {note}
    </label>
    <button type="submit" className={buttonClass} disabled={!checked || busy}>{busy ? "Submitting…" : title}</button>
  </form>;
}

function UnloadingConfirmation({ busy, onConfirm }: { busy: boolean; onConfirm: (input: NonNullable<ReturnType<typeof moveUnloadingReview>>) => void }) {
  const [condition, setCondition] = useState("");
  const [note, setNote] = useState("");
  const [checked, setChecked] = useState(false);
  const input = moveUnloadingReview(condition, note);
  return <form className="space-y-3 border-t border-[var(--border-faint)] pt-3" onSubmit={(e) => { e.preventDefault(); if (input && checked && !busy) onConfirm(input); }}>
    <h3 className="text-sm font-bold text-ink">Check the cargo at destination</h3>
    <p className="text-xs text-ink-500">Confirm only after the actual recipient has inspected the cargo. Report incomplete, damaged or refused deliveries so the issue is recorded instead of completing a good-condition handover.</p>
    <label className="block space-y-1 text-sm font-semibold text-ink">Condition of delivered cargo
      <select className="w-full rounded-xl p-2.5 text-sm" value={condition} onChange={(e) => { setCondition(e.target.value); setChecked(false); }} required disabled={busy}>
        <option value="">Choose condition</option>
        <option value="good">All listed cargo received in good condition</option>
        <option value="partial">Part of the cargo is missing</option>
        <option value="damaged">Cargo damaged</option>
        <option value="refused">Delivery refused</option>
      </select>
    </label>
    <label className="block space-y-1 text-sm font-semibold text-ink">Condition note {condition && condition !== "good" ? "(required)" : "(optional)"}
      <textarea className="w-full rounded-xl p-2.5 text-sm" rows={3} maxLength={500} value={note} onChange={(e) => { setNote(e.target.value); setChecked(false); }} required={!!condition && condition !== "good"} disabled={busy} />
    </label>
    <label className="flex min-h-11 items-center gap-2 text-sm text-ink"><input type="checkbox" required checked={checked} onChange={(e) => setChecked(e.target.checked)} disabled={busy} />The actual cargo condition is accurately recorded above.</label>
    <button type="submit" disabled={!checked || !input || busy} className={buttonClass}>{busy ? "Submitting…" : condition && condition !== "good" ? "Report delivery issue" : "Confirm unloading"}</button>
  </form>;
}

const accessLabels = { ground_floor: "Ground floor / direct road access", elevator: "Elevator / lift", stairs: "Stairs", narrow_road: "Restricted truck access", loading_dock: "Loading dock" } as const;

/** Only mounted on an actual structured Move order, not a passenger ride or legacy cargo flow. */
export function MoveFreightHandover({ orderId, assigned, orderStage, paymentConfirmed, onChanged }: {
  orderId: string;
  assigned: boolean;
  orderStage: string;
  paymentConfirmed: boolean;
  onChanged: () => void;
}) {
  const [result, setResult] = useState<{ key: string; detail: MoveDetail } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const requestKey = JSON.stringify([orderId, orderStage, refresh]);
  const detail = result?.key === requestKey ? result.detail : null;

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function load() {
      try {
        const next = await api.getMoveBooking(orderId);
        if (!active) return;
        if (next.role !== "customer" || next.move.order_id !== orderId) {
          setResult(null);
          setLoadError("Freight details are not available for this booking.");
        } else {
          setResult({ key: requestKey, detail: next });
          setLoadError(null);
        }
      } catch {
        if (active) { setResult(null); setLoadError("Could not load current freight details. Refresh before confirming any handover."); }
      } finally {
        if (active && orderStage !== "Settle" && orderStage !== "Cancelled") timer = setTimeout(load, 15000);
      }
    }
    void load();
    return () => { active = false; if (timer !== undefined) clearTimeout(timer); };
  }, [orderId, orderStage, requestKey]);

  async function submit(action: () => Promise<unknown>, successMessage = "Confirmation submitted. The freight record will show which confirmations are still outstanding.") {
    if (pending.current) return;
    pending.current = true;
    setBusy(true); setActionError(null); setNotice(null);
    try {
      await action();
      setNotice(successMessage);
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      // Read the authoritative record again even after a delayed/uncertain response.
      setResult(null);
      setRefresh((n) => n + 1);
      setBusy(false);
      pending.current = false;
      onChanged();
    }
  }

  const review = detail ? moveCustomerHandoverReview({ role: detail.role, orderId, move: detail.move, orderStage: detail.orderStage, assigned, paymentConfirmed }) : null;
  const manifest = detail?.manifest;
  const status = review?.freightStage ? review.freightStage.replace(/_/g, " ") : null;
  const confirmations = review ? [
    ["Manifest · sender", review.senderManifest], ["Manifest · driver", review.driverManifest],
    ["Loading · sender", review.senderLoading], ["Loading · driver", review.driverLoading],
    ["Unloading · recipient", review.recipientUnloading], ["Unloading · driver", review.driverUnloading],
  ] as const : [];

  return <section className="home-card space-y-3" aria-label="Move freight manifest and handover">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-sm font-bold text-ink">Cargo manifest & handover</h2>
      <button type="button" className="min-h-10 px-2 text-sm font-bold text-ink" disabled={busy} onClick={() => { setResult(null); setLoadError(null); setRefresh((n) => n + 1); }}>Refresh status</button>
    </div>
    {notice && <p role="status" className="text-sm text-ink-500">{notice}</p>}
    {actionError && <p role="alert" className="text-sm text-red-700">{actionError}</p>}
    {!detail || !review || !manifest ? <p role="status" className="text-sm text-ink-500">{loadError ?? "Loading current freight details…"}</p> : <>
      <p className="text-sm font-semibold capitalize text-ink" role="status">{status ?? "Freight status unavailable"} · {review.custodyLabel}</p>
      <p className="text-xs text-ink-500">{paymentConfirmed ? "Collection payment confirmed." : "Collection payment is not confirmed."} Payment status does not itself confirm delivery or release of custody.</p>
      <div className="space-y-1 text-sm">
        <h3 className="font-bold text-ink">{manifest.loadPreset} · {manifest.estimatedWeightKg} kg declared{manifest.packageCount != null ? ` · ${manifest.packageCount} pieces` : ""}</h3>
        <p className="text-xs text-ink-500">{review.manifestAgreed ? "Manifest locked after sender and driver agreement." : "Manifest is awaiting both parties' inspection and agreement."}</p>
        <ul className="space-y-1" aria-label="Booked cargo items">{manifest.items.map((item, index) => <li key={index} className="flex justify-between gap-3"><span className="min-w-0 break-words">{item.name}{item.fragile ? " · Fragile" : ""}</span><span className="shrink-0">× {item.quantity}</span></li>)}</ul>
        {manifest.fragile && <p>Fragile cargo</p>}
        {(manifest.maxLengthCm || manifest.maxWidthCm || manifest.maxHeightCm) && <p>Largest item: {manifest.maxLengthCm ?? "—"} × {manifest.maxWidthCm ?? "—"} × {manifest.maxHeightCm ?? "—"} cm</p>}
        {manifest.estimatedVolumeM3 != null && <p>Declared volume: {manifest.estimatedVolumeM3} m³</p>}
        {manifest.loadingAccess && <p>Access: {accessLabels[manifest.loadingAccess]}{manifest.pickupFloors != null ? ` · Pickup ${manifest.pickupFloors} floors` : ""}{manifest.dropoffFloors != null ? ` · Destination ${manifest.dropoffFloors} floors` : ""}</p>}
        {manifest.specialInstructions && <p className="break-words">Instructions: {manifest.specialInstructions}</p>}
      </div>
      <dl className="space-y-1 border-t border-[var(--border-faint)] pt-3 text-xs">{confirmations.map(([label, confirmed]) => <div key={label} className="flex justify-between gap-3"><dt className="text-ink-500">{label}</dt><dd className="font-semibold text-ink">{confirmed ? "Recorded" : "Not yet recorded"}</dd></div>)}</dl>
      {!review.operationsApproved && <p className="text-sm text-ink-500">Special cargo requires operations approval before loading.</p>}
      <MoveIncidentPanel role={detail.role} assigned={assigned} orderStage={detail.orderStage} move={detail.move} claims={detail.claims} itemNames={manifest.items.map((item) => item.name)} busy={busy} onReport={(input) => void submit(() => api.moveReportClaim(orderId, input), "Issue report received. Refresh to check the recorded review and custody status.")} />
      {review.canConfirmManifest && <FreightConfirmation key="manifest" title="Confirm inspected manifest" note="I have inspected the actual cargo at collection and the listed manifest is accurate." busy={busy} onConfirm={() => void submit(() => api.moveConfirmManifest(orderId))} />}
      {review.canConfirmLoading && <FreightConfirmation key="loading" title="Confirm cargo loaded" note="The listed cargo has now been loaded, and I confirm the physical handover to the assigned driver." busy={busy} onConfirm={() => void submit(() => api.moveConfirmLoading(orderId))} />}
      {review.canConfirmUnloading && <UnloadingConfirmation busy={busy} onConfirm={(input) => void submit(() => api.moveConfirmUnloading(orderId, input))} />}
      {!review.canConfirmManifest && !review.canConfirmLoading && !review.canConfirmUnloading && !review.released && <p className="text-xs text-ink-500">Wait for the next recorded freight step or contact Peebee support if the status does not match the actual cargo. Do not confirm a handover that has not occurred.</p>}
    </>}
  </section>;
}
