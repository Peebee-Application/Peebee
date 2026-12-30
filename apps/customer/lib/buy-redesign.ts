import { getStoredToken } from "./api";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000";

async function buyGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  const token = getStoredToken();
  const res = await fetch(`${API_BASE}${path}`, { signal, credentials: "include", headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(String((data as { message?: string }).message ?? `Request failed (${res.status})`)), { status: res.status });
  return data as T;
}

/* ---------------- Hardware (contract from the Hardware backend, /v1/hardware/*) ---------------- */
export type HardwareProduct = {
  id: string; title: string; price: number; compare_at_price?: number | null; image_url?: string | null;
  store_id?: string; storeName?: string; store_name?: string; category_name?: string | null;
  sizeClass?: string | null; requiresVehicle?: string | null; href?: string;
};
export type HardwareCard = { key: string; slug: string; enabled: boolean; label: string; imageUrl: string };
export type HardwareCategory = { id: string; slug: string; label: string; imageUrl: string | null };
export type HardwareStore = {
  id: string; name: string; slug?: string; address?: string | null; distanceKm?: number | null; openNow?: boolean;
  minOrderAmount?: number; deliveryTypeLabels?: string[]; banner_url?: string | null; logo_url?: string | null;
};
export type BuyHeroBlock<T> = { source: string; title: string; items: T[] };
export type HardwareHome = {
  enabled?: boolean;
  cards: HardwareCard[];
  categories: HardwareCategory[];
  hero: BuyHeroBlock<HardwareProduct> | null;
  deals: HardwareProduct[];
  stores: HardwareStore[];
};

export function fetchHardwareHome(params: { lat?: number | null; lng?: number | null } = {}, signal?: AbortSignal) {
  const qs = new URLSearchParams();
  if (params.lat != null && params.lng != null) { qs.set("lat", String(params.lat)); qs.set("lng", String(params.lng)); }
  return buyGet<HardwareHome>(`/v1/hardware/home${qs.size ? `?${qs}` : ""}`, signal);
}

export function fetchHardwareSearch(params: { q?: string; category?: string; sort?: string }, signal?: AbortSignal) {
  const qs = new URLSearchParams();
  if (params.q?.trim()) qs.set("q", params.q.trim());
  if (params.category) qs.set("category", params.category);
  if (params.sort) qs.set("sort", params.sort);
  return buyGet<{ items: HardwareProduct[]; total: number }>(`/v1/hardware/search?${qs}`, signal);
}

/* ---------------- Bestsellers (/v1/buy/bestsellers) ---------------- */
export type BuyBestsellerType = "groceries" | "shops" | "hardware";
export type BuyBestseller = {
  id: string; title: string; price: number; compare_at_price?: number | null; image_url?: string | null;
  store_id?: string; store_name?: string | null; category_name?: string | null; sold_qty?: number;
};
export type BuyBestsellerGroup = { type: BuyBestsellerType; items: BuyBestseller[] };

export const BUY_BESTSELLER_LABEL: Record<BuyBestsellerType, string> = { groceries: "Groceries", shops: "Shops", hardware: "Hardware" };

export async function fetchBuyBestsellers(limit = 4, signal?: AbortSignal): Promise<BuyBestsellerGroup[]> {
  const res = await buyGet<{ groups?: BuyBestsellerGroup[] }>(`/v1/buy/bestsellers?limit=${limit}`, signal);
  return (res.groups ?? []).filter((g) => Array.isArray(g.items) && g.items.length > 0).map((g) => ({ ...g, items: g.items.slice(0, limit) }));
}

/** Keep only full blocks so the 2x2 always has four cards. */
export function fullBestsellerBlocks(groups: BuyBestsellerGroup[], size = 4): BuyBestsellerGroup[] {
  return groups.filter((g) => g.items.length >= size);
}

/* ---------------- Featured tabs ---------------- */
export const FEATURED_TAB_ORDER = ["Fashion", "Tech", "Beauty", "Home", "Kids", "Groceries", "Hardware"] as const;

/** Which featured tab a product belongs to, from its store's sub-category and its own category. */
export function featuredTabFor(p: { store_category?: string | null; store_sub_category?: string | null; category_name?: string | null; title?: string }): string | null {
  const text = `${p.store_sub_category ?? ""} ${p.category_name ?? ""}`.toLowerCase();
  if (p.store_category === "hardware" || /hardware|building|cement|paint|tools?\b|plumb|electrical/.test(text)) return "Hardware";
  if (/fashion|boutique|cloth|apparel|shoe|footwear|women|men\b|fabric|dress/.test(text)) return "Fashion";
  if (/electronic|phone|tech|gadget|audio|accessor|computer/.test(text)) return "Tech";
  if (/beauty|cosmetic|skincare|skin|hair|makeup/.test(text)) return "Beauty";
  if (/kid|baby|toy|school/.test(text)) return "Kids";
  if (/home|kitchen|furniture|decor|living|gift|souvenir|candle/.test(text)) return "Home";
  if (p.store_category === "groceries" || /grocer|produce|fruit|dairy|bakery|bread|meat|fish|staple|pantry|drink/.test(text)) return "Groceries";
  return null;
}

