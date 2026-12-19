"use client";

import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Clock, X } from "lucide-react";
import { createPortal } from "react-dom";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, "0"));

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

function parseYearMonth(iso?: string): { year: number; month: number } {
  if (iso && /^\d{4}-\d{2}/.test(iso)) {
    const year = Number(iso.slice(0, 4));
    const month = Number(iso.slice(5, 7)) - 1;
    if (Number.isFinite(year) && month >= 0 && month <= 11) return { year, month };
  }
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() };
}

function formatDateDisplay(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-UG", { day: "numeric", month: "short", year: "numeric" });
}

function formatDateAria(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-UG", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
}

function formatDateTimeDisplay(iso: string): string {
  const [datePart, timePart] = iso.split("T");
  if (!datePart || !timePart) return iso;
  const d = formatDateDisplay(datePart);
  return `${d}, ${timePart.slice(0, 5)}`;
}

function usePickerPopover(open: boolean, onClose: () => void) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties | undefined>(undefined);

  const reposition = useCallback(() => {
    if (!triggerRef.current || typeof window === "undefined") return;
    if (window.innerWidth <= 640) {
      setStyle(undefined);
      return;
    }
    const rect = triggerRef.current.getBoundingClientRect();
    const panelWidth = Math.min(336, window.innerWidth - 24);
    const panelHeight = panelRef.current?.offsetHeight || 360;
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - panelWidth - 12));
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const top = spaceBelow >= Math.min(panelHeight, 280) || spaceBelow >= rect.top
      ? Math.min(rect.bottom + 6, window.innerHeight - 120)
      : Math.max(12, rect.top - panelHeight - 6);
    setStyle({ position: "fixed", top, left, width: panelWidth });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    reposition();
  }, [open, reposition]);

  useEffect(() => {
    if (!open) return;
    const onResize = () => reposition();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
        triggerRef.current?.focus();
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      onClose();
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onResize, true);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onResize, true);
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [open, onClose, reposition]);

  return { triggerRef, panelRef, style };
}

