import { db } from "../db/client.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { storePlan } from "./plans.js";
import { hasColumn } from "../lib/schema.js";
import { getOptions } from "../lib/option-settings.js";
import { inPractice } from "../db/practice-context.js";
import { PRACTICE_ENTEBBE_PRODUCTS, PRACTICE_ENTEBBE_STORES } from "@peebee/shared/practice-entebbe";

type Row = Record<string, unknown>;

const practiceStorePhotos = new Map(PRACTICE_ENTEBBE_STORES.map((store) => [store.id, store.logo_url]));
const practiceProductPhotos = new Map(Object.values(PRACTICE_ENTEBBE_PRODUCTS).flat().map((product) => [product.id, product.image_url]));

export function withPracticeStorePhotos(row: Row): Row {
  if (!inPractice()) return row;
  const photo = practiceStorePhotos.get(String(row.id));
  return photo ? { ...row, logo_url: photo, banner_url: photo } : row;
}

/**
 * Structural rail: anything an anonymous caller can read is an allow-list, never `SELECT *`.
 * A new `stores` column stays private until it is added here on purpose.
 * A store's plan (`pro_tier`, `elite_tier`) is never public: customers don't see subscription status.
 */
const PUBLIC_STORE_FIELDS = [
  "id", "name", "slug", "category", "sub_category", "department", "description", "announcement", "logo_url", "banner_url",
  "address", "lat", "lng", "is_open", "delivery_enabled", "pickup_enabled",
  "min_order_amount", "inventory_mode", "mall_id", "mall_name", "opening_hours_json",
  "delivery_eta_min_minutes", "delivery_eta_max_minutes",
  "is_live", "live_channel_title", "live_stream_url", "live_started_at",
  "live_viewer_count", "custom_domain", "theme_layout", "theme_accent", "hero_headline",
  "hero_subheadline", "hero_cta_text", "seo_title", "seo_description", "loyalty_enabled",
  "loyalty_cashback_percent", "b2b_wholesale_enabled", "b2b_min_order_amount", "web_store_enabled",
  // computed by the route
  "distance_km", "subdomain_url", "marketplace_url", "open_now",
] as const;

export function toPublicStore(row: Row): Row {
  const out: Row = {};
  const source = withPracticeStorePhotos(row);
  for (const key of PUBLIC_STORE_FIELDS) if (key in source) out[key] = source[key];
  return out;
}

/** Public product fields: no cost price, no internal barcode. */
const PUBLIC_PRODUCT_FIELDS = [
  "id", "store_id", "title", "slug", "description", "price", "compare_at_price", "category_name", "badge",
  "image_url", "video_url", "has_variants", "inventory_quantity", "track_inventory", "sort_order", "status", "variants", "options",
] as const;

export function toPublicProduct(row: Row): Row {
  const out: Row = {};
  for (const key of PUBLIC_PRODUCT_FIELDS) if (key in row) out[key] = row[key];
  if (inPractice()) {
    const photo = practiceProductPhotos.get(String(row.id));
    if (photo) out.image_url = photo;
  }
  // Wizard extras (migration 0164): the photo gallery and how the item gets to the buyer.
  const images = parseJson<unknown[]>(row.images_json);
  if (Array.isArray(images)) out.images = images.filter((u): u is string => typeof u === "string" && /^https?:\/\//.test(u)).slice(0, 20);
  const delivery = parseJson<Row>(row.delivery_json);
  if (delivery && typeof delivery === "object" && !Array.isArray(delivery)) {
    out.delivery = {
      delivery: delivery.delivery !== false,
      pickup: delivery.pickup !== false,
      sameDay: delivery.sameDay === true,
      readyInDays: Number(delivery.readyInDays ?? 0) || 0,
      ...(typeof delivery.readyIn === "string" ? { readyIn: delivery.readyIn } : {}),
      returnsDays: Number(delivery.returnsDays ?? 0) || 0,
    };
  }
  return out;
}

function parseJson<T>(value: unknown): T | null {
  if (typeof value !== "string" || !value) return null;
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

/**
 * The one way a public route turns a URL segment into a store.
 * Only live stores in the platform's current environment resolve; an id or slug always beats a custom domain, so a
 * merchant cannot capture another store's address by choosing it as a domain. A custom domain only answers once the
 * admin option allows custom domains AND the merchant has proven they control it.
 */
export async function findPublicStore(idOrSlug: string): Promise<Row | null> {
  const environment = await getPlatformEnvironment();
  const exact = await db.execute({
    sql: "SELECT * FROM stores WHERE (id = ? OR slug = ?) AND status = 'active' AND environment = ? ORDER BY CASE WHEN id = ? THEN 0 ELSE 1 END LIMIT 1",
    args: [idOrSlug, idOrSlug, environment, idOrSlug],
  });
  if (exact.rows[0]) return (await storePlan(exact.rows[0] as Row)).features.catalog ? exact.rows[0] as Row : null;
  if ((await hasColumn("stores", "custom_domain")) && (await hasColumn("stores", "domain_verified"))) {
    const mode = (await getOptions(["storefront_domain_mode"])).storefront_domain_mode;
    if (mode === "subdomain_plus_verified_custom_domains") {
      const byDomain = await db.execute({
        sql: "SELECT * FROM stores WHERE custom_domain = ? AND domain_verified = 1 AND status = 'active' AND environment = ? LIMIT 1",
        args: [idOrSlug.toLowerCase(), environment],
      });
      // A custom domain is Merchant Elite: when the plan ends, the store is still at its Peebee address, not here.
      if (byDomain.rows[0]) {
        const plan = await storePlan(byDomain.rows[0] as Row);
        return plan.isElite && plan.features.catalog ? byDomain.rows[0] as Row : null;
      }
    }
  }
  return null;
}

/** A store that exists but is not live (paused, suspended or draft) — so the page can say so instead of "not found". */
export async function isStoreUnavailable(idOrSlug: string): Promise<boolean> {
  const res = await db.execute({
    sql: "SELECT 1 FROM stores WHERE (id = ? OR slug = ?) AND status != 'active' LIMIT 1",
    args: [idOrSlug, idOrSlug],
  });
  return res.rows.length > 0;
}

/**
 * Whether the built-in demo catalogue may be browsed or ordered from. Admin setting `marketplace_demo_catalog`:
 * by default only while the platform is in sandbox, so a live shopper never sees (or pays for) fake stores.
 * Practice mode does not come through here — it runs on the simulator inside the app.
 */
export async function demoCatalogAllowed(): Promise<boolean> {
  const mode = (await getOptions(["marketplace_demo_catalog"])).marketplace_demo_catalog;
  return mode === "always" || (await getPlatformEnvironment()) === "sandbox";
}
