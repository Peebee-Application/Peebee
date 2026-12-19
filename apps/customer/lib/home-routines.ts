import type { HomeHistoryEntry, HomePersonalizationSettings } from "@peebee/shared";
export type Routine = { destination: string; day: number; minutes: number };
export type Choices = { saved?: Routine; skip?: string; blocked?: string[] };
export const minutes = (d: Date) => d.getHours() * 60 + d.getMinutes();
export const normalizePlace = (s: string) =>
  s.trim().toLowerCase().replace(/\s+/g, " ");
export const tripDate = (s: string) =>
  new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s : s.replace(" ", "T") + "Z");
export function matches(r: Routine, now: Date) {
  return now.getDay() === r.day && Math.abs(minutes(now) - r.minutes) <= 60;
}
export function routineForHome(
  now: Date,
  history: HomeHistoryEntry[],
  choices: Choices,
  rules: HomePersonalizationSettings,
  personalize: boolean,
) {
  if (!rules.rideSuggestions) return;
  const past = personalize && rules.historyEnabled ? history : [];
  return repeatRide(now, past, choices, rules.routineMinTrips, rules.historyDays);
}
export function repeatRide(
  now: Date,
  history: HomeHistoryEntry[],
  choices: Choices,
  threshold: number,
  days: number,
) {
  if (choices.skip === now.toDateString()) return;
  if (choices.saved && matches(choices.saved, now)) return choices.saved;
  const groups = new Map<string, Set<string>>();
  for (const h of history) {
    if (h.kind !== "ride" || !h.destination?.trim()) continue;
    const at = tripDate(h.createdAt),
      age = now.getTime() - at.getTime();
    const r = {
      destination: h.destination,
      day: at.getDay(),
      minutes: minutes(at),
    };
    if (
      !(age > 0 && age <= days * 86400000) ||
      !matches(r, now) ||
      at.toDateString() === now.toDateString()
    )
      continue;
    const key = normalizePlace(h.destination);
    if (choices.blocked?.includes(key)) continue;
    const dates = groups.get(key) ?? new Set<string>();
    dates.add(at.toDateString());
    groups.set(key, dates);
    if (dates.size >= Math.max(3, threshold)) return r;
  }
}
export function countRide(
  scope: string,
  event: "impressions" | "taps" | "dismissals" | "completions",
) {
  try {
    const key = scope + ":counts:" + event;
    localStorage.setItem(
      key,
      String(Number(localStorage.getItem(key) || 0) + 1),
    );
  } catch {}
}
