import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { logActivity } from "../admin/activity.js";
import { requirePermission } from "../admin/permissions.js";
import { db } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { hasColumn } from "../lib/schema.js";
import { detectMedia, STORE_MEDIA_PREFIX } from "../marketplace/store-items.js";
import { getR2Bucket } from "../storage/r2.js";
import { getLaundrySettings } from "./laundry-settings.js";
import type { Row } from "./service.js";

/**
 * Laundry supplies (Peebee bags in every size, zipper covers, more later) are ordinary products in the Peebee store
 * chosen in Laundry settings, so they sell through the normal cart, checkout and delivery. These admin routes let
 * staff manage them without the merchant app. Mounted under /v1/work.
 */
export const laundryStoreRoutes = new Hono();

const ip = (c: { req: { header: (k: string) => string | undefined } }) => c.req.header("cf-connecting-ip") ?? null;
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "item";
const NO_STORE = { error: "no_laundry_store", message: "Choose the Peebee store that sells laundry supplies first (Pricing & Rules)." } as const;

const parseImages = (r: Row): string[] => {
  try {
    const v = JSON.parse(String(r.images_json ?? "[]"));
    if (Array.isArray(v) && v.length) return v.map(String);
  } catch { /* fall through */ }
  return r.image_url ? [String(r.image_url)] : [];
};
const toSupply = (r: Row) => ({
  id: String(r.id), title: String(r.title), description: String(r.description ?? ""), price: Number(r.price),
  kind: String(r.category_name ?? ""), images: parseImages(r), active: r.status === "active", sortOrder: Number(r.sort_order ?? 0),
});

const supplyFields = {
  title: z.string().trim().min(2).max(120),
  description: z.string().trim().max(2000),
  price: z.number().int().min(0).max(100_000_000),
  /** Size or type, e.g. "Bag · Medium" or "Zipper cover". */
  kind: z.string().trim().max(60),
  images: z.array(z.string().trim().url().max(500)).max(8),
  active: z.boolean(),
  sortOrder: z.number().int().min(0).max(100_000),
};

async function laundryStore() {
  const { storeId } = await getLaundrySettings();
  if (!storeId) return null;
  return ((await db.execute({ sql: "SELECT id, name FROM stores WHERE id = ?", args: [storeId] })).rows[0] as Row | undefined) ?? null;
}

laundryStoreRoutes.get("/admin/laundry/store/products", requirePermission("work.view"), async (c) => {
  const store = await laundryStore();
  if (!store) return c.json({ store: null, products: [] });
  const rows = (await db.execute({ sql: "SELECT * FROM store_products WHERE store_id = ? AND status != 'archived' ORDER BY sort_order, created_at", args: [store.id] })).rows as Row[];
  return c.json({ store: { id: String(store.id), name: String(store.name) }, products: rows.map(toSupply) });
});

laundryStoreRoutes.post("/admin/laundry/store/products", requirePermission("work.manage"), async (c) => {
  const store = await laundryStore();
  if (!store) return c.json(NO_STORE, 409);
  const parsed = z.object({ ...supplyFields, description: supplyFields.description.default(""), kind: supplyFields.kind.default(""), images: supplyFields.images.default([]), active: supplyFields.active.default(false), sortOrder: supplyFields.sortOrder.default(0) })
    .safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const d = parsed.data;
  const id = newId("prod");
  const columns = ["id", "store_id", "title", "slug", "description", "price", "track_inventory", "inventory_quantity", "category_name", "image_url", "status", "sort_order"];
  const values: (string | number | null)[] = [id, String(store.id), d.title, slug(d.title), d.description, d.price, 0, 1000, d.kind || "Laundry supplies", d.images[0] ?? "", d.active ? "active" : "draft", d.sortOrder];
  if (await hasColumn("store_products", "images_json")) { columns.push("images_json"); values.push(JSON.stringify(d.images)); }
  await db.execute({ sql: `INSERT INTO store_products (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`, args: values });
  await logActivity({ actor: c.get("user"), action: "laundry.supply.create", summary: `Added laundry supply "${d.title}"`, entityType: "store_product", entityId: id, after: d, ip: ip(c) });
  return c.json({ id }, 201);
});

laundryStoreRoutes.patch("/admin/laundry/store/products/:id", requirePermission("work.manage"), async (c) => {
  const store = await laundryStore();
  if (!store) return c.json(NO_STORE, 409);
  const id = c.req.param("id") as string;
  const before = (await db.execute({ sql: "SELECT * FROM store_products WHERE id = ? AND store_id = ?", args: [id, store.id] })).rows[0] as Row | undefined;
  if (!before) return c.json({ error: "not_found", message: "Product not found in the laundry store." }, 404);
  const parsed = z.object(supplyFields).partial().safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const d = parsed.data;
  const sets: Record<string, string | number> = {};
  if (d.title != null) { sets.title = d.title; sets.slug = slug(d.title); }
  if (d.description != null) sets.description = d.description;
  if (d.price != null) sets.price = d.price;
  if (d.kind != null) sets.category_name = d.kind || "Laundry supplies";
  if (d.active != null) sets.status = d.active ? "active" : "draft";
  if (d.sortOrder != null) sets.sort_order = d.sortOrder;
  if (d.images) {
    sets.image_url = d.images[0] ?? "";
    if (await hasColumn("store_products", "images_json")) sets.images_json = JSON.stringify(d.images);
  }
  const keys = Object.keys(sets);
  if (keys.length) {
    await db.execute({ sql: `UPDATE store_products SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = datetime('now') WHERE id = ? AND store_id = ?`, args: [...keys.map((k) => sets[k]), id, store.id] });
  }
  await logActivity({ actor: c.get("user"), action: "laundry.supply.update", summary: `Changed laundry supply "${before.title}"`, entityType: "store_product", entityId: id, before, after: d, ip: ip(c) });
  return c.json({ ok: true });
});

laundryStoreRoutes.post(
  "/admin/laundry/store/media",
  requirePermission("work.manage"),
  bodyLimit({ maxSize: 12 * 1024 * 1024, onError: (c) => c.json({ error: "file_too_large", message: "That file is too large." }, 413) }),
  async (c) => {
    const store = await laundryStore();
    if (!store) return c.json(NO_STORE, 409);
    const form = await c.req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File) || !file.size) return c.json({ error: "missing_file", message: "Choose a photo." }, 400);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const detected = detectMedia(bytes);
    if (!detected || detected.kind !== "image") return c.json({ error: "unsupported_file_type", message: "Use a JPG, PNG or WebP photo." }, 400);
    if (bytes.byteLength > 8 * 1024 * 1024) return c.json({ error: "file_too_large", message: "Up to 8 MB." }, 413);
    const key = `${STORE_MEDIA_PREFIX}${String(store.id)}/${newId("img")}.${detected.ext}`;
    await getR2Bucket().put(key, bytes, { httpMetadata: { contentType: detected.type } });
    const path = `/v1/public/media/${key}`;
    const origin = new URL(c.req.url).origin.replace(/^http:\/\/(?!localhost|127\.)/, "https://");
    return c.json({ key, path, url: `${origin}${path}` }, 201);
  },
);
