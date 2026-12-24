"use client";
/* Peebee custom controls: one shared set used instead of native select, checkbox,
 * radio, number, range and date inputs. Styles live in peebee-controls.css. */
import { Check, ChevronDown, ChevronLeft, ChevronRight, Minus, Plus, Sun, Sunrise, Sunset, X, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { BottomDrawer } from "../BottomDrawer";
import "./peebee-controls.css";

export function PbToggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (next: boolean) => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} className="pb-toggle" data-on={checked || undefined} onClick={() => onChange(!checked)} />;
}

/** A full-width row with an icon chip, a label and a toggle on the right. */
export function PbToggleRow({ icon: Icon, label, sub, checked, onChange, disabled }: { icon?: LucideIcon; label: string; sub?: string; checked: boolean; onChange: (next: boolean) => void; disabled?: boolean }) {
  return <div className="pb-row">{Icon && <span className="pb-ico pb-ico--grey"><Icon size={20} aria-hidden /></span>}<span className="pb-row__text"><b>{label}</b>{sub && <small>{sub}</small>}</span><PbToggle checked={checked} onChange={onChange} label={label} disabled={disabled} /></div>;
}

export function PbCheckbox({ checked, onChange, children, label, disabled }: { checked: boolean; onChange: (next: boolean) => void; children?: ReactNode; label?: string; disabled?: boolean }) {
  return <button type="button" role="checkbox" aria-checked={checked} aria-label={label} disabled={disabled} className="pb-row pb-row--button" onClick={() => onChange(!checked)}>{children}<span className="pb-check" data-on={checked || undefined} aria-hidden>{checked && <Check size={18} strokeWidth={3} />}</span></button>;
}

export function PbRadioGroup<T extends string>({ label, value, onChange, options, disabled }: { label: string; value: T; onChange: (next: T) => void; options: readonly { value: T; label: string; sub?: string; icon?: LucideIcon }[]; disabled?: boolean }) {
  return <div role="radiogroup" aria-label={label} className="pb-list">{options.map(o => { const Icon = o.icon; return <button key={o.value} type="button" role="radio" aria-checked={value === o.value} disabled={disabled} className="pb-row pb-row--button" onClick={() => onChange(o.value)}>{Icon && <span className="pb-ico pb-ico--grey"><Icon size={20} aria-hidden /></span>}<span className="pb-row__text"><b>{o.label}</b>{o.sub && <small>{o.sub}</small>}</span><span className="pb-radio" data-on={value === o.value || undefined} aria-hidden /></button>; })}</div>;
}

/** Selected cards show only a gold border and a subtle tint, never a checkmark. */
export function PbChoiceCard({ selected, onSelect, icon: Icon, title, sub, amount, amountSub, layout = "wide", disabled, label }: { selected: boolean; onSelect: () => void; icon?: LucideIcon; title: ReactNode; sub?: ReactNode; amount?: ReactNode; amountSub?: ReactNode; layout?: "wide" | "tile" | "compact"; disabled?: boolean; label?: string }) {
  return <button type="button" aria-pressed={selected} aria-label={label} disabled={disabled} className={"pb-choice pb-choice--" + layout} onClick={onSelect}>
    {Icon && <span className="pb-ico"><Icon size={layout === "tile" ? 24 : 22} aria-hidden /></span>}
    <span className="pb-choice__text"><b>{title}</b>{sub && <small>{sub}</small>}</span>
    {amount !== undefined && <span className="pb-amt">{amount}{amountSub && <small>{amountSub}</small>}</span>}
  </button>;
}

export function PbChips<T extends string | number>({ label, value, onChange, options }: { label: string; value: T | null; onChange: (next: T) => void; options: readonly { value: T; label: string; icon?: LucideIcon }[] }) {
  return <div role="group" aria-label={label} className="pb-chips">{options.map(o => { const Icon = o.icon; return <button key={String(o.value)} type="button" className="pb-chip" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>{Icon && <Icon size={16} aria-hidden />}{o.label}</button>; })}</div>;
}

