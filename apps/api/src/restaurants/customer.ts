/**
 * Customer-facing restaurant browsing + checkout — Phase 3 of food
 * ordering (see ./routes.ts for Phase 1's account context and ./menu.ts
 * for Phase 2's owner-side menu CRUD, which this reads from).
 *
 * A food order is a normal `type='shopping'` order with `restaurant_id`
 * set — see migrations/0034_order_restaurant.sql for why that's not a new
 * orders.type value. Prices are always computed server-side from the
 * menu, never trusted from the client, since a menu item's price is the
 * restaurant's to set, not the customer's.
 */

import { Hono } from "hono";
import { z } from "zod";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { db, executeBatch } from "../db/client.js";
import { haversineKm } from "../lib/geo.js";
import { roadKm, roadLegsKm } from "../lib/road-distance.js";
import { newId } from "../lib/ids.js";
import { getDeliverySettings, getMatchingSettings, getMaxOrderValue, getPlatformEnvironment, isServiceEnabled } from "../lib/settings.js";
import { servicePaused } from "../lib/service-gate.js";
import { inPractice } from "../db/practice-context.js";
import type { MatchingMode } from "@peebee/shared";
import { roundFare } from "@peebee/shared";
import { DEMO_FOOD_RESTAURANTS, demoFoodMenu, demoFoodRestaurant } from "@peebee/shared/demo-food";
import { snapshotTimeFees } from "../orders/time-fees.js";
import { ensureSandboxDemoRestaurant } from "./demo-orders.js";
import { reconcileFoodHours } from "./hours.js";
import { hasColumn } from "../lib/schema.js";

export const customerRestaurantRoutes = new Hono();

type Row = Record<string, unknown>;

function formatAmount(n: number): string {
  return `UGX ${n.toLocaleString("en-UG")}`;
}

function toCustomerRestaurant(row: Row): Row {
  const { phone: _phone, owner_id: _ownerId, manual_availability_at: _manual, ...rest } = row;
  return rest;
}

/** Restaurants a customer can actually order from right now: approved,
 * open, and in the currently active platform environment. */
customerRestaurantRoutes.get("/restaurants", requireAuth, async (c) => {
  // Food switched off by an admin: nothing to browse, and the app says why.
  if (!(await isServiceEnabled("food"))) return c.json({ restaurants: [], paused: true });
  const environment = await getPlatformEnvironment();
  const res = await db.execute({
    sql: "SELECT * FROM restaurants WHERE status = 'active' AND environment = ? ORDER BY is_open DESC, name",
    args: [environment],
  });
  const scheduled = await Promise.all(res.rows.map((row) => reconcileFoodHours(row)));
  const restaurants = environment === "sandbox" && !inPractice()
    ? [...scheduled.filter((row) => !demoFoodRestaurant(String(row.id))), ...DEMO_FOOD_RESTAURANTS.map((restaurant) => ({ ...restaurant, demo_checkout_enabled: true }))].sort((a, b) => Number(b.is_open) - Number(a.is_open) || String(a.name).localeCompare(String(b.name)))
    : scheduled.sort((a, b) => Number(b.is_open) - Number(a.is_open) || String(a.name).localeCompare(String(b.name)));
  return c.json({ restaurants: restaurants.map(toCustomerRestaurant) });
});

customerRestaurantRoutes.get("/restaurants/:id", requireAuth, async (c) => {
  const id = c.req.param("id") as string;
  const environment = await getPlatformEnvironment();
  const demo = environment === "sandbox" ? demoFoodRestaurant(id) : undefined;
  if (demo) return c.json({ restaurant: toCustomerRestaurant({ ...demo, demo_checkout_enabled: true }) });
  const res = await db.execute({
    sql: "SELECT * FROM restaurants WHERE id = ? AND status = 'active' AND environment = ?",
    args: [id, environment],
  });
  const restaurant = res.rows[0] as Row | undefined;
  if (!restaurant) return c.json({ error: "not_found" }, 404);
  return c.json({ restaurant: toCustomerRestaurant(await reconcileFoodHours(restaurant)) });
});

