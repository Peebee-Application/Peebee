/** Draft and schedule helpers for the Fix post-a-job flow. Progress survives leaving the page. */

import type {
  SubservicePrompt,
  WorkBoostTier,
  WorkPartsPolicy,
  WorkSiteUtilities,
  WorkVehicleSpec,
} from "@peebee/shared";
import { newIdempotencyKey } from "../components/work/work-utils";
import {
  clusterOfHour,
  dayKey,
  hourlySlots,
  slotOpen,
  whenDays,
  type TimeCluster,
  type WhenSlot,
} from "./when-slots";

export type FixBand = TimeCluster;
export type FixDraft = {
  tradeId: string;
  subserviceGroup: "urgent" | "planned";
  subserviceId: string | null;
  answers: Record<string, string>;
  subserviceAnswers: Record<string, string | string[]>;
  vehicle: WorkVehicleSpec | null;
  partsPolicy: WorkPartsPolicy | null;
  utilities: WorkSiteUtilities;
  accessNotes: string;
  calloutGuarantee: boolean;
  boostTier: WorkBoostTier;
  urgentBonusUgx: number;
  note: string;
  placeId: string | null;
  placeLabel: string;
  address: string;
  area: string;
  lat: number | null;
  lng: number | null;
  when: "asap" | "later";
  /** Local "YYYY-MM-DDTHH:mm" slot id from WhenSheet, or null for ASAP. */
  slotId: string | null;
  step: 1 | 2 | 3;
  idempotencyKey: string;
  photoDataUrl: string | null;
  voiceDataUrl: string | null;
};

const KEY = "peebee.fix.draft.v2";

export function emptyDraft(tradeId: string): FixDraft {
  return {
    tradeId,
    subserviceGroup: tradeId === "mechanic" ? "urgent" : "planned",
    subserviceId: null,
    answers: {},
    subserviceAnswers: {},
    vehicle: null,
    partsPolicy: tradeId === "mechanic" ? "pro_supplies" : null,
    utilities: { water: "customer", power: "customer" },
    accessNotes: "",
    calloutGuarantee: false,
    boostTier: "none",
    urgentBonusUgx: 0,
    note: "",
    placeId: null,
    placeLabel: "",
    address: "",
    area: "",
    lat: null,
    lng: null,
    when: "asap",
    slotId: null,
    step: 1,
    idempotencyKey: newIdempotencyKey(),
    photoDataUrl: null,
    voiceDataUrl: null,
  };
}

export function loadDraft(tradeId: string): FixDraft {
  if (typeof window === "undefined") return emptyDraft(tradeId);
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return emptyDraft(tradeId);
    const parsed = JSON.parse(raw) as Partial<FixDraft>;
    if (parsed.tradeId !== tradeId) return emptyDraft(tradeId);
    const slotId = typeof parsed.slotId === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(parsed.slotId) ? parsed.slotId : null;
    const when = parsed.when === "later" && slotId ? "later" : "asap";
    return {
      ...emptyDraft(tradeId),
      ...parsed,
      tradeId,
      answers: parsed.answers ?? {},
      subserviceAnswers: parsed.subserviceAnswers ?? {},
      utilities: parsed.utilities ?? { water: "customer", power: "customer" },
      when,
      slotId: when === "later" ? slotId : null,
    };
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

export function subservicePromptsReady(
  prompts: SubservicePrompt[] | undefined,
  subserviceAnswers: Record<string, string | string[]>,
): boolean {
  if (!prompts || prompts.length === 0) return true;
  return prompts.every((p) => {
    const v = subserviceAnswers[p.id];
    return Array.isArray(v) ? v.length > 0 : typeof v === "string" && v.length > 0;
  });
}

export const dayId = dayKey;

export function fixDays(now = new Date(), maxAdvanceDays = 30): Date[] {
  return whenDays(now, maxAdvanceDays, 6);
}

/** Resolve a stored "YYYY-MM-DDTHH:mm" slot id back to a WhenSlot. */
export function fixSlotById(slotId: string | null): WhenSlot | null {
  if (!slotId || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(slotId)) return null;
  const day = slotId.slice(0, 10);
  const hit = hourlySlots(day).find((s) => s.id === slotId);
  if (hit) return hit;
  const startsAt = new Date(`${slotId}:00`);
  if (Number.isNaN(startsAt.getTime())) return null;
  const hour = startsAt.getHours();
  const minute = startsAt.getMinutes();
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    id: slotId,
    hour,
    minute,
    label: `${hour}:${pad(minute)} – ${hour + 1}:${pad(minute)}`,
    startsAt,
  };
}

export function fixTimeBand(slot: Pick<WhenSlot, "hour"> | null): "asap" | FixBand {
  return slot ? clusterOfHour(slot.hour) : "asap";
}

/** Human-readable en-UG label <= 80 chars for the Fix API payload and review step. */
export function fixScheduledLabel(startsAt: Date): string {
  const date = startsAt.toLocaleDateString("en-UG", { weekday: "short", day: "numeric", month: "short" });
  const hm = `${startsAt.getHours()}:${String(startsAt.getMinutes()).padStart(2, "0")}`;
  return `${date}, ${hm}`.slice(0, 80);
}

export function answersReady(questionIds: string[], answers: Record<string, string>): boolean {
  return questionIds.every((id) => Boolean(answers[id]));
}

export function placeReady(draft: Pick<FixDraft, "address" | "lat" | "lng">): boolean {
  return draft.address.trim().length >= 3 && draft.lat != null && draft.lng != null;
}

export function whenReady(
  draft: Pick<FixDraft, "when" | "slotId">,
  now = new Date(),
  minLeadMinutes = 30,
  maxAdvanceDays = 30,
): boolean {
  if (draft.when === "asap") return true;
  const slot = fixSlotById(draft.slotId);
  if (!slot) return false;
  if (!slotOpen(slot, now, minLeadMinutes)) return false;
  const minutesAhead = (slot.startsAt.getTime() - now.getTime()) / 60_000;
  return minutesAhead <= maxAdvanceDays * 1440;
}