/** Segmented tabs use the shared filter-bar standard. */
export function PbSegmented<T extends string>({ label, value, onChange, options, className = "" }: { label: string; value: T; onChange: (next: T) => void; options: readonly { value: T; label: string; count?: number }[]; className?: string }) {
  return <div role="group" aria-label={label} className={"filter-bar pb-seg " + className} style={{ ["--pb-seg-n" as string]: options.length }}>{options.map(o => <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>{o.label}{!!o.count && <span className="pb-seg__n">{o.count}</span>}</button>)}</div>;
}

export function PbStepper({ value, onChange, min = 0, max = Number.MAX_SAFE_INTEGER, step = 1, label, unit, format = (n: number) => n.toLocaleString("en-UG") }: { value: number; onChange: (next: number) => void; min?: number; max?: number; step?: number; label: string; unit?: string; format?: (n: number) => string }) {
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  return <div className="pb-stepper" role="group" aria-label={label}>
    <button type="button" className="pb-round" aria-label={"Decrease " + label.toLowerCase()} disabled={value <= min} onClick={() => onChange(clamp(value - step))}><Minus size={24} aria-hidden /></button>
    <output aria-live="polite" className="pb-stepper__v">{format(value)}{unit && <small>{unit}</small>}</output>
    <button type="button" className="pb-round" aria-label={"Increase " + label.toLowerCase()} disabled={value >= max} onClick={() => onChange(clamp(value + step))}><Plus size={24} aria-hidden /></button>
  </div>;
}

/** Thick gold track, large thumb and stepper buttons either side. */
export function PbSlider({ value, onChange, min, max, step = 1, buttonStep = step, label, ticks, disabled, valueText }: { value: number; onChange: (next: number) => void; min: number; max: number; step?: number; buttonStep?: number; label: string; ticks?: readonly string[]; disabled?: boolean; valueText?: string }) {
  const track = useRef<HTMLDivElement>(null);
  const span = Math.max(1e-9, max - min), pct = Math.min(100, Math.max(0, (value - min) / span * 100));
  const snap = (n: number) => { const s = Math.round((n - min) / step) * step + min; return Math.min(max, Math.max(min, Number(s.toFixed(4)))); };
  const fromPointer = (x: number) => { const r = track.current?.getBoundingClientRect(); if (!r || !r.width) return; onChange(snap(min + (x - r.left) / r.width * span)); };
  const onKey = (e: KeyboardEvent) => {
    const k = e.key; let next: number | null = null;
    if (k === "ArrowRight" || k === "ArrowUp") next = value + step; else if (k === "ArrowLeft" || k === "ArrowDown") next = value - step;
    else if (k === "PageUp") next = value + buttonStep; else if (k === "PageDown") next = value - buttonStep; else if (k === "Home") next = min; else if (k === "End") next = max;
    if (next !== null) { e.preventDefault(); onChange(snap(next)); }
  };
  const drag = (e: PointerEvent<HTMLDivElement>) => { if (disabled) return; e.currentTarget.setPointerCapture?.(e.pointerId); fromPointer(e.clientX); };
  return <div className="pb-slider-wrap">
    <div className="pb-slider">
      <button type="button" className="pb-round" aria-label={"Decrease " + label.toLowerCase()} disabled={disabled || value <= min} onClick={() => onChange(snap(value - buttonStep))}><Minus size={24} aria-hidden /></button>
      <div ref={track} className="pb-track" role="slider" tabIndex={disabled ? -1 : 0} aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} aria-valuetext={valueText} aria-disabled={disabled || undefined}
        onKeyDown={onKey} onPointerDown={drag} onPointerMove={e => { if (e.buttons === 1 && !disabled) fromPointer(e.clientX); }}>
        <i style={{ width: pct + "%" }} /><b style={{ left: pct + "%" }} />
      </div>
      <button type="button" className="pb-round" aria-label={"Increase " + label.toLowerCase()} disabled={disabled || value >= max} onClick={() => onChange(snap(value + buttonStep))}><Plus size={24} aria-hidden /></button>
    </div>
    {ticks && <div className="pb-ticks" aria-hidden>{ticks.map(t => <span key={t}>{t}</span>)}</div>}
  </div>;
}