function CalendarGrid({
  value,
  min,
  max,
  onSelect,
}: {
  value: string;
  min?: string;
  max?: string;
  onSelect: (iso: string) => void;
}) {
  const initial = parseYearMonth(value || min);
  const [viewYear, setViewYear] = useState(initial.year);
  const [viewMonth, setViewMonth] = useState(initial.month);

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const firstDay = new Date(viewYear, viewMonth, 1);
  const blanks = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const ym = `${viewYear}-${pad2(viewMonth + 1)}`;
  const minYm = min?.slice(0, 7);
  const maxYm = max?.slice(0, 7);
  const prevDate = new Date(viewYear, viewMonth - 1, 1);
  const prevYm = `${prevDate.getFullYear()}-${pad2(prevDate.getMonth() + 1)}`;
  const nextDate = new Date(viewYear, viewMonth + 1, 1);
  const nextYm = `${nextDate.getFullYear()}-${pad2(nextDate.getMonth() + 1)}`;
  const today = todayIso();

  return (
    <div className="peebee-dt-calendar">
      <div className="peebee-dt-cal-head">
        <button
          type="button"
          className="peebee-dt-icon-btn"
          aria-label="Previous month"
          disabled={!!minYm && prevYm < minYm}
          onClick={() => shiftMonth(-1)}
        >
          <ChevronLeft size={18} aria-hidden />
        </button>
        <div className="peebee-dt-month-controls">
          <strong className="peebee-dt-month-label" aria-live="polite">
            {MONTHS[viewMonth]} {viewYear}
          </strong>
        </div>
        <button
          type="button"
          className="peebee-dt-icon-btn"
          aria-label="Next month"
          disabled={!!maxYm && nextYm > maxYm}
          onClick={() => shiftMonth(1)}
        >
          <ChevronRight size={18} aria-hidden />
        </button>
      </div>
      <div className="peebee-dt-weekdays" aria-hidden="true">
        {WEEKDAYS.map((day) => (
          <span key={day}>{day}</span>
        ))}
      </div>
      <div className="peebee-dt-days">
        {Array.from({ length: blanks }, (_, i) => (
          <span key={`blank-${i}`} aria-hidden="true" />
        ))}
        {Array.from({ length: daysInMonth }, (_, i) => {
          const dayIso = `${ym}-${pad2(i + 1)}`;
          const disabled = (!!min && dayIso < min) || (!!max && dayIso > max);
          const selected = value === dayIso;
          const isToday = today === dayIso;
          return (
            <button
              key={dayIso}
              type="button"
              className="peebee-dt-day"
              aria-label={formatDateAria(dayIso)}
              aria-pressed={selected}
              data-today={isToday || undefined}
              disabled={disabled}
              onClick={() => onSelect(dayIso)}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function TimeColumns({
  hour,
  minute,
  minuteStep = 1,
  onPickHour,
  onPickMinute,
}: {
  hour: string;
  minute: string;
  minuteStep?: number;
  onPickHour: (h: string) => void;
  onPickMinute: (m: string) => void;
}) {
  const step = Math.max(1, Math.min(30, Math.floor(minuteStep)));
  const minuteList = step === 1 ? MINUTES : MINUTES.filter((m) => Number(m) % step === 0);
  return (
    <div className="peebee-dt-time-cols">
      <div className="peebee-dt-time-col" role="group" aria-label="Hour">
        <span className="peebee-dt-time-col-label">Hour</span>
        <div className="peebee-dt-time-list">
          {HOURS.map((h) => (
            <button
              key={h}
              type="button"
              className="peebee-dt-time-opt"
              aria-pressed={hour === h}
              onClick={() => onPickHour(h)}
            >
              {h}
            </button>
          ))}
        </div>
      </div>
      <div className="peebee-dt-time-col" role="group" aria-label="Minute">
        <span className="peebee-dt-time-col-label">Minute</span>
        <div className="peebee-dt-time-list">
          {minuteList.map((m) => (
            <button
              key={m}
              type="button"
              className="peebee-dt-time-opt"
              aria-pressed={minute === m}
              onClick={() => onPickMinute(m)}
            >
              {m}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export type DatePickerProps = {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  min?: string;
  max?: string;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  name?: string;
  id?: string;
  className?: string;
  allowClear?: boolean;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "data-testid"?: string;
};

/** Shared Peebee-styled date picker: desktop popover + mobile bottom sheet. */
export function DatePicker({
  value,
  defaultValue = "",
  onValueChange,
  min,
  max,
  placeholder = "Choose date",
  disabled = false,
  required = false,
  name,
  id,
  className = "",
  allowClear,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  "data-testid": dataTestId,
}: DatePickerProps) {
  const [localValue, setLocalValue] = useState(defaultValue);
  const current = value === undefined ? localValue : value;
  const commit = (next: string) => {
    if (value === undefined) setLocalValue(next);
    onValueChange?.(next);
  };
  const [open, setOpen] = useState(false);
  const dialogId = useId();
  const close = useCallback(() => setOpen(false), []);
  const { triggerRef, panelRef, style } = usePickerPopover(open, close);
  const canClear = allowClear ?? !required;
  const today = todayIso();
  const todayAllowed = (!min || today >= min) && (!max || today <= max);

  return (
    <span className="peebee-dt-wrapper">
      {name ? <input type="hidden" name={name} value={current} /> : null}
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        data-state={open ? "open" : "closed"}
        data-placeholder={!current || undefined}
        data-testid={dataTestId}
        className={`peebee-dt-trigger ${className}`}
        onClick={() => setOpen((prev) => !prev)}
      >
        <CalendarDays size={16} className="peebee-dt-leading-icon" aria-hidden />
        <span className="peebee-dt-value">{current ? formatDateDisplay(current) : placeholder}</span>
        <ChevronDown size={16} className="peebee-dt-chevron" aria-hidden />
      </button>
      {open && typeof document !== "undefined"
        ? createPortal(
            <>
              <div className="peebee-dt-scrim" aria-hidden="true" onClick={close} />
              <div
                ref={panelRef}
                id={dialogId}
                role="dialog"
                aria-modal="false"
                aria-label={ariaLabel ?? placeholder}
                className="peebee-dt-panel"
                style={style}
              >
                <div className="peebee-dt-sheet-head">
                  <span className="peebee-dt-sheet-title">{ariaLabel ?? placeholder}</span>
                  <button type="button" className="peebee-dt-icon-btn" aria-label="Close" onClick={close}>
                    <X size={18} aria-hidden />
                  </button>
                </div>
                <CalendarGrid
                  value={current}
                  min={min}
                  max={max}
                  onSelect={(iso) => {
                    commit(iso);
                    close();
                    triggerRef.current?.focus();
                  }}
                />
                <div className="peebee-dt-footer">
                  {todayAllowed ? (
                    <button
                      type="button"
                      className="peebee-dt-ghost-btn"
                      onClick={() => {
                        commit(today);
                        close();
                        triggerRef.current?.focus();
                      }}
                    >
                      Today
                    </button>
                  ) : <span />}
                  {canClear && current ? (
                    <button
                      type="button"
                      className="peebee-dt-ghost-btn"
                      onClick={() => {
                        commit("");
                        close();
                        triggerRef.current?.focus();
                      }}
                    >
                      Clear
                    </button>
                  ) : null}
                </div>
              </div>
            </>,
            document.body,
          )
        : null}
    </span>
  );
}

export type TimePickerProps = {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  stepMinutes?: number;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  name?: string;
  id?: string;
  className?: string;
  allowClear?: boolean;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "data-testid"?: string;
};

/** Shared Peebee-styled time picker (HH:mm): desktop popover + mobile bottom sheet. */
export function TimePicker({
  value,
  defaultValue = "",
  onValueChange,
  stepMinutes = 1,
  placeholder = "Choose time",
  disabled = false,
  required = false,
  name,
  id,
  className = "",
  allowClear,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  "data-testid": dataTestId,
}: TimePickerProps) {
  const [localValue, setLocalValue] = useState(defaultValue);
  const current = value === undefined ? localValue : value;
  const commit = (next: string) => {
    if (value === undefined) setLocalValue(next);
    onValueChange?.(next);
  };
  const [open, setOpen] = useState(false);
  const dialogId = useId();
  const close = useCallback(() => setOpen(false), []);
  const { triggerRef, panelRef, style } = usePickerPopover(open, close);
  const canClear = allowClear ?? !required;

  const [draftHour, setDraftHour] = useState(() => (current && /^\d{2}:\d{2}/.test(current) ? current.slice(0, 2) : "09"));
  const [draftMinute, setDraftMinute] = useState(() => (current && /^\d{2}:\d{2}/.test(current) ? current.slice(3, 5) : "00"));

  const handleOpen = () => {
    if (!open) {
      setDraftHour(current && /^\d{2}:\d{2}/.test(current) ? current.slice(0, 2) : "09");
      setDraftMinute(current && /^\d{2}:\d{2}/.test(current) ? current.slice(3, 5) : "00");
    }
    setOpen((prev) => !prev);
  };

  return (
    <span className="peebee-dt-wrapper">
      {name ? <input type="hidden" name={name} value={current} /> : null}
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        data-state={open ? "open" : "closed"}
        data-placeholder={!current || undefined}
        data-testid={dataTestId}
        className={`peebee-dt-trigger ${className}`}
        onClick={handleOpen}
      >
        <Clock size={16} className="peebee-dt-leading-icon" aria-hidden />
        <span className="peebee-dt-value">{current ? current.slice(0, 5) : placeholder}</span>
        <ChevronDown size={16} className="peebee-dt-chevron" aria-hidden />
      </button>
      {open && typeof document !== "undefined"
        ? createPortal(
            <>
              <div className="peebee-dt-scrim" aria-hidden="true" onClick={close} />
              <div
                ref={panelRef}
                id={dialogId}
                role="dialog"
                aria-modal="false"
                aria-label={ariaLabel ?? placeholder}
                className="peebee-dt-panel"
                style={style}
              >
                <div className="peebee-dt-sheet-head">
                  <span className="peebee-dt-sheet-title">{ariaLabel ?? placeholder}</span>
                  <button type="button" className="peebee-dt-icon-btn" aria-label="Close" onClick={close}>
                    <X size={18} aria-hidden />
                  </button>
                </div>
                <TimeColumns
                  hour={draftHour}
                  minute={draftMinute}
                  minuteStep={stepMinutes}
                  onPickHour={(h) => {
                    setDraftHour(h);
                    commit(`${h}:${draftMinute}`);
                  }}
                  onPickMinute={(m) => {
                    setDraftMinute(m);
                    commit(`${draftHour}:${m}`);
                  }}
                />
                <div className="peebee-dt-footer">
                  {canClear && current ? (
                    <button
                      type="button"
                      className="peebee-dt-ghost-btn"
                      onClick={() => {
                        commit("");
                        close();
                        triggerRef.current?.focus();
                      }}
                    >
                      Clear
                    </button>
                  ) : <span />}
                  <button
                    type="button"
                    className="peebee-dt-apply-btn"
                    onClick={() => {
                      commit(`${draftHour}:${draftMinute}`);
                      close();
                      triggerRef.current?.focus();
                    }}
                  >
                    Done
                  </button>
                </div>
              </div>
            </>,
            document.body,
          )
        : null}
    </span>
  );
}

export type DateTimePickerProps = {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  min?: string;
  max?: string;
  stepMinutes?: number;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  name?: string;
  id?: string;
  className?: string;
  allowClear?: boolean;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "data-testid"?: string;
};

/** Shared Peebee-styled date & time picker (YYYY-MM-DDTHH:mm): desktop popover + mobile bottom sheet. */
export function DateTimePicker({
  value,
  defaultValue = "",
  onValueChange,
  min,
  max,
  stepMinutes = 1,
  placeholder = "Choose date & time",
  disabled = false,
  required = false,
  name,
  id,
  className = "",
  allowClear,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  "data-testid": dataTestId,
}: DateTimePickerProps) {
  const [localValue, setLocalValue] = useState(defaultValue);
  const current = value === undefined ? localValue : value;
  const commit = (next: string) => {
    if (value === undefined) setLocalValue(next);
    onValueChange?.(next);
  };
  const [open, setOpen] = useState(false);
  const dialogId = useId();
  const close = useCallback(() => setOpen(false), []);
  const { triggerRef, panelRef, style } = usePickerPopover(open, close);
  const canClear = allowClear ?? !required;

  const parseDraft = (v: string) => {
    const [d, t] = v.split("T");
    const dateVal = d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : (min?.slice(0, 10) || todayIso());
    const hourVal = t && /^\d{2}:\d{2}/.test(t) ? t.slice(0, 2) : "09";
    const minuteVal = t && /^\d{2}:\d{2}/.test(t) ? t.slice(3, 5) : "00";
    return { dateVal, hourVal, minuteVal };
  };

  const init = parseDraft(current);
  const [draftDate, setDraftDate] = useState(init.dateVal);
  const [draftHour, setDraftHour] = useState(init.hourVal);
  const [draftMinute, setDraftMinute] = useState(init.minuteVal);

  const handleOpen = () => {
    if (!open) {
      const next = parseDraft(current);
      setDraftDate(next.dateVal);
      setDraftHour(next.hourVal);
      setDraftMinute(next.minuteVal);
    }
    setOpen((prev) => !prev);
  };

  return (
    <span className="peebee-dt-wrapper">
      {name ? <input type="hidden" name={name} value={current} /> : null}
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        data-state={open ? "open" : "closed"}
        data-placeholder={!current || undefined}
        data-testid={dataTestId}
        className={`peebee-dt-trigger ${className}`}
        onClick={handleOpen}
      >
        <CalendarDays size={16} className="peebee-dt-leading-icon" aria-hidden />
        <span className="peebee-dt-value">{current ? formatDateTimeDisplay(current) : placeholder}</span>
        <ChevronDown size={16} className="peebee-dt-chevron" aria-hidden />
      </button>
      {open && typeof document !== "undefined"
        ? createPortal(
            <>
              <div className="peebee-dt-scrim" aria-hidden="true" onClick={close} />
              <div
                ref={panelRef}
                id={dialogId}
                role="dialog"
                aria-modal="false"
                aria-label={ariaLabel ?? placeholder}
                className="peebee-dt-panel peebee-dt-panel--datetime"
                style={style}
              >
                <div className="peebee-dt-sheet-head">
                  <span className="peebee-dt-sheet-title">{ariaLabel ?? placeholder}</span>
                  <button type="button" className="peebee-dt-icon-btn" aria-label="Close" onClick={close}>
                    <X size={18} aria-hidden />
                  </button>
                </div>
                <div className="peebee-dt-scroll">
                  <CalendarGrid
                    value={draftDate}
                    min={min?.slice(0, 10)}
                    max={max?.slice(0, 10)}
                    onSelect={(iso) => setDraftDate(iso)}
                  />
                  <TimeColumns
                    hour={draftHour}
                    minute={draftMinute}
                    minuteStep={stepMinutes}
                    onPickHour={(h) => setDraftHour(h)}
                    onPickMinute={(m) => setDraftMinute(m)}
                  />
                </div>
                <div className="peebee-dt-footer">
                  {canClear && current ? (
                    <button
                      type="button"
                      className="peebee-dt-ghost-btn"
                      onClick={() => {
                        commit("");
                        close();
                        triggerRef.current?.focus();
                      }}
                    >
                      Clear
                    </button>
                  ) : <span />}
                  <button
                    type="button"
                    className="peebee-dt-apply-btn"
                    onClick={() => {
                      commit(`${draftDate}T${draftHour}:${draftMinute}`);
                      close();
                      triggerRef.current?.focus();
                    }}
                  >
                    Apply
                  </button>
                </div>
              </div>
            </>,
            document.body,
          )
        : null}
    </span>
  );
}
