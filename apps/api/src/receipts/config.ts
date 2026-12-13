import { getSetting, setSetting } from "../lib/settings.js";
import type { ReceiptStatus } from "./template.js";
import { DEFAULT_ADDONS_CONFIG, normalizeAddonsConfig, type AddonsConfig } from "./addons.js";

/** Admin → Settings → Transaction receipts. Stored as one JSON setting (transaction_receipts). */
export type ReceiptConfig = {
  enabled: boolean;
  successful: boolean;
  pending: boolean;
  abandoned: boolean;
  unsuccessful: boolean;
  /** A payment still pending this long gets a "pending" receipt (instant payments never do). */
  pendingAfterMinutes: number;
  /** A payment still pending this long is treated as abandoned. */
  abandonAfterMinutes: number;
  /** How far back the background sweep looks for changed transactions. */
  lookbackHours: number;
  /** Send receipts for sandbox (test) transactions too. */
  includeSandbox: boolean;
  /** Item, product, course and campaign pictures in the email. */
  images: boolean;
  /** A static route map on ride and delivery receipts (needs a Google, Mapbox or MapTiler key; otherwise a route card). */
  routeMap: boolean;
  /** Upsells, cross-sells, discounts and special offers inside receipts. */
  addons: AddonsConfig;
};

/** Pending is off by default: most mobile-money prompts settle within a minute, and a pending email right before the
 * receipt is noise. Everything else is on, and nothing sends until migration 0193 is applied. */
export const DEFAULT_RECEIPT_CONFIG: ReceiptConfig = {
  enabled: true,
  successful: true,
  pending: false,
  abandoned: true,
  unsuccessful: true,
  pendingAfterMinutes: 5,
  abandonAfterMinutes: 60,
  lookbackHours: 6,
  includeSandbox: false,
  images: true,
  routeMap: true,
  addons: DEFAULT_ADDONS_CONFIG,
};

const clampInt = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

export function normalizeReceiptConfig(raw: unknown): ReceiptConfig {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const bool = (k: keyof ReceiptConfig) => (typeof src[k] === "boolean" ? (src[k] as boolean) : (DEFAULT_RECEIPT_CONFIG[k] as boolean));
  const pendingAfterMinutes = clampInt(src.pendingAfterMinutes, 1, 1440, DEFAULT_RECEIPT_CONFIG.pendingAfterMinutes);
  return {
    enabled: bool("enabled"),
    successful: bool("successful"),
    pending: bool("pending"),
    abandoned: bool("abandoned"),
    unsuccessful: bool("unsuccessful"),
    pendingAfterMinutes,
    abandonAfterMinutes: Math.max(pendingAfterMinutes + 1, clampInt(src.abandonAfterMinutes, 2, 10080, DEFAULT_RECEIPT_CONFIG.abandonAfterMinutes)),
    lookbackHours: clampInt(src.lookbackHours, 1, 72, DEFAULT_RECEIPT_CONFIG.lookbackHours),
    includeSandbox: bool("includeSandbox"),
    images: bool("images"),
    routeMap: bool("routeMap"),
    addons: normalizeAddonsConfig(src.addons),
  };
}

export async function getReceiptConfig(): Promise<ReceiptConfig> {
  try {
    return normalizeReceiptConfig(JSON.parse(await getSetting("transaction_receipts")));
  } catch {
    return { ...DEFAULT_RECEIPT_CONFIG };
  }
}

export async function saveReceiptConfig(patch: Partial<Omit<ReceiptConfig, "addons">> & { addons?: Partial<AddonsConfig> }): Promise<ReceiptConfig> {
  const current = await getReceiptConfig();
  const next = normalizeReceiptConfig({ ...current, ...patch, addons: { ...current.addons, ...(patch.addons ?? {}) } });
  await setSetting("transaction_receipts", JSON.stringify(next));
  return next;
}

/** Global switch plus the per-status switch. */
export function receiptStatusOn(config: ReceiptConfig, status: ReceiptStatus): boolean {
  return config.enabled && config[status] === true;
}
