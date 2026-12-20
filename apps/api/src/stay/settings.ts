import { DEFAULT_STAY_SETTINGS, type StaySettings } from "@peebee/shared";
import { z } from "zod";
import { getSetting } from "../lib/settings.js";

export const staySettingsSchema = z.object({
  catalogueEnabled: z.boolean(),
  sandboxCheckoutEnabled: z.boolean().default(DEFAULT_STAY_SETTINGS.sandboxCheckoutEnabled),
  checkoutHoldMinutes: z.number().int().min(1).max(60).default(DEFAULT_STAY_SETTINGS.checkoutHoldMinutes),
  hostFeeBps: z.number().int().min(0).max(10_000),
});

export async function getStaySettings(): Promise<StaySettings> {
  const stored = await getSetting("stay_config");
  try {
    return staySettingsSchema.parse(JSON.parse(stored));
  } catch {
    return { ...DEFAULT_STAY_SETTINGS };
  }
}
