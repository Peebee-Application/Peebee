"use client";

import { MoveIncidentPanel } from "@peebee/shared/move-incident-panel";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, errorMessage } from "../lib/api";
import { isLegacyMoveDriverRead, moveDriverLoadingInput, moveDriverReview, moveDriverUnloadingInput } from "../lib/move-driver-review";

const buttonClass = "min-h-12 rounded-full bg-gold/15 px-4 text-sm font-bold text-ink disabled:opacity-50";
const inputClass = "w-full rounded-xl p-3 text-sm";
const ugx = (value: unknown) => value == null || !Number.isFinite(Number(value)) ? "—" : `UGX ${Number(value).toLocaleString("en-UG")}`;
const accessLabels = { ground_floor: "Ground floor / direct road access", elevator: "Elevator / lift", stairs: "Stairs", narrow_road: "Restricted truck access", loading_dock: "Loading dock" } as const;
type MoveDetail = Awaited<ReturnType<typeof api.getMoveBooking>>;
type View = { key: string; kind: "structured"; detail: MoveDetail } | { key: string; kind: "legacy" } | { key: string; kind: "unavailable" };

function ConfirmMoveStep({ title, statement, busy, onConfirm }: { title: string; statement: string; busy: boolean; onConfirm: () => void }) {
  const [checked, setChecked] = useState(false);
  return <form className="space-y-2 border-t border-[var(--border-faint)] pt-3" onSubmit={(e) => { e.preventDefault(); if (checked && !busy) onConfirm(); }}>
    <label className="flex min-h-11 items-center gap-2 text-sm text-ink"><input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} disabled={busy} required />{statement}</label>
    <button type="submit" className={buttonClass} disabled={!checked || busy}>{busy ? "Submitting…" : title}</button>
  </form>;
}

function LoadingReview({ senderConfirmed, busy, onConfirm }: { senderConfirmed: boolean; busy: boolean; onConfirm: (input: NonNullable<ReturnType<typeof moveDriverLoadingInput>>) => void }) {
  const [code, setCode] = useState(""); const [note, setNote] = useState(""); const [checked, setChecked] = useState(false);
  const input = moveDriverLoadingInput(code, note, senderConfirmed);
  return <form className="space-y-3 border-t border-[var(--border-faint)] pt-3" onSubmit={(e) => { e.preventDefault(); if (input && checked && !busy) { onConfirm(input); setCode(""); } }}>
    <h3 className="font-bold text-ink">Confirm physical loading</h3>
    <p className="text-xs text-ink-500">{senderConfirmed ? "The sender's confirmation is recorded." : "The sender can confirm in their app. If they are using an agreed off-app handover, enter their code only after they have physically inspected and handed over the cargo. Otherwise leave it blank and wait for their separate confirmation."}</p>
    {!senderConfirmed && <label className="block space-y-1 text-sm font-semibold">Sender loading code (optional)<input type="text" inputMode="numeric" autoComplete="off" maxLength={6} value={code} onChange={(e) => { setCode(e.target.value.replace(/\D/g, "").slice(0, 6)); setChecked(false); }} className={inputClass} disabled={busy} /></label>}
    <label className="block space-y-1 text-sm font-semibold">Loading condition note (optional)<textarea rows={2} maxLength={400} value={note} onChange={(e) => { setNote(e.target.value); setChecked(false); }} disabled={busy} className={inputClass} /></label>
    <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" required checked={checked} onChange={(e) => setChecked(e.target.checked)} disabled={busy} />I have physically received the cargo shown in the agreed manifest.</label>
    <button type="submit" className={buttonClass} disabled={!checked || !input || busy}>{busy ? "Submitting…" : "Confirm loaded cargo"}</button>
  </form>;
}

