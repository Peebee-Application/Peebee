"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { getStoredToken } from "../../lib/api";

type Entry = { id: string; kind: "record" | "correction"; delta_ugx: number; reference_entry_id: string | null; note: string; created_at: string; decision: "confirmed" | "rejected" | null; member_id?: string; submitted_by?: string };
type Statement = { entries: Entry[]; confirmedTotalUgx: number; recordedPendingUgx: number; label: string };
async function request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const token = getStoredToken();
  if (!token) throw new Error("Sign in to see Circle records.");
  const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000"}/v1${path}`, {
    method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), cache: "no-store",
  });
  if (response.status === 503) throw new Error("cash_records_off");
  if (!response.ok) throw new Error("Could not update Circle cash records.");
  return response.json() as Promise<T>;
}
const base = (circleId: string) => `/clarion/circles/${encodeURIComponent(circleId)}/cash`;
const amount = (n: number) => `UGX ${n.toLocaleString("en-UG")}`;

export function CircleCashStatement({ circleId, role, currentUserId }: { circleId: string; role: string; currentUserId: string }) {
  const [statement, setStatement] = useState<Statement | null>(null);
  const [queue, setQueue] = useState<Entry[]>([]);
  const [available, setAvailable] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const correctionKey = useRef<string | null>(null);
  const load = useCallback(async () => {
    const result = await request<Statement>(base(circleId) + "/statement");
    setStatement(result); setAvailable(true);
    if (role === "admin") setQueue((await request<{ entries: Entry[] }>(base(circleId) + "/review-queue")).entries);
  }, [circleId, role]);
  useEffect(() => {
    let active = true;
    void request<Statement>(base(circleId) + "/statement")
      .then(async result => {
        if (!active) return;
        setStatement(result); setAvailable(true);
        if (role === "admin") {
          const pending = await request<{ entries: Entry[] }>(base(circleId) + "/review-queue");
          if (active) setQueue(pending.entries);
        }
      })
      .catch(e => { if (active && (e instanceof Error ? e.message : "") !== "cash_records_off") setError("Cash records could not load."); });
    return () => { active = false; };
  }, [circleId, role]);
  async function review(entryId: string, decision: "confirmed" | "rejected") {
    setBusy(true); setError(""); setNotice("");
    try {
      await request(base(circleId) + `/entries/${entryId}/review`, "POST", { decision });
      await load(); setNotice(decision === "confirmed" ? "Cash record confirmed by independent review." : "Cash record rejected.");
    } catch (e) { setError(e instanceof Error ? e.message : "Review failed."); }
    finally { setBusy(false); }
  }
  async function correct(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget, data = new FormData(form);
    setBusy(true); setError(""); setNotice("");
    if (!correctionKey.current) correctionKey.current = crypto.randomUUID().replace(/-/g, "");
    try {
      await request(base(circleId) + "/corrections", "POST", { deltaUgx: Number(data.get("delta")), referenceEntryId: data.get("reference"), note: data.get("note"), idempotencyKey: correctionKey.current });
      correctionKey.current = null; form.reset(); await load(); setNotice("Correction recorded. It still needs independent review.");
    } catch (error) { setError(error instanceof Error ? error.message : "Correction failed."); }
    finally { setBusy(false); }
  }
  if (!available) return error ? <p role="alert">{error}</p> : null;
  return <section className="clm-panel space-y-3" aria-label="Your private cash statement">
    <h2 className="clr-h3">Your cash statement</h2>
    <p>{statement?.label}</p>
    <p><strong>Confirmed:</strong> {amount(statement?.confirmedTotalUgx ?? 0)} · <strong>Recorded, awaiting review:</strong> {amount(statement?.recordedPendingUgx ?? 0)}</p>
    <ul className="space-y-2">{statement?.entries.map(entry => <li className="clm-agenda-card" key={entry.id}><strong>{entry.kind === "correction" ? "Correction" : "Cash contribution"} · {amount(entry.delta_ugx)}</strong><span>{entry.decision ?? "Recorded · awaiting independent review"}</span><small>{entry.note}</small></li>)}</ul>
    {(statement?.entries.some(e => e.decision === "confirmed") ?? false) && <form onSubmit={correct} className="space-y-2"><h3 className="clr-h3">Add correction</h3><label className="block">Confirmed record<select className="clr-field w-full" name="reference" required>{statement?.entries.filter(e => e.decision === "confirmed").map(e => <option value={e.id} key={e.id}>{e.kind} · {amount(e.delta_ugx)}</option>)}</select></label><label className="block">Adjustment in UGX (negative or positive)<input className="clr-field w-full" name="delta" type="number" required /></label><label className="block">Reason<input className="clr-field w-full" name="note" required maxLength={500} /></label><button className="clr-btn" disabled={busy}>Record correction for review</button></form>}
    {role === "admin" && <section className="space-y-2" aria-label="Independent review queue"><h3 className="clr-h3">Review queue</h3>{queue.map(e => <div className="clm-agenda-card" key={e.id}><p>{e.member_id} · {e.kind} · {amount(e.delta_ugx)}</p><p>{e.note}</p>{e.member_id === currentUserId || e.submitted_by === currentUserId ? <p>Another Circle administrator must review this record.</p> : <div className="flex gap-2"><button className="clr-btn" disabled={busy} onClick={() => review(e.id, "confirmed")}>Confirm</button><button className="clr-btn" disabled={busy} onClick={() => review(e.id, "rejected")}>Reject</button></div>}</div>)}</section>}
    {notice && <p role="status">{notice}</p>}{error && <p role="alert">{error}</p>}
  </section>;
}

export function CircleContribution({ circleId }: { circleId: string }) {
  const [available, setAvailable] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const requestKey = useRef<string | null>(null);
  useEffect(() => {
    let active = true;
    void request(base(circleId) + "/statement")
      .then(() => { if (active) setAvailable(true); })
      .catch(() => {});
    return () => { active = false; };
  }, [circleId]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget, data = new FormData(form);
    setBusy(true); setError(""); setNotice("");
    if (!requestKey.current) requestKey.current = crypto.randomUUID().replace(/-/g, "");
    try {
      await request(base(circleId) + "/records", "POST", { amountUgx: Number(data.get("amount")), note: data.get("note"), idempotencyKey: requestKey.current });
      requestKey.current = null; form.reset(); setOpen(false); setNotice("Cash contribution recorded. It is awaiting independent review; no wallet funds moved.");
    } catch (err) { setError(err instanceof Error ? err.message : "Could not record contribution."); }
    finally { setBusy(false); }
  }
  if (!available) return null;
  return <section className="clm-no-print space-y-2" aria-label="Record cash contribution">
    <button className="clm-dock-pill clm-dock-pill--gold" type="button" aria-expanded={open} onClick={() => setOpen(v => !v)}>Contribution</button>
    {open && <form className="clm-panel space-y-2" onSubmit={submit}><p>Record cash received by your Circle. This is not a wallet payment.</p><label className="block">Amount (UGX)<input className="clr-field w-full" name="amount" type="number" min="1" required /></label><label className="block">Handover note<input className="clr-field w-full" name="note" maxLength={500} /></label><button className="clr-btn" disabled={busy}>Record for review</button></form>}
    {notice && <p role="status">{notice}</p>}{error && <p role="alert">{error}</p>}
  </section>;
}
