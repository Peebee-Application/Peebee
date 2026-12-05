/** Pure helpers for the Hire home: the dates pill, "My hires" progress, and filtering the nearby people list. */
import { hireCategoryKeywords, hireRoleKeywords, type TalentContractSummary, type TalentWorker } from "@peebee/shared";
import { shortUgx } from "./hive-home";
import { practiceWorkerPortrait } from "./practice-people";

export const HIRE_HOME = "/services/hire";

// ---- dates and length -------------------------------------------------------

export type HireLength = { id: string; n: string; unit: string; days: number; short: string };
export const HIRE_LENGTHS: HireLength[] = [
  { id: "1w", n: "1", unit: "week", days: 7, short: "1 wk" },
  { id: "2w", n: "2", unit: "weeks", days: 14, short: "2 wks" },
  { id: "1m", n: "1", unit: "month", days: 30, short: "1 mo" },
  { id: "3m", n: "3", unit: "months", days: 90, short: "3 mo" },
];

/** A start day (local YYYY-MM-DD) and how many days the hire lasts. */
export type HirePlan = { start: string; days: number };

const pad = (n: number) => String(n).padStart(2, "0");
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromKey = (k: string) => new Date(`${k}T12:00:00`);

export function defaultPlan(now: Date): HirePlan {
  const start = new Date(now);
  start.setDate(start.getDate() + 1);
  return { start: dayKey(start), days: 14 };
}

/** Today and the next days, for the start-day row. */
export function startDays(now: Date, count = 14): Date[] {
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(now);
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + i);
    return d;
  });
}

/** The last day of the hire: the start day counts as day one. */
export function planEnd(plan: HirePlan): Date {
  const d = fromKey(plan.start);
  d.setDate(d.getDate() + Math.max(1, plan.days) - 1);
  return d;
}

export function lengthShort(days: number): string {
  return HIRE_LENGTHS.find((l) => l.days === days)?.short ?? `${days} days`;
}

const dayMonth = (d: Date) => d.toLocaleDateString("en-UG", { day: "numeric", month: "short" });
const weekdayDayMonth = (d: Date) => d.toLocaleDateString("en-UG", { weekday: "short", day: "numeric", month: "short" });

/** "8 Dec · 2 wks", the pill on the search bar. */
export const planPill = (plan: HirePlan): string => `${dayMonth(fromKey(plan.start))} · ${lengthShort(plan.days)}`;
export const planStartLabel = (plan: HirePlan): string => weekdayDayMonth(fromKey(plan.start));
export const planEndLabel = (plan: HirePlan): string => weekdayDayMonth(planEnd(plan));

/** The query that carries the dates from the home to a person's profile and on to the post-a-job form. */
export function planQuery(plan: HirePlan): string {
  return `start=${plan.start}&days=${plan.days}`;
}

export function parsePlan(search: string): HirePlan | null {
  const q = new URLSearchParams(search);
  const start = q.get("start") ?? "";
  const days = Number(q.get("days"));
  if (!/^\d{4}-\d\d-\d\d$/.test(start) || !Number.isInteger(days) || days < 1 || days > 365) return null;
  return { start, days };
}

/** "Starts 8 Dec for 2 weeks." as the first line of a job description. */
export function planSentence(plan: HirePlan): string {
  const l = HIRE_LENGTHS.find((x) => x.days === plan.days);
  return `Starts ${dayMonth(fromKey(plan.start))} for ${l ? `${l.n} ${l.unit}` : `${plan.days} days`}.`;
}

export const workerHref = (id: string, plan?: HirePlan | null): string => `${HIRE_HOME}/workers/${encodeURIComponent(id)}${plan ? `?${planQuery(plan)}` : ""}`;

// ---- people list --------------------------------------------------------------

/** What the filter sheet can set. "kind" is one category or one role from the shared list. */
export type HireFilters = { kind: { type: "category"; id: string } | { type: "role"; role: string } | null; maxKm: number | null; maxRateUgx: number | null; verifiedOnly: boolean };
export const NO_FILTERS: HireFilters = { kind: null, maxKm: null, maxRateUgx: null, verifiedOnly: false };
export const DISTANCES = [2, 5, 10, 20];
export const RATE_CAPS = [30_000, 50_000, 100_000];

export function activeFilterCount(f: HireFilters): number {
  return [f.kind, f.maxKm, f.maxRateUgx, f.verifiedOnly || null].filter(Boolean).length;
}

