export const DEFAULT_STAY_SETTINGS = { catalogueEnabled: false, hostFeeBps: 700, sandboxCheckoutEnabled: false, checkoutHoldMinutes: 10 };
export type StaySettings = typeof DEFAULT_STAY_SETTINGS;
export const STAY_AREAS = ["Entebbe", "Kampala", "Jinja", "Mukono", "Wakiso", "Mbarara", "Fort Portal", "Gulu"] as const;
export type StayArea = typeof STAY_AREAS[number];
export type StayExtra = { label: string; unit: "booking" | "hour" | "night" | "guest"; priceUgx: number };
export type StayListingInput = {
  title: string; area: StayArea; capacity: number; hourlyUgx: number | null; nightlyUgx: number | null;
  minimumHours: number; checkIn: string; checkOut: string; bufferMinutes: number;
  weeklyDiscountPercent: number; monthlyDiscountPercent: number; extras: StayExtra[];
};
export type StayListing = StayListingInput & { id: string };
export type HostStayListing = StayListing & { status: "draft" | "published" };
export type StaySelection = {
  mode: "hourly" | "nightly"; arrival: string; departure: string; time?: string; hours?: number;
  guests: number; extras: number[];
};
export type StayQuote = { startsAt: number; endsAt: number; lines: { label: string; amountUgx: number }[]; totalUgx: number };

export type StayBlock = { id: string; startsAt: number; endsAt: number };
export type StayBlockInput = { startDate: string; startTime: string; endDate: string; endTime: string };

export type StayCheckoutRequest = { requestKey: string; selection: StaySelection; acceptedAmountUgx: number };
export type StayCheckoutTarget = {
  kind: "stay";
  id: string;
  title: string;
  quote: StayQuote;
  currency: "UGX";
  holdUntil: number;
  status: "held" | "expired" | "released" | "confirmed";
  paymentAvailable: boolean;
};

export const isStayCheckoutId = (id: string) => /^staybk_[0-9a-f]{20}$/.test(id);

/** Strict Uganda wall-clock time. EAT is UTC+3 year-round. */
export function stayEatInstant(date: string, time: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const utc = new Date(`${date}T${time}:00Z`);
  return Number.isFinite(utc.getTime()) && utc.toISOString().slice(0, 10) === date
    ? utc.getTime() - 3 * 3_600_000 : null;
}

const hour = 3_600_000;
const day = 24 * hour;

export function quoteStayWindow(listing: StayListingInput, selection: StaySelection, now: number): StayQuote | null {
  const hourly = selection.mode === "hourly";
  const rate = hourly ? listing.hourlyUgx : listing.nightlyUgx;
  if (!rate || selection.guests < 1 || selection.guests > listing.capacity) return null;
  const startsAt = stayEatInstant(selection.arrival, hourly ? selection.time ?? "" : listing.checkIn);
  const end = hourly
    ? startsAt == null ? null : startsAt + (selection.hours ?? 0) * hour
    : stayEatInstant(selection.departure, listing.checkOut);
  if (startsAt == null || end == null || startsAt <= now || startsAt >= end) return null;
  const midnightIn = stayEatInstant(selection.arrival, "00:00");
  const midnightOut = stayEatInstant(selection.departure, "00:00");
  const units = hourly ? selection.hours ?? 0 : midnightIn != null && midnightOut != null ? (midnightOut - midnightIn) / day : 0;
  if (!Number.isInteger(units) || units < (hourly ? listing.minimumHours : 1) || units > (hourly ? 24 : 90)) return null;

  const subtotal = units * rate;
  const lines = [{ label: `${units} ${hourly ? "hour" : "night"}${units === 1 ? "" : "s"}`, amountUgx: subtotal }];
  const discount = hourly ? 0 : units >= 30 ? listing.monthlyDiscountPercent : units >= 7 ? listing.weeklyDiscountPercent : 0;
  if (discount) lines.push({ label: units >= 30 ? "Monthly discount" : "Weekly discount", amountUgx: -Math.round(subtotal * discount / 100) });
  for (const index of new Set(selection.extras)) {
    const item = listing.extras[index];
    if (!item || (item.unit === "night" && hourly) || (item.unit === "hour" && !hourly)) return null;
    lines.push({ label: item.label, amountUgx: item.priceUgx * (item.unit === "guest" ? selection.guests : item.unit === "booking" ? 1 : units) });
  }
  return { startsAt, endsAt: end, lines, totalUgx: lines.reduce((sum, line) => sum + line.amountUgx, 0) };
}