export function PbProgress({ value, max = 100, label }: { value: number; max?: number; label: string }) {
  const pct = max > 0 ? Math.min(100, Math.max(0, value / max * 100)) : 0;
  return <div className="pb-bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}><i style={{ width: pct + "%" }} /></div>;
}

/** Count badge that overhangs the parent's top-right corner. The parent needs position: relative and no overflow clipping. */
export function PbBadge({ count, label }: { count: number; label?: string }) {
  if (!count) return null;
  return <span className="pb-badge" aria-label={label ?? count + " new"}>{count > 99 ? "99+" : count}</span>;
}

/** Compact dots or pills for carousels and photo sets. */
export function PbDots({ count, active, onSelect, label = "Slides" }: { count: number; active: number; onSelect?: (index: number) => void; label?: string }) {
  if (count < 2) return null;
  return <div className="pb-dots" role="group" aria-label={label}>{Array.from({ length: count }, (_, i) => <button key={i} type="button" aria-label={"Show " + (i + 1) + " of " + count} aria-pressed={i === active} onClick={() => onSelect?.(i)} tabIndex={onSelect ? 0 : -1} />)}</div>;
}

export type PbTimeOfDay = "morning" | "afternoon" | "evening";
const TIMES: { value: PbTimeOfDay; label: string; icon: LucideIcon }[] = [{ value: "morning", label: "Morning", icon: Sunrise }, { value: "afternoon", label: "Afternoon", icon: Sun }, { value: "evening", label: "Evening", icon: Sunset }];
/** One row of three equal tiles, icon above label. */
export function PbTimeTiles({ value, onChange, label = "Time of day" }: { value: PbTimeOfDay | null; onChange: (next: PbTimeOfDay) => void; label?: string }) {
  return <div role="group" aria-label={label} className="pb-tod">{TIMES.map(t => <button key={t.value} type="button" aria-pressed={value === t.value} className="pb-choice pb-choice--tod" onClick={() => onChange(t.value)}><t.icon size={26} aria-hidden />{t.label}</button>)}</div>;
}

