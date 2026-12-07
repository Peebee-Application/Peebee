/**
 * A store's weekly opening hours, as merchants set them and customers read them.
 * Stored on `stores.opening_hours_json` (migration 0190) as `{ "days": [Mon … Sun] }`,
 * each day `{ "open": "08:00", "close": "20:00" }` or `null` when closed all day.
 * Times are the store's local time: Uganda is UTC+3 all year, so no daylight saving.
 */
export type StoreDayHours = { open: string; close: string } | null;
export type StoreOpeningHours = { days: StoreDayHours[] };

export const STORE_WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
const SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const STORE_UTC_OFFSET_MINUTES = 180;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

const minutesOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** Reads stored hours; anything malformed counts as "no hours set" so the UI hides them. */
export function parseOpeningHours(value: unknown): StoreOpeningHours | null {
  let raw: unknown = value;
  if (typeof value === "string") {
    if (!value.trim()) return null;
    try { raw = JSON.parse(value); } catch { return null; }
  }
  if (!raw || typeof raw !== "object") return null;
  const days = (raw as { days?: unknown }).days;
  if (!Array.isArray(days) || days.length !== 7) return null;
  const out: StoreDayHours[] = [];
  for (const d of days) {
    if (d == null) { out.push(null); continue; }
    if (typeof d !== "object") return null;
    const { open, close } = d as { open?: unknown; close?: unknown };
    if (typeof open !== "string" || typeof close !== "string" || !TIME.test(open) || !TIME.test(close) || open === close) return null;
    out.push({ open, close });
  }
  return out.some(Boolean) ? { days: out } : null;
}

/** "8:00 AM", "12:30 PM". */
export function formatStoreTime(t: string): string {
  const m = minutesOf(t);
  const h = Math.floor(m / 60) % 24;
  const mm = String(m % 60).padStart(2, "0");
  return `${h % 12 === 0 ? 12 : h % 12}:${mm} ${h < 12 ? "AM" : "PM"}`;
}

/** Monday = 0 … Sunday = 6, and minutes since midnight, in store time. */
export function storeClock(now: Date = new Date()): { day: number; minutes: number } {
  const local = new Date(now.getTime() + STORE_UTC_OFFSET_MINUTES * 60_000);
  return { day: (local.getUTCDay() + 6) % 7, minutes: local.getUTCHours() * 60 + local.getUTCMinutes() };
}

export type StoreOpenState =
  | { open: true; closesAt: string }
  | { open: false; opensAt: string | null; opensDay: string | null };

/** Whether the hours say the store is open right now, and when that changes. A close before the open time runs past midnight. */
export function storeOpenState(hours: StoreOpeningHours, now: Date = new Date()): StoreOpenState {
  const { day, minutes } = storeClock(now);
  const today = hours.days[day];
  const yesterday = hours.days[(day + 6) % 7];
  if (yesterday && minutesOf(yesterday.close) < minutesOf(yesterday.open) && minutes < minutesOf(yesterday.close)) {
    return { open: true, closesAt: formatStoreTime(yesterday.close) };
  }
  if (today) {
    const o = minutesOf(today.open);
    const c = minutesOf(today.close);
    const overnight = c < o;
    if (minutes >= o && (overnight || minutes < c)) return { open: true, closesAt: formatStoreTime(today.close) };
    if (minutes < o) return { open: false, opensAt: formatStoreTime(today.open), opensDay: null };
  }
  for (let step = 1; step <= 7; step++) {
    const next = hours.days[(day + step) % 7];
    if (next) return { open: false, opensAt: formatStoreTime(next.open), opensDay: step === 1 ? "tomorrow" : STORE_WEEKDAYS[(day + step) % 7] };
  }
  return { open: false, opensAt: null, opensDay: null };
}

export type StoreHoursRow = { label: string; hours: string; today: boolean };

/** Consecutive days with the same hours share a row: "Mon – Sat 8:00 AM – 8:00 PM", "Sunday Closed". */
export function groupOpeningHours(hours: StoreOpeningHours, now: Date = new Date()): StoreHoursRow[] {
  const { day: todayIndex } = storeClock(now);
  const key = (d: StoreDayHours) => (d ? `${d.open}-${d.close}` : "closed");
  const rows: StoreHoursRow[] = [];
  let start = 0;
  for (let i = 1; i <= 7; i++) {
    if (i < 7 && key(hours.days[i]) === key(hours.days[start])) continue;
    const end = i - 1;
    const d = hours.days[start];
    rows.push({
      label: start === end ? STORE_WEEKDAYS[start] : `${SHORT[start]} – ${SHORT[end]}`,
      hours: d ? `${formatStoreTime(d.open)} – ${formatStoreTime(d.close)}` : "Closed",
      today: todayIndex >= start && todayIndex <= end,
    });
    start = i;
  }
  return rows;
}

/** "25–35 min", "30 min", or null when the merchant hasn't set a delivery time. */
export function formatDeliveryEta(min: unknown, max: unknown): string | null {
  const a = Number(min);
  const b = Number(max);
  const okA = min != null && Number.isFinite(a) && a > 0;
  const okB = max != null && Number.isFinite(b) && b > 0;
  if (okA && okB) return a === b ? `${a} min` : `${Math.min(a, b)}–${Math.max(a, b)} min`;
  if (okA) return `${a} min`;
  if (okB) return `Up to ${b} min`;
  return null;
}

/** The extra data the store details sheet shows (GET /v1/marketplace/stores/:id → `details`). Each part is null when hidden. */
export type StoreDetailsData = {
  sheet: boolean;
  opening_hours: StoreOpeningHours | null;
  delivery_eta: { min: number | null; max: number | null } | null;
  delivery_estimate: { fee: number; km: number } | null;
  rating: { average: number; count: number } | null;
  reviews: Array<{ id: string; name: string; rating: number; comment: string; created_at: string }>;
  follow: { enabled: true } | null;
};
