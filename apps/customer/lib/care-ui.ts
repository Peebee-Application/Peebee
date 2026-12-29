/**
 * Pure helpers for the Peebee Care screens (formatting, presets, dates, slots).
 * Kept free of React and browser APIs so they are unit tested.
 */
import type { CareDependant, CareFamilyAccount, CareFamilyAccountLeeway, CareFamilyWithdrawalMode, CarePrescription } from "@peebee/shared";

export const ugx = (n: number | null | undefined) => Math.round(Number(n ?? 0)).toLocaleString("en-UG");

export function initial(name: string | null | undefined) {
  return (name ?? "").trim().replace(/^(dr|sr|mr|mrs|ms)\.?\s+/i, "").slice(0, 1).toUpperCase() || "•";
}

/** Short name for buttons: "Dr. Aisha Namukasa" → "Dr. Aisha". */
export function shortName(name: string | null | undefined) {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return parts[0] ?? "";
  return /^(dr|sr|mr|mrs|ms)\.?$/i.test(parts[0]) ? parts[0] + " " + parts[1] : parts[0];
}

export function parseList(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : [];
  } catch {
    return [];
  }
}

/* ---------------- Fund presets ---------------- */

/** The three presets Sharon approved, plus Purpose Account only when a Fund already uses it. */
export type FundPreset = "care_only" | "approval" | "allowance" | "purpose";

export const FUND_PRESETS: Record<FundPreset, { mode: CareFamilyWithdrawalMode; label: string; sub: string }> = {
  care_only: { mode: "medical_only", label: "Care only", sub: "Clinics, labs, pharmacies" },
  approval: { mode: "approval_required", label: "With approval", sub: "They ask, you approve" },
  allowance: { mode: "free_withdraw", label: "Allowance", sub: "Set amount each month" },
  purpose: { mode: "purpose_account_only", label: "Purpose Account", sub: "Only to a Purpose Account" },
};

export function presetForMode(mode: CareFamilyWithdrawalMode | null | undefined): FundPreset {
  if (mode === "medical_only") return "care_only";
  if (mode === "free_withdraw") return "allowance";
  if (mode === "purpose_account_only") return "purpose";
  return "approval";
}

/** Presets the server allows, in the approved order. Missing list = the server predates presets: only With approval. */
export function availablePresets(allowed: CareFamilyWithdrawalMode[] | null | undefined): FundPreset[] {
  const order: FundPreset[] = ["care_only", "approval", "allowance"];
  if (!allowed || allowed.length === 0) return ["approval"];
  return order.filter((preset) => allowed.includes(FUND_PRESETS[preset].mode));
}

export function fundMonth(account: Pick<CareFamilyAccount, "monthly_limit_ugx" | "spent_this_month_ugx" | "remaining_monthly_ugx">) {
  const limit = Math.max(0, Number(account.monthly_limit_ugx ?? 0));
  const spent = Math.max(0, Number(account.spent_this_month_ugx ?? 0));
  const left = account.remaining_monthly_ugx != null ? Math.max(0, Number(account.remaining_monthly_ugx)) : Math.max(0, limit - spent);
  const pct = limit > 0 ? Math.min(100, Math.round((spent / limit) * 100)) : 0;
  return { limit, spent, left, pct };
}

export type FundDestination = "wallet" | "mtn_momo" | "airtel_money" | "purpose_account";

export const DESTINATION_LABELS: Record<FundDestination, string> = {
  wallet: "Peebee Wallet",
  mtn_momo: "MTN MoMo",
  airtel_money: "Airtel Money",
  purpose_account: "Purpose Account",
};

/** Where an approved withdrawal (a manager grant) may go. */
export function grantDestinations(grant: Pick<CareFamilyAccountLeeway, "allow_wallet_transfer" | "allow_momo_withdraw" | "allow_purpose_account">, purposeEnabled: boolean): FundDestination[] {
  const out: FundDestination[] = [];
  if (grant.allow_wallet_transfer) out.push("wallet");
  if (grant.allow_momo_withdraw) out.push("mtn_momo", "airtel_money");
  if (grant.allow_purpose_account && purposeEnabled) out.push("purpose_account");
  return out;
}

/** Destinations for an Allowance or Purpose Account Fund, which need no approval. */
export function presetDestinations(preset: FundPreset, purposeEnabled: boolean): FundDestination[] {
  if (preset === "purpose") return purposeEnabled ? ["purpose_account"] : [];
  if (preset === "allowance") return purposeEnabled ? ["wallet", "mtn_momo", "airtel_money", "purpose_account"] : ["wallet", "mtn_momo", "airtel_money"];
  return [];
}