const iso = (d: Date) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
export function PbCalendar({ value, onChange, min, label = "Choose a date" }: { value: string | null; onChange: (isoDate: string) => void; min?: string; label?: string }) {
  const start = value ? new Date(value + "T00:00:00") : new Date();
  const [month, setMonth] = useState(() => new Date(start.getFullYear(), start.getMonth(), 1));
  const first = (month.getDay() + 6) % 7, days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate(), today = iso(new Date());
  const cells: (string | null)[] = [...Array.from({ length: first }, () => null), ...Array.from({ length: days }, (_, i) => iso(new Date(month.getFullYear(), month.getMonth(), i + 1)))];
  const shift = (n: number) => setMonth(m => new Date(m.getFullYear(), m.getMonth() + n, 1));
  return <div className="pb-cal-wrap" role="group" aria-label={label}>
    <div className="pb-cal-h"><b>{month.toLocaleDateString("en-UG", { month: "long", year: "numeric" })}</b><span><button type="button" className="pb-cal-nav" aria-label="Previous month" onClick={() => shift(-1)}><ChevronLeft size={20} aria-hidden /></button><button type="button" className="pb-cal-nav" aria-label="Next month" onClick={() => shift(1)}><ChevronRight size={20} aria-hidden /></button></span></div>
    <div className="pb-cal">{["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <span key={i} className="pb-cal__dow" aria-hidden>{d}</span>)}
      {cells.map((d, i) => d ? <button key={d} type="button" className="pb-cal__d" disabled={!!min && d < min} aria-pressed={value === d} data-today={d === today || undefined} aria-label={new Date(d + "T00:00:00").toLocaleDateString("en-UG", { weekday: "long", day: "numeric", month: "long" })} onClick={() => onChange(d)}><span>{Number(d.slice(8))}</span></button> : <span key={"e" + i} />)}
    </div>
  </div>;
}

/** Large rounded field that opens a bottom-sheet list. */
export function PbDropdown<T extends string>({ label, value, onChange, options, icon: Icon, hideLabel, disabled }: { label: string; value: T; onChange: (next: T) => void; options: readonly { value: T; label: string; sub?: string; icon?: LucideIcon }[]; icon?: LucideIcon; hideLabel?: boolean; disabled?: boolean }) {
  const [open, setOpen] = useState(false), id = useId();
  const current = options.find(o => o.value === value);
  return <div className="pb-dd">
    {!hideLabel && <span className="pb-label" id={id}>{label}</span>}
    <button type="button" className="pb-field pb-field--button" aria-haspopup="dialog" aria-label={hideLabel ? label + ": " + (current?.label ?? "") : undefined} aria-labelledby={hideLabel ? undefined : id + " " + id + "v"} disabled={disabled} onClick={() => setOpen(true)}>
      {Icon && <Icon size={20} aria-hidden />}<span id={id + "v"} className="pb-field__v">{current?.label ?? "Choose"}</span><ChevronDown size={20} className="pb-field__end" aria-hidden />
    </button>
    <BottomDrawer isOpen={open} onClose={() => setOpen(false)} title={label} className="pb-sheet" overlayClassName="z-[96]">
      <PbRadioGroup label={label} value={value} options={options} onChange={v => { onChange(v); setOpen(false); }} />
    </BottomDrawer>
  </div>;
}

/** Centred modal, only for a final destructive confirmation. */
export function PbConfirm({ open, title, body, icon: Icon, confirmLabel, cancelLabel = "Cancel", onConfirm, onCancel, busy }: { open: boolean; title: string; body?: string; icon?: LucideIcon; confirmLabel: string; cancelLabel?: string; onConfirm: () => void; onCancel: () => void; busy?: boolean }) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (!open) return; cancelRef.current?.focus(); const k = (e: globalThis.KeyboardEvent) => { if (e.key === "Escape") onCancel(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [open, onCancel]);
  if (!open || typeof document === "undefined") return null;
  return createPortal(<div className="pb-modal-layer"><div className="pb-modal-scrim" onClick={onCancel} aria-hidden /><div className="pb-modal" role="dialog" aria-modal="true" aria-label={title}>
    {Icon && <span className="pb-ico pb-ico--red pb-ico--xl"><Icon size={30} aria-hidden /></span>}
    <h2>{title}</h2>{body && <p>{body}</p>}
    <div className="pb-pair"><button ref={cancelRef} type="button" className="pb-btn" onClick={onCancel}>{cancelLabel}</button><button type="button" className="pb-btn pb-btn--red" disabled={busy} onClick={onConfirm}>{confirmLabel}</button></div>
  </div></div>, document.body);
}

/** Side drawer that slides in from the right, like DishReviewsDrawer. */
export function PbSideDrawer({ open, title, count, onClose, children, footer, className = "" }: { open: boolean; title: string; count?: number; onClose: () => void; children: ReactNode; footer?: ReactNode; className?: string }) {
  const closeRef = useRef<HTMLButtonElement>(null), [mounted, setMounted] = useState(false);
  useEffect(() => { const t = setTimeout(() => setMounted(true), 0); return () => clearTimeout(t); }, []);
  useEffect(() => { if (!open) return; closeRef.current?.focus(); const k = (e: globalThis.KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [open, onClose]);
  if (!mounted) return null;
  return createPortal(<><div className="pb-side-scrim" data-open={open || undefined} onClick={onClose} aria-hidden />
    <aside className={"pb-side " + className} data-open={open || undefined} role="dialog" aria-modal="true" aria-label={title} aria-hidden={!open} inert={!open}>
      <div className="pb-side__head"><h2>{title}</h2>{!!count && <span className="pb-count">{count}</span>}<button ref={closeRef} type="button" className="pb-x" aria-label="Close" onClick={onClose}><X size={22} aria-hidden /></button></div>
      <div className="pb-side__scroll">{children}</div>
      {footer && <div className="pb-side__foot">{footer}</div>}
    </aside></>, document.body);
}
