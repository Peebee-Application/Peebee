import { Hono } from "hono";
import { z } from "zod";
import { db, executeBatch, type DbStatement } from "../db/client.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { requirePermission } from "../admin/permissions.js";
import { logActivity } from "../admin/activity.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { newId } from "../lib/ids.js";
import { getDeliverySettings, getPlatformEnvironment, invalidateSettingsCache } from "../lib/settings.js";
import { haversineKm } from "../lib/geo.js";
import { postLedgerTransaction } from "../ledger/service.js";
import { roundFare } from "@peebee/shared";

type Row = Record<string, unknown>;

export const groceriesRoutes = new Hono();

async function getGrocerySettings() {
  const keys = [
    "groceries_supermarkets_enabled",
    "groceries_shops_enabled",
    "groceries_market_enabled",
    "groceries_small_seller_onboarding_enabled",
    "groceries_confirm_availability_enabled",
    "groceries_confirm_availability_minutes",
    "groceries_stock_reservation_minutes",
    "groceries_market_cash_reimbursement_enabled",
    "groceries_market_cash_reimbursement_cap_ugx",
    "groceries_market_shortfall_timeout_minutes",
    "groceries_directory_radius_km",
    "groceries_market_stage_priority_enabled",
    "groceries_discovery_unclaimed_visible",
  ];
  const res = await db.execute({
    sql: `SELECT key, value FROM settings WHERE key IN (${keys.map(() => "?").join(",")})`,
    args: keys,
  });
  const map = new Map((res.rows as Row[]).map((r) => [String(r.key), String(r.value)]));
  return {
    supermarketsEnabled: (map.get("groceries_supermarkets_enabled") ?? "1") === "1",
    shopsEnabled: (map.get("groceries_shops_enabled") ?? "1") === "1",
    marketEnabled: (map.get("groceries_market_enabled") ?? "1") === "1",
    smallSellerOnboardingEnabled: (map.get("groceries_small_seller_onboarding_enabled") ?? "1") === "1",
    confirmAvailabilityEnabled: (map.get("groceries_confirm_availability_enabled") ?? "1") === "1",
    confirmAvailabilityMinutes: Math.max(5, Number(map.get("groceries_confirm_availability_minutes") ?? 15) || 15),
    stockReservationMinutes: Math.max(5, Number(map.get("groceries_stock_reservation_minutes") ?? 20) || 20),
    cashReimbursementEnabled: (map.get("groceries_market_cash_reimbursement_enabled") ?? "0") === "1",
    cashReimbursementCapUgx: Math.max(0, Number(map.get("groceries_market_cash_reimbursement_cap_ugx") ?? 15000) || 15000),
    shortfallTimeoutMinutes: Math.max(3, Number(map.get("groceries_market_shortfall_timeout_minutes") ?? 10) || 10),
    directoryRadiusKm: Math.max(1, Number(map.get("groceries_directory_radius_km") ?? 15) || 15),
    marketStagePriorityEnabled: (map.get("groceries_market_stage_priority_enabled") ?? "1") === "1",
    discoveryUnclaimedVisible: (map.get("groceries_discovery_unclaimed_visible") ?? "1") === "1",
  };
}

async function resolveMerchantForUser(userId: string, headerMerchantId?: string | null) {
  const res = await db.execute({
    sql: `SELECT merchant_id, role, outlet_id FROM merchant_members
          WHERE user_id = ? AND status = 'active' AND (? IS NULL OR merchant_id = ?)
          ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'manager' THEN 1 WHEN 'finance' THEN 2 ELSE 3 END LIMIT 1`,
    args: [userId, headerMerchantId ?? null, headerMerchantId ?? null],
  });
  return (res.rows[0] as Row | undefined) ?? null;
}

// ============================================================================
// 1. CUSTOMER DISCOVERY: GROCERIES UMBRELLA (SUPERMARKETS / SHOPS / MARKET)
// ============================================================================

groceriesRoutes.get("/groceries/home", async (c) => {
  const settings = await getGrocerySettings();
  const environment = await getPlatformEnvironment();
  const hasGroceryMode = await hasColumn("stores", "grocery_mode");
  const hasInvMode = await hasColumn("stores", "inventory_mode");
  const hasServiceArea = await hasColumn("stores", "service_area");
  const hasAffiliated = await hasColumn("stores", "affiliated_market_id");

  const storeCols = [
    "s.id", "s.name", "s.slug", "s.description", "s.category", "s.sub_category",
    "s.logo_url", "s.banner_url", "s.address", "s.lat", "s.lng", "s.is_open",
    "s.min_order_amount", "s.delivery_enabled", "s.pickup_enabled", "s.merchant_id",
    hasGroceryMode ? "s.grocery_mode" : "'supermarket' AS grocery_mode",
    hasInvMode ? "s.inventory_mode" : "'stock_managed' AS inventory_mode",
    hasServiceArea ? "s.service_area" : "NULL AS service_area",
    hasAffiliated ? "s.affiliated_market_id" : "NULL AS affiliated_market_id",
  ].join(", ");

  const storesRes = await db.execute({
    sql: `SELECT ${storeCols} FROM stores s
          WHERE s.category = 'groceries' AND s.status = 'active' AND s.environment = ?
          ORDER BY s.is_open DESC, s.name ASC LIMIT 120`,
    args: [environment],
  });
  const allStores = storesRes.rows as Row[];
  const supermarkets = settings.supermarketsEnabled
    ? allStores.filter((s) => !s.grocery_mode || String(s.grocery_mode) === "supermarket")
    : [];
  const groceryShops = settings.shopsEnabled
    ? allStores.filter((s) => String(s.grocery_mode ?? "") === "grocery_shop" || String(s.grocery_mode ?? "") === "specialty")
    : [];

  let markets: Row[] = [];
  if (settings.marketEnabled && (await hasTable("grocery_markets"))) {
    const mRes = await db.execute({
      sql: `SELECT m.*,
              (SELECT COUNT(*) FROM grocery_market_guides g WHERE g.market_id = m.id AND g.availability_signal != 'unavailable') AS guide_count,
              (SELECT COUNT(*) FROM grocery_market_outlets o WHERE o.market_id = m.id AND o.status = 'active') AS affiliated_vendor_count
            FROM grocery_markets m
            WHERE m.active = 1 AND m.environment IN (?, 'live')
            ORDER BY m.name ASC`,
      args: [environment],
    });
    markets = mRes.rows as Row[];
  }

  return c.json({ settings, supermarkets, groceryShops, markets });
});

