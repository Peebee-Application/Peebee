/** Draft and schedule helpers for the Fix post-a-job flow. Progress survives leaving the page. */

import { newIdempotencyKey } from "../components/work/work-utils";

export type FixBand = "morning" | "afternoon" | "evening";
export type FixDraft = {
  tradeId: string;
  answers: Record<string, string>;
  note: string;
  placeId: string | null;
  placeLabel: string;
  address: string;
  area: string;
  lat: number | null;
  lng: number | null;
  when: "asap" | "later";
  day: string;
  band: "" | FixBand;
  step: 1 | 2 | 3;
  idempotencyKey: string;
  photoDataUrl: string | null;
  voiceDataUrl: string | null;
};

const KEY = "peebee.fix.draft.v1";
const BAND_HOUR: Record<FixBand, number> = { morning: 8, afternoon: 13, evening: 17 };

export function emptyDraft(tradeId: string): FixDraft {
  return {
    tradeId, answers: {}, note: "", placeId: null, placeLabel: "", address: "", area: "", lat: null, lng: null,
    when: "asap", day: dayId(new Date()), band: "", step: 1, idempotencyKey: newIdempotencyKey(), photoDataUrl: null, voiceDataUrl: null,
  };
}

export function loadDraft(tradeId: string): FixDraft {
  if (typeof window === "undefined") return emptyDraft(tradeId);
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return emptyDraft(tradeId);
    const parsed = JSON.parse(raw) as Partial<FixDraft>;
    if (parsed.tradeId !== tradeId) return emptyDraft(tradeId);
    return { ...emptyDraft(tradeId), ...parsed, tradeId, answers: parsed.answers ?? {} };
  } catch {
    return emptyDraft(tradeId);
  }
}

export function saveDraft(draft: FixDraft): void {
  if (typeof window === "undefined") return;
  try { window.localStorage.setItem(KEY, JSON.stringify(draft)); } catch { /* a full disk must not block the flow */ }
}

export function clearDraft(): void {
  if (typeof window === "undefined") return;
  try { window.localStorage.removeItem(KEY); } catch { /* ignore */ }
}

export function dayId(date: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

export function dayChoices(now = new Date(), count = 4): { id: string; name: string; num: string }[] {
  return Array.from({ length: count }, (_, i) => {
    const date = new Date(now);
    date.setDate(now.getDate() + i);
    const name = i === 0 ? "Today" : date.toLocaleDateString("en-UG", { weekday: "short" });
    return { id: dayId(date), name, num: String(date.getDate()) };
  });
}

export function scheduledInstant(day: string, band: FixBand): Date {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(year || 1970, (month || 1) - 1, date || 1, BAND_HOUR[band], 0, 0, 0);
}

export function scheduledLabel(day: string, band: FixBand): string {
  const when = scheduledInstant(day, band);
  const date = when.toLocaleDateString("en-UG", { weekday: "short", day: "numeric", month: "short" });
  return `${date}, ${band}`;
}

export function answersReady(questionIds: string[], answers: Record<string, string>): boolean {
  return questionIds.every((id) => Boolean(answers[id]));
}

export function placeReady(draft: Pick<FixDraft, "address" | "lat" | "lng">): boolean {
  return draft.address.trim().length >= 3 && draft.lat != null && draft.lng != null;
}

export function whenReady(draft: Pick<FixDraft, "when" | "day" | "band">, now = new Date()): boolean {
  if (draft.when === "asap") return true;
  if (!draft.day || !draft.band) return false;
  return scheduledInstant(draft.day, draft.band).getTime() > now.getTime() - 30 * 60_000;
}
