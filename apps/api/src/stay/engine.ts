import type { StayListingInput, StayQuote, StaySelection } from "@peebee/shared";
import { eatInstant } from "../lib/validation.js";

const hour = 3_600_000;
const day = 24 * hour;

export function stayQuote(listing: StayListingInput, selection: StaySelection, now: number): StayQuote | null {
  const hourly = selection.mode === "hourly";
  const rate = hourly ? listing.hourlyUgx : listing.nightlyUgx;
  if (!rate || selection.guests < 1 || selection.guests > listing.capacity) return null;
  const startsAt = eatInstant(selection.arrival, hourly ? selection.time ?? "" : listing.checkIn);
  const end = hourly
    ? startsAt == null ? null : startsAt + (selection.hours ?? 0) * hour
    : eatInstant(selection.departure, listing.checkOut);
  if (startsAt == null || end == null || startsAt <= now || startsAt >= end) return null;
  const midnightIn = eatInstant(selection.arrival, "00:00");
  const midnightOut = eatInstant(selection.departure, "00:00");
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

export function stayPayout(totalUgx: number, hostFeeBps: number) {
  const feeUgx = Math.round(totalUgx * hostFeeBps / 10_000);
  return { hostFeeBps, feeUgx, hostNetUgx: totalUgx - feeUgx };
}