async function activeRestaurantRow(id: string, environment: string): Promise<Row | undefined> {
  const demo = environment === "sandbox" ? demoFoodRestaurant(id) : undefined;
  if (demo) return { ...demo };
  const res = await db.execute({ sql: "SELECT * FROM restaurants WHERE id = ? AND status = 'active' AND environment = ?", args: [id, environment] });
  return res.rows[0] as Row | undefined;
}

/**
 * The delivery fee an order from this restaurant to a location will be charged,
 * worked out by the same distance price as the order itself (so what the customer
 * sees at checkout is final, not an estimate). With `alsoFrom` (another restaurant
 * whose cart is combined into one delivery) it is the fee for the whole route:
 * that restaurant -> this restaurant -> the customer.
 */
const restaurantClosed = (restaurant: Row) => ({
  error: "restaurant_closed", message: `${restaurant.name} is currently closed`,
});

customerRestaurantRoutes.get("/restaurants/:id/delivery-quote", requireAuth, async (c) => {
  if (!(await isServiceEnabled("food"))) return servicePaused(c, "food");
  const id = c.req.param("id") as string;
  const environment = await getPlatformEnvironment();
  const candidate = await activeRestaurantRow(id, environment);
  if (!candidate) return c.json({ error: "not_found" }, 404);
  const restaurant = await reconcileFoodHours(candidate);
  if (!Number(restaurant.is_open)) return c.json(restaurantClosed(restaurant), 409);
  const lat = Number(c.req.query("lat")), lng = Number(c.req.query("lng"));
  const hasDestination = c.req.query("lat") != null && c.req.query("lng") != null && Number.isFinite(lat) && Number.isFinite(lng);
  const alsoFromId = c.req.query("alsoFrom");
  const { deliveryRatePerKm, minimumDeliveryFee, shoppingDeliveryFee } = await getDeliverySettings();
  const restaurantLat = restaurant.lat as number | null;
  const restaurantLng = restaurant.lng as number | null;
  // A shared delivery: another restaurant whose cart is ordered with this one (alsoFrom), or an
  // unpaid order this one joins (bundleWith). The first pickup is charged its own delivery as if
  // alone; this pickup adds what the extra stop costs. The two lines are exactly what each order
  // is charged, so checkout, the pay screen and both orders show the same breakdown.
  const bundleWithId = c.req.query("bundleWith");
  if (alsoFromId || bundleWithId) {
    let first: { lat: number; lng: number; name: string; fee: number | null } | null = null;
    if (bundleWithId) {
      const prior = (await db.execute({
        sql: `SELECT o.pickup_lat, o.pickup_lng, o.delivery_fee, COALESCE(r.name, o.pickup_area) AS name FROM orders o LEFT JOIN restaurants r ON r.id = o.restaurant_id
              WHERE o.id = ? AND o.customer_id = ? AND o.environment = ? AND o.stage = 'Create'`,
        args: [bundleWithId, c.get("user").sub, environment],
      })).rows[0] as Row | undefined;
      if (prior?.pickup_lat != null && prior.pickup_lng != null) first = { lat: Number(prior.pickup_lat), lng: Number(prior.pickup_lng), name: String(prior.name ?? "Your first order"), fee: Number(prior.delivery_fee ?? 0) };
    } else {
      const candidate = await activeRestaurantRow(alsoFromId!, environment);
      const other = candidate ? await reconcileFoodHours(candidate) : null;
      if (other && !Number(other.is_open)) return c.json(restaurantClosed(other), 409);
      if (other?.lat != null && other.lng != null) first = { lat: Number(other.lat), lng: Number(other.lng), name: String(other.name), fee: null };
    }
    if (!first || restaurantLat == null || restaurantLng == null || !hasDestination) {
      return c.json({ error: "route_unavailable", message: "Both pickups and your delivery location need map coordinates to work out the delivery fee." }, 409);
    }
    // Along the road: the first pickup, this one, then the customer.
    const distanceKm = (await roadLegsKm([first, { lat: restaurantLat, lng: restaurantLng }, { lat, lng }])).reduce((a, b) => a + b, 0);
    const routeFee = roundFare(distanceKm * deliveryRatePerKm, minimumDeliveryFee);
    const firstFee = first.fee ?? roundFare((await roadKm(first, { lat, lng })) * deliveryRatePerKm, minimumDeliveryFee);
    const addedStop = Math.max(0, routeFee - firstFee);
    return c.json({
      deliveryFee: firstFee + addedStop,
      distanceKm: Math.round(distanceKm * 10) / 10,
      shared: { firstPickup: { name: first.name, fee: firstFee }, addedStop: { name: String(restaurant.name), fee: addedStop } },
    });
  }
  if (restaurantLat != null && restaurantLng != null && hasDestination) {
    const distanceKm = await roadKm({ lat: restaurantLat, lng: restaurantLng }, { lat, lng });
    return c.json({ deliveryFee: roundFare(distanceKm * deliveryRatePerKm, minimumDeliveryFee), distanceKm: Math.round(distanceKm * 10) / 10 });
  }
  return c.json({ deliveryFee: roundFare(shoppingDeliveryFee), distanceKm: null });
});

