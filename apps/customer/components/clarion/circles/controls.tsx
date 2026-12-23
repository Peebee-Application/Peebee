"use client";

import { Check, ChevronDown, ChevronLeft, ChevronRight, Minus, Plus, Sun, Sunrise, Sunset, X, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import "./cc.css";
import { customerScrollViewport } from "../../../lib/customer-scroll";

/**
 * Peebee Circles controls kit. Every Circles form uses these instead of native
 * selects, checkboxes, radios, number, range and date-time inputs, <details> and
 * window.confirm, so the screens look the same on every phone and in both themes.
 */

export function scrollToTop() {
  const viewport = customerScrollViewport();
  viewport.scrollTo({ top: 0 });
  if (viewport !== window) window.scrollTo({ top: 0 });
}

export const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" ");

/** Locks page scroll while a sheet or modal is open. */
function useBodyLock(open: boolean) {
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [open]);
}

/** Sheets live in the app chrome so the bottom nav (same stacking context) stays above them. */
function portalRoot() {
  return document.querySelector(".customer-chrome-surface") ?? document.body;
}

function useEscape(open: boolean, onClose: () => void) {
  const ref = useRef(onClose);
  useEffect(() => { ref.current = onClose; });
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") ref.current(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
}

/**
 * Full-width bottom sheet that stops above the app's bottom nav, so the sheet's
 * main action stays in the nav's right-hand button.
 */
export function CcSheet({ open, onClose, title, sub, icon: Icon, children, aboveNav = false, className }: {
  open: boolean;
  onClose: () => void;
  title: string;
  sub?: ReactNode;
  icon?: LucideIcon;
  children: ReactNode;
  /** Selection lists (dropdowns) cover the nav; action sheets leave it visible. */
  aboveNav?: boolean;
  className?: string;
}) {
  const titleId = useId();
  useBodyLock(open);
  useEscape(open, onClose);
  useEffect(() => {
    if (!open || aboveNav) return;
    const root = document.documentElement;
    root.classList.add("cc-sheet-open");
    return () => root.classList.remove("cc-sheet-open");
  }, [open, aboveNav]);
  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div className={cx("cc-root cc-sheet-layer", aboveNav && "cc-sheet-layer--top")}>
      <div className="cc-scrim" onClick={onClose} aria-hidden />
      <section className={cx("cc-sheet", className)} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <span className="cc-handle" aria-hidden />
        <div className="cc-shead">
          {Icon && <span className="cc-ico sm" aria-hidden><Icon size={20} /></span>}
          <div className="cc-sp">
            <h2 id={titleId}>{title}</h2>
            {sub && <div className="cc-s">{sub}</div>}
          </div>
          <button type="button" className="cc-x" aria-label="Close" onClick={onClose}><X size={22} aria-hidden /></button>
        </div>
        <div className="cc-sheet-body">{children}</div>
      </section>
    </div>,
    portalRoot(),
  );
}

/** Centered confirm, kept for final destructive or irreversible steps only. */
export function CcConfirm({ open, title, body, confirmLabel, cancelLabel = "Cancel", tone = "danger", icon: Icon, busy, onConfirm, onCancel }: {
  open: boolean;
  title: string;
  body?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: "danger" | "gold";
  icon?: LucideIcon;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const titleId = useId();
  useBodyLock(open);
  useEscape(open, onCancel);
  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div className="cc-root cc-modal-layer">
      <div className="cc-scrim top" onClick={onCancel} aria-hidden />
      <div className="cc-modal" role="alertdialog" aria-modal="true" aria-labelledby={titleId}>
        {Icon && <span className={cx("cc-modal-ico", tone === "danger" && "red")} aria-hidden><Icon size={28} /></span>}
        <h2 id={titleId}>{title}</h2>
        {body && <p>{body}</p>}
        <div className="cc-pair">
          <button type="button" className="cc-btn" onClick={onCancel} disabled={busy}>{cancelLabel}</button>
          <button type="button" className={cx("cc-btn", tone === "danger" ? "red" : "gold")} onClick={onConfirm} disabled={busy} aria-busy={busy || undefined}>{confirmLabel}</button>
        </div>
      </div>
    </div>,
    portalRoot(),
  );
}

