import { Hono } from "hono";
import { z } from "zod";
import { db } from "../db/client.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { requirePermission } from "../admin/permissions.js";
import { logActivity } from "../admin/activity.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { newId } from "../lib/ids.js";
import { haversineKm } from "../lib/geo.js";
import { getPlatformEnvironment, invalidateSettingsCache } from "../lib/settings.js";
import { toPublicProduct, toPublicStore } from "../marketplace/public.js";
import { formatDeliveryVehicleLabels } from "./delivery.js";
import {
  HERO_SOURCES,
  getBestsellers,
  normalizeBuyTypeOrder,
  normalizeHeroSource,
  resolveBuyHero,
  type BuyVerticalType,
  type HeroSource,
} from "./hero.js";

type Row = Record<string, unknown>;

export const hardwareRoutes = new Hono();

const HARDWARE_SETTING_KEYS = [
  "hardware_enabled",
  "hardware_card_building_enabled",
  "hardware_card_building_label",
  "hardware_card_building_image",
  "hardware_card_tools_enabled",
  "hardware_card_tools_label",
  "hardware_card_tools_image",
  "hardware_card_garden_enabled",
  "hardware_card_garden_label",
  "hardware_card_garden_image",
  "hardware_directory_radius_km",
  "buy_hero_source_groceries",
  "buy_hero_source_hardware",
  "buy_hero_source_home",
  "buy_bestsellers_window_days",
  "buy_bestsellers_type_order",
] as const;

