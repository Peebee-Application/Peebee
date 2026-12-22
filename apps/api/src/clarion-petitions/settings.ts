import {
  sanitizeClarionPetitionsConfig,
  type ClarionPetitionsConfig,
} from "@peebee/shared";
import { getSetting, setSetting } from "../lib/settings.js";

const CONFIG_SETTING_KEY = "clarion_petitions_config" as const;

export async function getClarionPetitionsConfig(): Promise<ClarionPetitionsConfig> {
  const raw = await getSetting(CONFIG_SETTING_KEY);
  try {
    return sanitizeClarionPetitionsConfig(raw ? JSON.parse(raw) : {});
  } catch {
    return sanitizeClarionPetitionsConfig({});
  }
}

export async function saveClarionPetitionsConfig(
  patch: Partial<ClarionPetitionsConfig>,
): Promise<{ before: ClarionPetitionsConfig; after: ClarionPetitionsConfig }> {
  const before = await getClarionPetitionsConfig();
  const merged = {
    ...before,
    ...patch,
  };
  const after = sanitizeClarionPetitionsConfig(merged);
  await setSetting(CONFIG_SETTING_KEY, JSON.stringify(after));
  return { before, after };
}
