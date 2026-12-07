import { Hono } from "hono";
import { z } from "zod";
import type { ProductRatingDistribution, ProductReview, ProductReviewSummary } from "@peebee/shared";
import { requireAuth, requireRole, resolveOptionalAuth } from "../auth/middleware.js";
import { db } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { getShoppingFeatureSettings } from "../settings/shopping-features.js";
import { findPublicStore } from "./public.js";

type Row = Record<string, unknown>;

/** Product page extras: verified product reviews and saved (hearted) products. Each is an admin switch
 * (Shopping features) and also waits for migration 0189, so nothing breaks before it is applied. */
export const productExtrasRoutes = new Hono();

const DELIVERED = "o.stage IN ('Handover','Settle')";

async function reviewsReady(): Promise<boolean> {
  if (!(await getShoppingFeatureSettings()).productReviewsEnabled) return false;
  return (await hasTable("store_product_reviews")) && (await hasColumn("list_items", "source_product_id"));
}
async function savedReady(): Promise<boolean> {
  if (!(await getShoppingFeatureSettings()).savedProductsEnabled) return false;
  return hasTable("saved_products");
}

/** The product, only when a customer can see it (active, in this environment, in a public store). */
async function publicProduct(id: string): Promise<Row | null> {
  const res = await db.execute({
    sql: `SELECT p.id, p.store_id FROM store_products p JOIN stores s ON s.id = p.store_id
          WHERE p.id = ? AND p.status = 'active' AND s.status = 'active' AND s.environment = ? LIMIT 1`,
    args: [id, await getPlatformEnvironment()],
  });
  const row = res.rows[0] as Row | undefined;
  if (!row || !(await findPublicStore(String(row.store_id)))) return null;
  return row;
}

const unavailable: ProductReviewSummary = { available: false, averageRating: null, ratingCount: 0, distribution: [0, 0, 0, 0, 0], reviews: [], myReview: null, eligibleOrderId: null };

function toReview(r: Row): ProductReview {
  return { id: String(r.id), rating: Number(r.rating), comment: r.comment == null ? null : String(r.comment), authorName: String(r.name ?? "Customer").split(/\s+/)[0] || "Customer", createdAt: String(r.updated_at ?? r.created_at) };
}

async function eligibleOrder(customerId: string, productId: string, environment: string): Promise<string | null> {
  const res = await db.execute({
    sql: `SELECT o.id FROM orders o JOIN list_items l ON l.list_id = o.list_id
          WHERE o.customer_id = ? AND o.environment = ? AND ${DELIVERED} AND l.source_product_id = ?
          ORDER BY o.created_at DESC LIMIT 1`,
    args: [customerId, environment, productId],
  });
  return res.rows[0] ? String((res.rows[0] as Row).id) : null;
}

productExtrasRoutes.get("/marketplace/products/:id/reviews", async (c) => {
  const id = c.req.param("id")!;
  if (!(await publicProduct(id))) return c.json({ error: "product_not_found" }, 404);
  if (!(await reviewsReady())) return c.json(unavailable);
  const environment = await getPlatformEnvironment();
  const user = await resolveOptionalAuth(c);
  const counted = `FROM store_product_reviews r JOIN orders o ON o.id = r.order_id WHERE r.product_id = ? AND o.environment = ? AND ${DELIVERED}`;
  const [summary, buckets, latest, mine, eligible] = await Promise.all([
    db.execute({ sql: `SELECT AVG(r.rating) AS average_rating, COUNT(*) AS rating_count ${counted}`, args: [id, environment] }),
    db.execute({ sql: `SELECT r.rating, COUNT(*) AS n ${counted} GROUP BY r.rating`, args: [id, environment] }),
    db.execute({ sql: `SELECT r.id, r.rating, r.comment, r.created_at, r.updated_at, u.name FROM store_product_reviews r JOIN users u ON u.id = r.customer_id JOIN orders o ON o.id = r.order_id WHERE r.product_id = ? AND o.environment = ? AND ${DELIVERED} ORDER BY r.updated_at DESC, r.id DESC LIMIT 20`, args: [id, environment] }),
    user ? db.execute({ sql: `SELECT r.id, r.rating, r.comment, r.created_at, r.updated_at, u.name FROM store_product_reviews r JOIN users u ON u.id = r.customer_id WHERE r.product_id = ? AND r.customer_id = ?`, args: [id, user.sub] }) : null,
    user ? eligibleOrder(user.sub, id, environment) : null,
  ]);
  const row = summary.rows[0] as Row;
  const distribution: ProductRatingDistribution = [0, 0, 0, 0, 0];
  for (const b of buckets.rows as Row[]) {
    const stars = Number(b.rating);
    if (stars >= 1 && stars <= 5) distribution[5 - stars] = Number(b.n);
  }
  const result: ProductReviewSummary = {
    available: true,
    averageRating: row?.average_rating == null ? null : Math.round(Number(row.average_rating) * 10) / 10,
    ratingCount: Number(row?.rating_count ?? 0),
    distribution,
    reviews: (latest.rows as Row[]).map(toReview),
    myReview: mine?.rows[0] ? toReview(mine.rows[0] as Row) : null,
    eligibleOrderId: eligible ?? null,
  };
  return c.json(result);
});

