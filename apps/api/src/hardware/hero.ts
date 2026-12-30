import { db } from "../db/client.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { toPublicProduct } from "../marketplace/public.js";

type Row = Record<string, unknown>;

export const HERO_SOURCES = ["bestsellers", "recently_bought", "featured", "on_sale", "random"] as const;
export type HeroSource = (typeof HERO_SOURCES)[number];
export type ResolvedHeroSource = Exclude<HeroSource, "random">;
export type HeroSurface = "home" | "groceries" | "hardware";
export type BuyVerticalType = "groceries" | "shops" | "hardware";

const NON_RANDOM_SOURCES: ResolvedHeroSource[] = ["bestsellers", "recently_bought", "featured", "on_sale"];

const SOURCE_TITLES: Record<ResolvedHeroSource, string> = {
  bestsellers: "Best sellers",
  recently_bought: "Recently bought",
  featured: "Featured picks",
  on_sale: "On sale now",
};

export function normalizeHeroSource(raw: unknown, fallback: HeroSource = "featured"): HeroSource {
  const value = String(raw ?? "").trim().toLowerCase();
  return (HERO_SOURCES as readonly string[]).includes(value) ? (value as HeroSource) : fallback;
}

export function normalizeBuyTypeOrder(raw: unknown): BuyVerticalType[] {
  const valid = new Set<BuyVerticalType>(["groceries", "shops", "hardware"]);
  const parts = String(raw ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s): s is BuyVerticalType => valid.has(s as BuyVerticalType));
  const out: BuyVerticalType[] = [];
  for (const p of parts) {
    if (!out.includes(p)) out.push(p);
  }
  for (const d of ["groceries", "shops", "hardware"] as const) {
    if (!out.includes(d)) out.push(d);
  }
  return out;
}

/** Deterministic pseudo-random pick from a session seed, or Math.random() when omitted. */
export function pickRandomHeroSource(seed?: string | null): ResolvedHeroSource {
  if (seed && seed.trim()) {
    let hash = 0;
    const str = seed.trim();
    for (let i = 0; i < str.length; i++) {
      hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
    }
    return NON_RANDOM_SOURCES[hash % NON_RANDOM_SOURCES.length]!;
  }
  const idx = Math.floor(Math.random() * NON_RANDOM_SOURCES.length);
  return NON_RANDOM_SOURCES[idx]!;
}

async function storeVerticalFilter(type: BuyVerticalType, alias = "s"): Promise<{ clause: string; join: string }> {
  const hasVertical = await hasColumn("stores", "vertical");
  const hasHwProfiles = await hasTable("hardware_profiles");
  if (type === "groceries") {
    return { clause: `${alias}.category = 'groceries'`, join: "" };
  }
  if (type === "hardware") {
    if (hasVertical && hasHwProfiles) {
      return {
        join: `JOIN hardware_profiles hp ON hp.store_id = ${alias}.id AND hp.approval_status = 'approved'`,
        clause: `${alias}.vertical = 'hardware'`,
      };
    }
    if (hasHwProfiles) {
      return {
        join: `JOIN hardware_profiles hp ON hp.store_id = ${alias}.id AND hp.approval_status = 'approved'`,
        clause: "1 = 1",
      };
    }
    if (hasVertical) {
      return { clause: `${alias}.vertical = 'hardware'`, join: "" };
    }
    return { clause: "1 = 0", join: "" };
  }
  // shops (general marketplace stores, excluding hardware when vertical column exists)
  return {
    clause: hasVertical
      ? `${alias}.category = 'stores' AND (${alias}.vertical IS NULL OR ${alias}.vertical != 'hardware')`
      : `${alias}.category = 'stores'`,
    join: "",
  };
}

export async function getBestsellers(params: {
  type: BuyVerticalType;
  environment: "live" | "sandbox";
  windowDays: number;
  limit: number;
}): Promise<Row[]> {
  const safeDays = Math.max(1, Math.min(365, Math.round(params.windowDays || 30)));
  const safeLimit = Math.max(1, Math.min(24, Math.round(params.limit || 4)));
  const { clause, join } = await storeVerticalFilter(params.type, "s");
  if (clause === "1 = 0") return [];

  const hasOrderItems = await hasTable("order_items");
  const hasProductId = hasOrderItems && (await hasColumn("order_items", "product_id"));
  const hasOrderStage = await hasColumn("orders", "stage");

  if (hasOrderItems && hasProductId && (await hasTable("orders"))) {
    const stageCond = hasOrderStage ? "AND o.stage = 'Settle'" : "";
    try {
      const res = await db.execute({
        sql: `SELECT p.*, s.name AS store_name, s.slug AS store_slug,
                     COALESCE(SUM(oi.quantity), 0) AS sold_qty
              FROM store_products p
              JOIN stores s ON s.id = p.store_id
              ${join}
              JOIN order_items oi ON oi.product_id = p.id
              JOIN orders o ON o.id = oi.order_id
                AND o.environment = ?
                ${stageCond}
                AND o.created_at >= datetime('now', ?)
              WHERE p.status = 'active' AND s.status = 'active' AND s.environment = ?
                AND ${clause}
              GROUP BY p.id
              ORDER BY sold_qty DESC, p.sort_order ASC, p.created_at DESC
              LIMIT ?`,
        args: [params.environment, `-${safeDays} days`, params.environment, safeLimit],
      });
      if (res.rows.length > 0) {
        return (res.rows as Row[]).map((r) => ({
          ...toPublicProduct(r),
          store_name: r.store_name,
          store_slug: r.store_slug,
          sold_qty: Number(r.sold_qty ?? 0),
        }));
      }
    } catch {
      // Fall through to list/empty fallback when order_items schema differs
    }
  }

  return [];
}

