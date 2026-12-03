/**
 * Fix trades: the questions, chips and prompts a customer sees when posting a job.
 * Admin stores an override; anything missing or invalid falls back to these defaults.
 * A new trade is another entry here (or in Admin), not a new screen.
 */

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
};

export type FixBrief = {
  tradeId: string;
  tradeName: string;
  answers: { question: string; answer: string }[];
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
): FixTrade {
  return {
    id,
    name,
    serviceId,
    popular,
    enabled: true,
    photoPrompt: photo,
    voicePrompt: voice,
    questions: questions.map(([prompt, chips], i) => ({
      id: `q${i + 1}`,
      prompt,
      chips: chips.map((label) => ({ id: slugId(label), label })),
    })),
  };
}

export const DEFAULT_FIX_TRADES: FixTrade[] = [
  trade("plumbing", "Plumbing", "wsv_fix_plumbing", true, [
    ["What is the problem?", ["Leak or drip", "Blocked drain", "No water", "Toilet"]],
    ["Where is it?", ["Kitchen", "Bathroom", "Outside"]],
  ]),
  trade("electrical", "Electrical", "wsv_fix_electrical", false, [
    ["What is the problem?", ["No power", "Sparking", "Light not working", "Tripping breaker"]],
    ["Where is it?", ["Kitchen", "Bedroom", "Bathroom", "Outside"]],
  ]),
  trade("mechanic", "Mechanic", "wsv_fix_mechanic", false, [
    ["What needs work?", ["Won't start", "Brakes", "Noise", "Service"]],
    ["Where is the vehicle?", ["At home", "At work", "Roadside"]],
  ]),
  trade("carpentry", "Carpentry", "wsv_fix_carpentry", false, [
    ["What needs fixing?", ["Door", "Lock", "Furniture", "Fitting"]],
    ["Where is it?", ["Inside", "Outside"]],
  ]),
  trade("painting", "Painting", "wsv_fix_painting", false, [
    ["What needs doing?", ["Touch-up", "One room", "Damp stain", "Ceiling"]],
    ["Where is it?", ["Inside", "Outside"]],
  ]),
  trade("appliances", "Appliances", "wsv_fix_appliance", false, [
    ["Which appliance?", ["Fridge", "Washer", "Cooker", "Other"]],
    ["What is wrong?", ["Not cooling", "Leaking", "Not starting", "Noisy"]],
  ]),
];

export function slugId(value: string): string {
  const slug = value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32);
  return slug || "item";
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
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
  for (const q of questionsIn.slice(0, 3)) {
    const item = asRecord(q);
    if (!item) continue;
    const prompt = String(item.prompt ?? "").trim();
    if (prompt.length < 2 || prompt.length > 120) continue;
    const chipsIn = Array.isArray(item.chips) ? item.chips : [];
    const chips: FixChip[] = [];
    const seen = new Set<string>();
    for (const chip of chipsIn.slice(0, 8)) {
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
  const photoPrompt = String(row.photoPrompt ?? photo).trim().slice(0, 160) || photo;
  const voicePrompt = String(row.voicePrompt ?? voice).trim().slice(0, 160) || voice;
  return { id: idRaw, name, serviceId, popular: row.popular === true, enabled: row.enabled !== false, questions, photoPrompt, voicePrompt };
}

/** Admin JSON, or the seeded trades when the stored value is missing or unusable. */
export function parseFixTrades(raw: unknown): FixTrade[] {
  const list = Array.isArray(raw) ? raw : asRecord(raw)?.trades;
  if (!Array.isArray(list)) return DEFAULT_FIX_TRADES;
  const trades: FixTrade[] = [];
  const seen = new Set<string>();
  for (const item of list.slice(0, 20)) {
    const trade = cleanTrade(item);
    if (!trade || seen.has(trade.id)) continue;
    seen.add(trade.id);
    trades.push(trade);
  }
  return trades.length > 0 ? trades : DEFAULT_FIX_TRADES;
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
        const question = String(item.question ?? "").trim();
        const answer = String(item.answer ?? "").trim();
        return question && answer ? [{ question, answer }] : [];
      })
    : [];
  return {
    tradeId,
    tradeName,
    answers,
    note: String(row.note ?? "").slice(0, 500),
    timeBand: band === "morning" || band === "afternoon" || band === "evening" ? band : "asap",
    placeLabel: String(row.placeLabel ?? "").slice(0, 40),
    scheduledLabel: String(row.scheduledLabel ?? "").slice(0, 80),
  };
}

/** A Fix job posted for quotes, with nothing held yet. Older call-out bookings are not this flow. */
export function isFixQuoteJob(job: {
  service_type?: unknown;
  matching_mode?: unknown;
  pricing_mode?: unknown;
  callout_fee_ugx?: unknown;
  held_ugx?: unknown;
}): boolean {
  return String(job.service_type) === "fix"
    && String(job.matching_mode) === "customer_picks"
    && String(job.pricing_mode) === "quote"
    && Number(job.callout_fee_ugx ?? 0) === 0
    && Number(job.held_ugx ?? 0) === 0;
}
