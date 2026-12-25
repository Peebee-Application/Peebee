import { ownedRestaurantRows } from "./ownership.js";
import { Hono } from "hono";
import { z } from "zod";
import {
  FOOD_ORDER_HISTORY_STAGES,
  type FoodSellerOrder,
  type FoodSellerStatus,
} from "@peebee/shared";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { db } from "../db/client.js";
import { newId, newPin } from "../lib/ids.js";
import { hasColumn } from "../lib/schema.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { notifyUser } from "../lib/webpush.js";
import { cancelCustomerOrder } from "../orders/time-fees.js";

export const sellerOrderRoutes = new Hono();
const querySchema = z.object({
  view: z.enum(["active", "history"]).default("active"),
  cursor: z.string().max(400).optional(),
});
const cursorSchema = z.object({
  createdAt: z.string().min(1).max(64),
  id: z.string().min(1).max(120),
});
type Row = Record<string, unknown>;

async function loadOwnedOrder(userId: string, orderId: string): Promise<{ restaurant: Row; order: Row } | null> {
  const owned = await ownedRestaurantRows(userId);
  const restaurant = owned.rows[0] as Row | undefined;
  if (!restaurant) return null;
  const environment = await getPlatformEnvironment();
  const res = await db.execute({
    sql: "SELECT * FROM orders WHERE id = ? AND restaurant_id = ? AND environment = ?",
    args: [orderId, String(restaurant.id), environment],
  });
  const order = res.rows[0] as Row | undefined;
  if (!order) return null;
  return { restaurant, order };
}

sellerOrderRoutes.get(
  "/restaurants/me/orders",
  requireAuth,
  requireRole("customer"),
  async (c) => {
    const parsed = querySchema.safeParse(c.req.query());
    if (!parsed.success) return c.json({ error: "invalid_query" }, 400);
    let cursor: z.infer<typeof cursorSchema> | undefined;
    if (parsed.data.cursor) {
      try {
        const value = cursorSchema.safeParse(JSON.parse(parsed.data.cursor));
        if (!value.success) return c.json({ error: "invalid_cursor" }, 400);
        cursor = value.data;
      } catch {
        return c.json({ error: "invalid_cursor" }, 400);
      }
    }
    const owned = await ownedRestaurantRows(c.get("user").sub);
    const restaurantId = owned.rows[0]?.id;
    if (!restaurantId) return c.json({ error: "not_found" }, 404);
    const environment = await getPlatformEnvironment();
    const terminal = FOOD_ORDER_HISTORY_STAGES;
    const hasLifecycle = await hasColumn("orders", "food_seller_status");
    const lifecycleCols = hasLifecycle
      ? `,o.food_seller_status,o.food_prep_minutes,o.food_pickup_code,o.food_fulfillment_mode,o.food_bags_count,o.food_pickup_seller_confirmed_at,o.food_pickup_rider_confirmed_at`
      : "";
    const [result, totals] = await Promise.all([
      db.execute({
        sql: `SELECT o.id,o.stage,o.list_id,o.customer_id,o.created_at,o.updated_at,c.name AS customer_name,r.name AS rider_name${lifecycleCols}
            FROM orders o JOIN users c ON c.id=o.customer_id LEFT JOIN users r ON r.id=o.rider_id
            WHERE o.restaurant_id=? AND o.environment=?
            AND o.stage ${parsed.data.view === "history" ? "IN" : "NOT IN"} (?,?,?)
            ${cursor ? "AND (o.created_at < ? OR (o.created_at = ? AND o.id < ?))" : ""}
            ORDER BY o.created_at DESC,o.id DESC LIMIT 51`,
        args: [
          String(restaurantId),
          environment,
          ...terminal,
          ...(cursor ? [cursor.createdAt, cursor.createdAt, cursor.id] : []),
        ],
      }),
      db.execute({
        sql: `SELECT SUM(CASE WHEN stage IN (?,?,?) THEN 0 ELSE 1 END) AS active,SUM(CASE WHEN stage IN (?,?,?) THEN 1 ELSE 0 END) AS history FROM orders WHERE restaurant_id=? AND environment=?`,
        args: [...terminal, ...terminal, String(restaurantId), environment],
      }),
    ]);
    const page = (result.rows as Row[]).slice(0, 50);
    const listIds = [...new Set(page.map((order) => String(order.list_id)))];
    const itemRows = listIds.length
      ? ((
          await db.execute({
            sql: `SELECT list_id,name,quantity,unit_price FROM list_items WHERE list_id IN (${listIds.map(() => "?").join(",")}) ORDER BY created_at,id`,
            args: listIds,
          })
        ).rows as Row[])
      : [];
    const byList = new Map<string, FoodSellerOrder["items"]>();
    for (const item of itemRows) {
      const listId = String(item.list_id);
      const items = byList.get(listId) ?? [];
      items.push({
        name: String(item.name),
        quantity: Number(item.quantity),
        unitPrice: item.unit_price == null ? null : Number(item.unit_price),
      });
      byList.set(listId, items);
    }
    const orders: FoodSellerOrder[] = page.map((order) => {
      const items = byList.get(String(order.list_id)) ?? [];
      const stage = String(order.stage);
      const funded = !["Create", "Match", "Fund", "Cancelled"].includes(stage);
      return {
        id: String(order.id),
        stage,
        customerId: String(order.customer_id),
        customerName: String(order.customer_name),
        riderName: order.rider_name == null ? null : String(order.rider_name),
        createdAt: String(order.created_at),
        updatedAt: String(order.updated_at),
        items,
        itemsTotal:
          items.length && items.every((item) => item.unitPrice != null)
            ? items.reduce(
                (sum, item) => sum + item.quantity * (item.unitPrice ?? 0),
                0,
              )
            : null,
        ...(hasLifecycle
          ? {
              sellerStatus: (order.food_seller_status as FoodSellerStatus | null) ?? (funded ? "pending_acceptance" : null),
              prepMinutes: order.food_prep_minutes == null ? null : Number(order.food_prep_minutes),
              pickupCode: order.food_pickup_code == null ? null : String(order.food_pickup_code),
              fulfillmentMode: (order.food_fulfillment_mode === "collection" ? "collection" : "delivery") as "delivery" | "collection",
              bagsCount: order.food_bags_count == null ? null : Number(order.food_bags_count),
              sellerConfirmedAt: order.food_pickup_seller_confirmed_at == null ? null : String(order.food_pickup_seller_confirmed_at),
              riderConfirmedAt: order.food_pickup_rider_confirmed_at == null ? null : String(order.food_pickup_rider_confirmed_at),
              funded,
            }
          : { funded }),
      };
    });
    const last = page.at(-1);
    return c.json({
      orders,
      counts: {
        active: Number(totals.rows[0]?.active ?? 0),
        history: Number(totals.rows[0]?.history ?? 0),
      },
      nextCursor:
        result.rows.length > 50 && last
          ? JSON.stringify({ createdAt: last.created_at, id: last.id })
          : null,
    });
  },
);

