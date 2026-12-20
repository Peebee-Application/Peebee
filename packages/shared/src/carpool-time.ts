/** Rideshare dates are Uganda service dates, not the browser's or server's date. */
export const CARPOOL_TIME_ZONE = "Africa/Kampala";
const DAY_MS = 86_400_000;
const KAMPALA_OFFSET_MS = 3 * 3_600_000;

export function kampalaCarpoolDate(now = new Date()): string {
  return new Date(now.getTime() + KAMPALA_OFFSET_MS).toISOString().slice(0, 10);
}

export function carpoolDayBounds(day: string): { start: Date; end: Date } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const midnight = new Date(`${day}T00:00:00Z`);
  if (!Number.isFinite(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== day) return null;
  const start = midnight.getTime() - KAMPALA_OFFSET_MS;
  return { start: new Date(start), end: new Date(start + DAY_MS) };
}

export function formatCarpoolDeparture(departAt: string): string {
  return new Date(departAt).toLocaleString("en-UG", {
    dateStyle: "medium", timeStyle: "short", timeZone: CARPOOL_TIME_ZONE,
  });
}