const profileText = (w: TalentWorker) => ` ${[w.headline, w.bio, ...w.skills, ...w.categories].join(" ").toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
const hasWord = (text: string, word: string) => text.includes(` ${word}`);

/** Whether a profile looks like it offers the chosen kind of work. Best effort: profiles carry free text and admin categories, not the shared role list. */
export function matchesKind(w: TalentWorker, kind: HireFilters["kind"]): boolean {
  if (!kind) return true;
  const words = kind.type === "category" ? hireCategoryKeywords(kind.id) : hireRoleKeywords(kind.role);
  const text = profileText(w);
  return words.some((word) => hasWord(text, word));
}

/** Typed text: every word must appear at the start of a word in the person's name or profile text. */
export function matchesText(w: TalentWorker, text: string): boolean {
  const words = text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (!words.length) return true;
  const hay = ` ${w.name.toLowerCase().replace(/[^a-z0-9]+/g, " ")}${profileText(w)}`;
  return words.every((word) => hasWord(hay, word));
}

/** Only people who say they are available take part; the start date can't be checked against a calendar (there isn't one yet). */
export const isAvailable = (w: TalentWorker): boolean => w.availability === "available";

export function applyFilters(workers: TalentWorker[], f: HireFilters, text = ""): TalentWorker[] {
  return workers.filter((w) =>
    isAvailable(w) &&
    matchesText(w, text) &&
    matchesKind(w, f.kind) &&
    (f.maxKm == null || w.distanceKm == null || w.distanceKm <= f.maxKm) &&
    (f.maxRateUgx == null || w.rateType === "negotiable" || w.rateUgx <= f.maxRateUgx) &&
    (!f.verifiedOnly || w.verified));
}

export const distanceLabel = (km: number | null): string => (km == null ? "" : km < 1 ? "Under 1 km" : `${km.toFixed(1).replace(/\.0$/, "")} km`);

const UNIT: Record<TalentWorker["rateType"], string> = { hour: "per hour", day: "per day", week: "per week", month: "per month", job: "per job", negotiable: "" };
/** The price as two short lines: "70k" over "per day"; negotiable shows "Ask" over "rate". */
export function rateParts(w: TalentWorker): { value: string; unit: string } {
  if (w.rateType === "negotiable" || w.rateUgx <= 0) return { value: "Ask", unit: "for rate" };
  return { value: shortUgx(w.rateUgx), unit: UNIT[w.rateType] };
}

export const initialOf = (name: string): string => (name.trim()[0] ?? "?").toUpperCase();

// ---- my hires ------------------------------------------------------------------

export type HireProgress = { pct: number; label: string; ends: string | null };

const DAY = 86_400_000;
/** Progress to the end date from the job's start and deadline; without dates, the share already paid. */
export function hireProgress(c: Pick<TalentContractSummary, "priceUgx" | "paidToWorkerUgx">, job: { startsAt: Date | null; deadline: Date | null } | null, now: Date): HireProgress {
  const start = job?.startsAt, end = job?.deadline;
  if (start && end && end > start) {
    const total = Math.max(1, Math.round((end.getTime() - start.getTime()) / DAY));
    const done = Math.min(total, Math.max(0, Math.floor((now.getTime() - start.getTime()) / DAY) + 1));
    const pct = Math.round(Math.min(1, Math.max(0, (now.getTime() - start.getTime()) / (end.getTime() - start.getTime()))) * 100);
    const label = total <= 21 ? `Day ${done} of ${total}` : `Week ${Math.ceil(done / 7)} of ${Math.ceil(total / 7)}`;
    return { pct, label, ends: `Ends ${dayMonth(end)}` };
  }
  const pct = c.priceUgx > 0 ? Math.round(Math.min(1, Math.max(0, c.paidToWorkerUgx / c.priceUgx)) * 100) : 0;
  return { pct, label: pct > 0 ? `${pct}% paid` : "In progress", ends: null };
}

export const isRunning = (c: Pick<TalentContractSummary, "status">): boolean => c.status === "active" || c.status === "disputed";

// ---- media and rates on the person profile ------------------------------------

const MEDIA_BASE = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000").replace(/\/$/, "");
/** API media paths ("/v1/public/media/…") as full addresses; full URLs pass through. */
export function mediaSrc(path: string | null | undefined): string | null {
  if (!path) return null;
  return /^(https?:|data:|blob:)/.test(path) ? path : `${MEDIA_BASE}${path.startsWith("/") ? "" : "/"}${path}`;
}

/** Uploaded portraits take priority; only the known fictional samples receive generated portraits. */
export function workerPhotoSrc(w: Pick<TalentWorker, "id" | "photoUrl">): string | null {
  return mediaSrc(w.photoUrl) ?? practiceWorkerPortrait(w.id);
}

/** "UGX 90,000 per day" for the Hire button; negotiable reads "Rate on request". */
export function rateDetail(w: Pick<TalentWorker, "rateType" | "rateUgx">): string {
  if (w.rateType === "negotiable" || w.rateUgx <= 0) return "Rate on request";
  return `UGX ${Math.round(w.rateUgx).toLocaleString("en-US")} ${UNIT[w.rateType]}`.trim();
}

/** Seconds as "0:24". */
export const durationLabel = (s: number | null | undefined): string => (s && s > 0 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}` : "");

/** Month-year range for experience: "Jan 2022 – now". */
export function periodLabel(start: string | null, end: string | null, current: boolean): string {
  const fmt = (v: string | null) => {
    if (!v) return "";
    const d = new Date(v.length === 7 ? `${v}-01T00:00:00Z` : v);
    return Number.isNaN(d.getTime()) ? v : d.toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
  };
  const a = fmt(start);
  const b = current ? "now" : fmt(end);
  return a && b ? `${a} – ${b}` : a || b;
}
