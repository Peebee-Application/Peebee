import { db } from "../db/client.js";
import { hasTable } from "../lib/schema.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { inPractice } from "../db/practice-context.js";

export type SaccoProduct = "circle" | "stage";
export type CheckoutMode = "cash" | "digital" | "both";
export type CheckoutRail = "cash" | "digital";
export const GLOBAL_SCOPE = "*";

// Stage digital settlement is not implemented. Do not enable it by configuration.
export function supportedModes(product: SaccoProduct): readonly CheckoutMode[] {
  return product === "circle" ? ["cash","digital","both"] : ["cash"];
}
export function permits(mode: CheckoutMode | null, rail: CheckoutRail): boolean {
  return mode === null || mode === "both" || mode === rail;
}
export function effectiveMode(global: CheckoutMode | null, override: CheckoutMode | null): CheckoutMode | null {
  return override ?? global;
}
export async function checkoutPolicy(product: SaccoProduct, groupId: string) {
  if (inPractice() || await getPlatformEnvironment()!=="sandbox" || !await hasTable("sacco_checkout_policy")) return null;
  const result = await db.execute({
    sql:"SELECT scope_id,mode FROM sacco_checkout_policy WHERE product=? AND scope_id IN ('*',?)",
    args:[product,groupId],
  });
  const global = result.rows.find(r=>r.scope_id===GLOBAL_SCOPE)?.mode as CheckoutMode | undefined;
  const override = result.rows.find(r=>r.scope_id===groupId)?.mode as CheckoutMode | undefined;
  return effectiveMode(global??null,override??null);
}
export async function checkoutAllowed(product: SaccoProduct, groupId: string, rail: CheckoutRail) {
  return permits(await checkoutPolicy(product,groupId),rail);
}