export type CcOption<T extends string> = { value: T; label: string; sub?: string; icon?: LucideIcon; avatar?: string | null; disabled?: boolean };

/** A large rounded field that opens a bottom-sheet list. Replaces <select>. */
export function CcSelect<T extends string>({ label, value, options, onChange, placeholder = "Choose", icon: Icon, disabled, sheetTitle }: {
  label?: string;
  value: T | "";
  options: CcOption<T>[];
  onChange: (value: T) => void;
  placeholder?: string;
  icon?: LucideIcon;
  disabled?: boolean;
  sheetTitle?: string;
}) {
  const [open, setOpen] = useState(false);
  const labelId = useId();
  const chosen = options.find((option) => option.value === value);
  const ChosenIcon = chosen?.icon ?? Icon;
  return (
    <div className="cc-fieldwrap">
      {label && <span className="cc-label" id={labelId}>{label}</span>}
      <button type="button" className={cx("cc-field", open && "focus")} aria-haspopup="dialog" aria-expanded={open} aria-labelledby={label ? labelId : undefined}
        disabled={disabled} onClick={() => setOpen(true)}>
        {chosen?.avatar ? <CcAvatar src={chosen.avatar} name={chosen.label} size={30} /> : ChosenIcon ? <ChosenIcon size={20} aria-hidden /> : null}
        <span className={cx("cc-field-text", !chosen && "ph")}>{chosen?.label ?? placeholder}</span>
        <ChevronDown size={22} className="end" aria-hidden />
      </button>
      <CcSheet open={open} onClose={() => setOpen(false)} title={sheetTitle ?? label ?? placeholder} aboveNav>
        <ul className="cc-list" role="listbox" aria-label={sheetTitle ?? label ?? placeholder}>
          {options.map((option) => {
            const OptionIcon = option.icon;
            const on = option.value === value;
            return (
              <li key={option.value}>
                <button type="button" role="option" aria-selected={on} className="cc-option" disabled={option.disabled}
                  onClick={() => { onChange(option.value); setOpen(false); }}>
                  {option.avatar !== undefined ? <CcAvatar src={option.avatar} name={option.label} size={44} /> : OptionIcon ? <span className="cc-ico sm grey" aria-hidden><OptionIcon size={20} /></span> : null}
                  <span className="cc-sp">
                    <span className="cc-t">{option.label}</span>
                    {option.sub && <span className="cc-s">{option.sub}</span>}
                  </span>
                  <CcRadioMark on={on} />
                </button>
              </li>
            );
          })}
        </ul>
      </CcSheet>
    </div>
  );
}

export function CcRadioMark({ on }: { on: boolean }) {
  return <span className={cx("cc-rd", on && "on")} aria-hidden />;
}

export function CcCheckMark({ on }: { on: boolean }) {
  return <span className={cx("cc-cb", on && "on")} aria-hidden>{on && <Check size={18} strokeWidth={3} />}</span>;
}

/** A tappable row with a custom checkbox. Replaces <input type="checkbox">. */
export function CcCheckbox({ checked, onChange, label, sub, disabled, avatar }: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  sub?: ReactNode;
  disabled?: boolean;
  avatar?: { src: string | null; name: string };
}) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} disabled={disabled} className="cc-row-btn" onClick={() => onChange(!checked)}>
      {avatar && <CcAvatar src={avatar.src} name={avatar.name} size={44} />}
      <span className="cc-sp">
        <span className="cc-t">{label}</span>
        {sub && <span className="cc-s">{sub}</span>}
      </span>
      <CcCheckMark on={checked} />
    </button>
  );
}