async function getRecentlyBought(params: {
  type?: BuyVerticalType;
  environment: "live" | "sandbox";
  userId?: string | null;
  limit: number;
}): Promise<Row[]> {
  if (!params.userId) return [];
  const hasOrderItems = await hasTable("order_items");
  const hasProductId = hasOrderItems && (await hasColumn("order_items", "product_id"));
  if (!hasOrderItems || !hasProductId || !(await hasTable("orders"))) return [];

  const filter = params.type
    ? await storeVerticalFilter(params.type, "s")
    : { clause: "1 = 1", join: "" };
  if (filter.clause === "1 = 0") return [];

  try {
    const res = await db.execute({
      sql: `SELECT p.*, s.name AS store_name, s.slug AS store_slug, MAX(o.created_at) AS last_bought_at
            FROM store_products p
            JOIN stores s ON s.id = p.store_id
            ${filter.join}
            JOIN order_items oi ON oi.product_id = p.id
            JOIN orders o ON o.id = oi.order_id
              AND o.environment = ?
              AND o.customer_id = ?
            WHERE p.status = 'active' AND s.status = 'active' AND s.environment = ?
              AND ${filter.clause}
            GROUP BY p.id
            ORDER BY last_bought_at DESC
            LIMIT ?`,
      args: [params.environment, params.userId, params.environment, params.limit],
    });
    return (res.rows as Row[]).map((r) => ({
      ...toPublicProduct(r),
      store_name: r.store_name,
      store_slug: r.store_slug,
      last_bought_at: r.last_bought_at,
    }));
  } catch {
    return [];
  }
}

async function getOnSale(params: {
  type?: BuyVerticalType;
  environment: "live" | "sandbox";
  limit: number;
}): Promise<Row[]> {
  const filter = params.type
    ? await storeVerticalFilter(params.type, "s")
    : { clause: "1 = 1", join: "" };
  if (filter.clause === "1 = 0") return [];
  const res = await db.execute({
    sql: `SELECT p.*, s.name AS store_name, s.slug AS store_slug
          FROM store_products p
          JOIN stores s ON s.id = p.store_id
          ${filter.join}
          WHERE p.status = 'active' AND s.status = 'active' AND s.environment = ?
            AND p.compare_at_price IS NOT NULL AND p.compare_at_price > p.price
            AND ${filter.clause}
          ORDER BY (p.compare_at_price - p.price) DESC, p.sort_order ASC
          LIMIT ?`,
    args: [params.environment, params.limit],
  });
  return (res.rows as Row[]).map((r) => ({
    ...toPublicProduct(r),
    store_name: r.store_name,
    store_slug: r.store_slug,
  }));
}

async function getFeatured(params: {
  type?: BuyVerticalType;
  environment: "live" | "sandbox";
  limit: number;
}): Promise<Row[]> {
  const filter = params.type
    ? await storeVerticalFilter(params.type, "s")
    : { clause: "1 = 1", join: "" };
  if (filter.clause === "1 = 0") return [];
  const res = await db.execute({
    sql: `SELECT p.*, s.name AS store_name, s.slug AS store_slug
          FROM store_products p
          JOIN stores s ON s.id = p.store_id
          ${filter.join}
          WHERE p.status = 'active' AND s.status = 'active' AND s.environment = ?
            AND ${filter.clause}
          ORDER BY CASE WHEN p.badge IS NOT NULL AND p.badge != '' THEN 0 ELSE 1 END, p.sort_order ASC, p.created_at DESC
          LIMIT ?`,
    args: [params.environment, params.limit],
  });
  return (res.rows as Row[]).map((r) => ({
    ...toPublicProduct(r),
    store_name: r.store_name,
    store_slug: r.store_slug,
  }));
}

export async function resolveBuyHero(params: {
  configuredSource: HeroSource;
  type?: BuyVerticalType;
  environment: "live" | "sandbox";
  windowDays: number;
  userId?: string | null;
  sessionSeed?: string | null;
  limit?: number;
}): Promise<{
  configuredSource: HeroSource;
  source: ResolvedHeroSource;
  title: string;
  fellBackToFeatured: boolean;
  items: Row[];
}> {
  const limit = Math.max(1, Math.min(12, Math.round(params.limit ?? 6)));
  const target: ResolvedHeroSource =
    params.configuredSource === "random"
      ? pickRandomHeroSource(params.sessionSeed)
      : params.configuredSource;

  const fetchFor = async (src: ResolvedHeroSource): Promise<Row[]> => {
    if (src === "bestsellers") {
      if (params.type) {
        return getBestsellers({ type: params.type, environment: params.environment, windowDays: params.windowDays, limit });
      }
      const perType = await Promise.all(
        (["groceries", "shops", "hardware"] as const).map((t) =>
          getBestsellers({ type: t, environment: params.environment, windowDays: params.windowDays, limit: Math.max(2, Math.ceil(limit / 2)) }),
        ),
      );
      return perType.flat().slice(0, limit);
    }
    if (src === "recently_bought") {
      return getRecentlyBought({ type: params.type, environment: params.environment, userId: params.userId, limit });
    }
    if (src === "on_sale") {
      return getOnSale({ type: params.type, environment: params.environment, limit });
    }
    return getFeatured({ type: params.type, environment: params.environment, limit });
  };

  let items = await fetchFor(target);
  let resolved: ResolvedHeroSource = target;
  let fellBackToFeatured = false;

  if (items.length === 0 && target !== "featured") {
    items = await fetchFor("featured");
    resolved = "featured";
    fellBackToFeatured = true;
  }

  return {
    configuredSource: params.configuredSource,
    source: resolved,
    title: SOURCE_TITLES[resolved],
    fellBackToFeatured,
    items,
  };
}
