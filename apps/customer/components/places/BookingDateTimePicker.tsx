"use client";

import { CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { Select } from "@peebee/shared/select";
import { toLocalInput } from "../../lib/ride-home";
import { dayKey } from "../../lib/when-slots";

const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const two = (value: number) => String(value).padStart(2, "0");
const monthOf = (day: string) => new Date(`${day.slice(0, 7)}-01T12:00`);
const localDay = (day: string) => new Date(`${day}T12:00`);
const dateLabel = (day: string) => localDay(day).toLocaleDateString("en-UG", { weekday: "long", month: "long", day: "numeric", year: "numeric" });

export function BookingCalendar({ value, min, max, onPick, isAvailable, quickNavigate = false }: {
  value: string;
  min: string;
  max?: string;
  onPick: (day: string) => void;
  isAvailable?: (day: string) => boolean;
  quickNavigate?: boolean;
}) {
  const [month, setMonth] = useState(() => monthOf(value || min));
  const [yearText, setYearText] = useState(() => String(monthOf(value || min).getFullYear()));
  const yearMin=Number(min.slice(0,4));
  const yearMax=Number(max?.slice(0,4)??"9999");
  const moveTo=(date:Date)=>{setMonth(date);setYearText(String(date.getFullYear()));};
  const pickYear=(next:number)=>{
    if(!Number.isInteger(next)||next<yearMin||next>yearMax){setYearText(String(month.getFullYear()));return;}
    const wanted=`${next}-${two(month.getMonth()+1)}`;
    const first=min.slice(0,7), last=max?.slice(0,7);
    moveTo(monthOf(wanted<first?first:last&&wanted>last?last:wanted));
  };
  const jumpYear=()=>{if(/^\d{4}$/.test(yearText))pickYear(Number(yearText));else setYearText(String(month.getFullYear()));};
  const shift = (amount: number) => new Date(month.getFullYear(), month.getMonth() + amount, 1, 12);
  const monthKey = (date: Date) => dayKey(date).slice(0, 7);
  const blanks = (month.getDay() + 6) % 7;
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  return (
    <section className="booking-calendar" aria-label="Choose a date">
      <div className="booking-calendar-heading">
        <button type="button" aria-label="Previous month" disabled={monthKey(shift(-1)) < min.slice(0, 7)} onClick={() => moveTo(shift(-1))}><ChevronLeft size={18} aria-hidden /></button>
        <strong aria-live="polite">{month.toLocaleDateString("en-UG", { month: "long", year: "numeric" })}</strong>
        <button type="button" aria-label="Next month" disabled={!!max && monthKey(shift(1)) > max.slice(0, 7)} onClick={() => moveTo(shift(1))}><ChevronRight size={18} aria-hidden /></button>
      </div>
      {quickNavigate&&<div className="booking-calendar-jump" role="group" aria-label="Jump to a month and year">
        <BookingDropdown label="Month" value={two(month.getMonth()+1)} options={Array.from({length:12},(_,i)=>{
          const id=two(i+1), key=`${month.getFullYear()}-${id}`;
          return {id,label:new Date(2000,i,1,12).toLocaleDateString("en-UG",{month:"long"}),disabled:key<min.slice(0,7)||!!max&&key>max.slice(0,7)};
        })} onChange={next=>moveTo(monthOf(`${month.getFullYear()}-${next}`))}/>
        <label className="booking-year-field"><span>Year</span><input aria-label="Calendar year" title={`Enter a year between ${yearMin} and ${yearMax}`} inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={yearText} onChange={event=>setYearText(event.target.value.replace(/[^0-9]/g,"").slice(0,4))} onBlur={jumpYear} onKeyDown={event=>{if(event.key==="Enter"){event.preventDefault();jumpYear();event.currentTarget.blur();}}}/></label>
        <div className="booking-year-shortcuts" role="group" aria-label="Year shortcuts">
          <button type="button" className="booking-year-step" aria-label="Ten years earlier" disabled={month.getFullYear()<=yearMin} onClick={()=>pickYear(Math.max(yearMin,month.getFullYear()-10))}>−10 years</button>
          <Select aria-label="Choose year from list" value={String(month.getFullYear())} onValueChange={next=>pickYear(Number(next))} sizing="stretch" displayValue="Year list" className="booking-year-select">
            {Array.from({length:Math.min(1000,yearMax-yearMin+1)},(_,index)=>yearMin+index).map(year=><option key={year} value={String(year)}>{year}</option>)}
          </Select>
          <button type="button" className="booking-year-step" aria-label="Ten years later" disabled={month.getFullYear()>=yearMax} onClick={()=>pickYear(Math.min(yearMax,month.getFullYear()+10))}>+10 years</button>
        </div>
      </div>}
      <div className="booking-calendar-grid">
        {weekdays.map((day) => <span key={day} className="booking-calendar-weekday">{day}</span>)}
        {Array.from({ length: blanks }, (_, index) => <span key={`blank-${index}`} aria-hidden />)}
        {Array.from({ length: days }, (_, index) => {
          const day = `${monthKey(month)}-${two(index + 1)}`;
          const disabled = day < min || (!!max && day > max) || isAvailable?.(day) === false;
          return <button type="button" key={day} aria-label={dateLabel(day)} aria-pressed={day === value}
            disabled={disabled} onClick={() => onPick(day)}>{index + 1}</button>;
        })}
      </div>
    </section>
  );
}

export function BookingDropdown<T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: { id: T; label: string; disabled?: boolean }[];
  onChange: (value: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const chosen = options.find((option) => option.id === value);
  return (
    <div className="booking-select" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }} onKeyDown={(event) => {
      if (event.key === "Escape" && open) {
        event.stopPropagation();
        setOpen(false);
        event.currentTarget.querySelector("button")?.focus();
      }
    }}>
      <button type="button" className="booking-select-trigger" aria-expanded={open} aria-controls={id}
        aria-label={`${label}: ${chosen?.label ?? "Choose"}`} onClick={() => setOpen(!open)}>
        <span>{label}</span><strong>{chosen?.label ?? "Choose"}</strong><ChevronDown size={16} aria-hidden />
      </button>
      {open ? <div id={id} className="booking-select-options" role="group" aria-label={label}>
        {options.map((option) => (
          <button type="button" key={option.id} disabled={option.disabled} aria-pressed={option.id === value} onClick={(event) => {
            onChange(option.id);
            setOpen(false);
            event.currentTarget.closest(".booking-select")?.querySelector("button")?.focus();
          }}>
            {option.label}{option.id === value ? <Check size={16} aria-hidden /> : null}
          </button>
        ))}
      </div> : null}
    </div>
  );
}

