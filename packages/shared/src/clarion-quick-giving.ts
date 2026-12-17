/**
 * Clarion quick giving: the UGX amounts a giver can tap instead of typing one.
 *
 * Admin › Settings › Channels keeps one master list of amounts, each switched on or off, and how many a single
 * Clarion fund call may show (5 unless Admin changes it). A creator picks up to that many from the switched-on
 * amounts when starting or editing a campaign; a call whose creator picked none shows Admin's switched-on amounts.
 * Every give screen also keeps an "Other amount" field, so these are shortcuts, never limits.
 */

export type QuickGivingAmount = { amountUgx: number; active: boolean };
export type QuickGivingConfig = { maxPerCall: number; amounts: QuickGivingAmount[] };
/** What clients see: the switched-on amounts, smallest first, and how many one call may show. */
export type QuickGivingPublic = { amounts: number[]; maxPerCall: number };

export const QUICK_GIVING_LIMITS = { minPerCall: 1, maxPerCall: 10, maxAmounts: 20, minAmountUgx: 500, maxAmountUgx: 100_000_000 } as const;

export const DEFAULT_QUICK_GIVING: QuickGivingConfig = {
  maxPerCall: 5,
  amounts: [
    { amountUgx: 5_000, active: true },
    { amountUgx: 10_000, active: true },
    { amountUgx: 25_000, active: true },
    { amountUgx: 50_000, active: true },
    { amountUgx: 100_000, active: true },
    { amountUgx: 250_000, active: false },
  ],
};

const isAmount = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n) && Math.round(n) >= QUICK_GIVING_LIMITS.minAmountUgx && Math.round(n) <= QUICK_GIVING_LIMITS.maxAmountUgx;

export function clampQuickGivingMax(n: unknown): number {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return DEFAULT_QUICK_GIVING.maxPerCall;
  return Math.min(QUICK_GIVING_LIMITS.maxPerCall, Math.max(QUICK_GIVING_LIMITS.minPerCall, v));
}

/** Cleans anything stored or submitted: whole UGX within limits, no repeats, smallest first, at most 20. */
export function sanitizeQuickGiving(raw: unknown): QuickGivingConfig {
  if (!raw || typeof raw !== "object") return { maxPerCall: DEFAULT_QUICK_GIVING.maxPerCall, amounts: DEFAULT_QUICK_GIVING.amounts.map((a) => ({ ...a })) };
  const r = raw as { maxPerCall?: unknown; amounts?: unknown };
  const seen = new Map<number, boolean>();
  if (Array.isArray(r.amounts)) {
    for (const item of r.amounts) {
      const amount = typeof item === "number" ? item : item && typeof item === "object" ? (item as { amountUgx?: unknown }).amountUgx : undefined;
      if (!isAmount(amount)) continue;
      const value = Math.round(amount);
      const active = typeof item === "number" ? true : (item as { active?: unknown }).active !== false;
      if (!seen.has(value)) seen.set(value, active);
    }
  } else {
    for (const a of DEFAULT_QUICK_GIVING.amounts) seen.set(a.amountUgx, a.active);
  }
  const amounts = [...seen.entries()].sort((a, b) => a[0] - b[0]).slice(0, QUICK_GIVING_LIMITS.maxAmounts).map(([amountUgx, active]) => ({ amountUgx, active }));
  return { maxPerCall: r.maxPerCall === undefined ? DEFAULT_QUICK_GIVING.maxPerCall : clampQuickGivingMax(r.maxPerCall), amounts };
}

export function publicQuickGiving(cfg: QuickGivingConfig): QuickGivingPublic {
  return { amounts: cfg.amounts.filter((a) => a.active).map((a) => a.amountUgx), maxPerCall: cfg.maxPerCall };
}

/** Reads a stored per-call list (JSON text or an array) into whole positive amounts, smallest first, no repeats. */
export function parseQuickGivingList(raw: unknown): number[] {
  let list: unknown = raw;
  if (typeof raw === "string") {
    try { list = JSON.parse(raw); } catch { return []; }
  }
  if (!Array.isArray(list)) return [];
  return [...new Set(list.filter(isAmount).map((n) => Math.round(n)))].sort((a, b) => a - b);
}

/** Problems with a creator's pick, or null when it is fine. */
export function checkQuickGivingPick(pick: number[], cfg: QuickGivingPublic): string | null {
  if (pick.length > cfg.maxPerCall) return `Pick up to ${cfg.maxPerCall} quick giving amounts.`;
  if (pick.some((n) => !cfg.amounts.includes(n))) return "Pick quick giving amounts from the list.";
  return null;
}

/**
 * The amounts a give screen shows for one call: the creator's pick that is still switched on in Admin, else
 * Admin's switched-on amounts, within the donation limits, at most maxPerCall.
 */
export function givingAmountsFor(pick: number[] | null | undefined, cfg: QuickGivingPublic | null | undefined, limits: { minUgx?: number; maxUgx?: number } = {}): number[] {
  const conf = cfg ?? publicQuickGiving(DEFAULT_QUICK_GIVING);
  const fits = (n: number) => n >= (limits.minUgx ?? 0) && n <= (limits.maxUgx ?? Infinity);
  const chosen = (pick ?? []).filter((n) => conf.amounts.includes(n) && fits(n));
  const list = chosen.length ? chosen : conf.amounts.filter(fits);
  return [...new Set(list)].sort((a, b) => a - b).slice(0, conf.maxPerCall);
}
