/** Same published 1–240 whole-minute range as the seller menu editor. */
export function foodPrepMinutes(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 240 ? value : null;
}
export function foodPrepLabel(value: unknown): string | null {
  const minutes = foodPrepMinutes(value);
  return minutes === null ? null : `Est. ${minutes} min prep`;
}
export function isQuickFoodPrep(value: unknown, maxMinutes: number): boolean {
  const minutes = foodPrepMinutes(value);
  return minutes !== null && Number.isFinite(maxMinutes) && minutes <= maxMinutes;
}