export async function getHardwareSettings() {
  const res = await db.execute({
    sql: `SELECT key, value FROM settings WHERE key IN (${HARDWARE_SETTING_KEYS.map(() => "?").join(",")})`,
    args: [...HARDWARE_SETTING_KEYS],
  });
  const map = new Map((res.rows as Row[]).map((r) => [String(r.key), String(r.value)]));
  return {
    enabled: (map.get("hardware_enabled") ?? "1") === "1",
    cards: {
      building: {
        enabled: (map.get("hardware_card_building_enabled") ?? "1") === "1",
        label: map.get("hardware_card_building_label") || "Building",
        imageUrl: map.get("hardware_card_building_image") || "/practice-buy/hardware/building.svg",
      },
      tools: {
        enabled: (map.get("hardware_card_tools_enabled") ?? "1") === "1",
        label: map.get("hardware_card_tools_label") || "Tools",
        imageUrl: map.get("hardware_card_tools_image") || "/practice-buy/hardware/tools.svg",
      },
      garden: {
        enabled: (map.get("hardware_card_garden_enabled") ?? "1") === "1",
        label: map.get("hardware_card_garden_label") || "Garden",
        imageUrl: map.get("hardware_card_garden_image") || "/practice-buy/hardware/garden.svg",
      },
    },
    directoryRadiusKm: Math.max(1, Math.min(200, Number(map.get("hardware_directory_radius_km") ?? 25) || 25)),
    heroSources: {
      home: normalizeHeroSource(map.get("buy_hero_source_home"), "bestsellers"),
      groceries: normalizeHeroSource(map.get("buy_hero_source_groceries"), "featured"),
      hardware: normalizeHeroSource(map.get("buy_hero_source_hardware"), "featured"),
    },
    bestsellersWindowDays: Math.max(1, Math.min(365, Number(map.get("buy_bestsellers_window_days") ?? 30) || 30)),
    bestsellersTypeOrder: normalizeBuyTypeOrder(map.get("buy_bestsellers_type_order")),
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

function parseJsonArray<T = string>(raw: unknown): T[] {
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

async function loadApprovedHardwareStores(params: {
  environment: "live" | "sandbox";
  lat: number | null;
  lng: number | null;
  radiusKm: number;
  limit?: number;
}) {
  const hasProfiles = await hasTable("hardware_profiles");
  if (!hasProfiles) return [];
  const hasVertical = await hasColumn("stores", "vertical");
  const verticalCond = hasVertical ? "AND s.vertical = 'hardware'" : "";
  const limit = Math.max(1, Math.min(120, params.limit ?? 60));

  const res = await db.execute({
    sql: `SELECT s.id, s.name, s.slug, s.category, s.sub_category, s.description, s.logo_url, s.banner_url,
                 s.address, s.lat, s.lng, s.is_open, s.min_order_amount, s.delivery_enabled, s.pickup_enabled,
                 hp.delivery_vehicle_types_json, hp.subcategories_json, hp.bulky_handling, hp.yard_address,
                 hp.approval_status
          FROM stores s
          JOIN hardware_profiles hp ON hp.store_id = s.id AND hp.approval_status = 'approved'
          WHERE s.status = 'active' AND s.environment = ? ${verticalCond}
          ORDER BY s.is_open DESC, s.name ASC
          LIMIT ?`,
    args: [params.environment, limit],
  });

  const located = params.lat != null && params.lng != null;
  const rows = (res.rows as Row[]).map((r) => {
    const lat = r.lat != null ? Number(r.lat) : null;
    const lng = r.lng != null ? Number(r.lng) : null;
    const distanceKm =
      located && lat != null && lng != null
        ? Math.round(haversineKm(params.lat!, params.lng!, lat, lng) * 10) / 10
        : null;
    const withinCoverage = !located || distanceKm == null ? true : distanceKm <= params.radiusKm;
    const vehicleTypes = parseJsonArray<string>(r.delivery_vehicle_types_json);
    return {
      ...toPublicStore(r),
      name: String(r.name ?? ""),
      address: r.address ? String(r.address) : null,
      distanceKm,
      withinCoverage,
      openNow: Boolean(Number(r.is_open ?? 0)),
      minOrderAmount: Number(r.min_order_amount ?? 0),
      deliveryVehicleTypes: vehicleTypes,
      deliveryTypeLabels: formatDeliveryVehicleLabels(vehicleTypes),
      bulkyHandling: Boolean(Number(r.bulky_handling ?? 0)),
      yardAddress: r.yard_address ? String(r.yard_address) : null,
      subcategories: parseJsonArray<string>(r.subcategories_json),
    };
  });

  if (located) {
    rows.sort((a, b) => (a.distanceKm ?? 9999) - (b.distanceKm ?? 9999));
  }
  return rows;
}

async function loadHardwareCategories(environment: "live" | "sandbox", includeInactive = false) {
  if (!(await hasTable("buy_vertical_categories"))) return [];
  const activeCond = includeInactive ? "" : "AND active = 1";
  const res = await db.execute({
    sql: `SELECT id, vertical, slug, label, image_url, sort_order, active, environment
          FROM buy_vertical_categories
          WHERE vertical = 'hardware' AND environment = ? ${activeCond}
          ORDER BY sort_order ASC, label ASC`,
    args: [environment],
  });
  return (res.rows as Row[]).map((r) => ({
    id: String(r.id),
    vertical: String(r.vertical),
    slug: String(r.slug),
    label: String(r.label),
    imageUrl: r.image_url ? String(r.image_url) : null,
    sortOrder: Number(r.sort_order ?? 0),
    active: Boolean(Number(r.active ?? 0)),
    environment: String(r.environment),
  }));
}

async function loadHardwareProductFields(): Promise<string> {
  const [hasCat, hasWeight, hasSize, hasReq] = await Promise.all([
    hasColumn("store_products", "vertical_category_id"),
    hasColumn("store_products", "weight_kg"),
    hasColumn("store_products", "size_class"),
    hasColumn("store_products", "requires_vehicle"),
  ]);
  return [
    hasCat ? "p.vertical_category_id" : "NULL AS vertical_category_id",
    hasWeight ? "p.weight_kg" : "NULL AS weight_kg",
    hasSize ? "p.size_class" : "NULL AS size_class",
    hasReq ? "p.requires_vehicle" : "NULL AS requires_vehicle",
  ].join(", ");
}

function decorateHardwareProduct(r: Row) {
  return {
    ...toPublicProduct(r),
    storeName: String(r.store_name ?? ""),
    storeSlug: String(r.store_slug ?? ""),
    verticalCategoryId: r.vertical_category_id ? String(r.vertical_category_id) : null,
    weightKg: r.weight_kg != null ? Number(r.weight_kg) : null,
    sizeClass: r.size_class ? String(r.size_class) : null,
    requiresVehicle: r.requires_vehicle ? String(r.requires_vehicle) : null,
  };
}

// ============================================================================
// 1. CUSTOMER DISCOVERY: HARDWARE HOME, DIRECTORY, SEARCH & BUY BESTSELLERS
// ============================================================================

hardwareRoutes.get("/hardware/home", async (c) => {
  const settings = await getHardwareSettings();
  const environment = await getPlatformEnvironment();
  const latRaw = c.req.query("lat");
  const lngRaw = c.req.query("lng");
  const lat = latRaw != null && latRaw !== "" && Number.isFinite(Number(latRaw)) ? Number(latRaw) : null;
  const lng = lngRaw != null && lngRaw !== "" && Number.isFinite(Number(lngRaw)) ? Number(lngRaw) : null;
  const sessionSeed = c.req.query("seed") ?? c.req.header("x-session-id") ?? null;
  const user = (c.get as (k: string) => { sub?: string } | undefined)("user");

  const cards = [
    { key: "building", slug: "building-materials", ...settings.cards.building },
    { key: "tools", slug: "tools", ...settings.cards.tools },
    { key: "garden", slug: "garden", ...settings.cards.garden },
  ];

  const [categories, stores, hero] = await Promise.all([
    loadHardwareCategories(environment),
    loadApprovedHardwareStores({ environment, lat, lng, radiusKm: settings.directoryRadiusKm, limit: 24 }),
    resolveBuyHero({
      configuredSource: settings.heroSources.hardware,
      type: "hardware",
      environment,
      windowDays: settings.bestsellersWindowDays,
      userId: user?.sub ?? null,
      sessionSeed,
      limit: 6,
    }),
  ]);

  let deals: ReturnType<typeof decorateHardwareProduct>[] = [];
  if (await hasTable("hardware_profiles")) {
    const hasVertical = await hasColumn("stores", "vertical");
    const verticalCond = hasVertical ? "AND s.vertical = 'hardware'" : "";
    const extraCols = await loadHardwareProductFields();
    const dRes = await db.execute({
      sql: `SELECT p.*, ${extraCols}, s.name AS store_name, s.slug AS store_slug
            FROM store_products p
            JOIN stores s ON s.id = p.store_id
            JOIN hardware_profiles hp ON hp.store_id = s.id AND hp.approval_status = 'approved'
            WHERE p.status = 'active' AND s.status = 'active' AND s.environment = ? ${verticalCond}
              AND p.compare_at_price IS NOT NULL AND p.compare_at_price > p.price
            ORDER BY (p.compare_at_price - p.price) DESC, p.sort_order ASC
            LIMIT 12`,
      args: [environment],
    });
    deals = (dRes.rows as Row[]).map(decorateHardwareProduct);
  }

  return c.json({
    enabled: settings.enabled,
    settings,
    cards,
    categories,
    hero,
    deals,
    stores: stores.filter((s) => s.withinCoverage),
  });
});

hardwareRoutes.get("/hardware/directory", async (c) => {
  const settings = await getHardwareSettings();
  const environment = await getPlatformEnvironment();
  const latRaw = c.req.query("lat");
  const lngRaw = c.req.query("lng");
  const lat = latRaw != null && latRaw !== "" && Number.isFinite(Number(latRaw)) ? Number(latRaw) : null;
  const lng = lngRaw != null && lngRaw !== "" && Number.isFinite(Number(lngRaw)) ? Number(lngRaw) : null;
  const radiusKm = Math.max(
    1,
    Math.min(200, Number(c.req.query("radius") ?? settings.directoryRadiusKm) || settings.directoryRadiusKm),
  );
  const q = String(c.req.query("q") ?? "").trim().toLowerCase();

  let stores = await loadApprovedHardwareStores({ environment, lat, lng, radiusKm, limit: 100 });
  stores = stores.filter((s) => s.withinCoverage);
  if (q) {
    stores = stores.filter(
      (s) =>
        String(s.name ?? "").toLowerCase().includes(q) ||
        String(s.address ?? "").toLowerCase().includes(q) ||
        s.subcategories.some((sc) => sc.toLowerCase().includes(q)),
    );
  }

  return c.json({
    enabled: settings.enabled,
    radiusKm,
    located: lat != null && lng != null,
    total: stores.length,
    stores,
  });
});

hardwareRoutes.get("/hardware/search", async (c) => {
  const environment = await getPlatformEnvironment();
  if (!(await hasTable("hardware_profiles"))) {
    return c.json({ items: [], total: 0, query: "", category: null, sort: "relevance" });
  }
  const q = String(c.req.query("q") ?? "").trim();
  const category = String(c.req.query("category") ?? "").trim();
  const sort = String(c.req.query("sort") ?? "relevance").trim().toLowerCase();
  const limit = Math.max(1, Math.min(80, Number(c.req.query("limit") ?? 40) || 40));

  const hasVertical = await hasColumn("stores", "vertical");
  const hasVertCat = await hasColumn("store_products", "vertical_category_id");
  const extraCols = await loadHardwareProductFields();

  const where: string[] = [
    "p.status = 'active'",
    "s.status = 'active'",
    "s.environment = ?",
    ...(hasVertical ? ["s.vertical = 'hardware'"] : []),
  ];
  const args: Array<string | number | null> = [environment];

  if (q) {
    const like = `%${q.toLowerCase()}%`;
    where.push("(lower(p.title) LIKE ? OR lower(COALESCE(p.description,'')) LIKE ? OR lower(COALESCE(p.category_name,'')) LIKE ? OR lower(s.name) LIKE ?)");
    args.push(like, like, like, like);
  }

  if (category) {
    if (hasVertCat && (await hasTable("buy_vertical_categories"))) {
      where.push("(p.vertical_category_id = ? OR lower(COALESCE(p.category_name,'')) = ? OR EXISTS (SELECT 1 FROM buy_vertical_categories bvc WHERE bvc.id = p.vertical_category_id AND bvc.slug = ?))");
      args.push(category, category.toLowerCase(), category.toLowerCase());
    } else {
      where.push("lower(COALESCE(p.category_name,'')) = ?");
      args.push(category.toLowerCase());
    }
  }

  const orderBy =
    sort === "price_asc"
      ? "p.price ASC, p.sort_order ASC"
      : sort === "price_desc"
        ? "p.price DESC, p.sort_order ASC"
        : sort === "newest"
          ? "p.created_at DESC"
          : sort === "deals"
            ? "CASE WHEN p.compare_at_price IS NOT NULL AND p.compare_at_price > p.price THEN 0 ELSE 1 END, (COALESCE(p.compare_at_price, p.price) - p.price) DESC"
            : "p.sort_order ASC, p.created_at DESC";

  const res = await db.execute({
    sql: `SELECT p.*, ${extraCols}, s.name AS store_name, s.slug AS store_slug
          FROM store_products p
          JOIN stores s ON s.id = p.store_id
          JOIN hardware_profiles hp ON hp.store_id = s.id AND hp.approval_status = 'approved'
          WHERE ${where.join(" AND ")}
          ORDER BY ${orderBy}
          LIMIT ?`,
    args: [...args, limit],
  });

  const items = (res.rows as Row[]).map(decorateHardwareProduct);
  return c.json({ items, total: items.length, query: q, category: category || null, sort });
});

hardwareRoutes.get("/buy/bestsellers", async (c) => {
  const settings = await getHardwareSettings();
  const environment = await getPlatformEnvironment();
  const rawType = String(c.req.query("type") ?? "").trim().toLowerCase();
  const limit = Math.max(1, Math.min(20, Number(c.req.query("limit") ?? 4) || 4));
  const validTypes = new Set<BuyVerticalType>(["groceries", "shops", "hardware"]);

  if (rawType && !validTypes.has(rawType as BuyVerticalType)) {
    return c.json({ error: "invalid_type", message: "type must be groceries, shops, or hardware." }, 400);
  }

  const types: BuyVerticalType[] = rawType
    ? [rawType as BuyVerticalType]
    : settings.bestsellersTypeOrder;

  const groups = await Promise.all(
    types.map(async (type) => ({
      type,
      items: await getBestsellers({
        type,
        environment,
        windowDays: settings.bestsellersWindowDays,
        limit,
      }),
    })),
  );

  if (rawType) {
    return c.json({
      type: rawType,
      windowDays: settings.bestsellersWindowDays,
      typeOrder: settings.bestsellersTypeOrder,
      items: groups[0]?.items ?? [],
    });
  }

  return c.json({
    windowDays: settings.bestsellersWindowDays,
    typeOrder: settings.bestsellersTypeOrder,
    groups,
  });
});

// ============================================================================
// 2. MERCHANT HARDWARE PROFILE (MIRRORS GROCERY PROFILE)
// ============================================================================

const hardwareProfileSchema = z.object({
  subcategories: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  deliveryVehicleTypes: z
    .array(z.enum(["boda", "car", "pickup", "truck"]))
    .min(1)
    .max(4)
    .default(["boda"]),
  bulkyHandling: z.boolean().default(false),
  yardAddress: z.string().trim().max(240).optional().nullable(),
  tradingLicenceUrl: z.string().trim().max(500).optional().nullable(),
});

hardwareRoutes.get("/merchants/me/store/hardware-profile", requireAuth, async (c) => {
  const user = c.get("user") as { sub: string };
  const member = await resolveMerchantForUser(user.sub, c.req.header("x-merchant-id"));
  if (!member) return c.json({ error: "merchant_required" }, 403);
  const storeRes = await db.execute({
    sql: "SELECT id, name, slug, category FROM stores WHERE id IS NOT NULL AND merchant_id = ? LIMIT 1",
    args: [String(member.merchant_id)],
  });
  const store = storeRes.rows[0] as Row | undefined;
  if (!store) return c.json({ error: "store_not_found" }, 404);
  if (!(await hasTable("hardware_profiles"))) {
    return c.json({ error: "migration_pending", message: "Apply migration 0374_buy_hardware_vertical.sql first." }, 503);
  }
  const profRes = await db.execute({
    sql: "SELECT * FROM hardware_profiles WHERE store_id = ?",
    args: [String(store.id)],
  });
  const row = profRes.rows[0] as Row | undefined;
  return c.json({
    storeId: String(store.id),
    profile: row
      ? {
          storeId: String(row.store_id),
          subcategories: parseJsonArray<string>(row.subcategories_json),
          deliveryVehicleTypes: parseJsonArray<string>(row.delivery_vehicle_types_json),
          bulkyHandling: Boolean(Number(row.bulky_handling ?? 0)),
          yardAddress: row.yard_address ? String(row.yard_address) : null,
          tradingLicenceUrl: row.trading_licence_url ? String(row.trading_licence_url) : null,
          approvalStatus: String(row.approval_status),
          approvedAt: row.approved_at ? String(row.approved_at) : null,
        }
      : null,
  });
});

hardwareRoutes.post("/merchants/me/store/hardware-profile", requireAuth, async (c) => {
  const user = c.get("user") as { sub: string };
  const member = await resolveMerchantForUser(user.sub, c.req.header("x-merchant-id"));
  if (!member) return c.json({ error: "merchant_required" }, 403);
  if (!(await hasTable("hardware_profiles"))) {
    return c.json({ error: "migration_pending", message: "Apply migration 0374_buy_hardware_vertical.sql first." }, 503);
  }
  const parsed = hardwareProfileSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  const storeRes = await db.execute({
    sql: "SELECT id FROM stores WHERE merchant_id = ? LIMIT 1",
    args: [String(member.merchant_id)],
  });
  const store = storeRes.rows[0] as Row | undefined;
  if (!store) return c.json({ error: "store_not_found" }, 404);
  const storeId = String(store.id);
  const d = parsed.data;

  if (await hasColumn("stores", "vertical")) {
    await db.execute({
      sql: "UPDATE stores SET vertical = 'hardware', updated_at = datetime('now') WHERE id = ?",
      args: [storeId],
    });
  }

  const existing = (
    await db.execute({ sql: "SELECT approval_status FROM hardware_profiles WHERE store_id = ?", args: [storeId] })
  ).rows[0] as Row | undefined;
  const nextStatus = existing ? String(existing.approval_status) : "pending";

  await db.execute({
    sql: `INSERT INTO hardware_profiles
            (store_id, delivery_vehicle_types_json, subcategories_json, bulky_handling, yard_address, trading_licence_url, approval_status, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
          ON CONFLICT(store_id) DO UPDATE SET
            delivery_vehicle_types_json = excluded.delivery_vehicle_types_json,
            subcategories_json = excluded.subcategories_json,
            bulky_handling = excluded.bulky_handling,
            yard_address = excluded.yard_address,
            trading_licence_url = COALESCE(excluded.trading_licence_url, hardware_profiles.trading_licence_url),
            updated_at = datetime('now')`,
    args: [
      storeId,
      JSON.stringify([...new Set(d.deliveryVehicleTypes)]),
      JSON.stringify([...new Set(d.subcategories)]),
      d.bulkyHandling ? 1 : 0,
      d.yardAddress ?? null,
      d.tradingLicenceUrl ?? null,
      nextStatus,
    ],
  });

  return c.json({
    ok: true,
    storeId,
    approvalStatus: nextStatus,
    profile: {
      subcategories: [...new Set(d.subcategories)],
      deliveryVehicleTypes: [...new Set(d.deliveryVehicleTypes)],
      bulkyHandling: d.bulkyHandling,
      yardAddress: d.yardAddress ?? null,
      tradingLicenceUrl: d.tradingLicenceUrl ?? null,
    },
  });
});

// ============================================================================
// 3. ADMIN HARDWARE MANAGEMENT
// ============================================================================

const adminHardwareSettingsSchema = z.object({
  enabled: z.boolean().optional(),
  directoryRadiusKm: z.number().int().min(1).max(200).optional(),
  cardBuildingEnabled: z.boolean().optional(),
  cardBuildingLabel: z.string().trim().min(1).max(40).optional(),
  cardBuildingImage: z.string().trim().min(1).max(500).optional(),
  cardToolsEnabled: z.boolean().optional(),
  cardToolsLabel: z.string().trim().min(1).max(40).optional(),
  cardToolsImage: z.string().trim().min(1).max(500).optional(),
  cardGardenEnabled: z.boolean().optional(),
  cardGardenLabel: z.string().trim().min(1).max(40).optional(),
  cardGardenImage: z.string().trim().min(1).max(500).optional(),
  heroSourceHome: z.enum(HERO_SOURCES).optional(),
  heroSourceGroceries: z.enum(HERO_SOURCES).optional(),
  heroSourceHardware: z.enum(HERO_SOURCES).optional(),
  bestsellersWindowDays: z.number().int().min(1).max(365).optional(),
  bestsellersTypeOrder: z.array(z.enum(["groceries", "shops", "hardware"])).min(1).max(3).optional(),
});

hardwareRoutes.get("/admin/hardware/overview", requireAuth, requireRole("admin"), async (c) => {
  const settings = await getHardwareSettings();
  const environment = await getPlatformEnvironment();
  const categories = await loadHardwareCategories(environment, true);
  let stores: Row[] = [];
  if (await hasTable("hardware_profiles")) {
    const res = await db.execute({
      sql: `SELECT s.id, s.name, s.slug, s.status, s.environment, s.address, s.is_open,
                   hp.approval_status, hp.delivery_vehicle_types_json, hp.subcategories_json,
                   hp.bulky_handling, hp.yard_address, hp.trading_licence_url, hp.approved_by, hp.approved_at
            FROM hardware_profiles hp
            JOIN stores s ON s.id = hp.store_id
            WHERE s.environment = ?
            ORDER BY CASE hp.approval_status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, s.name ASC`,
      args: [environment],
    });
    stores = (res.rows as Row[]).map((r) => ({
      ...r,
      deliveryVehicleTypes: parseJsonArray<string>(r.delivery_vehicle_types_json),
      subcategories: parseJsonArray<string>(r.subcategories_json),
      bulkyHandling: Boolean(Number(r.bulky_handling ?? 0)),
    }));
  }
  const metrics = {
    storesTotal: stores.length,
    storesApproved: stores.filter((s) => s.approval_status === "approved").length,
    storesPending: stores.filter((s) => s.approval_status === "pending").length,
    categoriesTotal: categories.length,
  };
  return c.json({ settings, categories, stores, metrics, heroSources: HERO_SOURCES });
});

hardwareRoutes.put(
  "/admin/hardware/settings",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    const admin = c.get("user") as { sub: string };
    const parsed = adminHardwareSettingsSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
    const d = parsed.data;
    const updates: Array<[string, string]> = [];
    if (d.enabled !== undefined) updates.push(["hardware_enabled", d.enabled ? "1" : "0"]);
    if (d.directoryRadiusKm !== undefined) updates.push(["hardware_directory_radius_km", String(d.directoryRadiusKm)]);
    if (d.cardBuildingEnabled !== undefined) updates.push(["hardware_card_building_enabled", d.cardBuildingEnabled ? "1" : "0"]);
    if (d.cardBuildingLabel !== undefined) updates.push(["hardware_card_building_label", d.cardBuildingLabel]);
    if (d.cardBuildingImage !== undefined) updates.push(["hardware_card_building_image", d.cardBuildingImage]);
    if (d.cardToolsEnabled !== undefined) updates.push(["hardware_card_tools_enabled", d.cardToolsEnabled ? "1" : "0"]);
    if (d.cardToolsLabel !== undefined) updates.push(["hardware_card_tools_label", d.cardToolsLabel]);
    if (d.cardToolsImage !== undefined) updates.push(["hardware_card_tools_image", d.cardToolsImage]);
    if (d.cardGardenEnabled !== undefined) updates.push(["hardware_card_garden_enabled", d.cardGardenEnabled ? "1" : "0"]);
    if (d.cardGardenLabel !== undefined) updates.push(["hardware_card_garden_label", d.cardGardenLabel]);
    if (d.cardGardenImage !== undefined) updates.push(["hardware_card_garden_image", d.cardGardenImage]);
    if (d.heroSourceHome !== undefined) updates.push(["buy_hero_source_home", d.heroSourceHome as HeroSource]);
    if (d.heroSourceGroceries !== undefined) updates.push(["buy_hero_source_groceries", d.heroSourceGroceries as HeroSource]);
    if (d.heroSourceHardware !== undefined) updates.push(["buy_hero_source_hardware", d.heroSourceHardware as HeroSource]);
    if (d.bestsellersWindowDays !== undefined) updates.push(["buy_bestsellers_window_days", String(d.bestsellersWindowDays)]);
    if (d.bestsellersTypeOrder !== undefined) updates.push(["buy_bestsellers_type_order", normalizeBuyTypeOrder(d.bestsellersTypeOrder.join(",")).join(",")]);

    for (const [key, value] of updates) {
      await db.execute({
        sql: "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        args: [key, value],
      });
    }
    invalidateSettingsCache();
    const adminUser = c.get("user") as { sub: string; name?: string; adminRole?: string | null };
    await logActivity({
      actor: { sub: admin.sub, name: adminUser.name ?? "Admin", adminRole: (adminUser.adminRole as any) ?? null },
      action: "hardware.settings.update",
      summary: `Updated Hardware settings (${updates.map(([k]) => k).join(", ")})`,
      entityType: "settings",
      entityId: "hardware",
    });
    return c.json({ ok: true, settings: await getHardwareSettings() });
  },
);

const categorySchema = z.object({
  slug: z.string().trim().min(1).max(60).regex(/^[a-z0-9-]+$/),
  label: z.string().trim().min(1).max(80),
  imageUrl: z.string().trim().max(500).optional().nullable(),
  sortOrder: z.number().int().min(0).max(10000).default(0),
  active: z.boolean().default(true),
});

hardwareRoutes.post(
  "/admin/hardware/categories",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    const admin = c.get("user") as { sub: string; name?: string; adminRole?: string | null };
    if (!(await hasTable("buy_vertical_categories"))) {
      return c.json({ error: "migration_pending" }, 503);
    }
    const parsed = categorySchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
    const environment = await getPlatformEnvironment();
    const id = newId("hwcat");
    const d = parsed.data;
    await db.execute({
      sql: `INSERT INTO buy_vertical_categories (id, vertical, slug, label, image_url, sort_order, active, environment)
            VALUES (?, 'hardware', ?, ?, ?, ?, ?, ?)`,
      args: [id, d.slug, d.label, d.imageUrl ?? null, d.sortOrder, d.active ? 1 : 0, environment],
    });
    await logActivity({
      actor: { sub: admin.sub, name: admin.name ?? "Admin", adminRole: (admin.adminRole as any) ?? null },
      action: "hardware.category.create",
      summary: `Created Hardware category ${d.label}`,
      entityType: "buy_vertical_category",
      entityId: id,
    });
    return c.json({ ok: true, id }, 201);
  },
);

hardwareRoutes.patch(
  "/admin/hardware/categories/:id",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    const admin = c.get("user") as { sub: string; name?: string; adminRole?: string | null };
    if (!(await hasTable("buy_vertical_categories"))) {
      return c.json({ error: "migration_pending" }, 503);
    }
    const id = String(c.req.param("id"));
    const parsed = categorySchema.partial().safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
    const d = parsed.data;
    const sets: string[] = [];
    const args: Array<string | number | null> = [];
    if (d.slug !== undefined) { sets.push("slug = ?"); args.push(d.slug); }
    if (d.label !== undefined) { sets.push("label = ?"); args.push(d.label); }
    if (d.imageUrl !== undefined) { sets.push("image_url = ?"); args.push(d.imageUrl); }
    if (d.sortOrder !== undefined) { sets.push("sort_order = ?"); args.push(d.sortOrder); }
    if (d.active !== undefined) { sets.push("active = ?"); args.push(d.active ? 1 : 0); }
    if (!sets.length) return c.json({ ok: true });
    sets.push("updated_at = datetime('now')");
    await db.execute({
      sql: `UPDATE buy_vertical_categories SET ${sets.join(", ")} WHERE id = ? AND vertical = 'hardware'`,
      args: [...args, id],
    });
    await logActivity({
      actor: { sub: admin.sub, name: admin.name ?? "Admin", adminRole: (admin.adminRole as any) ?? null },
      action: "hardware.category.update",
      summary: `Updated Hardware category ${id}`,
      entityType: "buy_vertical_category",
      entityId: id,
    });
    return c.json({ ok: true });
  },
);