const reviewBody = z.object({ orderId: z.string().min(1), rating: z.number().int().min(1).max(5), comment: z.string().trim().max(2000).optional() });

productExtrasRoutes.put("/marketplace/products/:id/review", requireAuth, requireRole("customer"), async (c) => {
  const id = c.req.param("id")!;
  if (!(await reviewsReady())) return c.json({ error: "reviews_unavailable", message: "Product reviews are not available yet. Please try again later." }, 503);
  if (!(await publicProduct(id))) return c.json({ error: "product_not_found" }, 404);
  const parsed = reviewBody.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const customer = c.get("user").sub;
  const environment = await getPlatformEnvironment();
  const purchase = await db.execute({
    sql: `SELECT o.id FROM orders o JOIN list_items l ON l.list_id = o.list_id
          WHERE o.id = ? AND o.customer_id = ? AND o.environment = ? AND ${DELIVERED} AND l.source_product_id = ? LIMIT 1`,
    args: [parsed.data.orderId, customer, environment, id],
  });
  if (!purchase.rows.length) return c.json({ error: "verified_purchase_required", message: "You can review this item after an order with it has been delivered to you." }, 403);
  await db.execute({
    sql: `INSERT INTO store_product_reviews (id, product_id, order_id, customer_id, rating, comment) VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(product_id, customer_id) DO UPDATE SET order_id = excluded.order_id, rating = excluded.rating, comment = excluded.comment, updated_at = datetime('now')`,
    args: [newId("prev"), id, parsed.data.orderId, customer, parsed.data.rating, parsed.data.comment || null],
  });
  return c.json({ ok: true });
});

productExtrasRoutes.get("/marketplace/products/:id/saved", requireAuth, async (c) => {
  const id = c.req.param("id")!;
  if (!(await savedReady())) return c.json({ available: false, saved: false });
  const res = await db.execute({ sql: "SELECT 1 FROM saved_products WHERE customer_id = ? AND product_id = ?", args: [c.get("user").sub, id] });
  return c.json({ available: true, saved: res.rows.length > 0 });
});

productExtrasRoutes.put("/marketplace/products/:id/saved", requireAuth, requireRole("customer"), async (c) => {
  const id = c.req.param("id")!;
  if (!(await savedReady())) return c.json({ error: "saved_unavailable", message: "Saving items is not available yet." }, 503);
  const parsed = z.object({ saved: z.boolean() }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
  const customer = c.get("user").sub;
  if (parsed.data.saved) {
    if (!(await publicProduct(id))) return c.json({ error: "product_not_found" }, 404);
    await db.execute({ sql: "INSERT INTO saved_products (customer_id, product_id) VALUES (?, ?) ON CONFLICT(customer_id, product_id) DO NOTHING", args: [customer, id] });
  } else {
    await db.execute({ sql: "DELETE FROM saved_products WHERE customer_id = ? AND product_id = ?", args: [customer, id] });
  }
  return c.json({ available: true, saved: parsed.data.saved });
});

/** The signed-in customer's saved products that are still on sale, newest first. */
productExtrasRoutes.get("/marketplace/saved-products", requireAuth, async (c) => {
  if (!(await savedReady())) return c.json({ available: false, products: [] });
  const res = await db.execute({
    sql: `SELECT p.id, p.store_id, p.title, p.price, p.compare_at_price, p.image_url, s.name AS store_name
          FROM saved_products sp JOIN store_products p ON p.id = sp.product_id JOIN stores s ON s.id = p.store_id
          WHERE sp.customer_id = ? AND p.status = 'active' AND s.status = 'active' AND s.environment = ?
          ORDER BY sp.created_at DESC LIMIT 100`,
    args: [c.get("user").sub, await getPlatformEnvironment()],
  });
  return c.json({ available: true, products: res.rows });
});