export function buildFeaturedTabs<T extends { store_category?: string | null; store_sub_category?: string | null; category_name?: string | null; price: number; compare_at_price?: number | null }>(
  products: T[], perTab = 6,
): Array<{ id: string; label: string; items: T[] }> {
  const buckets = new Map<string, T[]>();
  for (const p of products) {
    const tab = featuredTabFor(p);
    if (!tab) continue;
    const list = buckets.get(tab) ?? [];
    list.push(p);
    buckets.set(tab, list);
  }
  const off = (p: T) => (p.compare_at_price && p.compare_at_price > p.price ? (p.compare_at_price - p.price) / p.compare_at_price : 0);
  return FEATURED_TAB_ORDER.filter((t) => (buckets.get(t)?.length ?? 0) > 0).map((t) => ({
    id: t.toLowerCase(),
    label: t,
    items: [...buckets.get(t)!].sort((a, b) => off(b) - off(a)).slice(0, perTab),
  }));
}

/* ---------------- Multi-cart (one delivery per pickup location) ---------------- */
export type CartStop = { storeId: string; storeName: string; items: number; subtotal: number };
export function cartStops(items: Array<{ storeId: string; storeName?: string; quantity: number; price: number; selected?: boolean }>): CartStop[] {
  const map = new Map<string, CartStop>();
  for (const it of items) {
    if (it.selected === false) continue;
    const stop = map.get(it.storeId) ?? { storeId: it.storeId, storeName: it.storeName || "Shop", items: 0, subtotal: 0 };
    stop.items += it.quantity;
    stop.subtotal += it.quantity * it.price;
    map.set(it.storeId, stop);
  }
  return [...map.values()];
}
/** True when adding from `storeId` would make the cart span another pickup location. */
export function addMakesNewDelivery(stops: CartStop[], storeId: string): boolean {
  return stops.length > 0 && !stops.some((s) => s.storeId === storeId);
}

/* ---------------- Pharmacy: who is it for ---------------- */
export const PHARMACY_WHO = ["Child", "Adult", "Elderly", "Pregnant woman"] as const;
export type PharmacyWho = (typeof PHARMACY_WHO)[number];
const WHO_KEYS: Record<PharmacyWho, string[]> = {
  Child: ["child", "children", "kids", "paediatric", "pediatric"],
  Adult: ["adult", "adults"],
  Elderly: ["elderly", "older", "senior", "seniors"],
  "Pregnant woman": ["pregnant", "pregnancy", "pregnant_woman", "pregnant woman"],
};
/**
 * Suitability from product data only: `not_suitable_for` (list) or `suitable_for` (list).
 * Without data the answer is "unknown" and the pharmacist confirms before dispensing.
 */
export function pharmacySuitability(product: { not_suitable_for?: unknown; suitable_for?: unknown }, who: PharmacyWho): "ok" | "blocked" | "unknown" {
  const norm = (v: unknown) => (Array.isArray(v) ? v.map((x) => String(x).toLowerCase().trim()) : typeof v === "string" ? v.toLowerCase().split(/[,;|]/).map((x) => x.trim()) : null);
  const keys = WHO_KEYS[who];
  const not = norm(product.not_suitable_for);
  if (not && not.some((x) => keys.includes(x))) return "blocked";
  const yes = norm(product.suitable_for);
  if (yes && yes.length > 0) return yes.some((x) => keys.includes(x)) ? "ok" : "blocked";
  return not ? "ok" : "unknown";
}
export function pharmacyBlockedNote(who: PharmacyWho): string {
  if (who === "Pregnant woman") return "Not suitable for pregnancy";
  if (who === "Child") return "Not suitable for children";
  if (who === "Elderly") return "Not suitable for older adults";
  return "Not suitable";
}

/* ---------------- Pure helpers shared by the Buy components (kept here so tests import no CSS) ---------------- */
export const FEATURED_VISIBLE_SLOTS = 4;
export function featuredScrollStart(tapped: number, firstVisible: number, count: number, slots = FEATURED_VISIBLE_SLOTS): number {
  const max = Math.max(0, count - slots);
  const slot = tapped - firstVisible;
  let start = firstVisible;
  if (slot <= 0) start = tapped - 1;
  else if (slot >= slots - 1) start = tapped - (slots - 2);
  return Math.min(max, Math.max(0, start));
}

export function radiusKmFromFilter(value: Record<string, string[]>, fallback: number | null = null): number | null {
  const pick = value.distance?.[0];
  if (!pick) return fallback;
  if (pick === "Any") return null;
  const km = Number.parseFloat(pick);
  return Number.isFinite(km) ? km : fallback;
}

export function activeFilterCount(value: Record<string, string[]>, defaults: Record<string, string[]> = {}): number {
  return Object.entries(value).filter(([key, picks]) => picks.length > 0 && picks.join("|") !== (defaults[key] ?? []).join("|")).length;
}

export const TYPE_START_MS = 450;
export const TYPE_CHAR_MS = 38;
export function typedLength(title: string, elapsed: number): number {
  if (elapsed <= TYPE_START_MS) return 0;
  return Math.min(title.length, Math.floor((elapsed - TYPE_START_MS) / TYPE_CHAR_MS));
}
