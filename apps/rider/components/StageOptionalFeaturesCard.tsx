"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, errorMessage } from "../lib/api";
import { formatUgx } from "../lib/order-display";

export function StageOptionalFeaturesCard({ stageId }: { stageId: string }) {
  const [social, setSocial] = useState<Awaited<ReturnType<typeof api.getStageSocialFund>> | null>(null);
  const [defaults, setDefaults] = useState<Awaited<ReturnType<typeof api.getStageDefaultCases>> | null>(null);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [s, d] = await Promise.all([
      api.getStageSocialFund(stageId).catch(() => null),
      api.getStageDefaultCases(stageId).catch(() => null),
    ]);
    if (s) setSocial(s);
    if (d) setDefaults(d);
  }, [stageId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!social?.available && !defaults?.available) return null;

  async function contribute(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.contributeStageSocialFund(stageId, {
        amountUgx: Number(amount),
        requestKey: crypto.randomUUID(),
        referenceNote: note.trim(),
      });
      setAmount("");
      setNote("");
      setNotice("Social fund contribution declared for independent officer review.");
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
      {notice && <p className="rounded-xl bg-gold/10 px-3 py-2 text-xs text-ink">{notice}</p>}

      {social?.available && (
        <section className="home-card space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold uppercase tracking-wide text-ink-500">Social / Welfare Fund</p>
            <p className="text-sm font-extrabold text-ink">{formatUgx(social.balanceUgx)}</p>
          </div>
          <p className="text-xs text-ink-500">Separate from share savings. Grants require 2 independent officers.</p>
          <form onSubmit={contribute} className="space-y-2">
            <input
              type="number"
              min={1}
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="Welfare contribution (UGX)"
              className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2 text-sm text-ink outline-none focus:border-gold"
            />
            <input
              required
              minLength={3}
              maxLength={300}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Handover reference / note"
              className="w-full rounded-xl border border-[var(--border-faint)] px-3 py-2 text-sm text-ink outline-none focus:border-gold"
            />
            <button type="submit" disabled={busy} className="w-full rounded-full bg-gold py-2 text-xs font-bold text-ink-gold disabled:opacity-60">
              {busy ? "Recording…" : "Declare welfare contribution"}
            </button>
          </form>
          {social.entries.slice(0, 5).map((entry) => (
            <div key={entry.id} className="rounded-xl border border-[var(--border-faint)] p-2.5 text-xs">
              <p className="font-bold text-ink">{entry.kind === "grant" ? "Welfare grant" : "Contribution"} · {formatUgx(entry.amount_ugx)} · {entry.status}</p>
              <p className="text-ink-500">{entry.reference_note}</p>
              {social.isOfficer && entry.status === "pending" && (
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void api.voteStageSocialFundEntry(stageId, entry.id, "approve").then(() => load()).catch((err) => setError(errorMessage(err)))}
                    className="rounded-full bg-gold px-3 py-1 font-bold text-ink-gold"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void api.voteStageSocialFundEntry(stageId, entry.id, "reject").then(() => load()).catch((err) => setError(errorMessage(err)))}
                    className="rounded-full border border-[var(--border-faint)] px-3 py-1 font-bold text-ink"
                  >
                    Reject
                  </button>
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      {defaults?.available && defaults.cases.length > 0 && (
        <section className="home-card space-y-2">
          <p className="text-xs font-bold uppercase tracking-wide text-ink-500">Loan default &amp; recovery cases</p>
          {defaults.cases.slice(0, 5).map((dc) => (
            <div key={dc.id} className="rounded-xl border border-[var(--border-faint)] p-2.5 text-xs">
              <p className="font-bold text-ink">{dc.kind} · {dc.status} ({dc.approve_votes} approve / {dc.reject_votes} reject)</p>
              <p className="text-ink-500">{dc.reason}</p>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