export function BookingPickerDisclosure({ label, summary, children }: { label: string; summary?: string; children: ReactNode }) {
  return (
    <details className="booking-picker-disclosure">
      <summary className="booking-select-trigger"><CalendarDays size={18} aria-hidden /><span>{label}</span>{summary ? <strong>{summary}</strong> : null}<ChevronDown size={16} aria-hidden /></summary>
      <div className="booking-picker-body">{children}</div>
    </details>
  );
}

export function BookingDateTimePicker({ label = "Pick a date and time", value, min, max, initial, quickNavigate = false, onChange }: {
  label?: string;
  value: string | null;
  min?: string;
  max?: string;
  initial?: string;
  quickNavigate?: boolean;
  onChange: (value: string) => void;
}) {
  const [defaultLower] = useState(() => toLocalInput(new Date(Date.now() + 59_999)));
  const lower = min ?? defaultLower;
  const candidate = value ?? initial;
  const defaultValue = candidate && candidate >= lower && (!max || candidate <= max) ? candidate : lower;
  const [draft, setDraft] = useState(defaultValue);
  const [day, time] = draft.split("T");
  const [hour, minute] = time.split(":");
  const available = (date: string, h: string, m: string) => {
    const candidate = `${date}T${h}:${m}`;
    return candidate >= lower && (!max || candidate <= max)
      && toLocalInput(new Date(candidate)) === candidate;
  };
  const hours = Array.from({ length: 24 }, (_, index) => two(index));
  const minutes = Array.from({ length: 60 }, (_, index) => two(index));
  function pickDay(date: string) {
    if (available(date, hour, minute)) return setDraft(`${date}T${time}`);
    const firstHour = hours.find((h) => minutes.some((m) => available(date, h, m)));
    const firstMinute = firstHour && minutes.find((m) => available(date, firstHour, m));
    if (firstHour && firstMinute) setDraft(`${date}T${firstHour}:${firstMinute}`);
  }
  const selectedSummary = value ? new Date(value).toLocaleString("en-UG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }) : undefined;

  return (
    <BookingPickerDisclosure label={label} summary={selectedSummary}>
      <BookingCalendar value={day} min={lower.slice(0, 10)} max={max?.slice(0, 10)} onPick={pickDay} quickNavigate={quickNavigate}/>
      <div className="booking-clock" aria-label="Choose a time">
        <BookingDropdown label="Hour" value={hour} options={hours.map((h) => ({ id: h, label: h, disabled: !minutes.some((m) => available(day, h, m)) }))}
          onChange={(h) => {
            const next = available(day, h, minute) ? minute : minutes.find((m) => available(day, h, m));
            if (next) setDraft(`${day}T${h}:${next}`);
          }} />
        <BookingDropdown label="Minute" value={minute} options={minutes.map((m) => ({ id: m, label: m, disabled: !available(day, hour, m) }))}
          onChange={(m) => setDraft(`${day}T${hour}:${m}`)} />
      </div>
      <button type="button" className="booking-time-apply" disabled={!available(day, hour, minute)} onClick={(event) => {
        onChange(draft);
        const panel = event.currentTarget.closest("details");
        if (panel) { panel.open = false; panel.querySelector("summary")?.focus(); }
      }}>Use this time</button>
    </BookingPickerDisclosure>
  );
}
