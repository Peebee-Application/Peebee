/**
 * Venue background scene: the photo behind a food business's storefront in the
 * customer app — a daytime one and an optional evening one shown in dark mode.
 * Same upload rules and visibility as the cover (./covers.ts). Columns arrive
 * with migration 0192; until then uploads answer 503 and reads 404.
 */
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { requirePermission } from "../admin/permissions.js";
import { db } from "../db/client.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { hasColumn } from "../lib/schema.js";
import { baseMimeType, extensionForMime } from "../lib/mime.js";
import { getR2Bucket, uploadResponseHeaders } from "../storage/r2.js";
import { newId } from "../lib/ids.js";

export const backgroundRoutes = new Hono();

const MAX_BYTES = 4 * 1024 * 1024;
const column = (variant: string | undefined) => (variant === "dark" ? "background_dark_key" : variant === undefined || variant === "light" ? "background_key" : null);
const ready = () => hasColumn("restaurants", "background_dark_key");
const pending = { error: "migration_pending", message: "Venue backgrounds are being enabled. Please try again shortly." };

backgroundRoutes.post("/restaurants/me/background", requireAuth, requireRole("customer"), bodyLimit({ maxSize: MAX_BYTES + 64 * 1024, onError: (c) => c.json({ error: "file_too_large" }, 413) }), async (c) => {
  const col = column(c.req.query("variant"));
  if (!col) return c.json({ error: "invalid_variant" }, 400);
  const business = (await db.execute({ sql: "SELECT id FROM restaurants WHERE owner_id = ?", args: [c.get("user").sub] })).rows[0];
  if (!business) return c.json({ error: "not_found" }, 404);
  if (!(await ready())) return c.json(pending, 503);
  const form = await c.req.formData().catch(() => null), file = form?.get("file");
  if (!(file instanceof File)) return c.json({ error: "missing_file" }, 400);
  if (!["image/jpeg", "image/png", "image/webp"].includes(baseMimeType(file.type))) return c.json({ error: "unsupported_file_type" }, 400);
  if (!file.size || file.size > MAX_BYTES) return c.json({ error: "file_too_large" }, 400);
  // Unique object names keep a replaced background fresh in client image caches.
  const key = `restaurants/${business.id}/backgrounds/${newId("bg")}.${extensionForMime(file.type, "jpg")}`;
  await getR2Bucket().put(key, await file.arrayBuffer(), { httpMetadata: { contentType: baseMimeType(file.type) } });
  await db.execute({ sql: `UPDATE restaurants SET ${col} = ? WHERE id = ? AND owner_id = ?`, args: [key, String(business.id), c.get("user").sub] });
  return c.json({ ok: true, variant: col === "background_dark_key" ? "dark" : "light", key });
});

backgroundRoutes.delete("/restaurants/me/background", requireAuth, requireRole("customer"), async (c) => {
  const col = column(c.req.query("variant"));
  if (!col) return c.json({ error: "invalid_variant" }, 400);
  const business = (await db.execute({ sql: "SELECT id FROM restaurants WHERE owner_id = ?", args: [c.get("user").sub] })).rows[0];
  if (!business) return c.json({ error: "not_found" }, 404);
  if (!(await ready())) return c.json(pending, 503);
  await db.execute({ sql: `UPDATE restaurants SET ${col} = NULL WHERE id = ? AND owner_id = ?`, args: [String(business.id), c.get("user").sub] });
  return c.json({ ok: true });
});

backgroundRoutes.get("/restaurants/:id/background", requireAuth, async (c, next) => {
  if (c.get("user").role === "admin") return requirePermission("restaurants.view")(c, next);
  await next();
}, async (c) => {
  const col = column(c.req.query("variant"));
  if (!col) return c.json({ error: "invalid_variant" }, 400);
  if (!(await ready())) return c.json({ error: "not_found" }, 404);
  const business = (await db.execute({ sql: "SELECT owner_id,status,environment,background_key,background_dark_key FROM restaurants WHERE id = ?", args: [String(c.req.param("id"))] })).rows[0];
  if (!business) return c.json({ error: "not_found" }, 404);
  if (c.get("user").role !== "admin" && business.owner_id !== c.get("user").sub && (business.status !== "active" || business.environment !== await getPlatformEnvironment())) return c.json({ error: "forbidden" }, 403);
  const key = business[col];
  if (!key) return c.json({ error: "not_found" }, 404);
  const object = await getR2Bucket().get(String(key));
  if (!object) return c.json({ error: "not_found" }, 404);
  return new Response(object.body, { headers: { ...uploadResponseHeaders(object.httpMetadata?.contentType, "image/jpeg"), "Cache-Control": "private, no-store" } });
});
