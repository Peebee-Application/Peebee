/**
 * Clarion updates: the creator's timeline on a Clarion call (photo and video updates, galleries, announcements,
 * meeting notes and reached milestones), the emoji people react with, and the milestones a creator sets at creation.
 * Shared by the API and the apps so both agree on the allowed reactions and how a milestone reads.
 */

export type ClarionUpdateEntityType = "cause" | "project" | "petition" | "group" | "circle";
export const CLARION_ENTITY_TYPES: readonly ClarionUpdateEntityType[] = ["cause", "project", "petition", "group", "circle"];

export type ClarionUpdateKind = "text" | "announcement" | "meeting" | "media" | "gallery" | "milestone";
export const CLARION_UPDATE_KINDS: readonly ClarionUpdateKind[] = ["text", "announcement", "meeting", "media", "gallery", "milestone"];

export type ClarionReactionCount = { emoji: string; count: number };

export type ClarionUpdateMediaView = {
  id: string; position: number; mediaType: "image" | "video"; url: string; thumbnailUrl: string | null; caption: string | null; durationSec: number | null;
  reactions: ClarionReactionCount[]; mine: string[];
};

export type ClarionUpdateView = {
  id: string; kind: ClarionUpdateKind; title: string | null; body: string | null;
  mediaUrl: string | null; mediaType: "image" | "video" | null; mediaDurationSec: number | null;
  milestoneLabel: string | null; milestoneDetail: string | null; milestonePercent: number | null;
  createdAt: string; media: ClarionUpdateMediaView[]; reactions: ClarionReactionCount[]; mine: string[];
};

export type ClarionUpdatesResponse = { updates: ClarionUpdateView[]; reactions: string[]; canPost: boolean };

export type ClarionUpdateMediaInput = { mediaType: "image" | "video"; path: string; thumbnailPath?: string | null; caption?: string | null; durationSec?: number | null };
export type ClarionUpdateInput = {
  kind: Exclude<ClarionUpdateKind, "milestone">; title?: string | null; body?: string | null;
  mediaPath?: string | null; mediaType?: "image" | "video" | null; mediaDurationSec?: number | null;
  media?: ClarionUpdateMediaInput[];
};

// ------------------------------------------------------------------ reactions

/** Everyone gets these, on every update and every photo or video. */
export const CLARION_CORE_REACTIONS = ["👍", "❤️", "😂", "🫰", "✌️", "😢"] as const;
/** Milestones also celebrate. */
export const CLARION_CELEBRATE_REACTION = "🎉";

/** Extra emoji matched to what the call is about. */
export const CLARION_CATEGORY_REACTIONS: Record<string, readonly string[]> = {
  environment: ["🌿", "🌊", "🐢"],
  nature: ["🌿", "🌳", "🦋"],
  animals: ["🐾", "🐘", "🐢"],
  health: ["🏥", "💚", "🙌"],
  education: ["📚", "🎓", "✨"],
  community: ["🤝", "🏘️", "🌟"],
  safety: ["🚸", "🛡️", "🙏"],
  water: ["💧", "🚰", "🙌"],
  food: ["🌽", "🍲", "🙌"],
  sports: ["🏃", "🏆", "💪"],
  arts: ["🎨", "🎶", "✨"],
  faith: ["🙏", "🕊️", "✨"],
  savings: ["💰", "📈", "🤝"],
  general: ["🙌", "💪", "✨"],
};

const CATEGORY_WORDS: Array<[string, RegExp]> = [
  ["environment", /environment|clean|climate|waste|plastic|beach|lake|recycl/i],
  ["nature", /nature|tree|garden|forest|green|plant/i],
  ["animals", /animal|wildlife|pet|zoo/i],
  ["water", /water|borehole|well|sanitation/i],
  ["health", /health|medical|clinic|malaria|net|hospital|care/i],
  ["education", /educat|school|library|book|read|learn|skill|tutor/i],
  ["safety", /safety|road|crossing|light|security/i],
  ["food", /food|hunger|feed|farm/i],
  ["sports", /sport|run|football|fitness/i],
  ["arts", /art|music|craft|culture/i],
  ["faith", /faith|church|mosque|prayer/i],
  ["savings", /saving|circle|dsla|money/i],
  ["community", /community|neighbo|village|club|group|social/i],
];

/** Picks the category emoji set from a call's tag or title. */
export function clarionCategory(...hints: Array<string | null | undefined>): string {
  const text = hints.filter(Boolean).join(" ");
  for (const [key, re] of CATEGORY_WORDS) if (re.test(text)) return key;
  return "general";
}

