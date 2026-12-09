/**
 * Signature dishes — the dishes a food business puts forward on the Eat venue
 * homes (customer /restaurants, /kitchens, /streetfood, /bakeries).
 *
 * A dish is a signature dish when `menu_items.signature_rank` is set (migration
 * 0192); the number is its place in the venue's own list. The owner manages the
 * whole list in one PUT (add, remove and reorder are the same call), so the
 * ranks are always 1..n with no gaps. Until 0192 is applied the public list
 * falls back to featured dishes and the owner call answers 503.
 */
import { Hono } from "hono";
import { z } from "zod";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { db, executeBatch } from "../db/client.js";
import { hasColumn } from "../lib/schema.js";
import { getPlatformEnvironment, isServiceEnabled } from "../lib/settings.js";
import { consume, tooManyRequests } from "../lib/ratelimit.js";
import { FOOD_BUSINESS_TYPES } from "@peebee/shared";
import { DEMO_FOOD_RESTAURANTS, demoFoodMenu, demoFoodRestaurant } from "@peebee/shared/demo-food";
import { reconcileFoodHours } from "./hours.js";

export const signatureRoutes = new Hono();

type Row = Record<string, unknown>;

/** Most dishes a venue can mark as signature. */
export const MAX_SIGNATURE_DISHES = 12;
/** Most dishes one venue contributes to a venue-type list, so one place can't fill the row. */
const PER_VENUE = 3;

const migrationPending = (c: { json: (body: unknown, status: 503) => Response }) =>
  c.json({ error: "migration_pending", message: "Signature dishes are being enabled. Please try again shortly." }, 503);

const signatureSchema = z.object({ itemIds: z.array(z.string().min(1)).max(MAX_SIGNATURE_DISHES) });

signatureRoutes.put("/restaurants/me/menu/signature", requireAuth, requireRole("customer"), async (c) => {
  const user = c.get("user");
  const owned = (await db.execute({ sql: "SELECT id FROM restaurants WHERE owner_id = ?", args: [user.sub] })).rows[0] as Row | undefined;
  if (!owned) return c.json({ error: "not_found" }, 404);
  const parsed = signatureSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  if (!(await hasColumn("menu_items", "signature_rank"))) return migrationPending(c);
  const restaurantId = String(owned.id);
  const itemIds = parsed.data.itemIds;
  if (new Set(itemIds).size !== itemIds.length) return c.json({ error: "duplicate_item" }, 400);
  if (itemIds.length) {
    const found = await db.execute({ sql: `SELECT id FROM menu_items WHERE restaurant_id = ? AND id IN (${itemIds.map(() => "?").join(",")})`, args: [restaurantId, ...itemIds] });
    if (found.rows.length !== itemIds.length) return c.json({ error: "invalid_item" }, 400);
  }
  // signature_rank is display order only, so updated_at stays as it is (it versions the dish photo).
  await executeBatch([
    { sql: "UPDATE menu_items SET signature_rank = NULL WHERE restaurant_id = ? AND signature_rank IS NOT NULL", args: [restaurantId] },
    ...itemIds.map((id, index) => ({ sql: "UPDATE menu_items SET signature_rank = ? WHERE id = ? AND restaurant_id = ?", args: [index + 1, id, restaurantId] })),
  ]);
  return c.json({ itemIds });
});

export interface SignatureDish {
  restaurant: Row;
  item: Row;
  orderCount: number;
  signatureRank: number | null;
  hasRequiredOptions: boolean;
}

/** Popularity first (orders), then open places, then the venue's own order. */
export function rankSignatureDishes(dishes: SignatureDish[], limit: number): SignatureDish[] {
  const sorted = [...dishes].sort((a, b) =>
    b.orderCount - a.orderCount
    || Number(b.restaurant.is_open ?? 0) - Number(a.restaurant.is_open ?? 0)
    || (a.signatureRank ?? 99) - (b.signatureRank ?? 99)
    || Number(b.item.badge === "trending") - Number(a.item.badge === "trending")
    || String(a.item.name).localeCompare(String(b.item.name)));
  const perVenue = new Map<string, number>();
  const out: SignatureDish[] = [];
  for (const dish of sorted) {
    const key = String(dish.restaurant.id);
    const n = perVenue.get(key) ?? 0;
    if (n >= PER_VENUE) continue;
    perVenue.set(key, n + 1);
    out.push(dish);
    if (out.length >= limit) break;
  }
  return out;
}

const customerRestaurant = (row: Row): Row => { const { phone: _phone, owner_id: _owner, ...rest } = row; return rest; };

/**
 * GET /v1/food/signature-dishes?type=restaurant|kitchen|street_food|bakery|juices
 * Signature dishes across every active venue of one type, most ordered first.
 * Each entry carries the customer-safe venue row and the full dish (with its
 * options), so the app can add a dish with no required choices straight to the cart.
 */
