import { z } from "zod";
import { getSetting, setSetting } from "../lib/settings.js";

/**
 * Maintenance mode for the public website (apps/web on peebee.online and www.peebee.online).
 *
 * One JSON setting, edited in Admin → Settings → Website maintenance. The website Worker reads the public view of it
 * (GET /v1/public/website-maintenance, cached briefly at the edge) and shows the maintenance page while it is on.
 * Nothing else on the platform (the API, the customer, provider and admin apps, the mobile apps, merchant stores)
 * reads it, so they keep working.
 */
export const WEBSITE_MAINTENANCE_MIGRATION = "0195_website_maintenance.sql";
export const SUBSCRIBERS_TABLE = "website_maintenance_subscribers";

export type WebsiteMaintenance = {
  enabled: boolean;
  /** Shown on the maintenance page under the heading. Empty uses the page's own words. */
  message: string;
  /** When the site is expected back (ISO 8601), or null. Drives the page's "back by" line and the Retry-After header. */
  eta: string | null;
  /** SHA-256 (hex) of the owner's preview key. Only the hash is stored; the key itself is shown once in Admin. */
  bypassHash: string;
};

export const DEFAULT_WEBSITE_MAINTENANCE: WebsiteMaintenance = { enabled: false, message: "", eta: null, bypassHash: "" };

export const MESSAGE_MAX = 300;

export const maintenanceInputSchema = z.object({
  enabled: z.boolean(),
  message: z.string().trim().max(MESSAGE_MAX).default(""),
  eta: z
    .string()
    .trim()
    .max(40)
    .nullable()
    .default(null)
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || !Number.isNaN(Date.parse(v)), "Use a valid date and time"),
});
export type MaintenanceInput = z.infer<typeof maintenanceInputSchema>;

export function parseMaintenance(raw: string | null | undefined): WebsiteMaintenance {
  try {
    const v = JSON.parse(raw || "{}") as Partial<WebsiteMaintenance>;
    const eta = typeof v.eta === "string" && !Number.isNaN(Date.parse(v.eta)) ? new Date(v.eta).toISOString() : null;
    return {
      enabled: v.enabled === true,
      message: typeof v.message === "string" ? v.message.slice(0, MESSAGE_MAX) : "",
      eta,
      bypassHash: typeof v.bypassHash === "string" && /^[a-f0-9]{64}$/.test(v.bypassHash) ? v.bypassHash : "",
    };
  } catch {
    return { ...DEFAULT_WEBSITE_MAINTENANCE };
  }
}

export async function getWebsiteMaintenance(): Promise<WebsiteMaintenance> {
  return parseMaintenance(await getSetting("website_maintenance"));
}

export async function saveWebsiteMaintenance(next: WebsiteMaintenance): Promise<void> {
  await setSetting("website_maintenance", JSON.stringify(next));
}

/** What the website Worker needs: no admin details beyond the preview-key hash (a hash of a random key reveals nothing). */
export function publicMaintenanceView(cfg: WebsiteMaintenance) {
  return cfg.enabled
    ? { enabled: true, message: cfg.message, eta: cfg.eta, bypassHash: cfg.bypassHash }
    : { enabled: false, message: "", eta: null, bypassHash: "" };
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A fresh, URL-safe preview key (192 bits). */
export function newBypassKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