/** A labelled switch row. */
export function CcToggle({ checked, onChange, label, sub, icon: Icon, disabled }: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  sub?: ReactNode;
  icon?: LucideIcon;
  disabled?: boolean;
}) {
  return (
    <button type="button" role="switch" aria-checked={checked} disabled={disabled} className="cc-row-btn" onClick={() => onChange(!checked)}>
      {Icon && <span className="cc-ico sm grey" aria-hidden><Icon size={20} /></span>}
      <span className="cc-sp">
        <span className="cc-t">{label}</span>
        {sub && <span className="cc-s">{sub}</span>}
      </span>
      <span className={cx("cc-tg", checked && "on")} aria-hidden />
    </button>
  );
}

export type CcChoice<T extends string> = { value: T; label: ReactNode; sub?: ReactNode; icon?: LucideIcon; disabled?: boolean; full?: boolean };

/** Equal-width choice cards; the gold border and soft highlight show the choice (no checkmark). */
export function CcChoices<T extends string>({ label, value, options, onChange, columns, tall, disabled }: {
  label?: string;
  value: T | "";
  options: CcChoice<T>[];
  onChange: (value: T) => void;
  columns?: number;
  tall?: boolean;
  disabled?: boolean;
}) {
  const labelId = useId();
  const cols = columns ?? Math.min(options.length, 4);
  return (
    <div className="cc-fieldwrap">
      {label && <span className="cc-label" id={labelId}>{label}</span>}
      <div className="cc-grid" role="radiogroup" aria-labelledby={label ? labelId : undefined} style={{ gridTemplateColumns: "repeat(" + cols + ", minmax(0, 1fr))" }}>
        {options.map((option, index) => {
          const Icon = option.icon;
          const lastOdd = cols === 2 && options.length % 2 === 1 && index === options.length - 1;
          return (
            <button key={option.value} type="button" role="radio" aria-checked={option.value === value} disabled={disabled || option.disabled}
              className={cx("cc-choice", (tall || Icon) && "tall", (option.full || lastOdd) && "full")} onClick={() => onChange(option.value)}>
              {Icon && <Icon size={26} aria-hidden />}
              <span className="cc-choice-label">{option.label}</span>
              {option.sub && <small>{option.sub}</small>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Full-width segmented tabs. */
export function CcSegmented<T extends string>({ value, options, onChange, label }: {
  value: T;
  options: { value: T; label: string; count?: number }[];
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div className="cc-seg" role="tablist" aria-label={label} style={{ gridTemplateColumns: "repeat(" + options.length + ", minmax(0, 1fr))" }}>
      {options.map((option) => (
        <button key={option.value} type="button" role="tab" aria-selected={option.value === value} className={cx(option.value === value && "on")} onClick={() => onChange(option.value)}>
          {option.label}{option.count ? <span className="n">{option.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

/** Filter chips in a row that bleeds off both screen edges. */
export function CcChips<T extends string>({ value, options, onChange, label }: {
  value: T;
  options: { value: T; label: string; icon?: LucideIcon }[];
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div className="cc-bleed" role="tablist" aria-label={label}>
      {options.map((option) => {
        const Icon = option.icon;
        return (
          <button key={option.value} type="button" role="tab" aria-selected={option.value === value} className={cx("cc-chip", option.value === value && "on")} onClick={() => onChange(option.value)}>
            {Icon && <Icon size={16} aria-hidden />}{option.label}
          </button>
        );
      })}
    </div>
  );
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Big value with round minus/plus buttons. */
export function CcStepper({ value, onChange, min = 0, max = Number.MAX_SAFE_INTEGER, step = 1, unit, label, disabled }: {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  label: string;
  disabled?: boolean;
}) {
  return (
    <div className="cc-step" role="group" aria-label={label}>
      <button type="button" className="cc-rbtn" aria-label={"Decrease " + label} disabled={disabled || value <= min} onClick={() => onChange(clamp(value - step, min, max))}><Minus size={26} aria-hidden /></button>
      <div className="v" aria-live="polite">{value.toLocaleString("en-UG")}{unit && <small>{unit}</small>}</div>
      <button type="button" className="cc-rbtn" aria-label={"Increase " + label} disabled={disabled || value >= max} onClick={() => onChange(clamp(value + step, min, max))}><Plus size={26} aria-hidden /></button>
    </div>
  );
}

/** Thick gold slider with a large thumb and minus/plus steppers. Replaces <input type="range">. */
export function CcSlider({ value, onChange, min, max, step = 1, label, format = (n) => n.toLocaleString("en-UG"), disabled }: {
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  label: string;
  format?: (value: number) => string;
  disabled?: boolean;
}) {
  const track = useRef<HTMLDivElement>(null);
  const span = Math.max(max - min, 1);
  const pct = clamp(((value - min) / span) * 100, 0, 100);
  const snap = (raw: number) => clamp(Math.round((raw - min) / step) * step + min, min, max);
  const fromPointer = (clientX: number) => {
    const box = track.current?.getBoundingClientRect();
    if (!box || box.width === 0) return;
    onChange(snap(min + ((clientX - box.left) / box.width) * span));
  };
  const onKey = (event: ReactKeyboardEvent) => {
    const big = Math.max(step, Math.round(span / 10 / step) * step);
    const next = event.key === "ArrowRight" || event.key === "ArrowUp" ? value + step
      : event.key === "ArrowLeft" || event.key === "ArrowDown" ? value - step
      : event.key === "PageUp" ? value + big : event.key === "PageDown" ? value - big
      : event.key === "Home" ? min : event.key === "End" ? max : null;
    if (next === null) return;
    event.preventDefault();
    onChange(snap(next));
  };
  return (
    <div className="cc-slider-wrap">
      <div className="cc-slider">
        <button type="button" className="cc-rbtn" aria-label={"Decrease " + label} disabled={disabled || value <= min} onClick={() => onChange(snap(value - step))}><Minus size={24} aria-hidden /></button>
        <div ref={track} className="cc-track" role="slider" tabIndex={disabled ? -1 : 0} aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} aria-valuetext={format(value)} aria-disabled={disabled || undefined}
          onKeyDown={onKey}
          onPointerDown={(event: ReactPointerEvent<HTMLDivElement>) => { if (disabled) return; event.currentTarget.setPointerCapture(event.pointerId); fromPointer(event.clientX); }}
          onPointerMove={(event: ReactPointerEvent<HTMLDivElement>) => { if (!disabled && event.currentTarget.hasPointerCapture(event.pointerId)) fromPointer(event.clientX); }}>
          <i style={{ width: pct + "%" }} />
          <b style={{ left: pct + "%" }} />
        </div>
        <button type="button" className="cc-rbtn" aria-label={"Increase " + label} disabled={disabled || value >= max} onClick={() => onChange(snap(value + step))}><Plus size={24} aria-hidden /></button>
      </div>
      <div className="cc-ticks" aria-hidden><span>{format(min)}</span><span>{format(max)}</span></div>
    </div>
  );
}

/** Whole-number field (no native spinners) with round minus/plus buttons. Replaces <input type="number">. */
export function CcNumberField({ label, value, onChange, min = 0, max = 1_000_000_000, step = 1, prefix, placeholder, disabled, readOnly, required, name }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  min?: number;
  max?: number;
  step?: number;
  prefix?: string;
  placeholder?: string;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  name?: string;
}) {
  const id = useId();
  const n = Number(value);
  const valid = value === "" || (Number.isFinite(n) && n >= min && n <= max);
  const bump = (delta: number) => {
    const base = Number.isFinite(n) && value !== "" ? n : min;
    onChange(String(clamp(Math.round((base + delta) * 100) / 100, min, max)));
  };
  return (
    <div className="cc-fieldwrap">
      <label className="cc-label" htmlFor={id}>{label}</label>
      <div className={cx("cc-field num", !valid && "bad")}>
        <button type="button" className="cc-mini" aria-label={"Decrease " + label} disabled={disabled || readOnly || (value !== "" && n <= min)} onClick={() => bump(-step)}><Minus size={18} aria-hidden /></button>
        {prefix && <span className="cc-field-pre">{prefix}</span>}
        <input id={id} name={name} className="cc-input-bare" inputMode="decimal" autoComplete="off" value={value} placeholder={placeholder} disabled={disabled} readOnly={readOnly} required={required}
          aria-invalid={!valid || undefined} onChange={(event) => onChange(event.target.value.replace(/[^0-9.]/g, ""))} />
        <button type="button" className="cc-mini" aria-label={"Increase " + label} disabled={disabled || readOnly || n >= max} onClick={() => bump(step)}><Plus size={18} aria-hidden /></button>
      </div>
    </div>
  );
}

/** Styled single-line text field. */
export function CcTextField({ label, value, onChange, placeholder, maxLength, required, type = "text", disabled, inputMode, name, multiline }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  maxLength?: number;
  required?: boolean;
  type?: "text" | "tel" | "search";
  disabled?: boolean;
  inputMode?: "text" | "tel" | "numeric";
  name?: string;
  multiline?: boolean;
}) {
  const id = useId();
  return (
    <div className="cc-fieldwrap">
      <label className="cc-label" htmlFor={id}>{label}</label>
      {multiline
        ? <textarea id={id} name={name} className="cc-field cc-textarea" value={value} placeholder={placeholder} maxLength={maxLength} required={required} disabled={disabled} onChange={(event) => onChange(event.target.value)} />
        : <input id={id} name={name} className="cc-field" type={type} inputMode={inputMode} value={value} placeholder={placeholder} maxLength={maxLength} required={required} disabled={disabled} onChange={(event) => onChange(event.target.value)} />}
    </div>
  );
}

/** Expandable card. Replaces <details>/<summary>. */
export function CcDisclosure({ title, sub, children, defaultOpen = false, icon: Icon }: { title: ReactNode; sub?: ReactNode; children: ReactNode; defaultOpen?: boolean; icon?: LucideIcon }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <div className="cc-card cc-disc">
      <button type="button" className="cc-row-btn" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        {Icon && <span className="cc-ico sm grey" aria-hidden><Icon size={20} /></span>}
        <span className="cc-sp"><span className="cc-t">{title}</span>{sub && <span className="cc-s">{sub}</span>}</span>
        <ChevronDown size={20} className={cx("cc-disc-chev", open && "open")} aria-hidden />
      </button>
      {open && <div id={id} className="cc-disc-body">{children}</div>}
    </div>
  );
}

export function CcAvatar({ src, name, size = 44 }: { src?: string | null; name: string; size?: number }) {
  const style = { width: size, height: size, fontSize: Math.round(size * 0.4) };
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img className="cc-av" src={src} alt="" style={style} /> : <span className="cc-av letter" style={style} aria-hidden>{name.trim().slice(0, 1).toUpperCase() || "•"}</span>;
}

/* ---------------- Date & time ---------------- */

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DOW = ["M", "T", "W", "T", "F", "S", "S"];
export const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** Month calendar; days before min are disabled. marked days show a gold dot (usual meeting days). */
export function CcCalendar({ value, onChange, min, marked }: { value: Date | null; onChange: (day: Date) => void; min?: Date; marked?: (day: Date) => boolean }) {
  const start = value ?? min ?? new Date();
  const [view, setView] = useState(() => new Date(start.getFullYear(), start.getMonth(), 1));
  const today = new Date();
  const first = (view.getDay() + 6) % 7;
  const days = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
  const floor = min ? new Date(min.getFullYear(), min.getMonth(), min.getDate()) : null;
  const cells: Array<Date | null> = [];
  for (let i = 0; i < first; i++) cells.push(null);
  for (let d = 1; d <= days; d++) cells.push(new Date(view.getFullYear(), view.getMonth(), d));
  const canBack = !floor || new Date(view.getFullYear(), view.getMonth(), 1) > new Date(floor.getFullYear(), floor.getMonth(), 1);
  return (
    <div className="cc-card cc-cal-card">
      <div className="cc-cal-h">
        <b aria-live="polite">{MONTHS[view.getMonth()]} {view.getFullYear()}</b>
        <span>
          <button type="button" className="cc-cal-nav" aria-label="Previous month" disabled={!canBack} onClick={() => setView(new Date(view.getFullYear(), view.getMonth() - 1, 1))}><ChevronLeft size={18} aria-hidden /></button>
          <button type="button" className="cc-cal-nav" aria-label="Next month" onClick={() => setView(new Date(view.getFullYear(), view.getMonth() + 1, 1))}><ChevronRight size={18} aria-hidden /></button>
        </span>
      </div>
      <div className="cc-cal" role="grid" aria-label="Choose a date">
        {DOW.map((d, i) => <span key={"dow" + i} className="dow" aria-hidden>{d}</span>)}
        {cells.map((day, i) => day === null ? <span key={"e" + i} /> : (
          <button key={day.toISOString()} type="button" className={cx("d", value && sameDay(day, value) && "on", sameDay(day, today) && "today", marked?.(day) && "mt")}
            aria-pressed={!!value && sameDay(day, value)} aria-label={day.toDateString()} disabled={!!floor && day < floor} onClick={() => onChange(day)}>
            <span>{day.getDate()}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export type DayPart = "morning" | "afternoon" | "evening";
export const DAY_PARTS: Record<DayPart, { label: string; icon: LucideIcon; hours: number[] }> = {
  morning: { label: "Morning", icon: Sunrise, hours: [8, 9, 10, 11] },
  afternoon: { label: "Afternoon", icon: Sun, hours: [13, 14, 15, 16] },
  evening: { label: "Evening", icon: Sunset, hours: [17, 18, 19, 20] },
};
export const partOf = (hour: number): DayPart => (hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening");
export const hourLabel = (hour: number) => ((hour + 11) % 12 + 1) + ":00";
export const ampm = (hour: number) => (hour < 12 ? "AM" : "PM");

/** Morning / Afternoon / Evening as one row of three equal tiles, icon above label. */
export function CcTimeOfDay({ value, onChange, label = "Time of day" }: { value: DayPart; onChange: (part: DayPart) => void; label?: string }) {
  return (
    <CcChoices label={label} value={value} columns={3} onChange={onChange}
      options={(Object.keys(DAY_PARTS) as DayPart[]).map((part) => ({ value: part, label: DAY_PARTS[part].label, icon: DAY_PARTS[part].icon }))} />
  );
}

/** Four equal hour chips for the chosen part of the day. */
export function CcHourChips({ part, hour, onChange, label = "Time" }: { part: DayPart; hour: number; onChange: (hour: number) => void; label?: string }) {
  return (
    <CcChoices label={label} value={String(hour)} columns={4} onChange={(v) => onChange(Number(v))}
      options={DAY_PARTS[part].hours.map((h) => ({ value: String(h), label: hourLabel(h), sub: ampm(h) }))} />
  );
}

/** Calendar + time-of-day tiles + hour chips. Replaces <input type="datetime-local">. */
export function CcDateTime({ value, onChange, min, marked }: { value: Date | null; onChange: (next: Date) => void; min?: Date; marked?: (day: Date) => boolean }) {
  const hour = value?.getHours() ?? 16;
  const part = partOf(hour);
  const set = (day: Date, h: number) => onChange(new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, 0, 0, 0));
  const base = value ?? min ?? new Date();
  return (
    <div className="cc-col g12">
      <CcCalendar value={value} min={min} marked={marked} onChange={(day) => set(day, hour)} />
      <CcTimeOfDay value={part} onChange={(next) => set(base, DAY_PARTS[next].hours[next === "morning" ? 2 : next === "afternoon" ? 3 : 1])} />
      <CcHourChips part={part} hour={DAY_PARTS[part].hours.includes(hour) ? hour : -1} onChange={(h) => set(base, h)} />
    </div>
  );
}

