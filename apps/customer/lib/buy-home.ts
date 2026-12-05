import { suggestShoppingUnits, type ShoppingStandardUnit, type ShoppingUnitSettings } from "@peebee/shared";

/** One line of the Buy home "What do you need today?" box, before it becomes a shopping-list item. */
export type ParsedListItem = {
  name: string;
  quantity: string;
  unit: ShoppingStandardUnit | "other";
  customUnit?: string;
  /** True when the quantity had no unit and one was guessed from the item name. */
  unitGuessed: boolean;
};

const UNIT_WORDS: Record<string, ShoppingStandardUnit | { other: string }> = {
  kg: "kg", kgs: "kg", kilo: "kg", kilos: "kg", kilogram: "kg", kilograms: "kg",
  g: "g", gm: "g", grams: "g", gram: "g",
  l: "l", ltr: "l", ltrs: "l", litre: "l", litres: "l", liter: "l", liters: "l",
  ml: "ml",
  m: "m", metre: "m", metres: "m",
  pc: "pcs", pcs: "pcs", piece: "pcs", pieces: "pcs",
  bunch: "bunch", bunches: "bunch", cluster: "cluster", bundle: "bundle", bundles: "bundle",
  bag: "bag", bags: "bag", box: "box", boxes: "box", packet: "packet", packets: "packet", pkt: "packet",
  pair: "pair", pairs: "pair", set: "set", roll: "roll", rolls: "roll", sack: "sack", sacks: "sack",
  basket: "basket", heap: "heap", heaps: "heap",
  tray: { other: "tray" }, trays: { other: "tray" }, crate: { other: "crate" }, dozen: { other: "dozen" },
  loaf: { other: "loaf" }, loaves: { other: "loaf" }, bottle: { other: "bottle" }, bottles: { other: "bottle" },
};
const NUMBER_WORDS: Record<string, string> = { a: "1", an: "1", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", ten: "10", half: "0.5" };
const NUM = String.raw`(\d+(?:[.,]\d+)?|a|an|one|two|three|four|five|six|ten|half)`;

function unitOf(word: string | undefined): { unit: ShoppingStandardUnit | "other"; customUnit?: string } | null {
  if (!word) return null;
  const u = UNIT_WORDS[word.toLowerCase()];
  if (!u) return null;
  return typeof u === "string" ? { unit: u } : { unit: "other", customUnit: u.other };
}
const num = (s: string) => NUMBER_WORDS[s.toLowerCase()] ?? s.replace(",", ".");
const tidy = (s: string) => s.replace(/^(of|x)\s+/i, "").replace(/\s+/g, " ").trim();
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Turns one phrase ("2kg tomatoes", "tray of eggs", "basmati 5", "milk") into an item. */
export function parseListPhrase(raw: string, settings: ShoppingUnitSettings): ParsedListItem | null {
  const text = raw.trim().replace(/[.;]+$/, "");
  if (!text) return null;
  let quantity = "1";
  let unitInfo: ReturnType<typeof unitOf> = null;
  let name = text;
  let hadNumber = false;
  const lead = new RegExp(String.raw`^${NUM}?\s*([a-z]+)?\b\s*(?:of\s+)?(.+)$`, "i").exec(text);
  const trail = new RegExp(String.raw`^(.+?)\s+${NUM}\s*([a-z]+)?$`, "i").exec(text);
  const unitFirst = /^([a-z]+)\s+of\s+(.+)$/i.exec(text);
  if (lead && lead[1] && /^\d/.test(lead[1]) || (lead && lead[1] && lead[3] && (unitOf(lead[2]) || lead[2]))) {
    // "2kg tomatoes", "2 kg tomatoes", "a tray of eggs", "3 avocados"
    const u = unitOf(lead[2]);
    quantity = num(lead[1]!);
    hadNumber = true;
    unitInfo = u;
    name = u ? lead[3]! : `${lead[2] ?? ""} ${lead[3]}`;
  } else if (unitFirst && unitOf(unitFirst[1])) {
    // "tray of eggs"
    unitInfo = unitOf(unitFirst[1]);
    name = unitFirst[2]!;
  } else if (trail) {
    // "basmati 5", "tomatoes 2kg"
    quantity = num(trail[2]!);
    hadNumber = true;
    unitInfo = unitOf(trail[3]);
    name = unitInfo || !trail[3] ? trail[1]! : `${trail[1]} ${trail[3]}`;
  }
  name = tidy(name);
  if (!name) return null;
  let unitGuessed = false;
  if (!unitInfo) {
    const suggested = settings.enabled ? suggestShoppingUnits(name, settings)[0] : undefined;
    unitInfo = { unit: suggested && suggested !== "budget" ? suggested : "pcs" };
    unitGuessed = hadNumber && unitInfo.unit !== "pcs";
  }
  return { name: cap(name), quantity: Number(quantity) > 0 ? quantity : "1", unit: unitInfo.unit, customUnit: unitInfo.customUnit, unitGuessed };
}

/** Splits free text ("2kg tomatoes, tray of eggs and 1L milk") into items. */
export function parseListText(text: string, settings: ShoppingUnitSettings): ParsedListItem[] {
  return text
    .split(/[,\n;]+|\s+and\s+|\s+na\s+/i)
    .map((p) => parseListPhrase(p, settings))
    .filter((x): x is ParsedListItem => !!x)
    .slice(0, 30);
}

export function unitLabel(item: Pick<ParsedListItem, "quantity" | "unit" | "customUnit">): string {
  if (item.unit === "other") return `${item.quantity} ${item.customUnit ?? ""}`.trim();
  if (item.unit === "pcs") return item.quantity === "1" ? "1" : `${item.quantity} pcs`;
  const short: Record<string, string> = { l: "L" };
  return `${item.quantity} ${short[item.unit] ?? item.unit}`;
}

/** Best price match from loaded marketplace products, by whole-word name overlap. */
export function matchPrice(name: string, products: Array<{ title: string; price: number }>): number | null {
  const words = name.toLowerCase().split(/\s+/).filter((w) => w.length > 2).map((w) => w.replace(/(es|s)$/, ""));
  if (!words.length) return null;
  for (const p of products) {
    const t = p.title.toLowerCase();
    if (words.every((w) => t.includes(w)) && p.price > 0) return p.price;
  }
  return null;
}

/** In-Buy collections opened from section headers. Groceries, Stores and Pharma stay on the bottom nav. */
export const BUY_DEALS_HREF = "/shopping/deals";
export const BUY_NEARBY_HREF = "/shopping/nearby";

/** How far a downward pull must travel before it opens Spotlight.
 * A touch distance for this gesture, not a business limit. */
export const BUY_SPOTLIGHT_PULL_THRESHOLD = 96;
/** Cap so the reveal stays a peek instead of dragging the page away. */
export const BUY_SPOTLIGHT_PULL_MAX = 168;

/** `idle` at rest, `pulling` before the threshold, `commit` once it is met. */
export function spotlightPullDecision(distancePx: number): "idle" | "pulling" | "commit" {
  if (!(distancePx > 0)) return "idle";
  return distancePx >= BUY_SPOTLIGHT_PULL_THRESHOLD ? "commit" : "pulling";
}

/** Category names that loaded products actually have, in first-seen order. */
export function buyCategoryNames(products: Array<{ category_name?: string | null }>, limit = 12): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const product of products) {
    const name = product.category_name?.trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    names.push(name);
    if (names.length >= limit) break;
  }
  return names;
}

