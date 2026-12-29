"use client";
/* eslint-disable @next/next/no-img-element */
import { isSandboxDemo } from "@peebee/shared";
import { Check, Search, SlidersHorizontal, type LucideIcon } from "lucide-react";
import { createContext, useContext, type ReactNode } from "react";
import { CcSheet, CcSlider, cx } from "../clarion/circles/controls";
import { useRegisterNavBack, useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import { isCustomerUiPractice } from "../../lib/practice/mode";
import { dayStrip, initial, quickAmounts, timeLabel, ugx, type DayPart } from "../../lib/care-ui";
import "./care.css";

/** A Care path that keeps practice mode on (?practice=ui) when practice is running. */
export function careHref(path: string) {
  if (!isCustomerUiPractice()) return path;
  const url = new URL(path, "https://care.local");
  url.searchParams.set("practice", "ui");
  return url.pathname + url.search;
}

/** Practice and the sandbox demo ask the API for synthetic Care data. */
export function careSandbox() {
  return isCustomerUiPractice() || isSandboxDemo();
}

/** Sheets raise the nav registration above the screen behind them, and the nav back closes them. */
const Layer = createContext<{ close: () => void; depth: number } | null>(null);

/**
 * The screen's one main action, shown in the shared bottom nav's right button.
 * `back` makes the nav's left button a one-step back chevron. Inside a CareSheet the back closes it.
 * `confirm` asks for the deliberate slide (money moves).
 */
export function CareDock({ back, onClick, label, sublabel, icon, disabled = false, busy = false, confirm = false, confirmLabel, companion }: {
  back?: () => void;
  onClick: () => void | Promise<void>;
  label: string;
  sublabel?: string;
  icon?: LucideIcon;
  disabled?: boolean;
  busy?: boolean;
  confirm?: boolean;
  confirmLabel?: string;
  companion?: { label: string; onClick: () => void; disabled?: boolean };
}) {
  const layer = useContext(Layer);
  const priority = 6 + (layer?.depth ?? 0) * 6;
  const onBack = back ?? layer?.close;
  useRegisterNavBack(!!onBack, () => onBack?.(), priority);
  useRegisterNavPrimaryAction({ tone: "gold", label, sublabel, icon, disabled, busy, confirmation: confirm || undefined, confirmationLabel: confirmLabel, companion, onClick }, priority);
  return null;
}

/** Only the back chevron (screens whose links stay in the nav). */
export function CareBack({ onBack }: { onBack?: () => void }) {
  const layer = useContext(Layer);
  useRegisterNavBack(!!onBack, () => onBack?.(), 6 + (layer?.depth ?? 0) * 6);
  return null;
}

/** Full-width bottom sheet. Its CareDock drives the nav; the nav back closes it. */
export function CareSheet({ title, close, children, icon }: { title: string; close: () => void; children: ReactNode; icon?: LucideIcon }) {
  const parent = useContext(Layer);
  return <Layer.Provider value={{ close, depth: (parent?.depth ?? 0) + 1 }}>
    <CcSheet open onClose={close} title={title} icon={icon} className="care-sheet">{children}</CcSheet>
  </Layer.Provider>;
}

export function CareTitle({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="care-title"><h1>{title}</h1>{children && <div className="acts">{children}</div>}</div>;
}

export function CareRoundButton({ icon: Icon, label, onClick, badge, dark }: { icon: LucideIcon; label: string; onClick: () => void; badge?: number; dark?: boolean }) {
  return <button type="button" className={cx("care-rbtn", dark && "dark")} aria-label={badge ? label + ", " + badge : label} onClick={onClick}>
    <Icon size={22} aria-hidden />{badge ? <span className="care-badge" aria-hidden>{badge > 99 ? "99+" : badge}</span> : null}
  </button>;
}

export function CareSearch({ value, onChange, placeholder, onFilter, filterCount, label }: { value: string; onChange: (v: string) => void; placeholder: string; onFilter?: () => void; filterCount?: number; label?: string }) {
  return <div className="care-search">
    <label><Search size={22} aria-hidden /><input type="search" aria-label={label ?? placeholder} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} /></label>
    {onFilter && <CareRoundButton icon={SlidersHorizontal} label="Filters" onClick={onFilter} badge={filterCount} dark />}
  </div>;
}

export function CareTag({ tone = "plain", children }: { tone?: "ok" | "wait" | "bad" | "plain" | "gold"; children: ReactNode }) {
  return <span className={cx("care-tag", tone !== "plain" && tone)}>{children}</span>;
}

export function CareAvatar({ name, src, size }: { name: string; src?: string | null; size?: "lg" }) {
  return <span className={cx("care-av", size)} aria-hidden>{src ? <img src={src} alt="" /> : initial(name)}</span>;
}

export function CareDateBlock({ iso }: { iso: string }) {
  const d = new Date(iso.slice(0, 10) + "T12:00:00");
  return <div className="care-date" aria-hidden><small>{d.toLocaleDateString("en-UG", { weekday: "short" })}</small><b>{d.getDate()}</b></div>;
}

export function CareStatus({ tone, children }: { tone: "ok" | "error"; children: ReactNode }) {
  return <p className={"care-alert " + tone} role={tone === "error" ? "alert" : "status"}>{children}</p>;
}

export function CareSteps({ kind, step, total }: { kind: string; step: number; total: number }) {
  return <div className="care-steps" aria-label={kind + " step " + step + " of " + total}>
    <div><span>{kind}</span><span>{step} / {total}</span></div>
    <div className="trk" style={{ gridTemplateColumns: "repeat(" + total + ", minmax(0, 1fr))" }}>{Array.from({ length: total }, (_, i) => <span key={i} className={i < step ? "on" : ""} />)}</div>
  </div>;
}

export function CareKv({ rows }: { rows: Array<{ icon?: LucideIcon; label: string; value: ReactNode; total?: boolean } | null | false> }) {
  return <div className="care-kv">{rows.filter(Boolean).map((row) => {
    const r = row as { icon?: LucideIcon; label: string; value: ReactNode; total?: boolean };
    const Icon = r.icon;
    return <div key={r.label} className={r.total ? "total" : undefined}><span>{Icon && <Icon size={20} aria-hidden />}{r.label}</span><b>{r.value}</b></div>;
  })}</div>;
}

/** Choice card: one tap selects it (gold border, subtle tint, no checkmark). */
export function CareOption({ on, onClick, icon: Icon, label, sub, col, className, disabled }: { on: boolean; onClick: () => void; icon?: LucideIcon; label: ReactNode; sub?: ReactNode; col?: boolean; className?: string; disabled?: boolean }) {
  return <button type="button" role="radio" aria-checked={on} disabled={disabled} className={cx("care-opt", on && "on", col && "col", className)} onClick={onClick}>
    {Icon && <span className="ci" aria-hidden><Icon size={22} /></span>}
    <span>{label}{sub && <small>{sub}</small>}</span>
  </button>;
}

/** Multi-select card (destinations, share scopes). Selected = gold border + tint. */
export function CareToggleCard({ on, onClick, icon: Icon, label, sub, col }: { on: boolean; onClick: () => void; icon?: LucideIcon; label: ReactNode; sub?: ReactNode; col?: boolean }) {
  return <button type="button" role="checkbox" aria-checked={on} className={cx("care-opt", on && "on", col && "col")} onClick={onClick}>
    {Icon && <span className="ci" aria-hidden><Icon size={22} /></span>}
    <span>{label}{sub && <small>{sub}</small>}</span>
  </button>;
}

export function CareDays({ value, onChange, count = 7, isOff }: { value: string; onChange: (iso: string) => void; count?: number; isOff?: (iso: string) => boolean }) {
  const days = dayStrip(new Date(), count);
  return <div className="care-bleed" role="radiogroup" aria-label="Day">{days.map((d) => (
    <button key={d.iso} type="button" role="radio" aria-checked={d.iso === value} disabled={isOff?.(d.iso)} className={cx("care-day", d.iso === value && "on")} onClick={() => onChange(d.iso)}>
      {d.dow}<b>{d.day}</b>
    </button>
  ))}</div>;
}

const PARTS: Array<{ id: DayPart; label: string; sub: string }> = [
  { id: "morning", label: "Morning", sub: "8 – 12" },
  { id: "afternoon", label: "Afternoon", sub: "12 – 4" },
  { id: "evening", label: "Evening", sub: "4 – 7" },
];

/** Morning, Afternoon and Evening as one row of three tiles. */
export function CareDayParts({ value, onChange, icons }: { value: DayPart; onChange: (p: DayPart) => void; icons: Record<DayPart, LucideIcon> }) {
  return <div className="care-grid c3" role="radiogroup" aria-label="Time of day">{PARTS.map((p) => (
    <CareOption key={p.id} col on={value === p.id} onClick={() => onChange(p.id)} icon={icons[p.id]} label={p.label} sub={p.sub} />
  ))}</div>;
}

export function CareSlots({ slots, value, onChange }: { slots: Array<{ slot_start: string; available: number }>; value: string; onChange: (s: string) => void }) {
  return <div className="care-slots" role="radiogroup" aria-label="Time">{slots.map((s) => (
    <button key={s.slot_start} type="button" role="radio" aria-checked={value === s.slot_start} disabled={s.available <= 0} className={cx("care-slot", value === s.slot_start && "on")} onClick={() => onChange(s.slot_start)}>{timeLabel(s.slot_start, false)}</button>
  ))}</div>;
}

/** Amount picker: big UGX figure, thick gold slider with steppers, and quick amounts that bleed off both edges. */
export function CareMoney({ value, onChange, min = 1000, max, step = 1000, label = "Amount", quick = true }: { value: number; onChange: (n: number) => void; min?: number; max: number; step?: number; label?: string; quick?: boolean }) {
  const chips = quick ? quickAmounts(max) : [];
  return <div className="care-money">
    <div className="big" aria-live="polite"><small>UGX</small>{ugx(value)}</div>
    <CcSlider value={value} onChange={onChange} min={min} max={Math.max(min, max)} step={step} label={label} format={(n) => "UGX " + ugx(n)} />
    {chips.length > 0 && <div className="care-bleed" role="radiogroup" aria-label={"Quick " + label.toLowerCase()}>{chips.map((n) => <button key={n} type="button" role="radio" aria-checked={value === n} className={cx("care-chip", value === n && "on")} onClick={() => onChange(n)}>{ugx(n)}</button>)}</div>}
  </div>;
}

export function CareEmpty({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children?: ReactNode }) {
  return <div className="care-empty"><span className="ci" aria-hidden><Icon size={40} /></span><h2>{title}</h2>{children}</div>;
}

export function CareLoading({ rows = 3 }: { rows?: number }) {
  return <div className="care-list" aria-busy="true" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <div key={i} className="care-skel" />)}</div>;
}

export function CareDone({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return <div className="care-done"><span className="ok" aria-hidden><Check size={44} strokeWidth={3} /></span><h2>{title}</h2>{sub}{children}</div>;
}

/** Friendly error text from an API failure. */
export function careError(e: unknown): string {
  if (e && typeof e === "object") {
    const x = e as { message?: unknown; body?: { message?: unknown; error?: unknown } };
    const msg = typeof x.body?.message === "string" ? x.body.message : typeof x.message === "string" ? x.message : null;
    if (msg && !/^\s*[{[]/.test(msg)) return msg;
  }
  return "Something went wrong. Try again.";
}
