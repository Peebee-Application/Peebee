/** Neutral day/slot/cluster helpers for the shared booking picker across Fix, Laundry, and Clean. */

export type TimeCluster = "morning" | "afternoon" | "evening";

export const DEFAULT_FIRST_HOUR = 8;
export const DEFAULT_LAST_HOUR = 20;
export const DEFAULT_SLOT_MINUTES = 60;

export type WhenSlot = {
  id: string;
  hour: number;
  minute: number;
  label: string;
  startsAt: Date;
};

export type WhenSlotConfig = {
  startHour?: number;
  endHour?: number;
  slotMinutes?: number;
};

const pad = (n: number) => String(n).padStart(2, "0");

/** Morning is before 12:00, afternoon is 12:00–16:00, evening is 16:00 onwards. */
export const clusterOfHour = (hour: number): TimeCluster => (hour < 12 ? "morning" : hour < 16 ? "afternoon" : "evening");

export const clusterOfDate = (d: Date): TimeCluster => clusterOfHour(d.getHours() + d.getMinutes() / 60);

export const dayKey = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Today and the days after it, up to the booking horizon (capped to maxDays chips, default 6). */
export function whenDays(now: Date, maxAdvanceDays: number, maxDays = 6): Date[] {
  const count = Math.max(1, Math.min(maxDays, Math.floor(maxAdvanceDays) + 1));
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(now);
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + i);
    return d;
  });
}

/** Build time slots for one local day ("YYYY-MM-DD") from open hours and slot length in minutes. */
export function buildDaySlots(day: string, config?: WhenSlotConfig): WhenSlot[] {
  const startHour = config?.startHour ?? DEFAULT_FIRST_HOUR;
  const endHour = config?.endHour ?? DEFAULT_LAST_HOUR;
  const slotMinutes = Math.max(15, config?.slotMinutes ?? DEFAULT_SLOT_MINUTES);
  const out: WhenSlot[] = [];
  for (let m = startHour * 60; m + slotMinutes <= endHour * 60; m += slotMinutes) {
    const hour = Math.floor(m / 60);
    const minute = m % 60;
    const end = m + slotMinutes;
    const hm = `${pad(hour)}:${pad(minute)}`;
    out.push({
      id: `${day}T${hm}`,
      hour,
      minute,
      label: `${hour}:${pad(minute)} – ${Math.floor(end / 60)}:${pad(end % 60)}`,
      startsAt: new Date(`${day}T${hm}:00`),
    });
  }
  return out;
}

/** Hourly slots for one day, 8:00 to 20:00. */
export function hourlySlots(day: string): WhenSlot[] {
  return buildDaySlots(day, { startHour: DEFAULT_FIRST_HOUR, endHour: DEFAULT_LAST_HOUR, slotMinutes: 60 });
}

/** A slot is bookable once it is further away than the minimum lead time. */
export const slotOpen = (s: { startsAt: Date }, now: Date, minLeadMinutes: number): boolean =>
  (s.startsAt.getTime() - now.getTime()) / 60_000 > minLeadMinutes;

/** "Thu 3 · 9:00" */
export function slotPillLabel(startsAt: Date): string {
  const wd = startsAt.toLocaleDateString("en-UG", { weekday: "short" });
  return `${wd} ${startsAt.getDate()} · ${startsAt.getHours()}:${pad(startsAt.getMinutes())}`;
}

/** "Today · 9:00" for today, otherwise "Thu 3 · 9:00". */
export function slotWhenLabel(startsAt: Date, now = new Date()): string {
  if (startsAt.toDateString() === now.toDateString()) {
    return `Today · ${startsAt.getHours()}:${pad(startsAt.getMinutes())}`;
  }
  return slotPillLabel(startsAt);
}