hardwareRoutes.delete(
  "/admin/hardware/categories/:id",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    const admin = c.get("user") as { sub: string; name?: string; adminRole?: string | null };
    if (!(await hasTable("buy_vertical_categories"))) {
      return c.json({ error: "migration_pending" }, 503);
    }
    const id = String(c.req.param("id"));
    await db.execute({
      sql: "DELETE FROM buy_vertical_categories WHERE id = ? AND vertical = 'hardware'",
      args: [id],
    });
    await logActivity({
      actor: { sub: admin.sub, name: admin.name ?? "Admin", adminRole: (admin.adminRole as any) ?? null },
      action: "hardware.category.delete",
      summary: `Deleted Hardware category ${id}`,
      entityType: "buy_vertical_category",
      entityId: id,
    });
    return c.json({ ok: true });
  },
);

const approvalSchema = z.object({
  status: z.enum(["approved", "rejected", "revoked"]),
});

hardwareRoutes.post(
  "/admin/hardware/stores/:storeId/approval",
  requireAuth,
  requireRole("admin"),
  requirePermission("merchants.manage"),
  async (c) => {
    const admin = c.get("user") as { sub: string; name?: string; adminRole?: string | null };
    if (!(await hasTable("hardware_profiles"))) {
      return c.json({ error: "migration_pending" }, 503);
    }
    const storeId = String(c.req.param("storeId"));
    const parsed = approvalSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
    await db.execute({
      sql: `UPDATE hardware_profiles
            SET approval_status = ?, approved_by = ?, approved_at = datetime('now'), updated_at = datetime('now')
            WHERE store_id = ?`,
      args: [parsed.data.status, admin.sub, storeId],
    });
    await logActivity({
      actor: { sub: admin.sub, name: admin.name ?? "Admin", adminRole: (admin.adminRole as any) ?? null },
      action: "hardware.store.approval",
      summary: `Marked Hardware store ${storeId} as ${parsed.data.status}`,
      entityType: "store",
      entityId: storeId,
    });
    return c.json({ ok: true, storeId, approvalStatus: parsed.data.status });
  },
);
