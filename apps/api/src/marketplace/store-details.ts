import { Hono } from "hono";
import { z } from "zod";
import { requireAuth } from "../auth/middleware.js";
import { db } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { getDeliverySettings, getMarketplaceSettings } from "../lib/settings.js";
import { roadKm, round1 } from "../lib/road-distance.js";
import { planRelay } from "../relay/service.js";
import { parseOpeningHours, roundFare, type StoreDetailsData } from "@peebee/shared";
import { findPublicStore } from "./public.js";

type Row = Record<string, unknown>;

/**
 * What the store details sheet on the customer store page shows beyond the public store row.
 * Every part is null when its data is missing, its table/column isn't migrated yet (0190),
 * or the admin switched it off in Marketplace settings, and the sheet hides that part.
 */
export type StoreDetailsPayload = StoreDetailsData;

const num = (v: unknown) => (v == null || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

/** "Aisha Nakato" -> "Aisha N." — reviews never show a full name or any contact detail. */
export function reviewerName(name: unknown): string {
  const parts = String(name ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "Peebee customer";
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.` : parts[0];
}

export async function storeDetailsFor(store: Row, customer: { lat: number; lng: number } | null): Promise<StoreDetailsPayload> {
  const settings = await getMarketplaceSettings();
  const storeId = String(store.id);
  const out: StoreDetailsPayload = { sheet: settings.storeDetailsSheetEnabled, opening_hours: null, delivery_eta: null, delivery_estimate: null, rating: null, reviews: [], follow: null };
  if (!out.sheet) return out;

  if (settings.storeOpeningHoursEnabled && (await hasColumn("stores", "opening_hours_json"))) {
    out.opening_hours = parseOpeningHours(store.opening_hours_json);
  }

  const deliveryOn = !(store.delivery_enabled === 0 || store.delivery_enabled === false);
  if (deliveryOn && (await hasColumn("stores", "delivery_eta_min_minutes"))) {
    const min = num(store.delivery_eta_min_minutes);
    const max = num(store.delivery_eta_max_minutes);
    if ((min && min > 0) || (max && max > 0)) out.delivery_eta = { min: min && min > 0 ? min : null, max: max && max > 0 ? max : null };
  }

  const sLat = num(store.lat);
  const sLng = num(store.lng);
  if (settings.storeDeliveryEstimateEnabled && deliveryOn && customer && sLat != null && sLng != null) {
    try {
      const from = { lat: sLat, lng: sLng };
      const km = await roadKm(from, customer);
      // A trip long enough for a relay is priced differently at checkout, so no single number is shown for it.
      const relay = await planRelay({ ...from, name: String(store.name ?? "Store") }, { ...customer, name: "Your door" }, { tripKm: km }).catch(() => null);
      if (!relay && Number.isFinite(km)) {
        const delivery = await getDeliverySettings();
        out.delivery_estimate = { fee: roundFare(km * delivery.deliveryRatePerKm, delivery.minimumDeliveryFee), km: round1(km) };
      }
    } catch {
      out.delivery_estimate = null;
    }
  }

  if (settings.storeReviewsEnabled && (await hasTable("store_reviews"))) {
    const agg = await db.execute({ sql: "SELECT COUNT(*) AS n, AVG(rating) AS avg FROM store_reviews WHERE store_id = ? AND status = 'published'", args: [storeId] });
    const count = Number(agg.rows[0]?.n ?? 0);
    if (count >= settings.storeReviewsMinCount) {
      out.rating = { average: Math.round(Number(agg.rows[0]?.avg ?? 0) * 10) / 10, count };
      const latest = await db.execute({
        sql: `SELECT r.id, r.rating, r.comment, r.created_at, u.name FROM store_reviews r LEFT JOIN users u ON u.id = r.customer_id
              WHERE r.store_id = ? AND r.status = 'published' AND r.comment IS NOT NULL AND TRIM(r.comment) != '' ORDER BY r.created_at DESC LIMIT 3`,
        args: [storeId],
      });
      out.reviews = (latest.rows as Row[]).map((r) => ({ id: String(r.id), name: reviewerName(r.name), rating: Number(r.rating), comment: String(r.comment), created_at: String(r.created_at) }));
    }
  }

  if (settings.storeFollowEnabled && (await hasTable("store_follows"))) out.follow = { enabled: true };
  return out;
}

export const storeDetailsRoutes = new Hono();

async function followableStore(id: string) {
  const settings = await getMarketplaceSettings();
  if (!settings.storeDetailsSheetEnabled || !settings.storeFollowEnabled || !(await hasTable("store_follows"))) return { error: "follow_unavailable" as const };
  const store = await findPublicStore(id);
  if (!store) return { error: "store_not_found" as const };
  return { store };
}

storeDetailsRoutes.get("/marketplace/stores/:id/follow", requireAuth, async (c) => {
  const found = await followableStore(c.req.param("id")!);
  if ("error" in found) return c.json({ error: found.error }, 404);
  const user = c.get("user");
  const res = await db.execute({ sql: "SELECT 1 FROM store_follows WHERE store_id = ? AND user_id = ? LIMIT 1", args: [String(found.store.id), user.sub] });
  return c.json({ following: Boolean(res.rows[0]) });
});

storeDetailsRoutes.put("/marketplace/stores/:id/follow", requireAuth, async (c) => {
  const parsed = z.object({ following: z.boolean() }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const found = await followableStore(c.req.param("id")!);
  if ("error" in found) return c.json({ error: found.error }, 404);
  const user = c.get("user");
  const storeId = String(found.store.id);
  if (parsed.data.following) {
    await db.execute({ sql: "INSERT OR IGNORE INTO store_follows (store_id, user_id) VALUES (?, ?)", args: [storeId, user.sub] });
  } else {
    await db.execute({ sql: "DELETE FROM store_follows WHERE store_id = ? AND user_id = ?", args: [storeId, user.sub] });
  }
  return c.json({ following: parsed.data.following });
});

/** A customer reviews the store on one of their own finished orders, once per order. */
storeDetailsRoutes.post("/marketplace/orders/:id/store-review", requireAuth, async (c) => {
  const settings = await getMarketplaceSettings();
  if (!settings.storeReviewsEnabled || !(await hasTable("store_reviews"))) return c.json({ error: "reviews_unavailable" }, 404);
  const parsed = z.object({ rating: z.number().int().min(1).max(5), comment: z.string().trim().max(500).optional() }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const user = c.get("user");
  const orderRes = await db.execute({ sql: "SELECT id, customer_id, store_id, stage FROM orders WHERE id = ? LIMIT 1", args: [c.req.param("id")!] });
  const order = orderRes.rows[0] as Row | undefined;
  if (!order || String(order.customer_id) !== user.sub) return c.json({ error: "order_not_found" }, 404);
  if (!order.store_id) return c.json({ error: "not_a_store_order" }, 400);
  if (!["Handover", "Settle"].includes(String(order.stage))) return c.json({ error: "order_not_finished", message: "You can review the store once your order has arrived." }, 409);
  const exists = await db.execute({ sql: "SELECT id FROM store_reviews WHERE order_id = ? LIMIT 1", args: [String(order.id)] });
  if (exists.rows[0]) return c.json({ error: "already_reviewed" }, 409);
  const id = newId("srev");
  await db.execute({
    sql: "INSERT INTO store_reviews (id, store_id, order_id, customer_id, rating, comment) VALUES (?, ?, ?, ?, ?, ?)",
    args: [id, String(order.store_id), String(order.id), user.sub, parsed.data.rating, parsed.data.comment?.trim() || null],
  });
  return c.json({ review: { id, rating: parsed.data.rating } }, 201);
});
