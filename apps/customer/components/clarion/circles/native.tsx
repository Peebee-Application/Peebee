"use client";

import { ChevronDown, Minus, Plus } from "lucide-react";
import { Children, createContext, isValidElement, useContext, useId, useState, type ChangeEvent, type InputHTMLAttributes, type ReactElement, type ReactNode } from "react";
import { CcCheckMark, CcSelect, cx } from "./controls";

/**
 * Drop-in replacements for native form controls inside the live Circles governance panels.
 * They keep the same props and call onChange with an event-shaped object, so existing
 * handlers like e => setX(e.target.value) keep working while the UI uses the Peebee kit.
 */

type Shim = ChangeEvent<HTMLInputElement & HTMLSelectElement>;
const fakeEvent = (value: string, checked = false) => ({ target: { value, checked }, currentTarget: { value, checked } }) as unknown as Shim;

function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement(node)) return textOf((node.props as { children?: ReactNode }).children);
  return "";
}

/** <select> replacement: reads its <option> children and opens a bottom-sheet list. */
export function CcNativeSelect({ value: controlled, onChange, children, disabled, "aria-label": ariaLabel, required, name, defaultValue }: {
  value?: string | number;
  defaultValue?: string | number;
  name?: string;
  style?: unknown;
  onChange?: (event: Shim) => void;
  children?: ReactNode;
  disabled?: boolean;
  "aria-label"?: string;
  required?: boolean;
  className?: string;
}) {
  const options: Array<{ value: string; label: string; disabled?: boolean }> = [];
  const walk = (node: ReactNode) => Children.forEach(node, (child) => {
    if (!isValidElement(child)) return;
    const props = child.props as { value?: string | number; children?: ReactNode; disabled?: boolean };
    if (child.type === "option") options.push({ value: String(props.value ?? textOf(props.children)), label: textOf(props.children), disabled: props.disabled });
    else walk(props.children);
  });
  walk(children);
  void required;
  const [own, setOwn] = useState(() => String(defaultValue ?? options.find((o) => o.value !== "")?.value ?? ""));
  const value = controlled ?? own;
  return (
    <>
    {name && <input type="hidden" name={name} value={String(value)} />}
    <CcSelect value={value === undefined ? "" : String(value)} disabled={disabled} sheetTitle={ariaLabel ?? "Choose"}
      placeholder={options.find((o) => o.value === "")?.label ?? "Choose"}
      options={options.filter((o) => o.value !== "" || options.length === 1).map((o) => ({ value: o.value, label: o.label, disabled: o.disabled }))}
      onChange={(next) => { setOwn(next); onChange?.(fakeEvent(next)); }} />
    </>
  );
}

/** <input type="number"> replacement: numeric text field with round minus/plus buttons. */
export function CcNumberInput({ value: controlled, defaultValue, onChange: notify, min, max, step, disabled, readOnly, className, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "onChange"> & { onChange?: (event: Shim) => void }) {
  const [own, setOwn] = useState(() => String(defaultValue ?? ""));
  const value = controlled === undefined ? own : String(controlled);
  const onChange = (event: Shim) => { setOwn(event.target.value); notify?.(event); };
  const n = Number(value);
  const lo = min === undefined ? -Infinity : Number(min);
  const hi = max === undefined ? Infinity : Number(max);
  const st = step === undefined || step === "any" ? 1 : Number(step);
  const bump = (delta: number) => {
    const base = Number.isFinite(n) && value !== "" ? n : Number.isFinite(lo) ? lo : 0;
    const next = Math.min(hi, Math.max(lo, Math.round((base + delta) * 100) / 100));
    onChange?.(fakeEvent(String(next)));
  };
  const locked = disabled || readOnly;
  return (
    <span className={cx("cc-field num", className)} style={{ display: "flex" }}>
      <button type="button" className="cc-mini" aria-label="Decrease" disabled={locked || (value !== "" && n <= lo)} onClick={() => bump(-st)}><Minus size={18} aria-hidden /></button>
      <input {...rest} className="cc-input-bare" type="text" inputMode={st % 1 === 0 ? "numeric" : "decimal"} autoComplete="off" value={value} disabled={disabled} readOnly={readOnly}
        onChange={(event) => onChange?.(fakeEvent(event.target.value.replace(/[^0-9.\-]/g, "")))} />
      <button type="button" className="cc-mini" aria-label="Increase" disabled={locked || n >= hi} onClick={() => bump(st)}><Plus size={18} aria-hidden /></button>
    </span>
  );
}

/** <input type="checkbox"> replacement. */
export function CcNativeCheckbox({ checked, onChange, disabled, "aria-label": ariaLabel }: { checked?: boolean; onChange?: (event: Shim) => void; disabled?: boolean; "aria-label"?: string; required?: boolean }) {
  return (
    <button type="button" role="checkbox" aria-checked={!!checked} aria-label={ariaLabel} disabled={disabled} className="cc-cb-btn"
      onClick={() => onChange?.(fakeEvent(checked ? "" : "on", !checked))}>
      <CcCheckMark on={!!checked} />
    </button>
  );
}

/** <input type="month"> replacement: last 24 months as a bottom-sheet list. */
export function CcMonthInput({ value, onChange, disabled }: { value?: string; onChange?: (event: Shim) => void; disabled?: boolean; required?: boolean }) {
  const [months] = useState(() => {
    const now = new Date();
    return Array.from({ length: 24 }, (_, i) => new Date(now.getFullYear(), now.getMonth() - i, 1));
  });
  return (
    <CcSelect value={value ?? ""} disabled={disabled} sheetTitle="Choose month" placeholder="Choose month"
      options={months.map((d) => ({ value: d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"), label: d.toLocaleDateString("en-GB", { month: "long", year: "numeric" }) }))}
      onChange={(next) => onChange?.(fakeEvent(next))} />
  );
}

/** <details>/<summary> replacement. */
const DetailsCtx = createContext<{ open: boolean; toggle: () => void; id: string } | null>(null);
export function CcDetails({ children, open: initial = false, className }: { children?: ReactNode; open?: boolean; className?: string }) {
  const [open, setOpen] = useState(initial);
  const id = useId();
  const kids = Children.toArray(children);
  const summary = kids.find((k) => isValidElement(k) && k.type === CcSummary) as ReactElement | undefined;
  const rest = kids.filter((k) => k !== summary);
  return (
    <DetailsCtx.Provider value={{ open, toggle: () => setOpen(!open), id }}>
      <div className={cx("cc-card cc-disc", className)}>
        {summary}
        {open && <div id={id} className="cc-disc-body">{rest}</div>}
      </div>
    </DetailsCtx.Provider>
  );
}
export function CcSummary({ children }: { children?: ReactNode; className?: string }) {
  const ctx = useContext(DetailsCtx);
  return (
    <button type="button" className="cc-row-btn" aria-expanded={ctx?.open} aria-controls={ctx?.id} onClick={ctx?.toggle}>
      <span className="cc-sp cc-t">{children}</span>
      <ChevronDown size={20} className={cx("cc-disc-chev", ctx?.open && "open")} aria-hidden />
    </button>
  );
}
