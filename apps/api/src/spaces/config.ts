import { z } from "zod";
import { spacesDefaults } from "@peebee/shared";
import { getSetting, getPlatformEnvironment } from "../lib/settings.js";
import { hasTable } from "../lib/schema.js";
const mapping = z
  .string()
  .trim()
  .max(100)
  .regex(/^[a-zA-Z0-9_-]*$/)
  .default("");
const hours = z.number().int().positive().max(24);
export const spacesConfig = z
  .object({
    enabled: z.boolean(),
    ugxPerUsd: z.number().int().nonnegative().safe().default(0),
    pickupServiceId: mapping,
    cutleryProductId: mapping,
    bedsheetsProductId: mapping,
    mattressProductId: mapping,
    gasBurnerProductId: mapping,
    sandboxPayment: z.boolean(),
    smsFallback: z.boolean().default(false),
    accessLeadMinutes: z.number().int().min(0).max(1440).default(60),
    reviewMonths: z.number().int().min(6).max(12),
    halfDayHours: hours,
    dayHours: hours,
    viewingMinutes: z.number().int().positive().max(1440),
    feeBps: z.number().int().min(0).max(9999),
    remindersDays: z.number().int().min(0).max(28),
  })
  .refine((v) => v.dayHours > v.halfDayHours);
export async function getSpacesConfig() {
  try {
    return spacesConfig.parse(JSON.parse(await getSetting("spaces_config")));
  } catch {
    return spacesDefaults;
  }
}
export const active = "status='verified_active' AND expires>unixepoch() AND blacklisted=0";
export async function stayGate() {
  if (!(await getSpacesConfig()).enabled && (await getPlatformEnvironment()) === "live") return " AND 0";
  if (!(await getSpacesConfig()).enabled) return "";
  if (!(await hasTable("spaces"))) return " AND 0";
  return (
    " AND EXISTS(SELECT 1 FROM spaces s WHERE s.id=stay_listings.id AND s.owner_id=stay_listings.owner_id AND s.environment=stay_listings.environment AND s.cluster='stay' AND " +
    active +
    ")"
  );
}
