"use client";

/* eslint-disable @next/next/no-img-element */
import { DEFAULT_QUICK_GIVING, givingAmountsFor, publicQuickGiving, type QuickGivingPublic } from "@peebee/shared";
import { HandCoins, HandHeart, Pencil, X } from "lucide-react";
import { useEffect, useId, useState, type ReactNode } from "react";
import { useChannelsConfig } from "../../lib/channels";
import "./quick-give.css";

const money = (n: number) => `UGX ${Math.round(n).toLocaleString("en-UG")}`;

/** Admin's quick giving amounts (switched on) and the per-call limit, with the built-in defaults until they load. */
export function useQuickGiving(): QuickGivingPublic {
  const { config } = useChannelsConfig();
  return config?.quickGiving ?? publicQuickGiving(DEFAULT_QUICK_GIVING);
}

/** The amount a give screen starts on: the middle of the list, like the approved design (25,000 of five). */
export function defaultGiveAmount(amounts: number[]): number | null {
  if (!amounts.length) return null;
  return amounts[Math.floor((amounts.length - 1) / 2)] ?? amounts[0]!;
}

/** Big two-column amount tiles; the chosen one has a gold border and soft gold fill, never a checkmark. */
export function QuickAmountGrid({ amounts, value, onPick, label = "Quick giving amounts", className = "" }: {
  amounts: number[]; value: number | null; onPick: (amount: number) => void; label?: string; className?: string;
}) {
  if (!amounts.length) return null;
  return (
    <div className={`clr-qg-grid ${className}`} role="group" aria-label={label} data-testid="quick-give-amounts">
      {amounts.map((a) => (
        <button key={a} type="button" aria-pressed={a === value} onClick={() => onPick(a)}>{money(a)}</button>
      ))}
    </div>
  );
}

/** "Other amount": any whole UGX amount the giver types instead of a tile. */
export function OtherAmountField({ value, onChange, min, max, required }: { value: string; onChange: (v: string) => void; min?: number; max?: number; required?: boolean }) {
  const id = useId();
  return (
    <label htmlFor={id} className={`clr-qg-other${value ? " is-on" : ""}`}>
      <span className="clr-qg-prefix">UGX</span>
      <input id={id} type="number" inputMode="numeric" min={min} max={max} step={1} placeholder="Other amount" aria-label="Other amount"
        value={value} required={required} onChange={(e) => onChange(e.target.value.replace(/[^0-9]/g, ""))} />
      <Pencil size={18} aria-hidden />
    </label>
  );
}

/** Tiles plus "Other amount", sharing one value. Returns the chosen amount (0 when nothing valid is chosen). */
export function useGiveAmount(amounts: number[]) {
  const [picked, setPicked] = useState<number | null>(() => defaultGiveAmount(amounts));
  const [other, setOther] = useState("");
  const key = amounts.join(",");
  const [seenKey, setSeenKey] = useState(key);
  // A list that arrives late (config or cause still loading) starts on its default.
  if (seenKey !== key) {
    setSeenKey(key);
    setPicked((p) => (p !== null && amounts.includes(p) ? p : defaultGiveAmount(amounts)));
  }
  const amount = other ? Number(other) : picked ?? 0;
  return {
    amount,
    picked: other ? null : picked,
    other,
    pick: (a: number) => { setPicked(a); setOther(""); },
    setOther: (v: string) => setOther(v),
    reset: () => { setPicked(defaultGiveAmount(amounts)); setOther(""); },
  };
}

export type GiveSummary = { title: string; image?: string | null; raisedUgx?: number; goalUgx?: number };