/** Live featured items first, then the rest, capped. Order is stable within a type. */
export function buyFeaturedSpots<T extends { type: string }>(spots: T[], limit = 5): T[] {
  return [...spots].sort((a, b) => Number(b.type === "live") - Number(a.type === "live")).slice(0, limit);
}

type CatalogStore = {
  id: string;
  name: string;
  slug?: string;
  category?: string;
  logo_url?: string | null;
  banner_url?: string | null;
  is_live?: number | boolean | string | null;
  live_viewer_count?: number | null;
  live_channel_title?: string | null;
};
type CatalogProduct = {
  id: string;
  store_id: string;
  title: string;
  price: number;
  compare_at_price?: number | null;
  image_url?: string | null;
  badge?: string | null;
};

/** 0 is a markdown, 1 is a badge, 2 is an ordinary product. */
function catalogProductRank(product: CatalogProduct): number {
  if (product.compare_at_price != null && product.compare_at_price > product.price) return 0;
  if (product.badge?.trim()) return 1;
  return 2;
}

/** Hero cards from shops and products already on the page, when the spotlight feed is empty. */
export function buyHeroSlidesFromCatalog<TStore extends CatalogStore, TProduct extends CatalogProduct>(
  stores: TStore[],
  products: TProduct[],
  limit = 5,
) {
  const slides = stores.map((store) => {
    const live = store.is_live === true || store.is_live === 1 || store.is_live === "1";
    let product: TProduct | undefined;
    let rank = 3;
    for (const candidate of products) {
      if (candidate.store_id !== store.id) continue;
      const next = catalogProductRank(candidate);
      if (next < rank) {
        product = candidate;
        rank = next;
      }
    }
    const title = (live ? store.live_channel_title?.trim() : product?.title.trim()) || store.name;
    return {
      id: `home-${store.id}`,
      store_id: store.id,
      store_name: store.name,
      store_slug: store.slug,
      store_logo: store.logo_url || undefined,
      store_category: store.category,
      type: live ? "live" as const : "image" as const,
      poster_url: store.banner_url || product?.image_url || undefined,
      title,
      viewer_count: live && store.live_viewer_count ? Number(store.live_viewer_count) : undefined,
      product: product
        ? {
            id: product.id,
            title: product.title,
            price: product.price,
            compare_at_price: product.compare_at_price,
            image_url: product.image_url,
          }
        : undefined,
    };
  });
  return buyFeaturedSpots(slides, limit);
}