sellerOrderRoutes.post("/restaurants/me/orders/:id/accept", requireAuth, requireRole("customer"), async (c) => {
  if (!(await hasColumn("orders", "food_seller_status"))) {
    return c.json({ error: "food_lifecycle_unavailable", message: "Seller order actions are being enabled." }, 503);
  }
  const user = c.get("user");
  const ctx = await loadOwnedOrder(user.sub, c.req.param("id")!);
  if (!ctx) return c.json({ error: "not_found" }, 404);
  const { order, restaurant } = ctx;
  if (!["Shop", "Approve", "Substitute"].includes(String(order.stage))) {
    return c.json({ error: "order_not_funded", message: "Only funded orders can be accepted for preparation." }, 409);
  }
  const current = (order.food_seller_status as string | null) ?? "pending_acceptance";
  if (current === "accepted") return c.json({ ok: true, sellerStatus: "accepted" });
  if (current !== "pending_acceptance") {
    return c.json({ error: "invalid_seller_status", message: `Cannot accept order from status ${current}` }, 409);
  }
  const parsed = z.object({ prepMinutes: z.number().int().min(1).max(240).optional() }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const prepMinutes = parsed.data.prepMinutes ?? 20;
  const res = await db.execute({
    sql: `UPDATE orders SET food_seller_status = 'accepted', food_seller_accepted_at = datetime('now'),
          food_prep_minutes = ?, updated_at = datetime('now')
          WHERE id = ? AND (food_seller_status IS NULL OR food_seller_status = 'pending_acceptance') AND stage IN ('Shop', 'Approve', 'Substitute')`,
    args: [prepMinutes, String(order.id)],
  });
  if (!res.rowsAffected) return c.json({ error: "invalid_seller_status" }, 409);
  await db.execute({
    sql: "INSERT INTO order_events (id, order_id, stage, note, actor_id) VALUES (?, ?, ?, ?, ?)",
    args: [newId("evt"), String(order.id), String(order.stage), `${restaurant.name} accepted the order (est. ${prepMinutes} min)`, user.sub],
  });
  notifyUser(String(order.customer_id), {
    title: "Order accepted",
    body: `${restaurant.name} accepted your order (about ${prepMinutes} min).`,
    url: `/orders/${order.id}`,
    tag: `food-accept-${order.id}`,
  }).catch(() => {});
  return c.json({ ok: true, sellerStatus: "accepted", prepMinutes });
});

sellerOrderRoutes.post("/restaurants/me/orders/:id/preparing", requireAuth, requireRole("customer"), async (c) => {
  if (!(await hasColumn("orders", "food_seller_status"))) {
    return c.json({ error: "food_lifecycle_unavailable" }, 503);
  }
  const user = c.get("user");
  const ctx = await loadOwnedOrder(user.sub, c.req.param("id")!);
  if (!ctx) return c.json({ error: "not_found" }, 404);
  const { order, restaurant } = ctx;
  const current = (order.food_seller_status as string | null) ?? "pending_acceptance";
  if (current === "preparing") return c.json({ ok: true, sellerStatus: "preparing" });
  if (current !== "accepted") {
    return c.json({ error: "invalid_seller_status", message: "Accept the order before marking it as preparing." }, 409);
  }
  const res = await db.execute({
    sql: `UPDATE orders SET food_seller_status = 'preparing', updated_at = datetime('now')
          WHERE id = ? AND food_seller_status = 'accepted' AND stage IN ('Shop', 'Approve', 'Substitute')`,
    args: [String(order.id)],
  });
  if (!res.rowsAffected) return c.json({ error: "invalid_seller_status" }, 409);
  await db.execute({
    sql: "INSERT INTO order_events (id, order_id, stage, note, actor_id) VALUES (?, ?, ?, ?, ?)",
    args: [newId("evt"), String(order.id), String(order.stage), `${restaurant.name} started preparing the order`, user.sub],
  });
  return c.json({ ok: true, sellerStatus: "preparing" });
});

sellerOrderRoutes.post("/restaurants/me/orders/:id/ready", requireAuth, requireRole("customer"), async (c) => {
  if (!(await hasColumn("orders", "food_seller_status"))) {
    return c.json({ error: "food_lifecycle_unavailable" }, 503);
  }
  const user = c.get("user");
  const ctx = await loadOwnedOrder(user.sub, c.req.param("id")!);
  if (!ctx) return c.json({ error: "not_found" }, 404);
  const { order, restaurant } = ctx;
  const current = (order.food_seller_status as string | null) ?? "pending_acceptance";
  if (current === "ready" && order.food_pickup_code) {
    return c.json({ ok: true, sellerStatus: "ready", pickupCode: String(order.food_pickup_code) });
  }
  if (!["accepted", "preparing"].includes(current)) {
    return c.json({ error: "invalid_seller_status", message: "Accept the order before marking it ready for pickup." }, 409);
  }
  const parsed = z.object({ bagsCount: z.number().int().min(1).max(20).optional() }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const pickupCode = (order.food_pickup_code as string | null) ?? newPin();
  const bagsCount = parsed.data.bagsCount ?? 1;
  const res = await db.execute({
    sql: `UPDATE orders SET food_seller_status = 'ready', food_seller_ready_at = datetime('now'),
          food_pickup_code = ?, food_bags_count = ?, updated_at = datetime('now')
          WHERE id = ? AND food_seller_status IN ('accepted', 'preparing') AND stage IN ('Shop', 'Approve', 'Substitute')`,
    args: [pickupCode, bagsCount, String(order.id)],
  });
  if (!res.rowsAffected) return c.json({ error: "invalid_seller_status" }, 409);
  await db.execute({
    sql: "INSERT INTO order_events (id, order_id, stage, note, actor_id) VALUES (?, ?, ?, ?, ?)",
    args: [newId("evt"), String(order.id), String(order.stage), `${restaurant.name} marked the order ready for pickup (${bagsCount} bag${bagsCount === 1 ? "" : "s"})`, user.sub],
  });
  if (order.rider_id) {
    notifyUser(String(order.rider_id), {
      title: "Food ready for pickup",
      body: `${restaurant.name} marked the order ready (${bagsCount} bag${bagsCount === 1 ? "" : "s"}).`,
      url: `/jobs/${order.id}`,
      tag: `food-ready-${order.id}`,
    }).catch(() => {});
  }
  return c.json({ ok: true, sellerStatus: "ready", pickupCode, bagsCount });
});

sellerOrderRoutes.post("/restaurants/me/orders/:id/confirm-pickup", requireAuth, requireRole("customer"), async (c) => {
  if (!(await hasColumn("orders", "food_seller_status"))) {
    return c.json({ error: "food_lifecycle_unavailable" }, 503);
  }
  const user = c.get("user");
  const ctx = await loadOwnedOrder(user.sub, c.req.param("id")!);
  if (!ctx) return c.json({ error: "not_found" }, 404);
  const { order, restaurant } = ctx;
  const current = (order.food_seller_status as string | null) ?? "pending_acceptance";
  if (!["ready", "picked_up"].includes(current)) {
    return c.json({ error: "invalid_seller_status", message: "Mark the order ready before confirming pickup handover." }, 409);
  }
  const parsed = z.object({
    pickupCode: z.string().min(4).max(12).optional(),
    bagsCount: z.number().int().min(1).max(20).optional(),
  }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  if (parsed.data.pickupCode && order.food_pickup_code && parsed.data.pickupCode !== String(order.food_pickup_code)) {
    return c.json({ error: "invalid_pickup_code", message: "The pickup verification code does not match." }, 409);
  }
  const nextStatus = order.food_pickup_rider_confirmed_at || order.food_fulfillment_mode === "collection" ? "picked_up" : "ready";
  await db.execute({
    sql: `UPDATE orders SET food_pickup_seller_confirmed_at = COALESCE(food_pickup_seller_confirmed_at, datetime('now')),
          food_seller_status = ?, food_bags_count = COALESCE(?, food_bags_count), updated_at = datetime('now')
          WHERE id = ?`,
    args: [nextStatus, parsed.data.bagsCount ?? null, String(order.id)],
  });
  await db.execute({
    sql: `UPDATE merchant_payments SET merchant_confirmed_at = COALESCE(merchant_confirmed_at, datetime('now')),
          updated_at = datetime('now') WHERE order_id = ? AND status IN ('awaiting_confirmation', 'held')`,
    args: [String(order.id)],
  });
  await db.execute({
    sql: "INSERT INTO order_events (id, order_id, stage, note, actor_id) VALUES (?, ?, ?, ?, ?)",
    args: [newId("evt"), String(order.id), String(order.stage), `${restaurant.name} confirmed pickup handover`, user.sub],
  });
  const dualConfirmed = Boolean(order.food_pickup_rider_confirmed_at) || order.food_fulfillment_mode === "collection";
  return c.json({ ok: true, sellerStatus: nextStatus, dualConfirmed });
});

sellerOrderRoutes.post("/restaurants/me/orders/:id/reject", requireAuth, requireRole("customer"), async (c) => {
  if (!(await hasColumn("orders", "food_seller_status"))) {
    return c.json({ error: "food_lifecycle_unavailable" }, 503);
  }
  const user = c.get("user");
  const ctx = await loadOwnedOrder(user.sub, c.req.param("id")!);
  if (!ctx) return c.json({ error: "not_found" }, 404);
  const { order, restaurant } = ctx;
  if (order.food_pickup_rider_confirmed_at || ["Deliver", "Arrived", "Handover", "Settle"].includes(String(order.stage))) {
    return c.json({ error: "already_collected", message: "Cannot reject an order after pickup or delivery has started." }, 409);
  }
  const parsed = z.object({ reason: z.string().trim().min(2).max(240) }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  await db.execute({
    sql: `UPDATE orders SET food_seller_status = 'rejected', food_seller_rejected_at = datetime('now'),
          food_seller_rejection_reason = ?, updated_at = datetime('now') WHERE id = ?`,
    args: [parsed.data.reason, String(order.id)],
  });
  const cancelled = await cancelCustomerOrder(order, user.sub, 0, {
    eventNote: `Rejected by ${restaurant.name}: ${parsed.data.reason}. Full refund issued.`,
  });
  if (cancelled.error) {
    return c.json({ error: "cancel_failed", message: cancelled.error }, 409);
  }
  notifyUser(String(order.customer_id), {
    title: "Order declined by restaurant",
    body: `${restaurant.name} could not fulfill your order (${parsed.data.reason}). Any payment has been refunded to your wallet.`,
    url: `/orders/${order.id}`,
    tag: `food-reject-${order.id}`,
  }).catch(() => {});
  return c.json({ ok: true, sellerStatus: "rejected" });
});
