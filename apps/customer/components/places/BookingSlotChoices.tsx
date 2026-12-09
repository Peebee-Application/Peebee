"use client";

import { useState } from "react";
import { buildDaySlots, dayKey, slotOpen, type WhenSlot, type WhenSlotConfig } from "../../lib/when-slots";
import { BookingCalendar, BookingPickerDisclosure } from "./BookingDateTimePicker";

/** For services whose availability is expressed as discrete slots. */
export function BookingSlotChoices({ id, days, minLeadMinutes, nowSub, nowOpen = true, slotConfig, chosen, onNow, onPick }: {
  id: string;
  days: Date[];
  minLeadMinutes: number;
  nowSub: string;
  nowOpen?: boolean;
  slotConfig?: WhenSlotConfig;
  chosen: WhenSlot | null;
  onNow: () => void;
  onPick: (slot: WhenSlot) => void;
}) {
  const now = new Date();
  const [selectedDay, setSelectedDay] = useState(() => chosen ? dayKey(chosen.startsAt) : "");
  const availableDays = days.map((date) => dayKey(date));
  const availableSlots = (day: string) => buildDaySlots(day, slotConfig).filter((slot) => slotOpen(slot, now, minLeadMinutes));
  const firstAvailable = availableDays.find((day) => availableSlots(day).length > 0);
  const day = availableDays.includes(selectedDay) && availableSlots(selectedDay).length > 0 ? selectedDay : firstAvailable;
  const slots = day ? availableSlots(day) : [];
  return (
    <div id={id} className="space-y-2">
      <div className="booking-time-row" role="group" aria-label="Quick times">
        <button type="button" className={`ride-chip booking-time-pill ${!chosen && nowOpen ? "is-on" : ""}`}
          disabled={!nowOpen} aria-pressed={!chosen && nowOpen} aria-label={`Now, ${nowSub}`} onClick={onNow}>Now</button>
        {slots.slice(0, 2).map((slot) => (
          <button type="button" key={slot.id} className={`ride-chip booking-time-pill ${chosen?.id === slot.id ? "is-on" : ""}`}
            aria-pressed={chosen?.id === slot.id} onClick={() => onPick(slot)}>
            {slot.startsAt.toLocaleDateString("en-UG", { weekday: "short" })} · {slot.label}
          </button>
        ))}
      </div>
      {day ? (
        <BookingPickerDisclosure label="Pick a date and time">
          <BookingCalendar value={day} min={availableDays[0]} max={availableDays.at(-1)}
            isAvailable={(date) => availableDays.includes(date) && availableSlots(date).length > 0} onPick={setSelectedDay} />
          <div className="booking-time-row" role="group" aria-label="Available times">
            {slots.map((slot) => (
              <button key={slot.id} type="button" className={`ride-chip booking-time-pill ${chosen?.id === slot.id ? "is-on" : ""}`}
                aria-pressed={chosen?.id === slot.id} onClick={() => onPick(slot)}>{slot.label}</button>
            ))}
          </div>
        </BookingPickerDisclosure>
      ) : <p className="text-sm text-ink-500">No scheduled times available.</p>}
    </div>
  );
}
