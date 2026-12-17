"use client";

import { clampQuickGivingMax, QUICK_GIVING_LIMITS, sanitizeQuickGiving, type QuickGivingConfig } from "@peebee/shared";
import { HandCoins, Minus, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { CARD, SectionHead, Toggle } from "./ui";

const money = (n: number) => `UGX ${n.toLocaleString("en-UG")}`;

/**
 * Admin › Channels › Quick giving amounts: the UGX amounts givers can tap on Clarion fund calls. Each amount has a
 * switch; only switched-on amounts reach creators and givers. Max per call caps how many one call may show.
 */
export function QuickGivingPanel({ value, disabled, onChange }: { value: QuickGivingConfig; disabled: boolean; onChange: (next: QuickGivingConfig) => void }) {
  const [draft, setDraft] = useState("");
  const max = clampQuickGivingMax(value.maxPerCall);
  const set = (next: Partial<QuickGivingConfig>) => onChange(sanitizeQuickGiving({ ...value, ...next }));
  const amount = Math.round(Number(draft));
  const exists = value.amounts.some((a) => a.amountUgx === amount);
  const canAdd = !disabled && draft !== "" && amount >= QUICK_GIVING_LIMITS.minAmountUgx && amount <= QUICK_GIVING_LIMITS.maxAmountUgx && !exists && value.amounts.length < QUICK_GIVING_LIMITS.maxAmounts;
  const add = () => {
    if (!canAdd) return;
    set({ amounts: [...value.amounts, { amountUgx: amount, active: true }] });
    setDraft("");
  };
  return (
    <section className={CARD} data-testid="quick-giving">
      <SectionHead icon={<HandCoins className="h-5 w-5" />} title="Quick giving amounts" hint="Amounts shown on Clarion fund calls" />
      <div className="flex items-center justify-between gap-3 rounded-[18px] bg-[rgb(var(--surface-muted))] py-3 pl-3.5 pr-2">
        <p className="min-w-0 whitespace-nowrap text-[15px] font-bold text-ink">Max per Clarion call</p>
        <div className="flex shrink-0 items-center gap-1.5" data-testid="quick-giving-max">
          <button type="button" aria-label="Fewer amounts per call" disabled={disabled || max <= QUICK_GIVING_LIMITS.minPerCall} onClick={() => set({ maxPerCall: max - 1 })}
            className="grid h-10 w-10 place-items-center rounded-full bg-[rgb(var(--surface-card))] text-ink transition active:scale-95 disabled:opacity-40"><Minus className="h-5 w-5" /></button>
          <output aria-live="polite" className="w-8 text-center text-2xl font-extrabold tabular-nums text-ink" data-testid="quick-giving-max-value">{max}</output>
          <button type="button" aria-label="More amounts per call" disabled={disabled || max >= QUICK_GIVING_LIMITS.maxPerCall} onClick={() => set({ maxPerCall: max + 1 })}
            className="grid h-10 w-10 place-items-center rounded-full bg-gold text-[#111] transition active:scale-95 disabled:opacity-40"><Plus className="h-5 w-5" /></button>
        </div>
      </div>
      <ul className="flex flex-col" aria-label="Quick giving amounts">
        {value.amounts.map((a) => (
          <li key={a.amountUgx} className="flex min-h-[56px] items-center gap-3 border-t border-[var(--border-faint)] py-1.5" data-testid="quick-giving-row">
            <b className={`flex-1 text-base font-bold tabular-nums ${a.active ? "text-ink" : "text-ink-500"}`}>{money(a.amountUgx)}</b>
            <Toggle on={a.active} disabled={disabled} label={`Show ${money(a.amountUgx)}`}
              onChange={(on) => set({ amounts: value.amounts.map((x) => (x.amountUgx === a.amountUgx ? { ...x, active: on } : x)) })} />
            <button type="button" aria-label={`Remove ${money(a.amountUgx)}`} disabled={disabled} onClick={() => set({ amounts: value.amounts.filter((x) => x.amountUgx !== a.amountUgx) })}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[rgb(var(--surface-muted))] text-ink-500 transition hover:text-ink active:scale-95 disabled:opacity-40"><Trash2 className="h-[18px] w-[18px]" /></button>
          </li>
        ))}
        {!value.amounts.length && <li className="border-t border-[var(--border-faint)] py-4 text-sm text-ink-500">No amounts yet. Givers type their own.</li>}
      </ul>
      <div className="grid grid-cols-[minmax(0,1fr)_48px] gap-3 border-t border-[var(--border-faint)] pt-3">
        <label className="field-box flex h-12 items-center gap-2 rounded-2xl !bg-[rgb(var(--surface-muted))] px-4">
          <span className="text-sm font-extrabold text-ink-500">UGX</span>
          <input type="number" inputMode="numeric" min={QUICK_GIVING_LIMITS.minAmountUgx} max={QUICK_GIVING_LIMITS.maxAmountUgx} step={500} placeholder="New amount" aria-label="New amount (UGX)"
            disabled={disabled} value={draft} onChange={(e) => setDraft(e.target.value.replace(/[^0-9]/g, ""))}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
            className="w-full min-w-0 bg-transparent text-base text-ink outline-none" />
        </label>
        <button type="button" aria-label="Add amount" disabled={!canAdd} onClick={add}
          className="grid h-12 place-items-center rounded-2xl bg-gold text-[#111] transition active:scale-95 disabled:opacity-40"><Plus className="h-5 w-5" /></button>
      </div>
      {exists && draft !== "" && <p className="text-xs font-semibold text-ink-500">{money(amount)} is already on the list.</p>}
    </section>
  );
}
