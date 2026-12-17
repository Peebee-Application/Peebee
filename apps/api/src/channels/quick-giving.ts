import { DEFAULT_QUICK_GIVING, publicQuickGiving, sanitizeQuickGiving, type QuickGivingConfig, type QuickGivingPublic } from "@peebee/shared";
import { getSetting, setSetting } from "../lib/settings.js";

/**
 * Clarion quick giving amounts, set in Admin › Settings › Channels. One master list of UGX amounts (each switched on
 * or off) and how many one Clarion fund call may show. See packages/shared/src/clarion-quick-giving.ts.
 */
export async function getQuickGiving(): Promise<QuickGivingConfig> {
  try {
    return sanitizeQuickGiving(JSON.parse(await getSetting("clarion_quick_giving")));
  } catch {
    return sanitizeQuickGiving(DEFAULT_QUICK_GIVING);
  }
}

export async function getPublicQuickGiving(): Promise<QuickGivingPublic> {
  return publicQuickGiving(await getQuickGiving());
}

export async function saveQuickGiving(input: unknown): Promise<{ before: QuickGivingConfig; after: QuickGivingConfig }> {
  const before = await getQuickGiving();
  const after = sanitizeQuickGiving(input);
  await setSetting("clarion_quick_giving", JSON.stringify(after));
  return { before, after };
}