groceriesRoutes.get("/groceries/directory/:mode", async (c) => {
  const mode = String(c.req.param("mode"));
  if (!["supermarkets", "shops", "markets"].includes(mode)) {
    return c.json({ error: "invalid_mode", message: "Mode must be supermarkets, shops, or markets." }, 400);
  }
  const settings = await getGrocerySettings();
  const enabled =
    mode === "supermarkets" ? settings.supermarketsEnabled
    : mode === "shops" ? settings.shopsEnabled
    : settings.marketEnabled;
  if (!enabled) {
    return c.json({ mode, enabled: false, radiusKm: settings.directoryRadiusKm, items: [], total: 0, located: false });
  }

  const environment = await getPlatformEnvironment();
  const q = String(c.req.query("q") ?? "").trim().toLowerCase();
  const latRaw = c.req.query("lat");
  const lngRaw = c.req.query("lng");
  const lat = latRaw != null && latRaw !== "" && Number.isFinite(Number(latRaw)) ? Number(latRaw) : null;
  const lng = lngRaw != null && lngRaw !== "" && Number.isFinite(Number(lngRaw)) ? Number(lngRaw) : null;
  const located = lat != null && lng != null;
  const radiusKm = Math.max(1, Math.min(100, Number(c.req.query("radiusKm") ?? settings.directoryRadiusKm) || settings.directoryRadiusKm));
  const limit = Math.max(1, Math.min(100, Number(c.req.query("limit") ?? 40) || 40));
  const offset = Math.max(0, Number(c.req.query("offset") ?? 0) || 0);

  type DirectoryItem = {
    id: string;
    slug: string;
    entityType: "supermarket" | "grocery_shop" | "market";
    name: string;
    branchLabel: string | null;
    area: string | null;
    city: string | null;
    address: string | null;
    lat: number | null;
    lng: number | null;
    distanceKm: number | null;
    withinCoverage: boolean;
    openStatus: "open" | "closed" | "unknown";
    inventoryMode: "stock_managed" | "confirm_availability" | "market_guide";
    claimStatus: "verified" | "unclaimed" | "candidate";
    orderingEnabled: boolean;
    imageUrl: string | null;
    minOrderAmount: number | null;
    defaultShoppingFee: number | null;
    guideCount: number | null;
    affiliatedVendorCount: number | null;
    marketDaysLabel: string | null;
    sourceNote: string | null;
    sourceDate: string | null;
  };

  const withDistance = <T extends { lat: number | null; lng: number | null }>(item: T) => {
    const distanceKm = located && item.lat != null && item.lng != null
      ? Math.round(haversineKm(lat!, lng!, item.lat, item.lng) * 10) / 10
      : null;
    const withinCoverage = !located || distanceKm == null ? true : distanceKm <= radiusKm;
    return { ...item, distanceKm, withinCoverage };
  };

  let items: DirectoryItem[] = [];

  if (mode === "markets") {
    if (await hasTable("grocery_markets")) {
      const hasVer = await hasColumn("grocery_markets", "verification_status");
      const mRes = await db.execute({
        sql: `SELECT m.*,
                (SELECT COUNT(*) FROM grocery_market_guides g WHERE g.market_id = m.id AND g.availability_signal != 'unavailable') AS guide_count,
                (SELECT COUNT(*) FROM grocery_market_outlets o WHERE o.market_id = m.id AND o.status = 'active') AS affiliated_vendor_count
              FROM grocery_markets m
              WHERE m.active = 1 AND m.environment IN (?, 'live')`,
        args: [environment],
      });
      items = (mRes.rows as Row[]).map((m) =>
        withDistance({
          id: String(m.id),
          slug: String(m.slug),
          entityType: "market" as const,
          name: String(m.name),
          branchLabel: null,
          area: m.area ? String(m.area) : null,
          city: m.city ? String(m.city) : "Entebbe",
          address: m.address ? String(m.address) : null,
          lat: m.lat != null ? Number(m.lat) : null,
          lng: m.lng != null ? Number(m.lng) : null,
          openStatus: "unknown" as const,
          inventoryMode: "market_guide" as const,
          claimStatus: hasVer && String(m.verification_status) === "verified" ? ("verified" as const) : ("candidate" as const),
          orderingEnabled: true,
          imageUrl: m.image_url ? String(m.image_url) : null,
          minOrderAmount: null,
          defaultShoppingFee: Number(m.default_shopping_fee ?? 3000),
          guideCount: Number(m.guide_count ?? 0),
          affiliatedVendorCount: Number(m.affiliated_vendor_count ?? 0),
          marketDaysLabel: m.market_days_label ? String(m.market_days_label) : null,
          sourceNote: m.source_note ? String(m.source_note) : null,
          sourceDate: m.source_date ? String(m.source_date) : null,
        }),
      );
    }
  } else {
    const entityType = mode === "supermarkets" ? "supermarket" : "grocery_shop";
    const hasGroceryMode = await hasColumn("stores", "grocery_mode");
    const hasInvMode = await hasColumn("stores", "inventory_mode");
    const hasServiceArea = await hasColumn("stores", "service_area");

    const storeSql = hasGroceryMode
      ? entityType === "supermarket"
        ? `SELECT s.id, s.slug, s.name, s.address, s.lat, s.lng, s.is_open, s.min_order_amount, s.logo_url, s.banner_url, s.sub_category,
                  s.grocery_mode, ${hasInvMode ? "s.inventory_mode" : "'stock_managed' AS inventory_mode"},
                  ${hasServiceArea ? "s.service_area" : "NULL AS service_area"}
           FROM stores s
           WHERE s.category = 'groceries' AND s.status = 'active' AND s.environment = ?
             AND (s.grocery_mode = 'supermarket' OR (s.grocery_mode IS NULL AND lower(COALESCE(s.sub_category,'')) = 'supermarket'))`
        : `SELECT s.id, s.slug, s.name, s.address, s.lat, s.lng, s.is_open, s.min_order_amount, s.logo_url, s.banner_url, s.sub_category,
                  s.grocery_mode, ${hasInvMode ? "s.inventory_mode" : "'stock_managed' AS inventory_mode"},
                  ${hasServiceArea ? "s.service_area" : "NULL AS service_area"}
           FROM stores s
           WHERE s.category = 'groceries' AND s.status = 'active' AND s.environment = ?
             AND s.grocery_mode IN ('grocery_shop', 'specialty')`
      : `SELECT s.id, s.slug, s.name, s.address, s.lat, s.lng, s.is_open, s.min_order_amount, s.logo_url, s.banner_url, s.sub_category
         FROM stores s
         WHERE s.category = 'groceries' AND s.status = 'active' AND s.environment = ?`;

    const storesRes = await db.execute({ sql: storeSql, args: [environment] });
    for (const s of storesRes.rows as Row[]) {
      items.push(
        withDistance({
          id: String(s.id),
          slug: String(s.slug ?? s.id),
          entityType,
          name: String(s.name),
          branchLabel: s.service_area ? String(s.service_area) : null,
          area: s.service_area ? String(s.service_area) : null,
          city: null,
          address: s.address ? String(s.address) : null,
          lat: s.lat != null ? Number(s.lat) : null,
          lng: s.lng != null ? Number(s.lng) : null,
          openStatus: Number(s.is_open ?? 0) === 1 ? ("open" as const) : ("closed" as const),
          inventoryMode: String(s.inventory_mode ?? "stock_managed") === "confirm_availability" ? ("confirm_availability" as const) : ("stock_managed" as const),
          claimStatus: "verified" as const,
          orderingEnabled: true,
          imageUrl: s.logo_url ? String(s.logo_url) : s.banner_url ? String(s.banner_url) : null,
          minOrderAmount: s.min_order_amount != null ? Number(s.min_order_amount) : null,
          defaultShoppingFee: null,
          guideCount: null,
          affiliatedVendorCount: null,
          marketDaysLabel: null,
          sourceNote: "Verified Peebee merchant",
          sourceDate: null,
        }),
      );
    }

    if (settings.discoveryUnclaimedVisible && (await hasTable("grocery_discovery_listings"))) {
      const discRes = await db.execute({
        sql: `SELECT * FROM grocery_discovery_listings
              WHERE entity_type = ? AND status = 'unclaimed' AND environment IN (?, 'live')`,
        args: [entityType, environment],
      });
      for (const d of discRes.rows as Row[]) {
        items.push(
          withDistance({
            id: String(d.id),
            slug: String(d.slug),
            entityType,
            name: String(d.name),
            branchLabel: d.branch_label ? String(d.branch_label) : null,
            area: d.area ? String(d.area) : null,
            city: d.city ? String(d.city) : "Entebbe",
            address: d.address ? String(d.address) : null,
            lat: d.lat != null ? Number(d.lat) : null,
            lng: d.lng != null ? Number(d.lng) : null,
            openStatus: "unknown" as const,
            inventoryMode: "stock_managed" as const,
            claimStatus: "unclaimed" as const,
            orderingEnabled: false,
            imageUrl: d.image_url ? String(d.image_url) : null,
            minOrderAmount: null,
            defaultShoppingFee: null,
            guideCount: null,
            affiliatedVendorCount: null,
            marketDaysLabel: null,
            sourceNote: d.provenance_note ? String(d.provenance_note) : String(d.source_name ?? "Public listing"),
            sourceDate: d.source_date ? String(d.source_date) : null,
          }),
        );
      }
    }
  }

  // Filter BEFORE pagination: text filter on entity name/area/address + coverage filter when located
  const filtered = items.filter((item) => {
    if (located && item.distanceKm != null && !item.withinCoverage) return false;
    if (!q) return true;
    const hay = `${item.name} ${item.branchLabel ?? ""} ${item.area ?? ""} ${item.city ?? ""} ${item.address ?? ""}`.toLowerCase();
    return hay.includes(q);
  });

  // Sort: verified/ordering-enabled first within nearby, then nearest distance, then name
  filtered.sort((a, b) => {
    if (a.distanceKm != null && b.distanceKm != null && a.distanceKm !== b.distanceKm) {
      return a.distanceKm - b.distanceKm;
    }
    if (a.orderingEnabled !== b.orderingEnabled) return a.orderingEnabled ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  const paged = filtered.slice(offset, offset + limit);
  return c.json({
    mode,
    enabled: true,
    located,
    radiusKm,
    total: filtered.length,
    offset,
    limit,
    items: paged,
  });
});

groceriesRoutes.get("/groceries/search", async (c) => {
  const q = String(c.req.query("q") ?? "").trim();
  const mode = String(c.req.query("mode") ?? "all");
  const environment = await getPlatformEnvironment();
  const settings = await getGrocerySettings();
  const pattern = `%${q}%`;
  const hasGroceryMode = await hasColumn("stores", "grocery_mode");
  const hasInvMode = await hasColumn("stores", "inventory_mode");
  const hasUnit = await hasColumn("store_products", "unit_label");
  const hasVarWeight = await hasColumn("store_products", "is_variable_weight");

  let supermarkets: Row[] = [];
  let groceryShops: Row[] = [];
  if ((mode === "all" || mode === "supermarket" || mode === "grocery_shop") && (settings.supermarketsEnabled || settings.shopsEnabled)) {
    const pRes = await db.execute({
      sql: `SELECT p.id, p.store_id, p.title, p.description, p.price, p.compare_at_price, p.inventory_quantity,
                   p.image_url, p.category_name,
                   ${hasUnit ? "p.unit_label" : "NULL AS unit_label"},
                   ${hasVarWeight ? "p.is_variable_weight" : "0 AS is_variable_weight"},
                   s.name AS store_name, s.is_open AS store_is_open, s.address AS store_address,
                   ${hasGroceryMode ? "COALESCE(s.grocery_mode, 'supermarket')" : "'supermarket'"} AS grocery_mode,
                   ${hasInvMode ? "COALESCE(s.inventory_mode, 'stock_managed')" : "'stock_managed'"} AS inventory_mode
            FROM store_products p
            JOIN stores s ON s.id = p.store_id
            WHERE s.category = 'groceries' AND s.status = 'active' AND s.environment = ?
              AND p.status = 'active'
              AND (? = '' OR lower(p.title) LIKE lower(?) OR lower(COALESCE(p.category_name,'')) LIKE lower(?) OR lower(s.name) LIKE lower(?))
            ORDER BY s.is_open DESC, p.inventory_quantity DESC, p.title ASC
            LIMIT 80`,
      args: [environment, q, pattern, pattern, pattern],
    });
    const rows = pRes.rows as Row[];
    if (settings.supermarketsEnabled && (mode === "all" || mode === "supermarket")) {
      supermarkets = rows.filter((r) => String(r.grocery_mode) === "supermarket");
    }
    if (settings.shopsEnabled && (mode === "all" || mode === "grocery_shop")) {
      groceryShops = rows.filter((r) => String(r.grocery_mode) !== "supermarket");
    }
  }

  let marketCatalogue: Row[] = [];
  if (settings.marketEnabled && (mode === "all" || mode === "market") && (await hasTable("grocery_market_guides"))) {
    const gRes = await db.execute({
      sql: `SELECT g.id AS guide_id, g.market_id, m.name AS market_name, m.area AS market_area,
                   g.variant_id, v.label AS variant_label, v.unit_label, v.unit_approximate,
                   v.variety, v.size_label, v.color_label, v.ripeness_label, v.image_url,
                   f.id AS family_id, f.name AS family_name, f.category, f.is_perishable,
                   g.min_price_ugx, g.max_price_ugx, g.availability_signal, g.guide_source, g.guide_updated_at
            FROM grocery_market_guides g
            JOIN grocery_markets m ON m.id = g.market_id
            JOIN grocery_catalog_variants v ON v.id = g.variant_id
            JOIN grocery_catalog_families f ON f.id = v.family_id
            WHERE m.active = 1 AND v.active = 1 AND f.active = 1 AND g.availability_signal != 'unavailable'
              AND (? = '' OR lower(v.label) LIKE lower(?) OR lower(f.name) LIKE lower(?) OR lower(f.category) LIKE lower(?) OR lower(m.name) LIKE lower(?))
            ORDER BY m.name ASC, f.name ASC, v.label ASC
            LIMIT 80`,
      args: [q, pattern, pattern, pattern, pattern],
    });
    marketCatalogue = gRes.rows as Row[];
  }

  return c.json({
    query: q,
    groups: {
      supermarkets: { label: "Supermarkets (confirmed price & stock)", items: supermarkets },
      groceryShops: { label: "Grocery Shops (direct local sellers)", items: groceryShops },
      marketCatalogue: { label: "Market (indicative guide prices, rider-sourced)", items: marketCatalogue },
    },
  });
});

groceriesRoutes.get("/groceries/catalog", async (c) => {
  if (!(await hasTable("grocery_catalog_families"))) {
    return c.json({ families: [] });
  }
  const famRes = await db.execute("SELECT * FROM grocery_catalog_families WHERE active = 1 ORDER BY category, name");
  const varRes = await db.execute("SELECT * FROM grocery_catalog_variants WHERE active = 1 ORDER BY family_id, label");
  const variantsByFam = new Map<string, Row[]>();
  for (const v of varRes.rows as Row[]) {
    const fid = String(v.family_id);
    variantsByFam.set(fid, [...(variantsByFam.get(fid) ?? []), v]);
  }
  const families = (famRes.rows as Row[]).map((f) => ({
    ...f,
    variants: variantsByFam.get(String(f.id)) ?? [],
  }));
  return c.json({ families });
});

groceriesRoutes.get("/groceries/markets", async (c) => {
  const settings = await getGrocerySettings();
  if (!settings.marketEnabled) return c.json({ markets: [], enabled: false });
  if (!(await hasTable("grocery_markets"))) return c.json({ markets: [], enabled: true });
  const env = await getPlatformEnvironment();
  const res = await db.execute({
    sql: `SELECT m.*,
            (SELECT COUNT(*) FROM grocery_market_guides g WHERE g.market_id = m.id AND g.availability_signal != 'unavailable') AS guide_count,
            (SELECT COUNT(*) FROM grocery_market_outlets o WHERE o.market_id = m.id AND o.status = 'active') AS affiliated_vendor_count
          FROM grocery_markets m WHERE m.active = 1 AND m.environment IN (?, 'live') ORDER BY m.name`,
    args: [env],
  });
  return c.json({ markets: res.rows, enabled: true });
});

function marketFeeEstimate(market: Row, shoppingDeliveryFee: number) {
  return {
    shoppingFee: Number(market.default_shopping_fee ?? 3000),
    deliveryFee: roundFare(shoppingDeliveryFee),
  };
}

groceriesRoutes.get("/groceries/markets/:id", async (c) => {
  if (!(await hasTable("grocery_markets"))) return c.json({ error: "migration_pending" }, 503);
  const id = String(c.req.param("id"));
  const mRes = await db.execute({ sql: "SELECT * FROM grocery_markets WHERE id = ? OR slug = ? LIMIT 1", args: [id, id] });
  const market = mRes.rows[0] as Row | undefined;
  if (!market) return c.json({ error: "not_found" }, 404);
  const guides = (await db.execute({
    sql: `SELECT g.*, v.label AS variant_label, v.variety, v.size_label, v.color_label, v.ripeness_label,
                 v.unit_label, v.unit_approximate, v.image_url,
                 ${await hasColumn("grocery_catalog_variants", "quantity_step") ? "v.quantity_step, v.min_quantity, v.image_is_illustrative, v.quality_options_json," : "1 AS quantity_step, 1 AS min_quantity, 1 AS image_is_illustrative, NULL AS quality_options_json,"}
                 f.id AS family_id, f.name AS family_name, f.category, f.is_perishable, f.cold_chain_required
          FROM grocery_market_guides g
          JOIN grocery_catalog_variants v ON v.id = g.variant_id
          JOIN grocery_catalog_families f ON f.id = v.family_id
          WHERE g.market_id = ? AND v.active = 1 AND f.active = 1
          ORDER BY f.category, f.name, v.label`,
    args: [String(market.id)],
  })).rows;
  const vendorCount = Number((await db.execute({
    sql: "SELECT COUNT(*) AS n FROM grocery_market_outlets WHERE market_id = ? AND status = 'active'",
    args: [String(market.id)],
  })).rows[0]?.n ?? 0);
  const deliverySettings = await getDeliverySettings();
  return c.json({
    market, guides, affiliatedVendorCount: vendorCount,
    feeEstimate: marketFeeEstimate(market, deliverySettings.shoppingDeliveryFee),
  });
});

// ============================================================================
// 2. MARKET LIST ORDER CREATION & OUTSIDE-MARKET CONSENT
// ============================================================================

const marketOrderSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  items: z.array(z.object({
    variantId: z.string().optional(),
    name: z.string().trim().min(1).max(160),
    quantity: z.number().positive().max(500),
    unitLabel: z.string().trim().max(32).optional(),
    estimatedUnitPrice: z.number().int().nonnegative(),
    maxUnitPrice: z.number().int().nonnegative().optional(),
    allowSubstitution: z.boolean().default(true),
    note: z.string().trim().max(240).optional(),
  })).min(1).max(50),
  approvedBudgetUgx: z.number().int().positive(),
  expectedFees: z.object({ shoppingFee: z.number().int().nonnegative(), deliveryFee: z.number().int().nonnegative() }).optional(),
  destinationArea: z.string().trim().min(1).max(120),
  destinationAddress: z.string().trim().max(240).optional(),
  destinationLat: z.number().min(-90).max(90).optional(),
  destinationLng: z.number().min(-180).max(180).optional(),
  allowOutsideMarket: z.boolean().default(false),
});