function UnloadingReview({ recipientConfirmed, busy, onConfirm }: { recipientConfirmed: boolean; busy: boolean; onConfirm: (input: NonNullable<ReturnType<typeof moveDriverUnloadingInput>>) => void }) {
  const [condition, setCondition] = useState(""); const [note, setNote] = useState(""); const [code, setCode] = useState(""); const [checked, setChecked] = useState(false);
  const input = moveDriverUnloadingInput(condition, note, code, recipientConfirmed);
  return <form className="space-y-3 border-t border-[var(--border-faint)] pt-3" onSubmit={(e) => { e.preventDefault(); if (input && checked && !busy) { onConfirm(input); setCode(""); } }}>
    <h3 className="font-bold text-ink">Review cargo at destination</h3>
    <p className="text-xs text-ink-500">Record what was actually unloaded and received. Incomplete, damaged or refused delivery requires operations review, not a completed good-condition handover.</p>
    <label className="block space-y-1 text-sm font-semibold">Condition of delivered cargo<select required value={condition} onChange={(e) => { setCondition(e.target.value); setCode(""); setChecked(false); }} disabled={busy} className={inputClass}>
      <option value="">Choose condition</option><option value="good">All cargo delivered in good condition</option><option value="partial">Part of the cargo is missing</option><option value="damaged">Cargo damaged</option><option value="refused">Delivery refused</option>
    </select></label>
    <label className="block space-y-1 text-sm font-semibold">Condition note {condition && condition !== "good" ? "(required)" : "(optional)"}<textarea rows={3} maxLength={500} value={note} onChange={(e) => { setNote(e.target.value); setChecked(false); }} required={!!condition && condition !== "good"} disabled={busy} className={inputClass} /></label>
    {condition === "good" && !recipientConfirmed && <>
      <p className="text-xs text-ink-500">The recipient can confirm in-app. For agreed off-app delivery enter their code only after their physical inspection and acceptance; otherwise leave blank and wait for their confirmation.</p>
      <label className="block space-y-1 text-sm font-semibold">Recipient unloading code (optional)<input type="text" inputMode="numeric" autoComplete="off" maxLength={6} value={code} onChange={(e) => { setCode(e.target.value.replace(/\D/g, "").slice(0, 6)); setChecked(false); }} className={inputClass} disabled={busy} /></label>
    </>}
    <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" required checked={checked} onChange={(e) => setChecked(e.target.checked)} disabled={busy} />I have recorded the actual cargo condition and handover above.</label>
    <button type="submit" className={buttonClass} disabled={!checked || !input || busy}>{busy ? "Submitting…" : condition && condition !== "good" ? "Report freight issue" : "Confirm unloading"}</button>
  </form>;
}

