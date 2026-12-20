import { newId } from "../lib/ids.js";
import type { PlatformEnvironment } from "../lib/settings.js";

/** Permanent identity for a customer-confirmed payment. Store neither the raw key nor card data. */
export async function walletMovementId(kind: "wtu" | "cwd", ownerId: string, environment: PlatformEnvironment, key?: string) {
  if (!key) return newId(kind);
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([kind, ownerId, environment, key])));
  return `${kind}_${Array.from(new Uint8Array(hash), (value) => value.toString(16).padStart(2, "0")).slice(0, 16).join("")}`;
}