groceriesRoutes.post("/groceries/markets/:id/orders", requireAuth, async (c) => {
  const settings = await getGrocerySettings();
  if (!settings.marketEnabled) return c.json({ error: "market_mode_disabled", message: "Market shopping is currently disabled by Admin." }, 403);
  if (!(await hasTable("grocery_markets")) || !(await hasColumn("orders", "market_id"))) {
    return c.json({ error: "migration_pending", message: "Peebee Groceries migration 0349 is pending." }, 503);
  }
  const user = c.get("user");
  const marketParam = String(c.req.param("id"));
  const market = (await db.execute({ sql: "SELECT * FROM grocery_markets WHERE (id = ? OR slug = ?) AND active = 1 LIMIT 1", args: [marketParam, marketParam] })).rows[0] as Row | undefined;
  if (!market) return c.json({ error: "market_not_found" }, 404);

  const parsed = marketOrderSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const d = parsed.data;
  const environment = await getPlatformEnvironment();
  const idempotencyKey = c.req.header("Idempotency-Key")?.trim() || null;
  const supportsIdem = Boolean(idempotencyKey && (await hasTable("grocery_market_order_requests")));
  const requestHash = idempotencyKey
    ? JSON.stringify({ marketId: String(market.id), items: d.items, approvedBudgetUgx: d.approvedBudgetUgx, destinationArea: d.destinationArea, allowOutsideMarket: d.allowOutsideMarket, expectedFees: d.expectedFees })
    : "";
  if (supportsIdem && idempotencyKey) {
    const prev = (await db.execute({
      sql: "SELECT request_hash, order_id FROM grocery_market_order_requests WHERE environment = ? AND user_id = ? AND idempotency_key = ?",
      args: [environment, user.sub, idempotencyKey],
    })).rows[0] as Row | undefined;
    if (prev) {
      if (String(prev.request_hash) !== requestHash) {
        return c.json({ error: "idempotency_conflict", message: "This Idempotency-Key was already used for a different market basket." }, 409);
      }
      const existingOrder = (await db.execute({ sql: "SELECT * FROM orders WHERE id = ?", args: [String(prev.order_id)] })).rows[0];
      if (!existingOrder || existingOrder.shopping_fee == null || existingOrder.delivery_fee == null) {
        return c.json({ error: "order_recovery_pending", message: "The original order or its fees could not be confirmed. Contact support before trying again." }, 409);
      }
      const shoppingFeePrev = Number(existingOrder.shopping_fee);
      const deliveryFeePrev = Number(existingOrder.delivery_fee);
      return c.json({
        ok: true,
        idempotentReplay: true,
        order: existingOrder,
        market: { id: market.id, name: market.name, shoppingFee: shoppingFeePrev },
        fees: { shoppingFee: shoppingFeePrev, deliveryFee: deliveryFeePrev, approvedBudgetUgx: d.approvedBudgetUgx, total: d.approvedBudgetUgx + shoppingFeePrev + deliveryFeePrev },
      }, 200);
    }
  }

  // Validate any specified catalog variantId belongs to an active guide for this market
  const variantIds = d.items.map((it) => it.variantId).filter((v): v is string => Boolean(v));
  if (variantIds.length > 0 && (await hasTable("grocery_market_guides"))) {
    const validRes = await db.execute({
      sql: `SELECT variant_id FROM grocery_market_guides
            WHERE market_id = ? AND availability_signal != 'unavailable'
              AND variant_id IN (${variantIds.map(() => "?").join(",")})`,
      args: [String(market.id), ...variantIds],
    });
    const validSet = new Set((validRes.rows as Row[]).map((r) => String(r.variant_id)));
    const invalid = variantIds.find((vid) => !validSet.has(vid));
    if (invalid) {
      return c.json({ error: "variant_not_in_market", message: `Item variant ${invalid} is not currently available in ${String(market.name)}.` }, 409);
    }
  }

  const deliverySettings = await getDeliverySettings();

  const { shoppingFee, deliveryFee } = marketFeeEstimate(market, deliverySettings.shoppingDeliveryFee);
  if (d.expectedFees && (d.expectedFees.shoppingFee !== shoppingFee || d.expectedFees.deliveryFee !== deliveryFee)) {
    return c.json({
      error: "market_fee_changed",
      message: "Market fees have changed. Review the updated estimate before continuing.",
      feeEstimate: { shoppingFee, deliveryFee },
    }, 409);
  }
  const estimatedTotal = d.approvedBudgetUgx + shoppingFee + deliveryFee;

  if (deliverySettings.maxOrderValue && estimatedTotal > deliverySettings.maxOrderValue) {
    return c.json({ error: "order_exceeds_limit", message: `Maximum order value is UGX ${deliverySettings.maxOrderValue.toLocaleString()}.` }, 400);
  }

  const listId = newId("list");
  const orderId = newId("ord");
  const hasUnitCol = await hasColumn("list_items", "unit_label");

  const stmts: DbStatement[] = [
    {
      sql: "INSERT INTO lists (id, customer_id, title, status, environment) VALUES (?, ?, ?, 'active', ?)",
      args: [listId, user.sub, d.title ?? `${String(market.name)} Run`, environment],
    },
  ];
  for (const it of d.items) {
    const qtyInt = Math.max(1, Math.ceil(it.quantity));
    stmts.push(hasUnitCol
      ? {
          sql: `INSERT INTO list_items (id, list_id, name, quantity, unit_price, note, unit_label, quantity_decimal, max_unit_price, allow_substitution, catalog_variant_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [newId("item"), listId, it.name, qtyInt, it.estimatedUnitPrice, it.note ?? null, it.unitLabel ?? null, it.quantity, it.maxUnitPrice ?? null, it.allowSubstitution ? 1 : 0, it.variantId ?? null],
        }
      : {
          sql: "INSERT INTO list_items (id, list_id, name, quantity, unit_price, note) VALUES (?, ?, ?, ?, ?, ?)",
          args: [newId("item"), listId, it.name, qtyInt, it.estimatedUnitPrice, it.note ?? null],
        });
  }
  const hasBudgetCap = await hasColumn("orders", "market_budget_cap_ugx");
  stmts.push(
    {
      sql: `INSERT INTO orders (
              id, list_id, customer_id, stage, type, payment_rail, estimated_total, delivery_fee, shopping_fee,
              pickup_area, pickup_address, pickup_lat, pickup_lng,
              destination_area, destination_address, destination_lat, destination_lng,
              market_id, allow_outside_market, environment${hasBudgetCap ? ", market_budget_cap_ugx" : ""}
            ) VALUES (?, ?, ?, 'Create', 'shopping', 'escrow', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${hasBudgetCap ? ", ?" : ""})`,
      args: [
        orderId, listId, user.sub, estimatedTotal, deliveryFee, shoppingFee,
        String(market.name), String(market.address ?? market.area), Number(market.lat), Number(market.lng),
        d.destinationArea, d.destinationAddress ?? null, d.destinationLat ?? null, d.destinationLng ?? null,
        String(market.id), d.allowOutsideMarket ? 1 : 0, environment,
        ...(hasBudgetCap ? [d.approvedBudgetUgx] : []),
      ],
    },
    {
      sql: "INSERT INTO order_events (id, order_id, stage, note, actor_id) VALUES (?, ?, 'Create', ?, ?)",
      args: [newId("evt"), orderId, `Market order created for ${String(market.name)} (budget UGX ${d.approvedBudgetUgx.toLocaleString()}, shopping fee UGX ${shoppingFee.toLocaleString()})`, user.sub],
    },
  );
  if (supportsIdem && idempotencyKey) {
    stmts.push({
      sql: "INSERT OR IGNORE INTO grocery_market_order_requests (environment, user_id, idempotency_key, request_hash, order_id) VALUES (?, ?, ?, ?, ?)",
      args: [environment, user.sub, idempotencyKey, requestHash, orderId],
    });
  }
  await executeBatch(stmts);
  const order = (await db.execute({ sql: "SELECT * FROM orders WHERE id = ?", args: [orderId] })).rows[0];
  return c.json({ ok: true, order, market: { id: market.id, name: market.name, shoppingFee }, fees: { shoppingFee, deliveryFee, approvedBudgetUgx: d.approvedBudgetUgx, total: estimatedTotal } }, 201);
});

groceriesRoutes.post("/groceries/orders/:id/outside-market-consent", requireAuth, async (c) => {
  if (!(await hasColumn("orders", "allow_outside_market"))) return c.json({ error: "migration_pending" }, 503);
  const user = c.get("user");
  const orderId = String(c.req.param("id"));
  const body = z.object({ allow: z.boolean() }).safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: "invalid_body" }, 400);
  const order = (await db.execute({ sql: "SELECT id, customer_id, market_id FROM orders WHERE id = ?", args: [orderId] })).rows[0] as Row | undefined;
  if (!order) return c.json({ error: "not_found" }, 404);
  if (String(order.customer_id) !== user.sub) return c.json({ error: "forbidden" }, 403);
  await db.execute({
    sql: "UPDATE orders SET allow_outside_market = ?, updated_at = datetime('now') WHERE id = ?",
    args: [body.data.allow ? 1 : 0, orderId],
  });
  await db.execute({
    sql: "INSERT INTO order_events (id, order_id, stage, note, actor_id) VALUES (?, ?, 'Shop', ?, ?)",
    args: [newId("evt"), orderId, body.data.allow ? "Customer approved outside-market sourcing alternative" : "Customer restricted sourcing to selected market", user.sub],
  });
  return c.json({ ok: true, allowOutsideMarket: body.data.allow });
});

// ============================================================================
// 3. MERCHANT GROCERY PROFILE, INCOMING ORDERS, CONFIRM-AVAILABILITY & PICKUP PIN
// ============================================================================

const groceryProfileSchema = z.object({
  groceryMode: z.enum(["supermarket", "grocery_shop", "specialty"]),
  inventoryMode: z.enum(["stock_managed", "confirm_availability"]).default("stock_managed"),
  serviceArea: z.string().trim().max(160).optional().nullable(),
  affiliatedMarketId: z.string().trim().max(80).optional().nullable(),
});

groceriesRoutes.post("/merchants/me/store/grocery-profile", requireAuth, async (c) => {
  if (!(await hasColumn("stores", "grocery_mode"))) return c.json({ error: "migration_pending" }, 503);
  const user = c.get("user");
  const member = await resolveMerchantForUser(user.sub, c.req.header("X-Merchant-Id"));
  if (!member || member.role === "cashier") return c.json({ error: "forbidden" }, 403);
  const store = (await db.execute({ sql: "SELECT id FROM stores WHERE merchant_id = ? LIMIT 1", args: [String(member.merchant_id)] })).rows[0] as Row | undefined;
  if (!store) return c.json({ error: "no_store" }, 404);
  const parsed = groceryProfileSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const d = parsed.data;
  await db.execute({
    sql: `UPDATE stores SET grocery_mode = ?, inventory_mode = ?, service_area = ?, affiliated_market_id = ?, updated_at = datetime('now') WHERE id = ?`,
    args: [d.groceryMode, d.inventoryMode, d.serviceArea ?? null, d.affiliatedMarketId ?? null, String(store.id)],
  });
  return c.json({ ok: true, profile: d });
});

groceriesRoutes.get("/merchants/me/grocery-orders", requireAuth, async (c) => {
  const user = c.get("user");
  const member = await resolveMerchantForUser(user.sub, c.req.header("X-Merchant-Id"));
  if (!member) return c.json({ error: "no_merchant_membership" }, 403);
  const store = (await db.execute({ sql: "SELECT id FROM stores WHERE merchant_id = ? LIMIT 1", args: [String(member.merchant_id)] })).rows[0] as Row | undefined;
  if (!store) return c.json({ orders: [] });
  const hasOutletCol = await hasColumn("orders", "outlet_id");
  const outletFilter = member.role === "cashier" && member.outlet_id && hasOutletCol ? "AND (o.outlet_id IS NULL OR o.outlet_id = ?)" : "";
  const args: string[] = [String(store.id)];
  if (outletFilter) args.push(String(member.outlet_id));

  const res = await db.execute({
    sql: `SELECT o.id, o.list_id, o.stage, o.estimated_total, o.final_total, o.delivery_fee, o.created_at, o.updated_at,
                 ${await hasColumn("orders", "merchant_order_status") ? "o.merchant_order_status" : "'pending_merchant' AS merchant_order_status"},
                 ${await hasColumn("orders", "merchant_pickup_code") ? "o.merchant_pickup_code" : "NULL AS merchant_pickup_code"},
                 ${await hasColumn("orders", "availability_expires_at") ? "o.availability_expires_at" : "NULL AS availability_expires_at"},
                 ${hasOutletCol ? "o.outlet_id" : "NULL AS outlet_id"},
                 substr(COALESCE(u.name, 'Customer'), 1, CASE WHEN instr(COALESCE(u.name,''), ' ') > 0 THEN instr(u.name, ' ') - 1 ELSE length(COALESCE(u.name,'Customer')) END) AS customer_first_name
          FROM orders o
          LEFT JOIN users u ON u.id = o.customer_id
          WHERE o.store_id = ? ${outletFilter}
          ORDER BY o.created_at DESC LIMIT 80`,
    args,
  });
  const orders = await Promise.all((res.rows as Row[]).map(async (o) => {
    const items = (await db.execute({ sql: "SELECT id, name, quantity, unit_price, note FROM list_items WHERE list_id = ?", args: [String(o.list_id)] })).rows;
    return { ...o, items };
  }));
  return c.json({ orders });
});

const merchantOrderActionSchema = z.object({
  action: z.enum(["accept", "confirm_availability", "packing", "ready_for_pickup", "decline"]),
  confirmedItemsTotal: z.number().int().nonnegative().optional(),
  note: z.string().trim().max(240).optional(),
});

groceriesRoutes.post("/merchants/me/grocery-orders/:id/action", requireAuth, async (c) => {
  if (!(await hasColumn("orders", "merchant_order_status"))) return c.json({ error: "migration_pending" }, 503);
  const user = c.get("user");
  const orderId = String(c.req.param("id"));
  const member = await resolveMerchantForUser(user.sub, c.req.header("X-Merchant-Id"));
  if (!member) return c.json({ error: "no_merchant_membership" }, 403);
  const store = (await db.execute({ sql: "SELECT id FROM stores WHERE merchant_id = ? LIMIT 1", args: [String(member.merchant_id)] })).rows[0] as Row | undefined;
  if (!store) return c.json({ error: "no_store" }, 404);
  const order = (await db.execute({ sql: "SELECT * FROM orders WHERE id = ? AND store_id = ?", args: [orderId, String(store.id)] })).rows[0] as Row | undefined;
  if (!order) return c.json({ error: "not_found" }, 404);
  if (member.role === "cashier" && member.outlet_id && order.outlet_id && String(order.outlet_id) !== String(member.outlet_id)) {
    return c.json({ error: "outlet_forbidden" }, 403);
  }
  const parsed = merchantOrderActionSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const { action, confirmedItemsTotal, note } = parsed.data;

  const statusMap: Record<string, string> = {
    accept: "accepted",
    confirm_availability: "accepted",
    packing: "packing",
    ready_for_pickup: "ready_for_pickup",
    decline: "declined",
  };
  const nextStatus = statusMap[action];
  const stmts: DbStatement[] = [
    {
      sql: `UPDATE orders
            SET merchant_order_status = ?,
                merchant_confirmed_at = CASE WHEN ? IN ('accept', 'confirm_availability') THEN datetime('now') ELSE merchant_confirmed_at END,
                estimated_total = CASE WHEN ? IS NOT NULL THEN ? + delivery_fee ELSE estimated_total END,
                stage = CASE WHEN ? = 'decline' AND stage IN ('Create', 'Match') THEN 'Cancelled' ELSE stage END,
                updated_at = datetime('now')
            WHERE id = ?`,
      args: [nextStatus, action, confirmedItemsTotal ?? null, confirmedItemsTotal ?? 0, action, orderId],
    },
    {
      sql: "INSERT INTO order_events (id, order_id, stage, note, actor_id) VALUES (?, ?, ?, ?, ?)",
      args: [newId("evt"), orderId, action === "decline" ? "Cancelled" : String(order.stage), note ?? `Merchant action: ${action}`, user.sub],
    },
  ];

  // On decline, release any reserved stock immediately
  if (action === "decline" && (await hasTable("store_stock_reservations"))) {
    const resRows = (await db.execute({
      sql: "SELECT id, store_id, product_id, variant_id, outlet_id, quantity FROM store_stock_reservations WHERE order_id = ? AND status = 'reserved'",
      args: [orderId],
    })).rows as Row[];
    for (const r of resRows) {
      const qty = Number(r.quantity);
      stmts.push({ sql: "UPDATE store_stock_reservations SET status = 'released', updated_at = datetime('now') WHERE id = ?", args: [String(r.id)] });
      stmts.push({ sql: "UPDATE store_products SET inventory_quantity = inventory_quantity + ? WHERE id = ? AND store_id = ?", args: [qty, String(r.product_id), String(r.store_id)] });
      if (r.variant_id) {
        stmts.push({ sql: "UPDATE store_product_variants SET inventory_quantity = inventory_quantity + ? WHERE id = ? AND product_id = ?", args: [qty, String(r.variant_id), String(r.product_id)] });
      }
    }
  }
  await executeBatch(stmts);
  const updated = (await db.execute({ sql: "SELECT id, stage, merchant_order_status, merchant_pickup_code, estimated_total FROM orders WHERE id = ?", args: [orderId] })).rows[0];
  return c.json({ ok: true, order: updated });
});

groceriesRoutes.post("/rider/orders/:id/verify-pickup-code", requireAuth, requireRole("rider"), async (c) => {
  if (!(await hasColumn("orders", "merchant_pickup_code"))) return c.json({ error: "migration_pending" }, 503);
  const user = c.get("user");
  const orderId = String(c.req.param("id"));
  const parsed = z.object({ code: z.string().trim().min(4).max(12) }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
  const order = (await db.execute({ sql: "SELECT id, rider_id, merchant_pickup_code, stage FROM orders WHERE id = ?", args: [orderId] })).rows[0] as Row | undefined;
  if (!order) return c.json({ error: "not_found" }, 404);
  if (String(order.rider_id ?? "") !== user.sub) return c.json({ error: "forbidden" }, 403);
  if (!order.merchant_pickup_code || String(order.merchant_pickup_code) !== parsed.data.code) {
    return c.json({ error: "invalid_pickup_code", message: "The pickup code does not match the merchant's handover code." }, 409);
  }
  const stmts: DbStatement[] = [
    { sql: "UPDATE orders SET merchant_order_status = 'picked_up', updated_at = datetime('now') WHERE id = ?", args: [orderId] },
    { sql: "INSERT INTO order_events (id, order_id, stage, note, actor_id) VALUES (?, ?, ?, 'Rider verified merchant pickup PIN', ?)", args: [newId("evt"), orderId, String(order.stage), user.sub] },
  ];
  if (await hasTable("store_stock_reservations")) {
    stmts.push({ sql: "UPDATE store_stock_reservations SET status = 'committed', updated_at = datetime('now') WHERE order_id = ? AND status = 'reserved'", args: [orderId] });
  }
  await executeBatch(stmts);
  return c.json({ ok: true, merchantOrderStatus: "picked_up" });
});

// ============================================================================
// 4. MARKET SHORTFALL TOP-UP & OPTIONAL CAPPED CASH REIMBURSEMENT
// ============================================================================

const shortfallSchema = z.object({
  shortfallAmount: z.number().int().positive(),
  reason: z.string().trim().min(3).max(240),
  mode: z.enum(["wallet_topup", "capped_cash_reimbursement"]).default("wallet_topup"),
  riderConsentsCash: z.boolean().default(false),
  receiptPhotoUrl: z.string().trim().max(500).optional(),
});

groceriesRoutes.post("/groceries/orders/:id/shortfall", requireAuth, requireRole("rider"), async (c) => {
  if (!(await hasTable("order_shortfall_requests"))) return c.json({ error: "migration_pending" }, 503);
  const user = c.get("user");
  const orderId = String(c.req.param("id"));
  const order = (await db.execute({ sql: "SELECT * FROM orders WHERE id = ?", args: [orderId] })).rows[0] as Row | undefined;
  if (!order) return c.json({ error: "not_found" }, 404);
  if (String(order.rider_id ?? "") !== user.sub) return c.json({ error: "forbidden" }, 403);
  const parsed = shortfallSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const d = parsed.data;
  const settings = await getGrocerySettings();

  if (d.mode === "capped_cash_reimbursement") {
    if (!settings.cashReimbursementEnabled) {
      return c.json({ error: "cash_reimbursement_disabled", message: "Capped cash reimbursement is currently disabled by Admin." }, 403);
    }
    if (!d.riderConsentsCash) {
      return c.json({ error: "rider_consent_required", message: "Riders are never forced to advance cash without voluntary consent." }, 409);
    }
    if (d.shortfallAmount > settings.cashReimbursementCapUgx) {
      return c.json({ error: "reimbursement_cap_exceeded", message: `Maximum optional cash reimbursement is UGX ${settings.cashReimbursementCapUgx.toLocaleString()}.` }, 409);
    }
  }

  const reqId = newId("sfr");
  const expiresAt = new Date(Date.now() + settings.shortfallTimeoutMinutes * 60_000).toISOString();
  await db.execute({
    sql: `INSERT INTO order_shortfall_requests (
            id, order_id, rider_id, customer_id, shortfall_amount, reason, mode, status,
            rider_consented_cash, receipt_photo_url, expires_at, environment
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)`,
    args: [reqId, orderId, user.sub, String(order.customer_id), d.shortfallAmount, d.reason, d.mode, d.riderConsentsCash ? 1 : 0, d.receiptPhotoUrl ?? null, expiresAt, String(order.environment)],
  });
  const created = (await db.execute({ sql: "SELECT * FROM order_shortfall_requests WHERE id = ?", args: [reqId] })).rows[0];
  return c.json({ ok: true, shortfall: created }, 201);
});

groceriesRoutes.get("/groceries/orders/:id/shortfalls", requireAuth, async (c) => {
  if (!(await hasTable("order_shortfall_requests"))) return c.json({ shortfalls: [] });
  const user = c.get("user");
  const orderId = String(c.req.param("id"));
  const order = (await db.execute({ sql: "SELECT customer_id, rider_id FROM orders WHERE id = ?", args: [orderId] })).rows[0] as Row | undefined;
  if (!order) return c.json({ error: "not_found" }, 404);
  if (user.role !== "admin" && String(order.customer_id) !== user.sub && String(order.rider_id ?? "") !== user.sub) {
    return c.json({ error: "forbidden" }, 403);
  }
  const rows = (await db.execute({ sql: "SELECT * FROM order_shortfall_requests WHERE order_id = ? ORDER BY created_at DESC", args: [orderId] })).rows;
  return c.json({ shortfalls: rows });
});

groceriesRoutes.post("/groceries/orders/:id/shortfall/:reqId/decision", requireAuth, async (c) => {
  if (!(await hasTable("order_shortfall_requests"))) return c.json({ error: "migration_pending" }, 503);
  const user = c.get("user");
  const orderId = String(c.req.param("id"));
  const reqId = String(c.req.param("reqId"));
  const parsed = z.object({ decision: z.enum(["approve", "decline"]) }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body" }, 400);

  const row = (await db.execute({ sql: "SELECT * FROM order_shortfall_requests WHERE id = ? AND order_id = ?", args: [reqId, orderId] })).rows[0] as Row | undefined;
  if (!row) return c.json({ error: "not_found" }, 404);
  if (String(row.customer_id) !== user.sub) return c.json({ error: "forbidden" }, 403);
  if (String(row.status) !== "pending") return c.json({ error: "already_resolved" }, 409);

  if (parsed.data.decision === "decline") {
    await db.execute({ sql: "UPDATE order_shortfall_requests SET status = 'declined', resolved_at = datetime('now') WHERE id = ? AND status = 'pending'", args: [reqId] });
    return c.json({ ok: true, status: "declined" });
  }

  const amount = Number(row.shortfall_amount);
  const env = String(row.environment) as "live" | "sandbox";

  if (String(row.mode) === "capped_cash_reimbursement") {
    await db.execute({
      sql: "UPDATE order_shortfall_requests SET status = 'rider_accepted_cash', customer_consented_cash = 1, resolved_at = datetime('now') WHERE id = ? AND status = 'pending'",
      args: [reqId],
    });
    return c.json({ ok: true, status: "rider_accepted_cash", note: "Customer consented to capped cash reimbursement recorded separately from rider earnings." });
  }

  // Wallet top-up: verify customer balance and move funds atomically to order shopping_principal
  const balCol = env === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance";
  const uRow = (await db.execute({ sql: `SELECT ${balCol} AS bal FROM users WHERE id = ?`, args: [user.sub] })).rows[0] as Row | undefined;
  if (Number(uRow?.bal ?? 0) < amount) {
    return c.json({ error: "insufficient_wallet_balance", message: "Top up your Peebee wallet before approving this shortfall." }, 409);
  }
  await postLedgerTransaction({
    kind: "order_shortfall_topup",
    idempotencyKey: `shortfall:${reqId}:topup`,
    environment: env,
    referenceType: "order",
    referenceId: orderId,
    description: "Customer approved market shortfall top-up",
    actorId: user.sub,
    postings: [
      { ownerType: "customer", ownerId: user.sub, purpose: "wallet_payable", environment: env, amount: -amount },
      { ownerType: "order", ownerId: orderId, purpose: "shopping_principal", environment: env, amount },
    ],
    additionalStatements: [
      { sql: `UPDATE users SET ${balCol} = ${balCol} - ?, updated_at = datetime('now') WHERE id = ? AND ${balCol} >= ?`, args: [amount, user.sub, amount] },
      { sql: "UPDATE order_budgets SET principal_funded = principal_funded + ?, updated_at = datetime('now') WHERE order_id = ?", args: [amount, orderId] },
      { sql: "UPDATE orders SET estimated_total = estimated_total + ?, updated_at = datetime('now') WHERE id = ?", args: [amount, orderId] },
      { sql: "UPDATE order_shortfall_requests SET status = 'approved_funded', resolved_at = datetime('now') WHERE id = ? AND status = 'pending'", args: [reqId] },
    ],
  });
  return c.json({ ok: true, status: "approved_funded", addedUgx: amount });
});

// ============================================================================
// 5. ITEM-LEVEL DISPUTES & ADMIN RESOLUTION QUEUE
// ============================================================================

const createDisputeSchema = z.object({
  orderId: z.string().min(1),
  merchantId: z.string().optional(),
  merchantPaymentId: z.string().optional(),
  listItemId: z.string().optional(),
  reason: z.enum(["wrong_variant", "quantity_weight", "damaged", "expired_spoiled", "missing_item", "undelivered", "price_mismatch", "other"]),
  isPerishable: z.boolean().default(false),
  evidencePhotoUrl: z.string().trim().max(500).optional(),
  notes: z.string().trim().max(1000).optional(),
  claimedAmountUgx: z.number().int().nonnegative().default(0),
});

groceriesRoutes.post("/groceries/disputes", requireAuth, async (c) => {
  if (!(await hasTable("grocery_order_disputes"))) return c.json({ error: "migration_pending" }, 503);
  const user = c.get("user");
  const parsed = createDisputeSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const d = parsed.data;
  const order = (await db.execute({ sql: "SELECT id, customer_id, rider_id, store_id, environment FROM orders WHERE id = ?", args: [d.orderId] })).rows[0] as Row | undefined;
  if (!order) return c.json({ error: "not_found" }, 404);

  let role: "customer" | "merchant" | "rider" | null = null;
  if (String(order.customer_id) === user.sub) role = "customer";
  else if (String(order.rider_id ?? "") === user.sub) role = "rider";
  else if (order.store_id) {
    const member = await resolveMerchantForUser(user.sub, c.req.header("X-Merchant-Id"));
    if (member) role = "merchant";
  }
  if (!role) return c.json({ error: "forbidden" }, 403);

  const id = newId("gdsp");
  await db.execute({
    sql: `INSERT INTO grocery_order_disputes (
            id, order_id, merchant_id, merchant_payment_id, list_item_id,
            raised_by_user_id, raised_by_role, reason, is_perishable,
            evidence_photo_url, notes, claimed_amount_ugx, status, environment
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`,
    args: [
      id, d.orderId, d.merchantId ?? null, d.merchantPaymentId ?? null, d.listItemId ?? null,
      user.sub, role, d.reason, d.isPerishable ? 1 : 0,
      d.evidencePhotoUrl ?? null, d.notes ?? null, d.claimedAmountUgx, String(order.environment),
    ],
  });
  const dispute = (await db.execute({ sql: "SELECT * FROM grocery_order_disputes WHERE id = ?", args: [id] })).rows[0];
  return c.json({ ok: true, dispute }, 201);
});

groceriesRoutes.get("/groceries/disputes/mine", requireAuth, async (c) => {
  if (!(await hasTable("grocery_order_disputes"))) return c.json({ disputes: [] });
  const user = c.get("user");
  const rows = (await db.execute({
    sql: "SELECT * FROM grocery_order_disputes WHERE raised_by_user_id = ? ORDER BY created_at DESC LIMIT 100",
    args: [user.sub],
  })).rows;
  return c.json({ disputes: rows });
});

groceriesRoutes.get("/admin/groceries/disputes", requireAuth, requireRole("admin"), async (c) => {
  const status = c.req.query("status");
  const groceryDisputes = (await hasTable("grocery_order_disputes"))
    ? (await db.execute({
        sql: `SELECT d.*, u.name AS raised_by_name
              FROM grocery_order_disputes d
              LEFT JOIN users u ON u.id = d.raised_by_user_id
              WHERE (? IS NULL OR d.status = ?)
              ORDER BY CASE d.status WHEN 'open' THEN 0 WHEN 'under_review' THEN 1 ELSE 2 END, d.created_at DESC
              LIMIT 150`,
        args: [status ?? null, status ?? null],
      })).rows
    : [];
  const merchantDisputes = (await hasTable("merchant_disputes"))
    ? (await db.execute(
        `SELECT md.*, m.display_name AS merchant_name
              FROM merchant_disputes md
              LEFT JOIN merchants m ON m.id = md.merchant_id
              ORDER BY md.created_at DESC LIMIT 100`,
      )).rows
    : [];
  return c.json({ groceryDisputes, merchantDisputes });
});

const resolveDisputeSchema = z.object({
  status: z.enum(["under_review", "resolved_refund", "resolved_replace", "resolved_merchant", "dismissed"]),
  resolutionNote: z.string().trim().min(3).max(500),
  refundAmountUgx: z.number().int().nonnegative().default(0),
});

groceriesRoutes.post("/admin/groceries/disputes/:id/resolve", requireAuth, requireRole("admin"), requirePermission("merchants.manage"), async (c) => {
  if (!(await hasTable("grocery_order_disputes"))) return c.json({ error: "migration_pending" }, 503);
  const admin = c.get("user");
  const id = String(c.req.param("id"));
  const parsed = resolveDisputeSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const dispute = (await db.execute({ sql: "SELECT * FROM grocery_order_disputes WHERE id = ?", args: [id] })).rows[0] as Row | undefined;
  if (!dispute) return c.json({ error: "not_found" }, 404);
  const d = parsed.data;

  if (d.status === "resolved_refund" && d.refundAmountUgx > 0) {
    const order = (await db.execute({ sql: "SELECT customer_id, environment, estimated_total, final_total FROM orders WHERE id = ?", args: [String(dispute.order_id)] })).rows[0] as Row | undefined;
    if (!order) return c.json({ error: "order_not_found" }, 404);
    const maxRefundable = Math.max(Number(order.final_total ?? 0), Number(order.estimated_total ?? 0));
    if (maxRefundable > 0 && d.refundAmountUgx > maxRefundable) {
      return c.json({ error: "refund_exceeds_order_total", message: `Refund cannot exceed the order total of UGX ${maxRefundable.toLocaleString()}.` }, 409);
    }
    const env = String(order.environment) as "live" | "sandbox";
    const balCol = env === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance";
    await postLedgerTransaction({
      kind: "grocery_dispute_refund",
      idempotencyKey: `grocery-dispute:${id}:refund`,
      environment: env,
      referenceType: "grocery_order_dispute",
      referenceId: id,
      description: `Admin dispute refund (${String(dispute.reason)})`,
      actorId: admin.sub,
      postings: [
        { ownerType: "platform", ownerId: "peebee", purpose: "dispute_refund_expense", environment: env, amount: -d.refundAmountUgx },
        { ownerType: "customer", ownerId: String(order.customer_id), purpose: "wallet_payable", environment: env, amount: d.refundAmountUgx },
      ],
      additionalStatements: [
        { sql: `UPDATE users SET ${balCol} = ${balCol} + ?, updated_at = datetime('now') WHERE id = ?`, args: [d.refundAmountUgx, String(order.customer_id)] },
        {
          sql: `INSERT INTO wallet_ledger (id, user_id, type, amount, balance_after, order_id, note, actor_id, environment)
                SELECT ?, ?, 'refund', ?, ${balCol}, ?, ?, ?, ? FROM users WHERE id = ?`,
          args: [newId("wl"), String(order.customer_id), d.refundAmountUgx, String(dispute.order_id), `Dispute refund: ${d.resolutionNote}`, admin.sub, env, String(order.customer_id)],
        },
        {
          sql: `UPDATE grocery_order_disputes SET status = ?, resolution_note = ?, refunded_amount_ugx = ?, resolved_by = ?, resolved_at = datetime('now') WHERE id = ?`,
          args: [d.status, d.resolutionNote, d.refundAmountUgx, admin.sub, id],
        },
      ],
    });
  } else {
    await db.execute({
      sql: `UPDATE grocery_order_disputes SET status = ?, resolution_note = ?, resolved_by = ?, resolved_at = CASE WHEN ? = 'under_review' THEN NULL ELSE datetime('now') END WHERE id = ?`,
      args: [d.status, d.resolutionNote, admin.sub, d.status, id],
    });
  }

  await logActivity({
    actor: admin,
    action: "grocery_dispute.resolve",
    summary: `Resolved grocery dispute ${id} as ${d.status}`,
    entityType: "grocery_order_dispute",
    entityId: id,
    after: { status: d.status, refundAmountUgx: d.refundAmountUgx, resolutionNote: d.resolutionNote },
  });
  return c.json({ ok: true, id, status: d.status, refundedAmountUgx: d.refundAmountUgx });
});

// ============================================================================
// 6. ADMIN GROCERY WORKSPACE: OVERVIEW, MARKETS, CATALOG, SETTINGS
// ============================================================================

groceriesRoutes.get("/admin/groceries/overview", requireAuth, requireRole("admin"), async (c) => {
  const settings = await getGrocerySettings();
  const env = await getPlatformEnvironment();
  const hasGroceryMode = await hasColumn("stores", "grocery_mode");
  const hasMarketId = await hasColumn("orders", "market_id");
  const hasMerchantStatus = await hasColumn("orders", "merchant_order_status");

  const supermarketsCount = Number((await db.execute({
    sql: `SELECT COUNT(*) AS n FROM stores WHERE category = 'groceries' AND status = 'active' AND environment = ? ${hasGroceryMode ? "AND (grocery_mode IS NULL OR grocery_mode = 'supermarket')" : ""}`,
    args: [env],
  })).rows[0]?.n ?? 0);
  const groceryShopsCount = hasGroceryMode
    ? Number((await db.execute({ sql: "SELECT COUNT(*) AS n FROM stores WHERE category = 'groceries' AND status = 'active' AND environment = ? AND grocery_mode IN ('grocery_shop','specialty')", args: [env] })).rows[0]?.n ?? 0)
    : 0;
  const marketsCount = (await hasTable("grocery_markets"))
    ? Number((await db.execute("SELECT COUNT(*) AS n FROM grocery_markets WHERE active = 1")).rows[0]?.n ?? 0)
    : 0;
  const marketOrdersCount = hasMarketId
    ? Number((await db.execute({ sql: "SELECT COUNT(*) AS n FROM orders WHERE market_id IS NOT NULL AND environment = ?", args: [env] })).rows[0]?.n ?? 0)
    : 0;
  const declinedStoreOrders = hasMerchantStatus
    ? Number((await db.execute({ sql: "SELECT COUNT(*) AS n FROM orders WHERE store_id IS NOT NULL AND merchant_order_status = 'declined' AND environment = ?", args: [env] })).rows[0]?.n ?? 0)
    : 0;
  const openDisputes = (await hasTable("grocery_order_disputes"))
    ? Number((await db.execute("SELECT COUNT(*) AS n FROM grocery_order_disputes WHERE status IN ('open', 'under_review')")).rows[0]?.n ?? 0)
    : 0;

  return c.json({
    environment: env,
    settings,
    metrics: {
      supermarketsCount,
      groceryShopsCount,
      marketsCount,
      marketOrdersCount,
      declinedStoreOrders,
      openDisputes,
    },
  });
});

const grocerySettingsSchema = z.object({
  supermarketsEnabled: z.boolean().optional(),
  shopsEnabled: z.boolean().optional(),
  marketEnabled: z.boolean().optional(),
  smallSellerOnboardingEnabled: z.boolean().optional(),
  confirmAvailabilityEnabled: z.boolean().optional(),
  confirmAvailabilityMinutes: z.number().int().min(5).max(120).optional(),
  stockReservationMinutes: z.number().int().min(5).max(120).optional(),
  cashReimbursementEnabled: z.boolean().optional(),
  cashReimbursementCapUgx: z.number().int().min(0).max(200_000).optional(),
  shortfallTimeoutMinutes: z.number().int().min(3).max(60).optional(),
  directoryRadiusKm: z.number().min(1).max(100).optional(),
  marketStagePriorityEnabled: z.boolean().optional(),
  discoveryUnclaimedVisible: z.boolean().optional(),
});

groceriesRoutes.put("/admin/groceries/settings", requireAuth, requireRole("admin"), requirePermission("settings.manage"), async (c) => {
  const admin = c.get("user");
  const parsed = grocerySettingsSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const d = parsed.data;
  const updates: Array<[string, string]> = [];
  if (d.supermarketsEnabled !== undefined) updates.push(["groceries_supermarkets_enabled", d.supermarketsEnabled ? "1" : "0"]);
  if (d.shopsEnabled !== undefined) updates.push(["groceries_shops_enabled", d.shopsEnabled ? "1" : "0"]);
  if (d.marketEnabled !== undefined) updates.push(["groceries_market_enabled", d.marketEnabled ? "1" : "0"]);
  if (d.smallSellerOnboardingEnabled !== undefined) updates.push(["groceries_small_seller_onboarding_enabled", d.smallSellerOnboardingEnabled ? "1" : "0"]);
  if (d.confirmAvailabilityEnabled !== undefined) updates.push(["groceries_confirm_availability_enabled", d.confirmAvailabilityEnabled ? "1" : "0"]);
  if (d.confirmAvailabilityMinutes !== undefined) updates.push(["groceries_confirm_availability_minutes", String(d.confirmAvailabilityMinutes)]);
  if (d.stockReservationMinutes !== undefined) updates.push(["groceries_stock_reservation_minutes", String(d.stockReservationMinutes)]);
  if (d.cashReimbursementEnabled !== undefined) updates.push(["groceries_market_cash_reimbursement_enabled", d.cashReimbursementEnabled ? "1" : "0"]);
  if (d.cashReimbursementCapUgx !== undefined) updates.push(["groceries_market_cash_reimbursement_cap_ugx", String(d.cashReimbursementCapUgx)]);
  if (d.shortfallTimeoutMinutes !== undefined) updates.push(["groceries_market_shortfall_timeout_minutes", String(d.shortfallTimeoutMinutes)]);
  if (d.directoryRadiusKm !== undefined) updates.push(["groceries_directory_radius_km", String(d.directoryRadiusKm)]);
  if (d.marketStagePriorityEnabled !== undefined) updates.push(["groceries_market_stage_priority_enabled", d.marketStagePriorityEnabled ? "1" : "0"]);
  if (d.discoveryUnclaimedVisible !== undefined) updates.push(["groceries_discovery_unclaimed_visible", d.discoveryUnclaimedVisible ? "1" : "0"]);

  if (updates.length) {
    await executeBatch(updates.map(([k, v]) => ({ sql: "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", args: [k, v] })));
    invalidateSettingsCache();
    await logActivity({ actor: admin, action: "groceries.settings.update", summary: "Updated Peebee Groceries settings", entityType: "settings", entityId: "groceries", after: d });
  }
  return c.json({ ok: true, settings: await getGrocerySettings() });
});

const adminMarketSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().min(2).max(120).optional(),
  area: z.string().trim().min(2).max(120),
  city: z.string().trim().min(2).max(80).default("Entebbe"),
  address: z.string().trim().max(240).optional(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  defaultShoppingFee: z.number().int().nonnegative().default(3000),
  stageRadiusKm: z.number().positive().max(20).default(1.5),
  fallbackRadiusKm: z.number().positive().max(30).default(5.0),
  active: z.boolean().default(true),
});

groceriesRoutes.post("/admin/groceries/markets", requireAuth, requireRole("admin"), requirePermission("settings.manage"), async (c) => {
  if (!(await hasTable("grocery_markets"))) return c.json({ error: "migration_pending" }, 503);
  const admin = c.get("user");
  const parsed = adminMarketSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const d = parsed.data;
  const id = newId("gmkt");
  const slug = (d.slug ?? d.name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || id;
  const env = await getPlatformEnvironment();
  await db.execute({
    sql: `INSERT INTO grocery_markets (id, slug, name, area, city, address, lat, lng, default_shopping_fee, stage_radius_km, fallback_radius_km, active, environment)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [id, slug, d.name, d.area, d.city, d.address ?? null, d.lat, d.lng, d.defaultShoppingFee, d.stageRadiusKm, d.fallbackRadiusKm, d.active ? 1 : 0, env],
  });
  await logActivity({ actor: admin, action: "groceries.market.create", summary: `Registered physical market ${d.name}`, entityType: "grocery_market", entityId: id, after: d });
  const market = (await db.execute({ sql: "SELECT * FROM grocery_markets WHERE id = ?", args: [id] })).rows[0];
  return c.json({ ok: true, market }, 201);
});

groceriesRoutes.post("/admin/groceries/markets/:id/guides", requireAuth, requireRole("admin"), requirePermission("settings.manage"), async (c) => {
  if (!(await hasTable("grocery_market_guides"))) return c.json({ error: "migration_pending" }, 503);
  const admin = c.get("user");
  const marketId = String(c.req.param("id"));
  const parsed = z.object({
    variantId: z.string().min(1),
    minPriceUgx: z.number().int().nonnegative(),
    maxPriceUgx: z.number().int().nonnegative(),
    availabilitySignal: z.enum(["available", "seasonal", "scarce", "unavailable"]).default("available"),
    guideSource: z.string().trim().max(120).default("Peebee Admin Survey"),
  }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success || parsed.data.maxPriceUgx < parsed.data.minPriceUgx) {
    return c.json({ error: "invalid_body" }, 400);
  }
  const d = parsed.data;
  await db.execute({
    sql: `INSERT INTO grocery_market_guides (id, market_id, variant_id, min_price_ugx, max_price_ugx, availability_signal, guide_source, guide_updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
          ON CONFLICT(market_id, variant_id) DO UPDATE SET
            min_price_ugx = excluded.min_price_ugx,
            max_price_ugx = excluded.max_price_ugx,
            availability_signal = excluded.availability_signal,
            guide_source = excluded.guide_source,
            guide_updated_at = datetime('now')`,
    args: [newId("gmg"), marketId, d.variantId, d.minPriceUgx, d.maxPriceUgx, d.availabilitySignal, d.guideSource],
  });
  await logActivity({ actor: admin, action: "groceries.market_guide.upsert", summary: `Updated market price guide for ${marketId}`, entityType: "grocery_market", entityId: marketId, after: d });
  return c.json({ ok: true });
});

groceriesRoutes.post("/admin/groceries/markets/:id/outlets", requireAuth, requireRole("admin"), requirePermission("merchants.manage"), async (c) => {
  if (!(await hasTable("grocery_market_outlets"))) return c.json({ error: "migration_pending" }, 503);
  const admin = c.get("user");
  const marketId = String(c.req.param("id"));
  const parsed = z.object({
    merchantId: z.string().min(1),
    outletId: z.string().min(1),
    stallNumber: z.string().trim().max(40).optional(),
    status: z.enum(["pending", "active", "suspended"]).default("active"),
  }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
  const d = parsed.data;
  await db.execute({
    sql: `INSERT INTO grocery_market_outlets (id, market_id, merchant_id, outlet_id, stall_number, status, verified_by)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(market_id, outlet_id) DO UPDATE SET stall_number = excluded.stall_number, status = excluded.status, verified_by = excluded.verified_by`,
    args: [newId("gmo"), marketId, d.merchantId, d.outletId, d.stallNumber ?? null, d.status, admin.sub],
  });
  await logActivity({ actor: admin, action: "groceries.market_outlet.upsert", summary: `Updated affiliated market outlet for ${marketId}`, entityType: "grocery_market", entityId: marketId, after: d });
  return c.json({ ok: true }, 201);
});

groceriesRoutes.get("/admin/groceries/discovery", requireAuth, requireRole("admin"), async (c) => {
  if (!(await hasTable("grocery_discovery_listings"))) return c.json({ listings: [] });
  const rows = (await db.execute("SELECT * FROM grocery_discovery_listings ORDER BY entity_type, status, name")).rows;
  return c.json({ listings: rows });
});

groceriesRoutes.patch("/admin/groceries/discovery/:id", requireAuth, requireRole("admin"), requirePermission("merchants.manage"), async (c) => {
  if (!(await hasTable("grocery_discovery_listings"))) return c.json({ error: "migration_pending" }, 503);
  const admin = c.get("user");
  const id = String(c.req.param("id"));
  const parsed = z.object({
    status: z.enum(["unclaimed", "field_verification", "claimed", "disabled"]).optional(),
    claimedStoreId: z.string().nullable().optional(),
    lat: z.number().min(-90).max(90).nullable().optional(),
    lng: z.number().min(-180).max(180).nullable().optional(),
    address: z.string().trim().max(240).optional(),
    provenanceNote: z.string().trim().max(300).optional(),
  }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const existing = (await db.execute({ sql: "SELECT * FROM grocery_discovery_listings WHERE id = ?", args: [id] })).rows[0] as Row | undefined;
  if (!existing) return c.json({ error: "not_found" }, 404);
  const d = parsed.data;
  await db.execute({
    sql: `UPDATE grocery_discovery_listings
          SET status = COALESCE(?, status),
              claimed_store_id = CASE WHEN ? IS NOT NULL THEN ? ELSE claimed_store_id END,
              lat = CASE WHEN ? IS NOT NULL THEN ? ELSE lat END,
              lng = CASE WHEN ? IS NOT NULL THEN ? ELSE lng END,
              address = COALESCE(?, address),
              provenance_note = COALESCE(?, provenance_note),
              updated_at = datetime('now')
          WHERE id = ?`,
    args: [
      d.status ?? null,
      d.claimedStoreId !== undefined ? 1 : null, d.claimedStoreId ?? null,
      d.lat !== undefined ? 1 : null, d.lat ?? null,
      d.lng !== undefined ? 1 : null, d.lng ?? null,
      d.address ?? null,
      d.provenanceNote ?? null,
      id,
    ],
  });
  await logActivity({ actor: admin, action: "groceries.discovery.update", summary: `Updated discovery listing ${id}`, entityType: "grocery_discovery_listing", entityId: id, after: d });
  const updated = (await db.execute({ sql: "SELECT * FROM grocery_discovery_listings WHERE id = ?", args: [id] })).rows[0];
  return c.json({ ok: true, listing: updated });
});
