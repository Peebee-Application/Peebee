"use client";

import { ChevronRight, PiggyBank } from "lucide-react";
import { useState, type Dispatch, type SetStateAction } from "react";

const circles = [
  { id: "market", title: "Entebbe Market Traders SACCO", kind: "SACCO", area: "Entebbe", members: 48, share: 10_000 },
  { id: "village", title: "Katabi Neighbours Savings Circle", kind: "Savings & loan association", area: "Katabi, Wakiso", members: 23, share: 5_000 },
] as const;

type Progress = {
  membership?: "pending" | "active";
  contribution?: { shares: number; status: "pending" | "confirmed" };
  loan?: "pending";
};
export type SavingsProgress = Partial<Record<(typeof circles)[number]["id"], Progress>>;

const money = (amount: number) => `UGX ${amount.toLocaleString("en-UG")}`;
const card = "rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-sm";
const primary = "min-h-11 rounded-full bg-gold px-4 py-2 text-sm font-bold text-ink-gold";
const secondary = "min-h-11 rounded-full border border-[var(--border-faint)] px-4 py-2 text-sm font-semibold text-ink";

export function SavingsPractice({ progress, setProgress }: { progress: SavingsProgress; setProgress: Dispatch<SetStateAction<SavingsProgress>> }) {
  const [selected, setSelected] = useState<(typeof circles)[number]["id"] | null>(null);
  const [shares, setShares] = useState(1);
  const circle = circles.find(item => item.id === selected);

  if (!circle) return (
    <section aria-labelledby="savings-practice-list" className="space-y-3">
      <h2 id="savings-practice-list" className="font-bold text-ink">Savings circles to try</h2>
      <ul className="space-y-3">
        {circles.map(item => (
          <li key={item.id}>
            <button type="button" onClick={() => { setSelected(item.id); setShares(1); }} className={`flex w-full items-center gap-3 text-left active:scale-[.99] ${card}`}>
              <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--surface-muted))] text-ink">
                <PiggyBank size={22} strokeWidth={1.75} aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold text-ink">{item.title}</span>
                <span className="mt-0.5 block text-xs text-ink-500">{item.kind} · {item.area} · {item.members} members</span>
              </span>
              <ChevronRight size={18} className="shrink-0 text-ink-500" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );

  const state = progress[circle.id] ?? {};
  const contribution = state.contribution;
  const value = (contribution?.shares ?? 0) * circle.share;
  const loanAmount = circle.share * 2;

  function update(change: (current: Progress) => Progress) {
    if (circle) setProgress(current => ({ ...current, [circle.id]: change(current[circle.id] ?? {}) }));
  }

  return (
    <section className={`${card} space-y-4`} aria-labelledby="savings-demo-title">
      <button type="button" className="min-h-11 text-sm font-semibold text-ink underline" onClick={() => setSelected(null)}>Back to savings circles</button>
      <div>
        <h2 id="savings-demo-title" className="text-lg font-bold text-ink">{circle.title}</h2>
        <p className="mt-1 text-sm text-ink-500">{circle.kind} · {circle.area} · {circle.members} example members</p>
      </div>
      {!state.membership && <button type="button" className={primary} onClick={() => update(current => current.membership ? current : { ...current, membership: "pending" })}>Request practice membership</button>}
      {state.membership === "pending" && (
        <div className="space-y-2">
          <p role="status" className="text-sm text-ink">Practice membership request pending.</p>
          <button type="button" className={secondary} onClick={() => update(current => current.membership === "pending" ? { ...current, membership: "active" } : current)}>Simulate officer approval</button>
        </div>
      )}
      {state.membership === "active" && (
        <>
          <div className="rounded-2xl bg-[rgb(var(--surface-muted))] p-3 text-sm text-ink">
            <p className="font-bold">Example savings cycle</p>
            <p className="mt-1 text-ink-500">Share price: {money(circle.share)} · Confirmed savings: {money(contribution?.status === "confirmed" ? value : 0)}</p>
          </div>
          {!contribution && (
            <div className="space-y-2">
              <p className="text-sm font-semibold text-ink">Choose your shares</p>
              <div className="filter-bar" role="group" aria-label="Example shares">
                {[1, 2, 3].map(count => <button key={count} type="button" aria-pressed={count === shares} onClick={() => setShares(count)}>{count} {count === 1 ? "share" : "shares"}</button>)}
              </div>
              <button type="button" className={primary} onClick={() => update(current => current.membership !== "active" || current.contribution ? current : { ...current, contribution: { shares, status: "pending" } })}>Log {money(circle.share * shares)} in Practice</button>
            </div>
          )}
          {contribution?.status === "pending" && (
            <div className="space-y-2">
              <p role="status" className="text-sm text-ink">{money(value)} logged. Awaiting practice officer confirmation.</p>
              <button type="button" className={secondary} onClick={() => update(current => current.contribution?.status === "pending" ? { ...current, contribution: { ...current.contribution, status: "confirmed" } } : current)}>Simulate contribution confirmation</button>
            </div>
          )}
          {contribution?.status === "confirmed" && (
            <div className="space-y-2">
              <p className="text-sm text-ink">Practice ledger: {money(value)} contribution confirmed.</p>
              {state.loan === "pending" ?
                <p role="status" className="text-sm font-semibold text-ink">Practice loan request pending. No loan was issued.</p> :
                <button type="button" className={secondary} onClick={() => update(current => current.contribution?.status === "confirmed" ? { ...current, loan: "pending" } : current)}>Request a {money(loanAmount)} practice loan</button>}
            </div>
          )}
        </>
      )}
    </section>
  );
}
