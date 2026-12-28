"use client";
import { useState } from "react";
import { moveIncidentInput, moveIncidentKinds, moveIncidentReview, type MoveIncidentInput } from "./move-incident-review";

export function MoveIncidentPanel({ role, assigned, orderStage, move, claims, itemNames, busy, onReport }: {
  role: string; assigned: boolean; orderStage: string; move: Record<string, unknown>; claims: Record<string, unknown>[];
  itemNames: string[]; busy: boolean; onReport: (input: MoveIncidentInput) => void;
}) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState("");
  const [description, setDescription] = useState("");
  const [items, setItems] = useState<string[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const view = moveIncidentReview({ role, assigned, orderStage, freightStage: String(move.freight_stage ?? ""), custody: move.custody_active, claims });
  const input = moveIncidentInput(kind, description, items);
  const names = [...new Set(itemNames.map((name) => name.trim()).filter((name) => name && name.length <= 120))];
  return <section className="space-y-3 border-t border-[var(--border-faint)] pt-3" aria-label="Freight issues and recovery">
    <h3 className="text-sm font-bold text-ink">Freight issues & recovery</h3>
    {view.recoveryMessage && <p role="status" className="text-sm font-semibold text-ink">{view.recoveryMessage}</p>}
    {view.records.length ? <ul className="space-y-2" aria-label="Recorded freight issues">{view.records.map((record, index) => <li key={record.id} className="space-y-1 border-b border-[var(--border-faint)] pb-2 text-sm">
      <p className="font-bold text-ink">Issue {index + 1} · {record.kind}</p>
      <p className="font-semibold text-ink">{record.status}{record.date && ` · ${record.date}`}</p>
      {record.description && <p className="break-words text-ink-500">{record.description}</p>}
    </li>)}</ul> : <p className="text-xs text-ink-500">No freight issue reports recorded.</p>}
    <p className="text-xs text-ink-500">Reporting, review, compensation, payment recovery and physical cargo release are separate. Do not repeat an existing report to request a status update.</p>
    {view.canReport && !open && <button type="button" disabled={busy} className="min-h-11 rounded-full bg-gold/15 px-4 text-sm font-bold text-ink disabled:opacity-50" onClick={() => setOpen(true)}>Report a new freight issue</button>}
    {view.canReport && open && <form className="space-y-3" onSubmit={(event) => {
      event.preventDefault();
      if (input && confirmed && !busy) { setOpen(false); setConfirmed(false); onReport(input); }
    }}>
      <p className="text-xs text-ink-500">For an actual destination condition problem, use the unloading condition form when available. Use this report for a separate freight issue. If a submission response is uncertain, refresh and check recorded issues before reporting again.</p>
      <label className="block space-y-1 text-sm font-semibold">Issue type<select className="w-full rounded-xl p-2.5" value={kind} required disabled={busy} onChange={(event) => { setKind(event.target.value); setConfirmed(false); }}><option value="">Choose issue type</option>{Object.entries(moveIncidentKinds).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></label>
      <label className="block space-y-1 text-sm font-semibold">Describe what actually happened<textarea value={description} onChange={(event) => { setDescription(event.target.value); setConfirmed(false); }} rows={3} minLength={5} maxLength={1000} required disabled={busy} className="w-full rounded-xl p-2.5" /></label>
      {names.length > 0 && <fieldset className="space-y-1"><legend className="text-sm font-semibold">Affected manifest items (optional)</legend>{names.map((name) => <label key={name} className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={items.includes(name)} disabled={busy || (!items.includes(name) && items.length >= 30)} onChange={(event) => { setItems((previous) => event.target.checked ? [...previous, name] : previous.filter((item) => item !== name)); setConfirmed(false); }} /><span className="break-words">{name}</span></label>)}</fieldset>}
      <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={confirmed} required disabled={busy} onChange={(event) => setConfirmed(event.target.checked)} />This is an accurate, new issue not already recorded above.</label>
      <div className="flex flex-wrap gap-2"><button type="submit" disabled={!confirmed || !input || busy} className="min-h-11 rounded-full bg-gold/15 px-4 text-sm font-bold text-ink disabled:opacity-50">Submit issue report</button><button type="button" disabled={busy} className="min-h-11 px-3 text-sm font-bold" onClick={() => { setOpen(false); setConfirmed(false); }}>Cancel</button></div>
    </form>}
  </section>;
}
