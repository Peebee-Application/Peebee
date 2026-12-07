/**
 * Fix trades: the questions, chips, Ugandan market price guides and prompts a
 * customer sees when posting a job. Admin stores an override; anything missing
 * or invalid falls back to these defaults. A new trade is another entry here
 * (or in Admin), not a new screen.
 */

import {
  DEFAULT_TRADE_BLUEPRINTS,
  type WorkPartsPolicy,
  type WorkSiteUtilities,
  type WorkVehicleSpec,
} from "./work-blueprints.js";

export type FixChip = { id: string; label: string };
export type FixQuestion = { id: string; prompt: string; chips: FixChip[] };
export type FixTrade = {
  id: string;
  name: string;
  /** Catalogue row providers opt into. Existing trades keep their seeded ids. */
  serviceId: string;
  popular: boolean;
  /** Admin can turn a trade off. Missing means on, so older saved lists keep working. */
  enabled: boolean;
  questions: FixQuestion[];
  photoPrompt: string;
  voicePrompt: string;
  /** Optional Admin-editable Ugandan market pricing & domain overrides (falls back to DEFAULT_TRADE_BLUEPRINTS). */
  tagline?: string;
  calloutDefaultUgx?: number;
  guideMinUgx?: number;
  guideAvgUgx?: number;
  guideMaxUgx?: number;
  utilityWaterFeeUgx?: number;
  utilityPowerFeeUgx?: number;
  careReminderDays?: number | null;
  checklist?: string[];
};

export type FixPriceGuideSnap = {
  minUgx: number;
  avgUgx: number;
  maxUgx: number;
  calloutUgx: number;
  unitLabel: string;
};

export type FixBrief = {
  tradeId: string;
  tradeName: string;
  subserviceId?: string;
  subserviceName?: string;
  subserviceGroup?: "roadside" | "urgent" | "planned";
  answers: { question: string; answer: string }[];
  vehicle?: WorkVehicleSpec | null;
  partsPolicy?: WorkPartsPolicy | null;
  utilities?: WorkSiteUtilities | null;
  accessNotes?: string;
  priceGuide?: FixPriceGuideSnap | null;
  note: string;
  timeBand: "asap" | "morning" | "afternoon" | "evening";
  placeLabel: string;
  scheduledLabel: string;
};

export const FIX_QUOTE_WINDOW_DEFAULT = 20;
export const FIX_MAX_QUOTES_DEFAULT = 5;

const photo = "Add a photo of the problem";
const voice = "Or explain it in a voice note";

function trade(
  id: string,
  name: string,
  serviceId: string,
  popular: boolean,
  questions: Array<[prompt: string, chips: string[]]>,
  photoText = photo,
): FixTrade {
  const bp = DEFAULT_TRADE_BLUEPRINTS[id];
  return {
    id,
    name,
    serviceId,
    popular,
    enabled: true,
    photoPrompt: photoText,
    voicePrompt: voice,
    ...(bp
      ? {
          tagline: bp.tagline,
          calloutDefaultUgx: bp.calloutDefaultUgx,
          guideMinUgx: bp.guideMinUgx,
          guideAvgUgx: bp.guideAvgUgx,
          guideMaxUgx: bp.guideMaxUgx,
          utilityWaterFeeUgx: bp.utilityWaterFeeUgx,
          utilityPowerFeeUgx: bp.utilityPowerFeeUgx,
          careReminderDays: bp.careReminderDays,
          checklist: bp.checklist,
        }
      : {}),
    questions: questions.map(([prompt, chips], i) => ({
      id: `q${i + 1}`,
      prompt,
      chips: chips.map((label) => ({ id: slugId(label), label })),
    })),
  };
}

