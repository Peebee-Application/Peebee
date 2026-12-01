import { Hono } from "hono";
import { z } from "zod";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { requirePermission } from "../admin/permissions.js";
import { logActivity } from "../admin/activity.js";
import { clientIp } from "../lib/ratelimit.js";
import { hasTable } from "../lib/schema.js";
import { db } from "../db/client.js";
import { addCloudinaryAccount, cloudinaryRotationStatus, listCloudinaryAccounts, removeCloudinaryAccount, setCloudinaryAccountEnabled } from "./media.js";

export const mediaAdminRoutes = new Hono();
const gate = [requireAuth, requireRole("admin"), requirePermission("settings.manage")] as const;
const addSchema = z.object({ label: z.string().trim().min(1).max(60), cloudName: z.string().trim().min(2).max(100), apiKey: z.string().trim().min(4).max(30), apiSecret: z.string().min(8).max(300) }).strict();
const timezoneSchema = z.object({ rotationTimezone: z.string().trim().min(1).max(100) }).strict();

async function tableReady(): Promise<boolean> { return (await Promise.all([hasTable("cloudinary_accounts"), hasTable("cloudinary_media"), hasTable("cloudinary_rotation_state")])).every(Boolean); }
async function configuredTimezone(): Promise<string> {
  try { const row = (await db.execute({ sql: "SELECT value FROM settings WHERE key='cloudinary_rotation_timezone'", args: [] })).rows[0]; if (typeof row?.value === "string") { new Intl.DateTimeFormat("en", { timeZone: row.value }); return row.value; } } catch { /* A fresh install uses the safe Kampala default. */ }
  return "Africa/Kampala";
}

mediaAdminRoutes.get("/admin/media/cloudinary", ...gate, async (c) => {
  const ready = await tableReady();
  if (!ready) return c.json({ tableReady: false, encryptionConfigured: !!process.env.CREDENTIALS_ENCRYPTION_KEY, rotationTimezone: "Africa/Kampala", accounts: [] });
  const status = await cloudinaryRotationStatus();
  const accounts = await listCloudinaryAccounts();
  return c.json({ tableReady: true, encryptionConfigured: !!process.env.CREDENTIALS_ENCRYPTION_KEY, rotationTimezone: status.timezone, activeAccountId: status.accountId, accounts });
});

mediaAdminRoutes.post("/admin/media/cloudinary/accounts", ...gate, async (c) => {
  const parsed = addSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_account", message: "Enter a name and valid Cloudinary credentials." }, 400);
  if (!(await tableReady())) return c.json({ error: "migration_pending", message: "Apply migration 0172_cloudinary_media.sql first." }, 503);
  try {
    const id = await addCloudinaryAccount(parsed.data.label, parsed.data);
    await logActivity({ actor: c.get("user"), action: "media.cloudinary.account.add", entityType: "cloudinary_account", entityId: id, summary: `Linked Cloudinary account “${parsed.data.label}”`, after: { label: parsed.data.label, cloudName: parsed.data.cloudName }, ip: clientIp(c) });
    return c.json(await mediaOverview(), 201);
  } catch (error) {
    return c.json({ error: "account_not_added", message: error instanceof Error ? error.message : "Cloudinary account could not be linked." }, 400);
  }
});

mediaAdminRoutes.patch("/admin/media/cloudinary/accounts/:id", ...gate, async (c) => {
  if (!(await tableReady())) return c.json({ error: "migration_pending", message: "Apply migration 0172_cloudinary_media.sql first." }, 503);
  const parsed = z.object({ enabled: z.boolean() }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_status" }, 400);
  const id = c.req.param("id")!;
  await setCloudinaryAccountEnabled(id, parsed.data.enabled);
  await logActivity({ actor: c.get("user"), action: "media.cloudinary.account.status", entityType: "cloudinary_account", entityId: id, summary: `${parsed.data.enabled ? "Enabled" : "Paused"} a Cloudinary account`, after: { enabled: parsed.data.enabled }, ip: clientIp(c) });
  return c.json(await mediaOverview());
});

mediaAdminRoutes.delete("/admin/media/cloudinary/accounts/:id", ...gate, async (c) => {
  if (!(await tableReady())) return c.json({ error: "migration_pending", message: "Apply migration 0172_cloudinary_media.sql first." }, 503);
  const id = c.req.param("id")!;
  const removed = await removeCloudinaryAccount(id);
  if (!removed) return c.json({ error: "account_in_use", message: "This account still owns files. Pause it to stop new uploads while preserving those files." }, 409);
  await logActivity({ actor: c.get("user"), action: "media.cloudinary.account.remove", entityType: "cloudinary_account", entityId: id, summary: "Removed a Cloudinary account", ip: clientIp(c) });
  return c.json(await mediaOverview());
});

mediaAdminRoutes.put("/admin/media/cloudinary/settings", ...gate, async (c) => {
  const parsed = timezoneSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_timezone", message: "Choose a valid timezone." }, 400);
  try { new Intl.DateTimeFormat("en", { timeZone: parsed.data.rotationTimezone }); } catch { return c.json({ error: "invalid_timezone", message: "Choose a valid timezone." }, 400); }
  if (!(await tableReady())) return c.json({ error: "migration_pending", message: "Apply migration 0172_cloudinary_media.sql first." }, 503);
  const before = await configuredTimezone();
  await db.execute({ sql: `INSERT INTO settings(key,value) VALUES('cloudinary_rotation_timezone',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=datetime('now')`, args: [parsed.data.rotationTimezone] });
  await logActivity({ actor: c.get("user"), action: "media.cloudinary.rotation_timezone", entityType: "settings", entityId: "cloudinary_rotation_timezone", summary: "Changed Cloudinary daily rotation timezone", before: { timezone: before }, after: { timezone: parsed.data.rotationTimezone }, ip: clientIp(c) });
  return c.json(await mediaOverview());
});

async function mediaOverview() {
  const status = await cloudinaryRotationStatus();
  const accounts = await listCloudinaryAccounts();
  return { tableReady: true, encryptionConfigured: !!process.env.CREDENTIALS_ENCRYPTION_KEY, rotationTimezone: status.timezone, activeAccountId: status.accountId, accounts };
}
