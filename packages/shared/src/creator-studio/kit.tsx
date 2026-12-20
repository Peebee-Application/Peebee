"use client";

import type { ReactNode } from "react";
import { DatePicker, DateTimePicker, TimePicker } from "../DateTimePicker";

/** Building blocks for the Creator Studio inner screens (styles in @peebee/shared/creator-studio.css). */
export function CsNotice({ tone, children }: { tone: "error" | "ok" | "info"; children: ReactNode }) {
  return <p role={tone === "error" ? "alert" : "status"} className={tone === "info" ? "cs-notice" : `cs-notice cs-notice--${tone}`}>{children}</p>;
}

type FieldProps = { id: string; label: string; hint?: ReactNode; prefix?: string; value: string | number; onChange: (v: string) => void; className?: string };

export function CsField({ id, label, hint, prefix, value, onChange, className = "", type = "text", ...rest }: FieldProps & { type?: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange" | "value" | "id" | "type" | "prefix">) {
  const picker =
    type === "date" ? <DatePicker id={id} value={String(value)} onValueChange={onChange} min={rest.min ? String(rest.min) : undefined} max={rest.max ? String(rest.max) : undefined} required={rest.required} disabled={rest.disabled} aria-label={label} /> :
    type === "time" ? <TimePicker id={id} value={String(value)} onValueChange={onChange} required={rest.required} disabled={rest.disabled} aria-label={label} /> :
    type === "datetime-local" ? <DateTimePicker id={id} value={String(value)} onValueChange={onChange} min={rest.min ? String(rest.min) : undefined} max={rest.max ? String(rest.max) : undefined} required={rest.required} disabled={rest.disabled} aria-label={label} /> :
    null;
  return (
    <label htmlFor={id} className={`cs-field ${className}`}>
      <span className="cs-label">{label}</span>
      {picker ?? (
        <span className="cs-box">
          {prefix && <span className="cs-pre" aria-hidden>{prefix}</span>}
          <input id={id} type={type} value={value} onChange={(e) => onChange(e.target.value)} {...rest} />
        </span>
      )}
      {hint && <span className="cs-hint">{hint}</span>}
    </label>
  );
}

export function CsArea({ id, label, hint, value, onChange, rows = 2, className = "", ...rest }: Omit<FieldProps, "prefix"> & { rows?: number } & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "onChange" | "value" | "id">) {
  return (
    <label htmlFor={id} className={`cs-field ${className}`}>
      <span className="cs-label">{label}</span>
      <span className="cs-box is-area"><textarea id={id} value={value} rows={rows} onChange={(e) => onChange(e.target.value)} {...rest} /></span>
      {hint && <span className="cs-hint">{hint}</span>}
    </label>
  );
}

export function CsLoading() {
  return <div className="p-8 text-center text-sm text-ink-500" aria-busy="true">Loading…</div>;
}