/** Same tree shape as the owner's GET /restaurants/me/menu, filtered down
 * to only what a customer should see: available items only, and empty
 * categories are dropped rather than shown with nothing in them. */
customerRestaurantRoutes.get("/restaurants/:id/menu", requireAuth, async (c) => {
  const id = c.req.param("id") as string;
  const environment = await getPlatformEnvironment();
  const demoMenu = environment === "sandbox" ? demoFoodMenu(id) : undefined;
  if (demoMenu) return c.json(demoMenu);
  const restaurantRes = await db.execute({
    sql: "SELECT id FROM restaurants WHERE id = ? AND status = 'active' AND environment = ?",
    args: [id, environment],
  });
  if (restaurantRes.rows.length === 0) return c.json({ error: "not_found" }, 404);

  const [categoriesRes, itemsRes, optionsRes, choicesRes] = await Promise.all([
    db.execute({ sql: "SELECT * FROM menu_categories WHERE restaurant_id = ? ORDER BY sort_order, name", args: [id] }),
    db.execute({
      sql: "SELECT * FROM menu_items WHERE restaurant_id = ? AND available = 1 ORDER BY sort_order, name",
      args: [id],
    }),
    db.execute({
      sql: `SELECT o.* FROM menu_item_options o JOIN menu_items i ON i.id = o.menu_item_id
            WHERE i.restaurant_id = ? AND i.available = 1 ORDER BY o.sort_order`,
      args: [id],
    }),
    db.execute({
      sql: `SELECT ch.* FROM menu_item_option_choices ch
            JOIN menu_item_options o ON o.id = ch.option_id
            JOIN menu_items i ON i.id = o.menu_item_id
            WHERE i.restaurant_id = ? AND i.available = 1 ORDER BY ch.sort_order`,
      args: [id],
    }),
  ]);

  const choicesByOption = new Map<string, Row[]>();
  for (const choice of choicesRes.rows as Row[]) {
    const list = choicesByOption.get(choice.option_id as string) ?? [];
    list.push(choice);
    choicesByOption.set(choice.option_id as string, list);
  }
  const optionsByItem = new Map<string, Row[]>();
  for (const option of optionsRes.rows as Row[]) {
    const list = optionsByItem.get(option.menu_item_id as string) ?? [];
    list.push({ ...option, choices: choicesByOption.get(option.id as string) ?? [] });
    optionsByItem.set(option.menu_item_id as string, list);
  }
  const items: Row[] = (itemsRes.rows as Row[]).map((item) => ({ ...item, options: optionsByItem.get(item.id as string) ?? [] }));
  const itemsByCategory = new Map<string | null, Row[]>();
  for (const item of items) {
    const key = (item.category_id as string | null | undefined) ?? null;
    const list = itemsByCategory.get(key) ?? [];
    list.push(item);
    itemsByCategory.set(key, list);
  }

  const categories = (categoriesRes.rows as Row[])
    .map((cat) => ({ ...cat, items: itemsByCategory.get(cat.id as string) ?? [] }))
    .filter((cat) => (cat.items as Row[]).length > 0);
  const uncategorized = itemsByCategory.get(null) ?? [];

  return c.json({ categories, uncategorizedItems: uncategorized });
});