export const DEFAULT_FIX_TRADES: FixTrade[] = [
  trade("plumbing", "Plumbing", "wsv_fix_plumbing", true, [
    ["What is the problem?", ["Leak or drip", "Blocked drain", "No water", "Toilet", "Tank or pump", "Septic"]],
    ["Where is it?", ["Kitchen", "Bathroom", "Outside", "Roof / tank"]],
  ], "Add a photo of the pipe, tap or tank"),
  trade("electrical", "Electrical", "wsv_fix_electrical", false, [
    ["What is the problem?", ["No power", "Sparking", "Light not working", "Tripping breaker", "Yaka keypad", "Gate / CCTV"]],
    ["Where is it?", ["Main board", "Kitchen", "Bedroom", "Outside"]],
  ], "Add a photo of the switch, socket or meter"),
  trade("mechanic", "Mechanic", "wsv_fix_mechanic", true, [
    ["What needs work?", ["Won't start", "Brakes", "Service", "Diagnostic", "Suspension", "Flat tyre", "Battery", "AC"]],
    ["Where is the vehicle?", ["At home", "At work", "Roadside", "Parking"]],
  ], "Add a photo of the dashboard, part or vehicle"),
  trade("solar-power", "Solar & Power", "wsv_fix_solar", false, [
    ["What needs attention?", ["Inverter fault", "Weak batteries", "Panel cleaning", "Generator", "New backup"]],
    ["Where is the system?", ["Home", "Office / shop", "Roof array"]],
  ], "Add a photo of the inverter screen or battery bank"),
  trade("ac-cooling", "AC & Cooling", "wsv_fix_ac", false, [
    ["What needs doing?", ["AC service & wash", "Not cooling", "Leaking water", "New installation"]],
    ["Where is the unit?", ["Bedroom / living", "Office", "Shop / server room"]],
  ], "Add a photo of the indoor or outdoor AC unit"),
  trade("appliances", "Appliances", "wsv_fix_appliance", false, [
    ["Which appliance?", ["Fridge / freezer", "Washer", "Cooker / oven", "TV / audio", "Other"]],
    ["What is wrong?", ["Not cooling", "Leaking", "Not starting", "Noisy", "Wall mount"]],
  ], "Add a photo of the appliance or model sticker"),
  trade("carpentry", "Carpentry", "wsv_fix_carpentry", false, [
    ["What needs fixing?", ["Door", "Lock", "Kitchen cabinet", "Wardrobe", "Furniture"]],
    ["Where is it?", ["Inside", "Outside", "Main entrance"]],
  ]),
  trade("welding", "Welding & Metal", "wsv_fix_welding", false, [
    ["What needs welding?", ["Main gate", "Gate rollers", "Burglar bars", "Car shade", "Metal frame"]],
    ["Power on site?", ["Socket available", "Bring generator", "Not sure"]],
  ], "Add a photo of the gate, hinge or grille"),
  trade("painting", "Painting", "wsv_fix_painting", false, [
    ["What needs doing?", ["Touch-up", "One room", "Damp stain", "Ceiling", "Broken tiles"]],
    ["Where is it?", ["Inside", "Outside", "Bathroom / kitchen"]],
  ]),
];

export function slugId(value: string): string {
  const slug = value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32);
  return slug || "item";
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function cleanUgx(value: unknown, fallback: number | undefined): number | undefined {
  if (value === undefined || value === null || value === "") return fallback;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= 100_000_000 ? n : fallback;
}