/** Structured freight stays on its own custody lifecycle. Only a verified legacy assignment can use the previous cargo controls. */
export function MoveDriverHandover({ orderId, orderStage, onChanged, legacyControls }: { orderId: string; orderStage: string; onChanged: () => void; legacyControls: ReactNode }) {
  const [result, setResult] = useState<View | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const pending = useRef(false);
  const key = JSON.stringify([orderId, orderStage, refresh]);
  const view = result?.key === key ? result : null;

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function load() {
      try {
        const detail = await api.getMoveBooking(orderId);
        if (!active) return;
        if (detail.role !== "driver" || detail.move.order_id !== orderId) setResult({ key, kind: "unavailable" });
        else setResult({ key, kind: "structured", detail });
      } catch (err) {
        if (active) setResult({ key, kind: isLegacyMoveDriverRead(err) ? "legacy" : "unavailable" });
      } finally {
        if (active && !["Settle", "Cancelled"].includes(orderStage)) timer = setTimeout(load, 15000);
      }
    }
    void load();
    return () => { active = false; if (timer !== undefined) clearTimeout(timer); };
  }, [orderId, orderStage, key]);

  async function submit(action: () => Promise<unknown>, successMessage = "Update submitted. Check the recorded freight status for remaining confirmations or settlement.") {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError(null); setNotice(null);
    try {
      await action();
      setNotice(successMessage);
    } catch (err) { setError(errorMessage(err)); }
    finally {
      setResult(null); setRefresh((n) => n + 1); setBusy(false); pending.current = false; onChanged();
    }
  }

  const detail = view?.kind === "structured" ? view.detail : null;
  const review = detail ? moveDriverReview({ orderId, role: detail.role, move: detail.move, orderStage: detail.orderStage }) : null;
  const manifest = detail?.manifest;
  const confirmations = review ? [
    ["Manifest · sender", review.senderManifest], ["Manifest · driver", review.driverManifest],
    ["Loading · sender", review.senderLoading], ["Loading · driver", review.driverLoading],
    ["Unloading · recipient", review.recipientUnloading], ["Unloading · driver", review.driverUnloading],
  ] as const : [];

  return <section className="space-y-3 border-t border-[var(--border-faint)] pt-4" aria-label="Move driver freight handover">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold text-ink">Move freight operations</h2><button type="button" className="min-h-11 px-3 text-sm font-bold text-ink" disabled={busy} onClick={() => { setResult(null); setRefresh((n) => n + 1); }}>Refresh freight status</button></div>
    {notice && <p role="status" className="text-sm text-ink-500">{notice}</p>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {view?.kind === "legacy" ? <><p className="text-xs text-ink-500">This assigned cargo booking uses the original workflow. Follow its recorded order stages.</p>{legacyControls}</> : !detail || !review || !manifest ? (
      <p role="status" className="text-sm text-ink-500">{view ? "Current freight details are unavailable. Refresh or contact Peebee support before confirming any freight step." : "Loading the assigned freight record…"}</p>
    ) : <>
      <p role="status" className="font-semibold capitalize text-ink">{review.freightStage.replace(/_/g, " ")} · {review.custodyLabel}</p>
      <p className="text-xs text-ink-500">Order stage: {detail.orderStage}. Verified collection is required before loading custody; confirmed handover and settlement are separate.</p>
      <div className="space-y-1 text-sm">
        <h3 className="font-bold">{manifest.loadPreset} · {manifest.estimatedWeightKg} kg declared{manifest.packageCount != null ? ` · ${manifest.packageCount} pieces` : ""}</h3>
        <p className="text-xs text-ink-500">{review.manifestAgreed ? "Manifest locked after sender and driver agreement." : "Manifest awaiting both parties' inspection and agreement."}</p>
        <ul className="space-y-1" aria-label="Booked cargo items">{manifest.items.map((item, index) => <li key={index} className="flex justify-between gap-2"><span className="min-w-0 break-words">{item.name}{item.fragile ? " · Fragile" : ""}</span><span className="shrink-0">× {item.quantity}</span></li>)}</ul>
        {manifest.fragile && <p>Fragile cargo</p>}
        {(manifest.maxLengthCm || manifest.maxWidthCm || manifest.maxHeightCm) && <p>Largest item: {manifest.maxLengthCm ?? "—"} × {manifest.maxWidthCm ?? "—"} × {manifest.maxHeightCm ?? "—"} cm</p>}
        {manifest.estimatedVolumeM3 != null && <p>Declared volume: {manifest.estimatedVolumeM3} m³</p>}
        {manifest.loadingAccess && <p>Access: {accessLabels[manifest.loadingAccess]}{manifest.pickupFloors != null ? ` · Pickup ${manifest.pickupFloors} floors` : ""}{manifest.dropoffFloors != null ? ` · Destination ${manifest.dropoffFloors} floors` : ""}</p>}
        {manifest.specialInstructions && <p className="break-words">Instructions: {manifest.specialInstructions}</p>}
      </div>
      <dl className="space-y-1 border-t border-[var(--border-faint)] pt-3 text-sm" aria-label="Agreed freight charges">
        <div className="flex justify-between gap-2"><dt>Transport</dt><dd>{ugx(detail.move.transport_fare)}</dd></div>
        <div className="flex justify-between gap-2"><dt>Contracted helpers ({String(detail.move.helpers_accepted ?? "—")})</dt><dd>{ugx(detail.move.helper_fare)}</dd></div>
        <div className="flex justify-between gap-2"><dt>Access / stairs</dt><dd>{ugx(detail.move.access_fare)}</dd></div>
        {Number(detail.move.revised_extras_fare ?? 0) > 0 && <div className="flex justify-between gap-2"><dt>Approved extras</dt><dd>{ugx(detail.move.revised_extras_fare)}</dd></div>}
        <div className="flex justify-between gap-2 font-bold"><dt>Agreed total (not earnings)</dt><dd>{ugx(detail.move.total_agreed_fare)}</dd></div>
      </dl>
      <dl className="space-y-1 border-t border-[var(--border-faint)] pt-3 text-xs">{confirmations.map(([label, confirmed]) => <div key={label} className="flex justify-between gap-2"><dt className="text-ink-500">{label}</dt><dd className="font-semibold">{confirmed ? "Recorded" : "Not yet recorded"}</dd></div>)}</dl>
      {!review.operationsApproved && <p className="text-sm text-ink-500">Special cargo requires operations approval before loading.</p>}
      <MoveIncidentPanel role={detail.role} assigned={true} orderStage={detail.orderStage} move={detail.move} claims={detail.claims} itemNames={manifest.items.map((item) => item.name)} busy={busy} onReport={(input) => void submit(() => api.moveReportClaim(orderId, input), "Issue report received. Refresh to check the recorded review and custody status.")} />
      {review.canApproach && <button type="button" className={buttonClass} disabled={busy} onClick={() => void submit(() => api.deliverOrder(orderId))}>Head to collection</button>}
      {review.canArriveCollection && <ConfirmMoveStep key="arrival" title="Record collection arrival" statement="The assigned truck is physically at the agreed collection point." busy={busy} onConfirm={() => void submit(() => api.moveArriveCollection(orderId))} />}
      {review.canConfirmManifest && <ConfirmMoveStep key="manifest" title="Confirm inspected manifest" statement="I inspected the actual cargo and verified the listed manifest can be carried by my assigned vehicle." busy={busy} onConfirm={() => void submit(() => api.moveConfirmManifest(orderId))} />}
      {review.canConfirmLoading && <LoadingReview senderConfirmed={review.senderLoading} busy={busy} onConfirm={(input) => void submit(() => api.moveConfirmLoading(orderId, input))} />}
      {review.canDepart && <ConfirmMoveStep key="depart" title="Depart with cargo" statement="The recorded loading confirmations are complete and the loaded cargo is secured for departure." busy={busy} onConfirm={() => void submit(() => api.moveTransit(orderId, "depart"))} />}
      {review.canArriveDestination && <ConfirmMoveStep key="destination" title="Record destination arrival" statement="The truck and cargo are physically at the agreed destination." busy={busy} onConfirm={() => void submit(() => api.moveTransit(orderId, "arrive_destination"))} />}
      {review.canConfirmUnloading && <UnloadingReview recipientConfirmed={review.recipientUnloading} busy={busy} onConfirm={(input) => void submit(() => api.moveConfirmUnloading(orderId, input))} />}
      {review.canRequestSettlement && <button type="button" className={buttonClass} disabled={busy} onClick={() => void submit(() => api.settleOrder(orderId))}>Request settlement</button>}
      {!review.canApproach && !review.canArriveCollection && !review.canConfirmManifest && !review.canConfirmLoading && !review.canDepart && !review.canArriveDestination && !review.canConfirmUnloading && !review.canRequestSettlement && <p className="text-xs text-ink-500">Wait for the next recorded freight step or contact Peebee support if the status does not match the actual cargo. Do not clear custody by guessing a different stage.</p>}
    </>}
  </section>;
}