const checkoutSchema = z.object({
  items: z
    .array(
      z.object({
        menuItemId: z.string(),
        quantity: z.number().int().positive().max(50),
        choiceIds: z.array(z.string()).optional(),
      }),
    )
    .min(1),
  destinationArea: z.string().max(120).optional(),
  destinationAddress: z.string().max(240).optional(),
  destinationLat: z.number().optional(),
  destinationLng: z.number().optional(),
  paymentRail: z.enum(["escrow", "float"]).default("escrow"),
  fulfillmentMode: z.enum(["delivery", "collection"]).default("delivery"),
  expectedTotal: z.number().int().nonnegative().optional(),
  idempotencyKey: z.string().trim().min(1).max(120).optional(),
  bundleWithOrderId: z.string().min(1).optional(),
});

customerRestaurantRoutes.post("/restaurants/:id/order", requireAuth, requireRole("customer"), async (c) => {
  const user = c.get("user");
  if (!(await isServiceEnabled("food"))) return servicePaused(c, "food");
  const restaurantId = c.req.param("id") as string;
  const parsed = checkoutSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const d = parsed.data;

  const environment = await getPlatformEnvironment();
  const idempotencyKey = (c.req.header("Idempotency-Key")?.trim() || d.idempotencyKey?.trim() || null);
  const payloadHash = JSON.stringify({
    restaurantId,
    items: d.items.map((it) => ({ menuItemId: it.menuItemId, quantity: it.quantity, choiceIds: [...(it.choiceIds ?? [])].sort() })),
    destinationArea: d.destinationArea ?? null,
    destinationAddress: d.destinationAddress ?? null,
    destinationLat: d.destinationLat ?? null,
    destinationLng: d.destinationLng ?? null,
    paymentRail: d.paymentRail,
    fulfillmentMode: d.fulfillmentMode,
    bundleWithOrderId: d.bundleWithOrderId ?? null,
  });
  const hasIdempotency = await hasColumn("orders", "food_checkout_idempotency_key");
  if (idempotencyKey && hasIdempotency) {
    const existingRes = await db.execute({
      sql: `SELECT o.*, c.name as customer_name, r.name as rider_name FROM orders o
            LEFT JOIN users c ON c.id = o.customer_id
            LEFT JOIN users r ON r.id = o.rider_id
            WHERE o.customer_id = ? AND o.restaurant_id = ? AND o.environment = ? AND o.food_checkout_idempotency_key = ? LIMIT 1`,
      args: [user.sub, restaurantId, environment, idempotencyKey],
    });
    const existing = existingRes.rows[0] as Row | undefined;
    if (existing) {
      if (existing.food_checkout_payload_hash && String(existing.food_checkout_payload_hash) !== payloadHash) {
        return c.json({ error: "idempotency_conflict", message: "This Idempotency-Key was already used with a different order payload." }, 409);
      }
      return c.json({ order: existing, idempotentReplay: true }, 200);
    }
  }
  const demoRestaurant = environment === "sandbox" ? demoFoodRestaurant(restaurantId) : undefined;
  const demoItems = demoRestaurant ? demoFoodMenu(restaurantId)!.categories.flatMap((category) => category.items) : undefined;
  const restaurantRes = demoRestaurant ? { rows: [{ ...demoRestaurant }] } : await db.execute({
    sql: "SELECT * FROM restaurants WHERE id = ? AND status = 'active' AND environment = ?",
    args: [restaurantId, environment],
  });
  let restaurant = restaurantRes.rows[0] as Row | undefined;
  if (!restaurant) return c.json({ error: "not_found" }, 404);
  if (!demoRestaurant) restaurant = await reconcileFoodHours(restaurant);
  if (!Number(restaurant.is_open)) return c.json(restaurantClosed(restaurant), 409);

  let bundleWith: Row | undefined;
  let deliveryBundleId: string | null = null;
  let bundleExtraFee = 0;
  if (d.bundleWithOrderId) {
    if (!await hasColumn("orders", "delivery_bundle_id") || !await hasColumn("orders", "delivery_bundle_hold")) {
      return c.json({ error: "bundles_unavailable", message: "Combined delivery is being prepared. Place this order separately for now." }, 409);
    }
    const prior = await db.execute({
      sql: `SELECT o.* FROM orders o WHERE o.id=? AND o.customer_id=? AND o.environment=? AND o.type='shopping'
            AND o.stage='Create' AND o.rider_id IS NULL AND o.delivery_bundle_id IS NULL AND o.delivery_bundle_hold=1 AND o.created_at>datetime('now','-30 minutes')
            AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id=o.id)`,
      args: [d.bundleWithOrderId, user.sub, environment],
    });
    bundleWith = prior.rows[0] as Row | undefined;
    if (!bundleWith || bundleWith.pickup_lat == null || bundleWith.pickup_lng == null) {
      return c.json({ error: "bundle_order_unavailable", message: "That order has already moved forward. Please check it out separately." }, 409);
    }
    if (bundleWith.destination_lat == null || bundleWith.destination_lng == null || d.destinationLat == null || d.destinationLng == null ||
        haversineKm(Number(bundleWith.destination_lat), Number(bundleWith.destination_lng), d.destinationLat, d.destinationLng) > 0.2) {
      return c.json({ error: "bundle_destination_mismatch", message: "Both orders need the same saved delivery location to share one rider trip." }, 400);
    }
  }

  // Server-computed line by line — a menu item's price (and its options'
  // price deltas) are the restaurant's to set, never trusted from the
  // client, which only ever sends *which* item/choices, not what they cost.
  const lineItems: { name: string; quantity: number; unitPrice: number; menuItemId:string }[] = [];
  const requestedByItem = new Map<string, number>();
  for (const line of d.items) {
    const nextQty = (requestedByItem.get(line.menuItemId) ?? 0) + line.quantity;
    if (nextQty > 50) {
      return c.json({ error: "quantity_limit_exceeded", message: "Maximum 50 units of a single dish per order." }, 400);
    }
    requestedByItem.set(line.menuItemId, nextQty);
  }
  const hasStock = await hasColumn("menu_items", "stock_quantity");
  const stockDeductions: Array<{ menuItemId: string; quantity: number }> = [];
  const checkedStock = new Set<string>();
  for (const line of d.items) {
    const itemRes = demoItems ? { rows: demoItems.filter((item) => item.id === line.menuItemId) } : await db.execute({
      sql: "SELECT * FROM menu_items WHERE id = ? AND restaurant_id = ? AND available = 1",
      args: [line.menuItemId, restaurantId],
    });
    const item = itemRes.rows[0] as Row | undefined;
    if (!item) return c.json({ error: "item_unavailable", message: "One of the items in your cart is no longer available" }, 409);
    if (!demoItems && hasStock && item.stock_quantity != null && !checkedStock.has(line.menuItemId)) {
      checkedStock.add(line.menuItemId);
      const totalRequested = requestedByItem.get(line.menuItemId) ?? line.quantity;
      if (Number(item.stock_quantity) < totalRequested) {
        return c.json({
          error: "insufficient_stock",
          message: `Only ${Number(item.stock_quantity)} remaining for ${item.name}.`,
        }, 409);
      }
      stockDeductions.push({ menuItemId: line.menuItemId, quantity: totalRequested });
    }

    const optionsRes = demoItems ? { rows: demoItems.find((item) => item.id === line.menuItemId)!.options } : await db.execute({
      sql: "SELECT * FROM menu_item_options WHERE menu_item_id = ? ORDER BY sort_order",
      args: [item.id as string],
    });
    const options = optionsRes.rows as Row[];
    const requestedChoiceIds = new Set(line.choiceIds ?? []);
    let unitPrice = item.price as number;
    const chosenNames: string[] = [];

    const optionChoices = await Promise.all(options.map(async option => {
      const choicesRes = demoItems ? { rows: (option.choices as Row[]) } : await db.execute({
        sql: "SELECT * FROM menu_item_option_choices WHERE option_id = ? ORDER BY sort_order",
        args: [option.id as string],
      });
      return { option, choices: choicesRes.rows as Row[] };
    }));
    const menuChoiceIds = new Set(optionChoices.flatMap(({ choices }) => choices.map(choice => String(choice.id))));
    if ([...requestedChoiceIds].some(id => !menuChoiceIds.has(id))) {
      return c.json({ error: "menu_choice_changed", message: `A choice for ${item.name} is no longer available. Open that dish to choose again; the rest of your bag stays as it is.` }, 409);
    }
    for (const { option, choices } of optionChoices) {
      const selected = choices.filter((ch) => requestedChoiceIds.has(ch.id as string));
      if (option.required && selected.length === 0) {
        return c.json({ error: "missing_required_option", message: `"${option.name}" is required on ${item.name}` }, 400);
      }
      if (!option.multi_select && selected.length > 1) {
        return c.json({ error: "too_many_choices", message: `Only one choice allowed for "${option.name}" on ${item.name}` }, 400);
      }
      for (const choice of selected) {
        unitPrice += choice.price_delta as number;
        chosenNames.push(choice.name as string);
      }
    }

    lineItems.push({
      menuItemId:line.menuItemId,
      name: chosenNames.length > 0 ? `${item.name as string} (${chosenNames.join(", ")})` : (item.name as string),
      quantity: line.quantity,
      unitPrice,
    });
  }

  const itemsTotal = lineItems.reduce((sum, li) => sum + li.quantity * li.unitPrice, 0);

  // Distance-priced when the restaurant has a pinned pickup location (the
  // usual case) — more accurate than the flat shopping fee, and possible
  // here specifically because a restaurant's location is known upfront,
  // unlike a freeform shopping order's "wherever the rider ends up
  // shopping" pickup. Falls back to the flat fee if it somehow isn't set.
  const { deliveryRatePerKm, minimumDeliveryFee, shoppingDeliveryFee } = await getDeliverySettings();
  const restaurantLat = restaurant.lat as number | null;
  const restaurantLng = restaurant.lng as number | null;
  let distanceKm: number | null = null;
  let deliveryFee: number;
  if (restaurantLat != null && restaurantLng != null && d.destinationLat != null && d.destinationLng != null) {
    if (bundleWith) {
      distanceKm = (await roadLegsKm([
        { lat: Number(bundleWith.pickup_lat), lng: Number(bundleWith.pickup_lng) },
        { lat: restaurantLat, lng: restaurantLng },
        { lat: d.destinationLat, lng: d.destinationLng },
      ])).reduce((a, b) => a + b, 0);
      const routeFee = roundFare(distanceKm * deliveryRatePerKm, minimumDeliveryFee);
      bundleExtraFee = Math.max(0, routeFee - Number(bundleWith.delivery_fee ?? 0));
      deliveryFee = bundleExtraFee;
      // Keep the existing unpaid order as the deterministic bundle lead.
      deliveryBundleId = String(bundleWith.id);
    } else {
      distanceKm = await roadKm({ lat: restaurantLat, lng: restaurantLng }, { lat: d.destinationLat, lng: d.destinationLng });
      deliveryFee = roundFare(distanceKm * deliveryRatePerKm, minimumDeliveryFee);
    }
  } else {
    if (bundleWith) return c.json({ error: "bundle_location_required", message: "Both pickup locations and your delivery location need map coordinates to calculate the added route fee." }, 400);
    deliveryFee = roundFare(shoppingDeliveryFee);
  }
  if (d.fulfillmentMode === "collection") {
    deliveryFee = 0;
  }
  const estimatedTotal = itemsTotal + deliveryFee;
  if (d.expectedTotal != null && d.expectedTotal !== estimatedTotal) {
    return c.json({
      error: "price_changed",
      message: "The menu price or delivery fee has changed. Please review and confirm the updated total.",
      expectedTotal: d.expectedTotal,
      currentTotal: estimatedTotal,
      itemsTotal,
      deliveryFee,
    }, 409);
  }

  const maxOrderValue = await getMaxOrderValue();
  if (estimatedTotal > maxOrderValue) {
    return c.json(
      { error: "order_value_too_high", message: `Orders are capped at ${formatAmount(maxOrderValue)}. Please split this into smaller orders.` },
      400,
    );
  }

  const { enabledModes, nearestWindowSeconds, maxAssignmentMinutes } = await getMatchingSettings();
  const userRow = await db.execute({ sql: "SELECT default_matching_mode FROM users WHERE id = ?", args: [user.sub] });
  const preferredMode = userRow.rows[0]?.default_matching_mode as MatchingMode | null | undefined;
  const matchingMode: MatchingMode = preferredMode && enabledModes.includes(preferredMode) ? preferredMode : enabledModes[0];
  const matchingDeadlineAt =
    matchingMode === "nearest_window"
      ? new Date(Date.now() + nearestWindowSeconds * 1000).toISOString()
      : matchingMode === "customer_selects"
        ? new Date(Date.now() + maxAssignmentMinutes * 60 * 1000).toISOString()
        : null;

  const listId = newId("list");
  if (demoRestaurant && !await ensureSandboxDemoRestaurant(demoRestaurant)) {
    return c.json({ error: "demo_restaurant_unavailable", message: "This sandbox restaurant is unavailable. Try another demo menu." }, 409);
  }
  const tracksMenuItems = await hasColumn("list_items", "source_menu_item_id");
  const orderId = newId("ord");
  const supportsBundleHold = await hasColumn("orders", "delivery_bundle_hold");
  const hasFulfillmentMode = await hasColumn("orders", "food_fulfillment_mode");
  const holdForPickupChoice = supportsBundleHold && d.fulfillmentMode !== "collection" && restaurantLat != null && restaurantLng != null && d.destinationLat != null && d.destinationLng != null ? 1 : 0;
  const isPrivateHome = restaurant.premise_privacy === "private_home" || (restaurant.business_type === "kitchen" && restaurant.premise_privacy !== "public_storefront");
  const publicPickupArea = isPrivateHome
    ? ((restaurant.coarse_area as string | null) ?? "Private home kitchen (exact address shared after assignment)")
    : ((restaurant.address as string | null) ?? null);
  const extraOrderCols = [
    ...(supportsBundleHold ? ["delivery_bundle_hold"] : []),
    ...(hasFulfillmentMode ? ["food_fulfillment_mode"] : []),
    ...(hasIdempotency && idempotencyKey ? ["food_checkout_idempotency_key", "food_checkout_payload_hash"] : []),
  ];
  const extraOrderVals = [
    ...(supportsBundleHold ? [holdForPickupChoice] : []),
    ...(hasFulfillmentMode ? [d.fulfillmentMode] : []),
    ...(hasIdempotency && idempotencyKey ? [idempotencyKey, payloadHash] : []),
  ];
  await executeBatch([
    ...stockDeductions.map((sd) => ({
      sql: "UPDATE menu_items SET stock_quantity = stock_quantity - ?, available = CASE WHEN stock_quantity - ? <= 0 THEN 0 ELSE available END, updated_at = datetime('now') WHERE id = ? AND stock_quantity >= ?",
      args: [sd.quantity, sd.quantity, sd.menuItemId, sd.quantity],
    })),
    {
      sql: "INSERT INTO lists (id, customer_id, title, status, environment) VALUES (?, ?, ?, 'active', ?)",
      args: [listId, user.sub, restaurant.name as string, environment],
    },
    ...lineItems.map((li) => ({
      sql: `INSERT INTO list_items (id, list_id, name, quantity, unit_price${tracksMenuItems ? ",source_menu_item_id" : ""}) VALUES (?, ?, ?, ?, ?${tracksMenuItems ? ",?" : ""})`,
      args: [newId("item"), listId, li.name, li.quantity, li.unitPrice, ...(tracksMenuItems ? [li.menuItemId] : [])],
    })),
    {
      sql: `INSERT INTO orders (
              id, list_id, customer_id, stage, type, payment_rail, estimated_total, delivery_fee,
              pickup_area, pickup_address, pickup_lat, pickup_lng,
              destination_area, destination_address, destination_lat, destination_lng, distance_km,
              matching_mode, matching_deadline_at, environment, restaurant_id${extraOrderCols.length ? `,${extraOrderCols.join(",")}` : ""}
            )
            VALUES (?, ?, ?, 'Create', 'shopping', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${extraOrderCols.length ? `,${extraOrderCols.map(() => "?").join(",")}` : ""})`,
      args: [
        orderId,
        listId,
        user.sub,
        d.paymentRail,
        estimatedTotal,
        deliveryFee,
        publicPickupArea,
        (restaurant.address as string | null) ?? null,
        restaurantLat,
        restaurantLng,
        d.destinationArea ?? null,
        d.destinationAddress ?? null,
        d.destinationLat ?? null,
        d.destinationLng ?? null,
        distanceKm,
        matchingMode,
        matchingDeadlineAt,
        environment,
        restaurantId,
        ...extraOrderVals,
      ],
    },
    {
      sql: "INSERT INTO order_events (id, order_id, stage, note, actor_id) VALUES (?, ?, 'Create', ?, ?)",
      args: [newId("evt"), orderId, `Food order created from ${restaurant.name}`, user.sub],
    },
  ]);
  if (bundleWith && deliveryBundleId) {
    // Link both seller orders together only while the first is still unpaid
    // and available. A rider cannot be split across the two pickups.
    const changes = await executeBatch([
      { sql: "UPDATE orders SET delivery_bundle_id=?,delivery_bundle_hold=0,updated_at=datetime('now') WHERE id=? AND customer_id=? AND stage='Create' AND rider_id IS NULL AND delivery_bundle_id IS NULL AND delivery_bundle_hold=1 AND created_at>datetime('now','-30 minutes') AND NOT EXISTS(SELECT 1 FROM payments WHERE order_id=?)", args: [deliveryBundleId, bundleWith.id, user.sub, bundleWith.id] },
      { sql: "UPDATE orders SET delivery_bundle_id=?,delivery_bundle_hold=0 WHERE id=? AND EXISTS(SELECT 1 FROM orders WHERE id=? AND delivery_bundle_id=?)", args: [deliveryBundleId, orderId, bundleWith.id, deliveryBundleId] },
    ]);
    if (changes[0] === 0 || changes[1] === 0) {
      await db.execute({ sql: "UPDATE orders SET stage='Cancelled',updated_at=datetime('now') WHERE id=? AND rider_id IS NULL", args: [orderId] });
      return c.json({ error: "bundle_order_unavailable", message: "That order has already moved forward. Please check out separately." }, 409);
    }
  }

  await snapshotTimeFees(orderId, deliveryFee);
  const orderRes = await db.execute({
    sql: `SELECT o.*, c.name as customer_name, r.name as rider_name FROM orders o
          LEFT JOIN users c ON c.id = o.customer_id
          LEFT JOIN users r ON r.id = o.rider_id
          WHERE o.id = ?`,
    args: [orderId],
  });
  return c.json({ order: orderRes.rows[0] }, 201);
});