function cleanTrade(value: unknown): FixTrade | null {
  const row = asRecord(value);
  if (!row) return null;
  const name = String(row.name ?? "").trim();
  if (name.length < 2 || name.length > 40) return null;
  const idRaw = String(row.id ?? slugId(name));
  if (!/^[a-z0-9-]{2,32}$/.test(idRaw)) return null;
  const serviceId = String(row.serviceId ?? `wsv_fix_${idRaw}`).trim();
  if (serviceId.length < 3 || serviceId.length > 80) return null;
  const questionsIn = Array.isArray(row.questions) ? row.questions : [];
  const questions: FixQuestion[] = [];
  for (const q of questionsIn.slice(0, 6)) {
    const item = asRecord(q);
    if (!item) continue;
    const prompt = String(item.prompt ?? "").trim();
    if (prompt.length < 2 || prompt.length > 120) continue;
    const chipsIn = Array.isArray(item.chips) ? item.chips : [];
    const chips: FixChip[] = [];
    const seen = new Set<string>();
    for (const chip of chipsIn.slice(0, 10)) {
      const c = asRecord(chip);
      const label = String(c?.label ?? "").trim();
      if (label.length < 1 || label.length > 40) continue;
      let id = String(c?.id ?? slugId(label));
      if (!/^[a-z0-9-]{1,40}$/.test(id)) id = slugId(label);
      if (seen.has(id)) id = `${id}-${chips.length + 1}`;
      seen.add(id);
      chips.push({ id, label });
    }
    if (chips.length < 2) continue;
    questions.push({ id: `q${questions.length + 1}`, prompt, chips });
  }
  if (questions.length < 2) return null;
  const bp = DEFAULT_TRADE_BLUEPRINTS[idRaw];
  const photoPrompt = String(row.photoPrompt ?? photo).trim().slice(0, 160) || photo;
  const voicePrompt = String(row.voicePrompt ?? voice).trim().slice(0, 160) || voice;
  const tagline = String(row.tagline ?? bp?.tagline ?? "").trim().slice(0, 160) || undefined;
  const calloutDefaultUgx = cleanUgx(row.calloutDefaultUgx, bp?.calloutDefaultUgx);
  const guideMinUgx = cleanUgx(row.guideMinUgx, bp?.guideMinUgx);
  const guideMaxUgx = cleanUgx(row.guideMaxUgx, bp?.guideMaxUgx);
  const guideAvgUgx = cleanUgx(row.guideAvgUgx, bp?.guideAvgUgx);
  const utilityWaterFeeUgx = cleanUgx(row.utilityWaterFeeUgx, bp?.utilityWaterFeeUgx);
  const utilityPowerFeeUgx = cleanUgx(row.utilityPowerFeeUgx, bp?.utilityPowerFeeUgx);
  const careDaysRaw = row.careReminderDays;
  const careReminderDays =
    careDaysRaw === null
      ? null
      : Number.isInteger(Number(careDaysRaw)) && Number(careDaysRaw) >= 7 && Number(careDaysRaw) <= 730
        ? Number(careDaysRaw)
        : (bp?.careReminderDays ?? undefined);
  const checklist = Array.isArray(row.checklist)
    ? row.checklist.map((x) => String(x ?? "").trim().slice(0, 100)).filter(Boolean).slice(0, 10)
    : bp?.checklist;

  return {
    id: idRaw,
    name,
    serviceId,
    popular: row.popular === true,
    enabled: row.enabled !== false,
    questions,
    photoPrompt,
    voicePrompt,
    ...(tagline ? { tagline } : {}),
    ...(calloutDefaultUgx !== undefined ? { calloutDefaultUgx } : {}),
    ...(guideMinUgx !== undefined ? { guideMinUgx } : {}),
    ...(guideAvgUgx !== undefined ? { guideAvgUgx } : {}),
    ...(guideMaxUgx !== undefined ? { guideMaxUgx } : {}),
    ...(utilityWaterFeeUgx !== undefined ? { utilityWaterFeeUgx } : {}),
    ...(utilityPowerFeeUgx !== undefined ? { utilityPowerFeeUgx } : {}),
    ...(careReminderDays !== undefined ? { careReminderDays } : {}),
    ...(checklist && checklist.length ? { checklist } : {}),
  };
}

/** Admin JSON, or the seeded trades when the stored value is missing or unusable. */
export function parseFixTrades(raw: unknown): FixTrade[] {
  const list = Array.isArray(raw) ? raw : asRecord(raw)?.trades;
  if (!Array.isArray(list)) return DEFAULT_FIX_TRADES;
  const trades: FixTrade[] = [];
  const seen = new Set<string>();
  for (const item of list.slice(0, 24)) {
    const trade = cleanTrade(item);
    if (!trade || seen.has(trade.id)) continue;
    seen.add(trade.id);
    trades.push(trade);
  }
  return trades.length > 0 ? trades : DEFAULT_FIX_TRADES;
}

function cleanVehicle(raw: unknown): WorkVehicleSpec | null {
  const r = asRecord(raw);
  if (!r) return null;
  const make = String(r.make ?? "").trim().slice(0, 50);
  const model = String(r.model ?? "").trim().slice(0, 60);
  if (!make || !model) return null;
  const kind = r.kind === "suv" || r.kind === "van" || r.kind === "boda" || r.kind === "truck" ? r.kind : "saloon";
  const fuel = r.fuel === "petrol" || r.fuel === "diesel" || r.fuel === "hybrid" || r.fuel === "electric" ? r.fuel : "not_sure";
  const transmission = r.transmission === "automatic" || r.transmission === "manual" ? r.transmission : "not_sure";
  const drivable = r.drivable === "yes" || r.drivable === "limp" || r.drivable === "no" ? r.drivable : "not_sure";
  return {
    kind,
    make,
    model,
    year: String(r.year ?? "Not sure").trim().slice(0, 24) || "Not sure",
    fuel,
    transmission,
    drivable,
  };
}