signatureRoutes.get("/food/signature-dishes", requireAuth, async (c) => {
  const user = c.get("user");
  const limited = await consume(`food:signature:${user.sub}`, 60, 60);
  if (!limited.allowed) return tooManyRequests(c, limited, "Too many requests. Try again in a moment.");
  const type = c.req.query("type") ?? "restaurant";
  if (!FOOD_BUSINESS_TYPES.some((t) => t.value === type)) return c.json({ error: "invalid_type" }, 400);
  const limit = Math.min(24, Math.max(1, Number(c.req.query("limit")) || 12));
  if (!(await isServiceEnabled("food"))) return c.json({ dishes: [], paused: true });
  const environment = await getPlatformEnvironment();

  const venueRows = await db.execute({ sql: "SELECT * FROM restaurants WHERE status = 'active' AND environment = ?", args: [environment] });
  let venues: Row[] = await Promise.all((venueRows.rows as Row[]).map((row) => reconcileFoodHours(row)));
  if (environment === "sandbox") venues = [...venues.filter((r) => !demoFoodRestaurant(String(r.id))), ...(DEMO_FOOD_RESTAURANTS as unknown as Row[])];
  venues = venues.filter((r) => String(r.business_type ?? "restaurant") === type);

  const dishes: SignatureDish[] = [];
  const real: Row[] = [];
  for (const venue of venues) {
    const demo = environment === "sandbox" ? demoFoodMenu(String(venue.id)) : undefined;
    if (!demo) { real.push(venue); continue; }
    for (const item of demo.categories.flatMap((cat) => cat.items)) {
      if (!item.available || item.signature_rank == null) continue;
      dishes.push({ restaurant: customerRestaurant({ ...venue, demo_checkout_enabled: true }), item: item as unknown as Row, orderCount: 0, signatureRank: item.signature_rank, hasRequiredOptions: item.options.some((o) => !!o.required) });
    }
  }

  if (real.length) {
    const hasSignature = await hasColumn("menu_items", "signature_rank");
    const hasFeatured = await hasColumn("menu_items", "is_featured");
    const pick = hasSignature ? "i.signature_rank IS NOT NULL" : hasFeatured ? "i.is_featured = 1" : "0";
    const byId = new Map(real.map((r) => [String(r.id), r]));
    const ids = [...byId.keys()];
    const items: Row[] = [];
    for (let i = 0; i < ids.length; i += 50) {
      const chunk = ids.slice(i, i + 50);
      const rows = await db.execute({ sql: `SELECT i.* FROM menu_items i WHERE i.available = 1 AND ${pick} AND i.restaurant_id IN (${chunk.map(() => "?").join(",")})`, args: chunk });
      items.push(...(rows.rows as Row[]));
    }
    if (items.length) {
      const itemIds = items.map((item) => String(item.id));
      const marks = itemIds.map(() => "?").join(",");
      const [options, choices, orders] = await Promise.all([
        db.execute({ sql: `SELECT * FROM menu_item_options WHERE menu_item_id IN (${marks}) ORDER BY sort_order`, args: itemIds }),
        db.execute({ sql: `SELECT ch.* FROM menu_item_option_choices ch JOIN menu_item_options o ON o.id = ch.option_id WHERE o.menu_item_id IN (${marks}) ORDER BY ch.sort_order`, args: itemIds }),
        (await hasColumn("list_items", "source_menu_item_id"))
          ? db.execute({ sql: `SELECT l.source_menu_item_id AS id, COUNT(DISTINCT o.id) AS n FROM list_items l JOIN orders o ON o.list_id = l.list_id WHERE l.source_menu_item_id IN (${marks}) AND o.environment = ? AND o.stage != 'Cancelled' GROUP BY l.source_menu_item_id`, args: [...itemIds, environment] })
          : Promise.resolve({ rows: [] as Row[] }),
      ]);
      const choicesBy = new Map<string, Row[]>();
      for (const ch of choices.rows as Row[]) choicesBy.set(String(ch.option_id), [...(choicesBy.get(String(ch.option_id)) ?? []), ch]);
      const optionsBy = new Map<string, Row[]>();
      for (const o of options.rows as Row[]) optionsBy.set(String(o.menu_item_id), [...(optionsBy.get(String(o.menu_item_id)) ?? []), { ...o, choices: choicesBy.get(String(o.id)) ?? [] }]);
      const orderBy = new Map((orders.rows as Row[]).map((row) => [String(row.id), Number(row.n)]));
      for (const item of items) {
        const venue = byId.get(String(item.restaurant_id));
        if (!venue) continue;
        const itemOptions = optionsBy.get(String(item.id)) ?? [];
        dishes.push({
          restaurant: customerRestaurant(venue), item: { ...item, options: itemOptions },
          orderCount: orderBy.get(String(item.id)) ?? 0,
          signatureRank: item.signature_rank == null ? null : Number(item.signature_rank),
          hasRequiredOptions: itemOptions.some((o) => !!Number(o.required)),
        });
      }
    }
  }
  return c.json({ dishes: rankSignatureDishes(dishes, limit) });
});