/** The cause the giver is giving to: picture, title and how far along it is. */
export function GiveCauseSummary({ cause }: { cause: GiveSummary }) {
  const pct = cause.goalUgx ? Math.min(100, Math.floor(((cause.raisedUgx ?? 0) / cause.goalUgx) * 100)) : null;
  return (
    <div className="clr-qg-cause">
      {cause.image ? <img src={cause.image} alt="" /> : <span className="clr-qg-cause-ph"><HandHeart size={26} aria-hidden /></span>}
      <div className="clr-qg-cause-copy">
        <b>{cause.title}</b>
        {pct !== null && <>
          <p><span><strong>{money(cause.raisedUgx ?? 0)}</strong> of {money(cause.goalUgx ?? 0)}</span><span>{pct}%</span></p>
          <div className="clr-qg-bar" role="progressbar" aria-label="Funding progress" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${pct}%` }} /></div>
        </>}
      </div>
    </div>
  );
}

/**
 * The Give sheet for a Clarion fund call: the cause, quick giving tiles, "Other amount", and one gold Give button.
 * A full-width bottom sheet over a dimmed, blurred page.
 */
export function QuickGiveSheet({ open, onClose, cause, amounts, minUgx, maxUgx, onGive, busy, children }: {
  open: boolean; onClose: () => void; cause: GiveSummary; amounts: number[]; minUgx?: number; maxUgx?: number;
  onGive: (amount: number) => void; busy?: boolean; children?: ReactNode;
}) {
  const give = useGiveAmount(amounts);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  const tooSmall = minUgx !== undefined && give.amount < minUgx;
  const tooBig = maxUgx !== undefined && give.amount > maxUgx;
  const ok = give.amount > 0 && !tooSmall && !tooBig;
  return (
    <div className="clr-qg-layer">
      <div className="clr-qg-scrim" onClick={onClose} aria-hidden />
      <form className="clr-qg-sheet animate-drawer-in" role="dialog" aria-modal="true" aria-label="Give" data-testid="quick-give-sheet"
        onSubmit={(e) => { e.preventDefault(); if (ok && !busy) onGive(give.amount); }}>
        <div className="clr-qg-handle" aria-hidden><span /></div>
        <div className="clr-qg-head">
          <h2><HandHeart size={24} aria-hidden />Give</h2>
          <button type="button" className="clr-qg-close" onClick={onClose} aria-label="Close"><X size={20} aria-hidden /></button>
        </div>
        <div className="clr-qg-body">
          <GiveCauseSummary cause={cause} />
          <QuickAmountGrid amounts={amounts} value={give.picked} onPick={give.pick} />
          <OtherAmountField value={give.other} onChange={give.setOther} min={minUgx} max={maxUgx} />
          {give.other && (tooSmall || tooBig) && <p role="alert" className="clr-qg-hint">{tooSmall ? `From ${money(minUgx!)}` : `Up to ${money(maxUgx!)}`}</p>}
          {children}
        </div>
        <div className="clr-qg-foot">
          <button type="submit" className="clr-qg-cta" disabled={!ok || busy} data-testid="quick-give-cta">
            <HandHeart size={22} strokeWidth={2.2} aria-hidden />{ok ? `Give ${money(give.amount)}` : "Give"}
          </button>
        </div>
      </form>
    </div>
  );
}

/** Creator side: pick up to `max` of Admin's amounts. Gold border when picked; the rest dim once the limit is reached. */
export function CreatorQuickGivingPicker({ options, max, value, onChange }: { options: number[]; max: number; value: number[]; onChange: (next: number[]) => void }) {
  if (!options.length) return null;
  const full = value.length >= max;
  const toggle = (a: number) => onChange(value.includes(a) ? value.filter((v) => v !== a) : full ? value : [...value, a].sort((x, y) => x - y));
  return (
    <div className="clr-panel space-y-3" data-testid="creator-quick-giving">
      <div className="clr-qg-pick-head">
        <p className="clr-label-text"><HandCoins size={18} aria-hidden />Quick giving amounts</p>
        <span className="clr-qg-count" aria-live="polite">{value.length} of {max} selected</span>
      </div>
      <div className="clr-qg-grid clr-qg-grid--pick" role="group" aria-label="Quick giving amounts">
        {options.map((a) => {
          const on = value.includes(a);
          return <button key={a} type="button" aria-pressed={on} disabled={!on && full} onClick={() => toggle(a)}>{money(a)}</button>;
        })}
      </div>
    </div>
  );
}

export { givingAmountsFor };