/** Customer-facing words for an active shopping order's stage. */
export function shoppingStageLabel(stage: string): string {
  const map: Record<string, string> = {
    pending: "Finding a shopper", matching: "Finding a shopper", searching: "Finding a shopper",
    matched: "Shopper on the way to the shop", assigned: "Shopper on the way to the shop", accepted: "Shopper on the way to the shop",
    shopping: "Shopping your list", at_store: "Shopping your list", purchasing: "Shopping your list",
    picked_up: "On the way to you", in_transit: "On the way to you", delivering: "On the way to you", en_route: "On the way to you",
    arrived: "Arrived", delivered: "Delivered",
  };
  return map[stage] ?? stage.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

const SEARCH_FILLER_WORDS = new Set([
  "i", "me", "my", "need", "want", "buy", "get", "find", "search", "show",
  "looking", "for", "some", "a", "an", "the", "of", "with", "please", "to", "and",
]);

function stemSearchToken(token: string): string {
  if (token.length > 4 && token.endsWith("ies")) return `${token.slice(0, -3)}y`;
  if (token.length > 4 && token.endsWith("es")) return token.slice(0, -2);
  if (token.length > 3 && token.endsWith("s")) return token.slice(0, -1);
  return token;
}

/** Cleans a raw spoken transcript into a concise search query. */
export function cleanVoiceSearchQuery(raw: string): string {
  return raw
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:please\s+)?(?:search(?:\s+for)?|find(?:\s+me)?|show(?:\s+me)?|i\s+(?:want|need|would\s+like)(?:\s+to\s+buy)?|looking\s+for)\s+/i, "")
    .replace(/[.!?,;:]+$/g, "")
    .trim();
}

/** Extracts useful product keywords from an uploaded image filename when it isn't a generic camera/paste name. */
export function extractImageFilenameQuery(filename: string | undefined): string {
  if (!filename) return "";
  const stem = filename.replace(/\.[^.]+$/, "").trim();
  if (!stem) return "";
  if (/^(image|photo|picture|img|pxl|dsc|dcim|screenshot|screen[_ -]?shot|whatsapp[_ -]?image|camera|capture|unnamed|blob|file|paste)[_\-\s0-9]*$/i.test(stem)) {
    return "";
  }
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(stem) || /^\d{6,}$/.test(stem)) {
    return "";
  }
  const words = stem
    .replace(/[_\-]+/g, " ")
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter((w) => /[a-zA-Z]{2,}/.test(w))
    .slice(0, 4);
  return words.join(" ");
}

