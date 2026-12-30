"use client";

import { X } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { DatePicker, DateTimePicker, TimePicker } from "../DateTimePicker";

/** Building blocks for the Creator Studio inner screens (styles in @peebee/shared/creator-studio.css). */
export function CsNotice({ tone, children, icon }: { tone: "error" | "ok" | "info" | "warn"; children: ReactNode; icon?: ReactNode }) {
  return (
    <p role={tone === "error" ? "alert" : "status"} className={tone === "info" ? "cs-notice" : `cs-notice cs-notice--${tone}`}>
      {icon && <span className="cs-notice-ico" aria-hidden>{icon}</span>}
      <span>{children}</span>
    </p>
  );
}

type FieldProps = { id: string; label: string; hint?: ReactNode; prefix?: ReactNode; suffix?: ReactNode; value: string | number; onChange: (v: string) => void; className?: string };

export function CsField({ id, label, hint, prefix, suffix, value, onChange, className = "", type = "text", ...rest }: FieldProps & { type?: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange" | "value" | "id" | "type" | "prefix">) {
  const picker =
    type === "date" ? <DatePicker id={id} value={String(value)} onValueChange={onChange} min={rest.min ? String(rest.min) : undefined} max={rest.max ? String(rest.max) : undefined} required={rest.required} disabled={rest.disabled} aria-label={label} /> :
    type === "time" ? <TimePicker id={id} value={String(value)} onValueChange={onChange} required={rest.required} disabled={rest.disabled} aria-label={label} /> :
    type === "datetime-local" ? <DateTimePicker id={id} value={String(value)} onValueChange={onChange} min={rest.min ? String(rest.min) : undefined} max={rest.max ? String(rest.max) : undefined} required={rest.required} disabled={rest.disabled} aria-label={label} /> :
    null;
  return (
    <label htmlFor={id} className={`cs-field ${className}`}>
      <span className="cs-label">{label}</span>
      {picker ?? (
        <span className="cs-box field-box">
          {prefix && <span className="cs-pre" aria-hidden>{prefix}</span>}
          <input id={id} type={type} value={value} onChange={(e) => onChange(e.target.value)} {...rest} />
          {suffix && <span className="cs-suf">{suffix}</span>}
        </span>
      )}
      {hint && <span className="cs-hint">{hint}</span>}
    </label>
  );
}

export function CsArea({ id, label, hint, value, onChange, rows = 2, className = "", ...rest }: Omit<FieldProps, "prefix" | "suffix"> & { rows?: number } & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "onChange" | "value" | "id">) {
  return (
    <label htmlFor={id} className={`cs-field ${className}`}>
      <span className="cs-label">{label}</span>
      <span className="cs-box field-box is-area"><textarea id={id} value={value} rows={rows} onChange={(e) => onChange(e.target.value)} {...rest} /></span>
      {hint && <span className="cs-hint">{hint}</span>}
    </label>
  );
}

export function CsLoading() {
  return <div className="p-8 text-center text-sm text-ink-500" aria-busy="true">Loading…</div>;
}

/** Accessible toggle-switch row matching the Studio mockups. */
export function CsSwitch({ icon, iconTone, label, checked, onChange, disabled }: {
  icon?: ReactNode;
  iconTone?: "blue" | "gold";
  label: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="cs-switch-row"
    >
      {icon && <span className={`cs-switch-ico${iconTone === "blue" ? " cs-switch-ico--blue" : ""}`} aria-hidden>{icon}</span>}
      <span className="cs-switch-label">{label}</span>
      <span className={`cs-switch${checked ? " is-on" : ""}`} aria-hidden><span className="cs-switch-thumb" /></span>
    </button>
  );
}

/** Two-option segmented switch on a muted pill track (e.g. Upload / Bring a video, Schedule / Your broadcasts, Individual / Company). */
export function CsSegmented<T extends string>({ options, value, onChange, ariaLabel, className = "" }: {
  options: Array<{ id: T; label: ReactNode; icon?: ReactNode }>;
  value: T;
  onChange: (id: T) => void;
  ariaLabel: string;
  className?: string;
}) {
  return (
    <div className={`cs-seg filter-bar ${className}`} role="tablist" aria-label={ariaLabel}>
      {options.map((opt) => (
        <button
          key={opt.id}
          type="button"
          role="tab"
          aria-selected={value === opt.id}
          data-active={value === opt.id ? "true" : undefined}
          onClick={() => onChange(opt.id)}
          className={value === opt.id ? "cs-seg-btn is-on" : "cs-seg-btn"}
        >
          {opt.icon}
          <span>{opt.label}</span>
        </button>
      ))}
    </div>
  );
}

/** Slider with large value display, − / + stepper buttons, and min/max captions. */
export function CsRange({ id, label, value, display, min, max, step = 1, minLabel, maxLabel, onChange }: {
  id: string;
  label: string;
  value: number;
  display: string;
  min: number;
  max: number;
  step?: number;
  minLabel: string;
  maxLabel: string;
  onChange: (val: number) => void;
}) {
  const clamped = Math.max(min, Math.min(max, Number.isFinite(value) ? value : min));
  const pct = max > min ? ((clamped - min) / (max - min)) * 100 : 0;
  return (
    <div className="cs-range">
      <div className="cs-range-head">
        <label htmlFor={id} className="cs-label">{label}</label>
        <strong className="cs-range-val">{display}</strong>
      </div>
      <div className="cs-range-ctrl">
        <button type="button" aria-label={`Decrease ${label}`} disabled={clamped <= min} onClick={() => onChange(Math.max(min, clamped - step))} className="cs-range-step">−</button>
        <div className="cs-range-track-wrap">
          <div className="cs-range-track" aria-hidden><div className="cs-range-fill" style={{ width: `${pct}%` }} /></div>
          <input id={id} type="range" min={min} max={max} step={step} value={clamped} onChange={(e) => onChange(Number(e.target.value))} className="cs-range-input" />
        </div>
        <button type="button" aria-label={`Increase ${label}`} disabled={clamped >= max} onClick={() => onChange(Math.min(max, clamped + step))} className="cs-range-step">+</button>
      </div>
      <div className="cs-range-bounds"><span>{minLabel}</span><span>{maxLabel}</span></div>
    </div>
  );
}

/** Shared bottom sheet modal matching the Studio mockups. */
export function CsSheet({ open, onClose, title, icon, children, footer }: {
  open: boolean;
  onClose: () => void;
  title: string;
  icon?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div className="cs-overlay" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" className="cs-overlay-bg" aria-label="Close" onClick={onClose} />
      <div className="cs-sheet">
        <div className="cs-sheet-handle" aria-hidden><span /></div>
        <div className="cs-sheet-head">
          {icon && <span className="cs-h-ico" aria-hidden>{icon}</span>}
          <h2>{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="cs-sheet-x"><X aria-hidden /></button>
        </div>
        <div className="cs-sheet-body">{children}</div>
        {footer && <div className="cs-sheet-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/** Centered confirmation modal matching Screens 20 & 25. */
export function CsConfirm({ open, onClose, icon, tone = "danger", title, body, cancelLabel = "Cancel", confirmLabel, onConfirm, busy = false }: {
  open: boolean;
  onClose: () => void;
  icon: ReactNode;
  tone?: "danger" | "gold";
  title: string;
  body?: ReactNode;
  cancelLabel?: string;
  confirmLabel: string;
  onConfirm: () => void;
  busy?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div className="cs-overlay cs-overlay--center" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" className="cs-overlay-bg" aria-label="Close" onClick={onClose} />
      <div className="cs-confirm">
        <span className={`cs-confirm-ico${tone === "gold" ? " cs-confirm-ico--gold" : ""}`} aria-hidden>{icon}</span>
        <h2>{title}</h2>
        {body && <p>{body}</p>}
        <div className="cs-pair">
          <button type="button" onClick={onClose} disabled={busy} className="cs-btn cs-btn--outline">{cancelLabel}</button>
          <button type="button" onClick={onConfirm} disabled={busy} className={`cs-btn ${tone === "danger" ? "cs-btn--solid-danger" : "cs-btn--gold"}`}>{busy ? "Working…" : confirmLabel}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