export function remainingGrant(grant: Pick<CareFamilyAccountLeeway, "max_amount_ugx" | "used_amount_ugx">) {
  return Math.max(0, Number(grant.max_amount_ugx ?? 0) - Number(grant.used_amount_ugx ?? 0));
}

/** Quick amounts for a money slider, never above the cap. */
export function quickAmounts(max: number, presets = [10_000, 20_000, 30_000, 50_000, 100_000, 200_000]) {
  const list = presets.filter((n) => n <= max);
  return list.length ? list : max > 0 ? [max] : [];
}

/* ---------------- Dates and slots ---------------- */

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function isoDate(d: Date) {
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

export function parseIsoDate(iso: string) {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

/** A strip of days starting today, for the day chips. */
export function dayStrip(from: Date, count = 7) {
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i);
    return { iso: isoDate(d), dow: DOW[d.getDay()], day: d.getDate() };
  });
}

export function dayLabel(iso: string, withMonth = true) {
  const d = parseIsoDate(iso);
  return DOW[d.getDay()] + " " + d.getDate() + (withMonth ? " " + MON[d.getMonth()] : "");
}

export function dowShort(iso: string) {
  return DOW[parseIsoDate(iso).getDay()];
}

export type DayPart = "morning" | "afternoon" | "evening";

export function dayPartOf(hhmm: string): DayPart {
  const h = Number(hhmm.slice(0, 2));
  return h < 12 ? "morning" : h < 17 ? "afternoon" : "evening";
}

/** "14:00" → "2:00 pm" (or "2:00" without the suffix). */
export function timeLabel(hhmm: string, suffix = true) {
  const [hs, ms = "00"] = hhmm.split(":");
  const h = Number(hs);
  const base = ((h + 11) % 12) + 1 + ":" + ms.padStart(2, "0");
  return suffix ? base + (h < 12 ? " am" : " pm") : base;
}

export function slotsByPart<T extends { slot_start: string }>(slots: T[]) {
  const out: Record<DayPart, T[]> = { morning: [], afternoon: [], evening: [] };
  for (const slot of slots) out[dayPartOf(slot.slot_start)].push(slot);
  return out;
}

/** "5m", "2h", "Mon", "18 Dec" style stamps for lists. */
export function ago(iso: string, now = Date.now()) {
  const t = new Date(iso.includes("T") || iso.endsWith("Z") ? iso : iso.replace(" ", "T") + "Z").getTime();
  if (!Number.isFinite(t)) return "";
  const m = Math.max(0, Math.round((now - t) / 60000));
  if (m < 60) return Math.max(1, m) + "m";
  if (m < 60 * 24) return Math.round(m / 60) + "h";
  const d = new Date(t);
  if (m < 60 * 24 * 6) return DOW[d.getDay()];
  return d.getDate() + " " + MON[d.getMonth()];
}

export function minutesLeft(iso: string, now = Date.now()) {
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? Math.max(0, Math.round((t - now) / 60000)) : 0;
}

/* ---------------- Appointments ---------------- */

export function visitTag(status: string): { label: string; tone: "ok" | "wait" | "bad" | "plain" } {
  switch (status) {
    case "confirmed": return { label: "Confirmed", tone: "ok" };
    case "rescheduled": return { label: "Moved", tone: "ok" };
    case "requested": return { label: "Requested", tone: "wait" };
    case "checked_in": return { label: "Checked in", tone: "ok" };
    case "called": return { label: "Called", tone: "ok" };
    case "in_consultation": return { label: "With doctor", tone: "ok" };
    case "completed": return { label: "Done", tone: "plain" };
    case "cancelled": return { label: "Cancelled", tone: "bad" };
    case "no_show": return { label: "Missed", tone: "bad" };
    default: return { label: status, tone: "plain" };
  }
}

export const UPCOMING_STATUSES = ["requested", "confirmed", "rescheduled", "checked_in", "called", "in_consultation"];

export function isUpcoming(a: { status: string; appointment_date: string }, todayIso: string) {
  return UPCOMING_STATUSES.includes(a.status) && a.appointment_date >= todayIso;
}

/** Doctor filter radius chips; null is "Any". */
export const RADIUS_OPTIONS: Array<number | null> = [2, 5, 10, 25, 50, null];

/** Sorts the directory API supports. */
export const SORT_OPTIONS = [
  { value: "nearest", label: "Nearest" },
  { value: "fee_asc", label: "Lowest fee" },
  { value: "fee_desc", label: "Highest fee" },
  { value: "name_asc", label: "A to Z" },
  { value: "newest", label: "Newest" },
] as const;
export type CareSort = (typeof SORT_OPTIONS)[number]["value"];