export function parseFixBrief(raw: unknown): FixBrief | null {
  const row = asRecord(raw);
  if (!row) return null;
  const tradeId = String(row.tradeId ?? "");
  const tradeName = String(row.tradeName ?? "");
  if (!tradeId || !tradeName) return null;
  const band = String(row.timeBand ?? "asap");
  const answers = Array.isArray(row.answers)
    ? row.answers.flatMap((a) => {
        const item = asRecord(a);
        if (!item) return [];
        const question = String(item.question ?? "").trim().slice(0, 120);
        const answer = String(item.answer ?? "").trim().slice(0, 160);
        return question && answer ? [{ question, answer }] : [];
      })
    : [];
  const subserviceId = String(row.subserviceId ?? "").trim().slice(0, 40) || undefined;
  const subserviceName = String(row.subserviceName ?? "").trim().slice(0, 80) || undefined;
  const grp = row.subserviceGroup;
  const subserviceGroup = grp === "roadside" || grp === "urgent" || grp === "planned" ? grp : undefined;
  const vehicle = cleanVehicle(row.vehicle);
  const pp = row.partsPolicy;
  const partsPolicy: WorkPartsPolicy | null = pp === "pro_supplies" || pp === "customer_has_parts" || pp === "inspect_first" ? pp : null;
  const u = asRecord(row.utilities);
  const utilities: WorkSiteUtilities | null = u
    ? {
        water: u.water === "customer" || u.water === "provider" ? u.water : "not_needed",
        power: u.power === "customer" || u.power === "provider" ? u.power : "not_needed",
      }
    : null;
  const pg = asRecord(row.priceGuide);
  const priceGuide: FixPriceGuideSnap | null =
    pg && Number.isFinite(Number(pg.avgUgx)) && Number(pg.avgUgx) > 0
      ? {
          minUgx: Math.max(0, Math.round(Number(pg.minUgx ?? 0))),
          avgUgx: Math.max(0, Math.round(Number(pg.avgUgx))),
          maxUgx: Math.max(0, Math.round(Number(pg.maxUgx ?? pg.avgUgx))),
          calloutUgx: Math.max(0, Math.round(Number(pg.calloutUgx ?? 0))),
          unitLabel: String(pg.unitLabel ?? "labour").slice(0, 60),
        }
      : null;
  const accessNotes = String(row.accessNotes ?? "").trim().slice(0, 300) || undefined;

  return {
    tradeId,
    tradeName,
    ...(subserviceId ? { subserviceId } : {}),
    ...(subserviceName ? { subserviceName } : {}),
    ...(subserviceGroup ? { subserviceGroup } : {}),
    answers,
    ...(vehicle ? { vehicle } : {}),
    ...(partsPolicy ? { partsPolicy } : {}),
    ...(utilities ? { utilities } : {}),
    ...(accessNotes ? { accessNotes } : {}),
    ...(priceGuide ? { priceGuide } : {}),
    note: String(row.note ?? "").slice(0, 500),
    timeBand: band === "morning" || band === "afternoon" || band === "evening" ? band : "asap",
    placeLabel: String(row.placeLabel ?? "").slice(0, 40),
    scheduledLabel: String(row.scheduledLabel ?? "").slice(0, 80),
  };
}

/**
 * A Fix job posted for quotes (including jobs with optional Call-out Guarantee or
 * an Urgent Express Bonus held in escrow). Classic non-Fix call-out bookings are excluded.
 */
export function isFixQuoteJob(job: {
  service_type?: unknown;
  matching_mode?: unknown;
  pricing_mode?: unknown;
  callout_fee_ugx?: unknown;
  held_ugx?: unknown;
  callout_guaranteed?: unknown;
  urgent_bonus_ugx?: unknown;
}): boolean {
  if (
    String(job.service_type) !== "fix" ||
    String(job.matching_mode) !== "customer_picks" ||
    String(job.pricing_mode) !== "quote"
  ) {
    return false;
  }
  if (Number(job.callout_guaranteed ?? 0) === 1) return true;
  const bonus = Math.max(0, Number(job.urgent_bonus_ugx ?? 0));
  return Number(job.callout_fee_ugx ?? 0) === 0 && Number(job.held_ugx ?? 0) === bonus;
}
