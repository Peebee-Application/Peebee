"use client";

import { useCallback, useEffect, useState } from "react";
import { errorMessage } from "../../lib/api";

/** A decision button that asks for a reason when one is required, then reloads the list. */
export function Act({ label, tone, needsReason, onRun, done }: { label: string; tone?: "gold" | "red" | "plain"; needsReason?: string; onRun: (reason?: string) => Promise<unknown>; done: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function click() {
    let reason: string | undefined;
    if (needsReason) {
      const r = window.prompt(needsReason);
      if (!r || !r.trim()) return;
      reason = r.trim();
    }
    setBusy(true);
    setErr(null);
    try {
      await onRun(reason);
      done();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  const cls = tone === "gold" ? "admin-btn-gold px-4" : tone === "red" ? "px-4 text-red-600" : "px-4 text-ink";
  return (
    <span className="inline-flex flex-col">
      <button type="button" disabled={busy} onClick={click} className={`min-h-10 rounded-full text-xs font-bold ${cls}`}>{busy ? "…" : label}</button>
      {err && <span className="text-[10px] text-red-600">{err}</span>}
    </span>
  );
}

export function Empty({ text }: { text: string }) {
  return <p className="rounded-2xl bg-[rgb(var(--surface-muted))] p-4 text-sm text-ink-500">{text}</p>;
}

/** Failed moderation reads are not empty queues. While a filter or reload is pending,
 * don't render actions from the previous result. Ignore any superseded response. */
export function useReviewRows<T>(read: () => Promise<T[]>) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{
    read: () => Promise<T[]>;
    revision: number;
    rows: T[] | null;
    failed: boolean;
  } | null>(null);
  const reload = useCallback(() => setRevision((value) => value + 1), []);
  useEffect(() => {
    let active = true;
    void read().then(
      (rows) => { if (active) setResult({ read, revision, rows, failed: false }); },
      () => { if (active) setResult({ read, revision, rows: null, failed: true }); },
    );
    return () => { active = false; };
  }, [read, revision]);
  const current = result?.read === read && result.revision === revision ? result : null;
  return { rows: current?.rows ?? null, failed: current?.failed ?? false, reload };
}

export function ReviewLoadError({ message, retry }: { message: string; retry: () => void }) {
  return <p role="alert" className="rounded-2xl bg-[rgb(var(--surface-muted))] p-4 text-sm text-ink">
    {message} <button type="button" onClick={retry} className="font-semibold underline">Try again</button>
  </p>;
}