export const PROFESSIONS = [
  { value: "all", label: "All" },
  { value: "doctor", label: "Doctors" },
  { value: "nurse", label: "Nurses" },
  { value: "midwife", label: "Midwives" },
  { value: "clinical_officer", label: "Clinical officers" },
] as const;
export type CareProfession = (typeof PROFESSIONS)[number]["value"];

export function professionLabel(p: string | null | undefined) {
  if (p === "nurse") return "Nurse";
  if (p === "midwife") return "Midwife";
  if (p === "clinical_officer") return "Clinical officer";
  return "Doctor";
}

/** How many filters differ from the defaults, for the badge on the filter button. */
export function activeFilterCount(f: { radius: number | null; city: string; language: string; maxFee: number | null; sort: CareSort; facilityType: string }, defaults = { radius: 5 as number | null, sort: "nearest" as CareSort }) {
  let n = 0;
  if (f.radius !== defaults.radius) n++;
  if (f.city.trim()) n++;
  if (f.language) n++;
  if (f.maxFee != null) n++;
  if (f.sort !== defaults.sort) n++;
  if (f.facilityType) n++;
  return n;
}

/* ---------------- Refills, reminders, family ---------------- */

export type CareMed = { key: string; rxId: string; name: string; dose: string; price: number; left: number | null; total: number | null; pharmacy: string; next: string | null; who: string };

/** One card per medicine line; prescriptions written by clinicians use varying keys. */
export function medsFromPrescriptions(rows: CarePrescription[]): CareMed[] {
  const out: CareMed[] = [];
  for (const rx of rows) {
    if (rx.status && !["active", "issued", "dispensed", "partially_dispensed"].includes(rx.status)) continue;
    let lines: Array<Record<string, unknown>> = [];
    try { const v = JSON.parse(rx.medications_json || "[]"); lines = Array.isArray(v) ? v : []; } catch { lines = []; }
    lines.forEach((m, i) => {
      const str = (k: string[]) => { for (const key of k) { const v = m[key]; if (typeof v === "string" && v.trim()) return v.trim(); } return ""; };
      const num = (k: string[]) => { for (const key of k) { const v = Number(m[key]); if (Number.isFinite(v) && m[key] != null) return v; } return null; };
      const days = num(["days", "duration_days"]);
      out.push({
        key: rx.id + ":" + i, rxId: rx.id,
        name: str(["name", "drug", "medication", "medicine"]) || "Medicine",
        dose: [str(["dose", "dosage", "frequency"]), days ? days + " days" : str(["duration"])].filter(Boolean).join(" · ") || (rx.instructions ?? ""),
        price: num(["price_ugx", "amount_ugx"]) ?? 0,
        left: num(["refills_left", "refills_remaining"]), total: num(["refills_total", "refills"]),
        pharmacy: str(["pharmacy", "pharmacy_name"]), next: str(["next", "next_refill_date"]) || null,
        who: rx.dependant_id ?? "",
      });
    });
  }
  return out;
}

/** "Joseph · 9 months: Measles-Rubella 1" → who + what. */
export function splitReminderTitle(title: string): { who: string; what: string; when: string } {
  const [who, rest] = title.includes(" · ") ? [title.slice(0, title.indexOf(" · ")), title.slice(title.indexOf(" · ") + 3)] : ["", title];
  const colon = rest.indexOf(": ");
  return colon > 0 ? { who, when: rest.slice(0, colon), what: rest.slice(colon + 2) } : { who, when: "", what: rest };
}

export function relationLabel(d: Pick<CareDependant, "relationship" | "gender">) {
  const g = d.gender === "female" ? 1 : d.gender === "male" ? 0 : -1;
  if (d.relationship === "child") return g === 1 ? "Daughter" : g === 0 ? "Son" : "Child";
  if (d.relationship === "parent") return g === 1 ? "Mother" : g === 0 ? "Father" : "Parent";
  if (d.relationship === "partner") return "Partner";
  return "Family";
}
export function ageLabel(dob: string | null, now = new Date()) {
  if (!dob) return "";
  const b = new Date(dob + "T00:00:00");
  let months = (now.getFullYear() - b.getFullYear()) * 12 + now.getMonth() - b.getMonth();
  if (now.getDate() < b.getDate()) months -= 1;
  if (months < 0) return "";
  return months < 24 ? months + " month" + (months === 1 ? "" : "s") : String(Math.floor(months / 12));
}