export function clarionCategoryReactions(...hints: Array<string | null | undefined>): readonly string[] {
  return CLARION_CATEGORY_REACTIONS[clarionCategory(...hints)] ?? CLARION_CATEGORY_REACTIONS.general!;
}

/** The emoji allowed on a call: the core set, a celebration, and the call's category set. */
export function clarionReactionsFor(...hints: Array<string | null | undefined>): string[] {
  return [...CLARION_CORE_REACTIONS, ...clarionCategoryReactions(...hints)];
}

const ALL_REACTIONS = new Set<string>([...CLARION_CORE_REACTIONS, CLARION_CELEBRATE_REACTION, ...Object.values(CLARION_CATEGORY_REACTIONS).flat()]);
export function isClarionReaction(emoji: string): boolean {
  return ALL_REACTIONS.has(emoji);
}

// ----------------------------------------------------------------- milestones

export type ClarionMilestoneMode = "percent" | "amount" | "both";
export type ClarionMilestones = { mode: ClarionMilestoneMode; percents: number[]; amounts: number[] };
export const CLARION_PERCENT_PRESETS = [25, 50, 75, 100] as const;
export const CLARION_DEFAULT_MILESTONES: ClarionMilestones = { mode: "percent", percents: [25, 50, 75, 100], amounts: [] };

const uniqSorted = (xs: number[]) => [...new Set(xs)].sort((a, b) => a - b);

/** Cleans what a creator sent: whole percentages from 1 to 100 and positive whole amounts, at most eight of each. */
export function normalizeClarionMilestones(input: unknown, goal?: number): ClarionMilestones | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as { mode?: unknown; percents?: unknown; amounts?: unknown };
  const mode: ClarionMilestoneMode = raw.mode === "amount" || raw.mode === "both" ? raw.mode : "percent";
  const nums = (v: unknown) => (Array.isArray(v) ? v : []).map(Number).filter((n) => Number.isFinite(n)).map(Math.round);
  const percents = mode === "amount" ? [] : uniqSorted(nums(raw.percents).filter((n) => n >= 1 && n <= 100)).slice(0, 8);
  const amounts = mode === "percent" ? [] : uniqSorted(nums(raw.amounts).filter((n) => n > 0 && (!goal || n <= goal))).slice(0, 8);
  if (!percents.length && !amounts.length) return null;
  return { mode, percents, amounts };
}

export function parseClarionMilestones(json: unknown, goal?: number): ClarionMilestones | null {
  if (typeof json !== "string" || !json) return null;
  try { return normalizeClarionMilestones(JSON.parse(json), goal); } catch { return null; }
}

const ugx = (n: number) => "UGX " + Math.round(n).toLocaleString("en-UG");
const count = (n: number) => Math.round(n).toLocaleString("en-UG");

/** What a call counts towards: money (campaigns and projects) or people (signatures, members). */
export type ClarionGoalUnit = { kind: "money" } | { kind: "count"; noun: string; verb: string };

export type ClarionMilestoneCard = { key: string; label: string; detail: string; percent: number; reached: boolean };

/** Every milestone as an achievement card, reached or not, in the order they come. */
export function clarionMilestoneCards(m: ClarionMilestones | null, progress: number, goal: number, unit: ClarionGoalUnit = { kind: "money" }): ClarionMilestoneCard[] {
  if (!m || goal <= 0) return [];
  const out: ClarionMilestoneCard[] = [];
  const pctOf = (v: number) => Math.min(100, Math.round((v / goal) * 100));
  for (const p of m.percents) {
    const at = (goal * p) / 100;
    const label = unit.kind === "money" ? (p === 100 ? "Goal Reached" : p + "% Goal Reached") : count(at) + " " + unit.noun + " " + unit.verb;
    const detail = unit.kind === "money" ? ugx(at) + " raised" : p + "% of " + count(goal) + " " + unit.noun.toLowerCase();
    out.push({ key: "p" + p, label, detail, percent: p, reached: progress >= at });
  }
  for (const a of m.amounts) {
    const label = unit.kind === "money" ? ugx(a) + " Raised" : count(a) + " " + unit.noun + " " + unit.verb;
    const detail = unit.kind === "money" ? pctOf(a) + "% of " + ugx(goal) : pctOf(a) + "% of " + count(goal) + " " + unit.noun.toLowerCase();
    out.push({ key: "a" + a, label, detail, percent: pctOf(a), reached: progress >= a });
  }
  return out.sort((x, y) => x.percent - y.percent);
}