export type SearchableBuyProduct = {
  id: string;
  title: string;
  price: number;
  compare_at_price?: number | null;
  inventory_quantity?: number | null;
  category_name?: string | null;
  store_name?: string | null;
  badge?: string | null;
};

/**
 * Filters products by selected category and/or search prompt, then sorts:
 * - With a search query: relevance score DESC -> discount % DESC -> in-stock -> title ASC.
 * - Without a search query: discount % DESC -> badged -> in-stock -> title ASC.
 */
export function filterAndSortBuyProducts<T extends SearchableBuyProduct>(
  products: T[],
  activeCategory: string,
  query: string,
  discountOf: (product: T) => number,
): T[] {
  const catLower = activeCategory.trim().toLowerCase();
  const scoped =
    !catLower || catLower === "all"
      ? products
      : products.filter((p) => (p.category_name?.trim().toLowerCase() ?? "") === catLower);

  const normalized = query
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const isInStock = (p: T) => p.inventory_quantity == null || p.inventory_quantity > 0;

  if (!normalized) {
    return [...scoped].sort((a, b) => {
      const discDiff = discountOf(b) - discountOf(a);
      if (discDiff !== 0) return discDiff;
      const badgeDiff = Number(Boolean(b.badge?.trim())) - Number(Boolean(a.badge?.trim()));
      if (badgeDiff !== 0) return badgeDiff;
      const stockDiff = Number(isInStock(b)) - Number(isInStock(a));
      if (stockDiff !== 0) return stockDiff;
      return a.title.localeCompare(b.title);
    });
  }

  const rawTokens = normalized.split(" ").filter(Boolean);
  const meaningful = rawTokens.filter((t) => !SEARCH_FILLER_WORDS.has(t));
  const tokens = (meaningful.length > 0 ? meaningful : rawTokens).map(stemSearchToken);

  const scored: Array<{ product: T; score: number; discount: number; direct: number }> = [];
  for (const product of scoped) {
    const title = product.title.toLowerCase();
    const cat = (product.category_name ?? "").toLowerCase();
    const store = (product.store_name ?? "").toLowerCase();
    const badge = (product.badge ?? "").toLowerCase();
    const haystack = `${title} ${cat} ${store} ${badge}`;

    let score = 0;
    if (title.includes(normalized)) score += 120;
    if (title.startsWith(normalized)) score += 40;

    let matched = 0;
    let direct = 0;
    for (const tok of tokens) {
      if (!tok) continue;
      let hit = false;
      if (title.includes(tok)) {
        score += 28;
        hit = true;
        direct++;
      } else if (cat.includes(tok)) {
        direct++;
      }
      if (cat.includes(tok)) {
        score += 14;
        hit = true;
      }
      if (store.includes(tok)) {
        score += 10;
        hit = true;
      }
      if (badge.includes(tok)) {
        score += 8;
        hit = true;
      }
      if (!hit && haystack.includes(tok)) {
        score += 6;
        hit = true;
      }
      if (hit) matched++;
    }

    if (matched === 0 && score === 0) continue;
    if (matched === tokens.length && tokens.length > 1) score += 60;
    scored.push({ product, score, discount: discountOf(product), direct });
  }

  // When some products match the query on their own title or category, drop
  // the ones that only matched incidentally (e.g. via a store name).
  const pool = scored.some((s) => s.direct > 0) ? scored.filter((s) => s.direct > 0) : scored;

  pool.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.discount !== a.discount) return b.discount - a.discount;
    const stockDiff = Number(isInStock(b.product)) - Number(isInStock(a.product));
    if (stockDiff !== 0) return stockDiff;
    return a.product.title.localeCompare(b.product.title);
  });

  return pool.map((s) => s.product);
}

