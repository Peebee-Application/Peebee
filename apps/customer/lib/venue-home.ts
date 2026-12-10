import type { FoodBusinessType, MenuItem, Restaurant } from "@peebee/shared";
import { isFoodCartFresh, readFoodCart, setAsideFoodCart, writeFoodCart } from "./food-carts";

/** The four Eat venue homes (single screen, no vertical scroll). Juices keeps its own sub home. */
export type VenueType = Extract<FoodBusinessType, "restaurant" | "kitchen" | "street_food" | "bakery">;
export const VENUE_TYPES: VenueType[] = ["restaurant", "kitchen", "street_food", "bakery"];
export const isVenueType = (type: string): type is VenueType => (VENUE_TYPES as string[]).includes(type);

export type VenueCopy = {
  /** Small gold label, singular. */
  label: string;
  /** Display headline, one entry per line. */
  headline: [string, string];
  sub: string;
  /** Default scene: daytime for light mode, evening for dark. */
  scene: { light: string; dark: string };
  /** The existing full list for "See all". */
  listHref: string;
};

export const VENUE_COPY: Record<VenueType, VenueCopy> = {
  restaurant: { label: "Restaurant", headline: ["Savor Every", "Single Flavor"], sub: "Authentic local and continental dining, made fresh daily.", scene: { light: "/eat-venues/restaurant-light.webp", dark: "/eat-venues/restaurant-dark.webp" }, listHref: "/restaurants?view=all" },
  kitchen: { label: "Kitchen", headline: ["Home Cooking,", "Done Right"], sub: "Slow-cooked family recipes from home kitchens near you.", scene: { light: "/eat-venues/kitchen-light.webp", dark: "/eat-venues/kitchen-dark.webp" }, listHref: "/kitchens?view=all" },
  street_food: { label: "Street food", headline: ["Street Food,", "Big Flavor"], sub: "Rolex, chapati and grills, hot off the pan.", scene: { light: "/eat-venues/street-light.webp", dark: "/eat-venues/street-dark.webp" }, listHref: "/streetfood?view=all" },
  bakery: { label: "Bakery", headline: ["Baked Fresh", "Every Morning"], sub: "Warm bread, pastries and cakes from local ovens.", scene: { light: "/eat-venues/bakery-light.webp", dark: "/eat-venues/bakery-dark.webp" }, listHref: "/bakeries?view=all" },
};

export const dishScreenHref = (restaurantId: string, itemId: string) => `/restaurants/${restaurantId}/items/${itemId}`;

/** Price line on a card: "From UGX" when a required choice can change it. */
export function venueCardPrice(item: Pick<MenuItem, "price" | "options">): { prefix: string; amount: string } {
  const from = item.options.some((o) => !!o.required);
  return { prefix: from ? "From UGX" : "UGX", amount: item.price.toLocaleString("en-UG") };
}

type QuickLine = { key: string; menuItemId: string; name: string; choiceNames: string[]; photoKey: string | null; photoRevision?: string; unitPrice: number; quantity: number; choiceIds: string[] };
const isLine = (v: unknown): v is QuickLine => !!v && typeof v === "object" && typeof (v as QuickLine).key === "string" && typeof (v as QuickLine).menuItemId === "string" && Number.isInteger((v as QuickLine).quantity);

function otherFreshCarts(prefix: string, own: string, expiryHours: number): string[] {
  try {
    return Array.from({ length: sessionStorage.length }, (_, i) => sessionStorage.key(i))
      .filter((key): key is string => !!key && key.startsWith(prefix) && key !== own)
      .filter((key) => { const cart = readFoodCart(key, isLine); return cart.lines.length > 0 && isFoodCartFresh(cart, expiryHours); });
  } catch { return []; }
}

/**
 * "Add +" on a venue home card. A dish with no required choice goes straight into
 * that venue's cart (same line shape and key as the venue page). Anything that needs
 * a decision — a required choice, a closed venue, or a fresh cart already open at
 * another venue (the venue page asks whether to combine) — answers "open" so the
 * dish screen handles it.
 */
export function quickAddDish(owner: string, restaurant: Pick<Restaurant, "id" | "name" | "is_open">, item: MenuItem, expiryHours: number): "added" | "open" {
  if (!restaurant.is_open || item.available !== 1 || item.options.some((o) => !!o.required)) return "open";
  const prefix = `peebee-food-cart:${owner}:`;
  const key = `${prefix}${restaurant.id}`;
  const saved = readFoodCart(key, isLine);
  let lines = saved.lines;
  if (lines.length && !isFoodCartFresh(saved, expiryHours)) { setAsideFoodCart(owner, restaurant.id, restaurant.name, saved); lines = []; }
  if (!lines.length && otherFreshCarts(prefix, key, expiryHours).length) return "open";
  const lineKey = `${item.id}:`;
  const existing = lines.find((l) => l.key === lineKey);
  const next = existing
    ? lines.map((l) => (l.key === lineKey ? { ...l, quantity: Math.min(50, l.quantity + 1) } : l))
    : [...lines, { key: lineKey, menuItemId: item.id, name: item.name, choiceNames: [], photoKey: item.photo_key, photoRevision: item.updated_at, unitPrice: item.price, quantity: 1, choiceIds: [] }];
  writeFoodCart(key, next, undefined, restaurant.name);
  return "added";
}

/** The lines now in a venue's cart, in the shape the add-to-cart panel shows (read after quickAddDish added one). */
export function quickCartLines(owner: string, restaurantId: string): { key: string; menuItemId: string; name: string; choiceNames: string[]; unitPrice: number; quantity: number }[] {
  return readFoodCart(`peebee-food-cart:${owner}:${restaurantId}`, isLine).lines.map(({ key, menuItemId, name, choiceNames, unitPrice, quantity }) => ({ key, menuItemId, name, choiceNames, unitPrice, quantity }));
}

/** Dispatched on window after a food cart is written outside a restaurant's own page, so list cards refresh their counts. */
export const FOOD_CART_EVENT = "peebee:food_cart_change";

/** The first choice (by sort order) of every required option that has choices. */
export function defaultRequiredChoices(item: Pick<MenuItem, "options">): { choiceIds: string[]; choiceNames: string[]; delta: number } {
  const choiceIds: string[] = [];
  const choiceNames: string[] = [];
  let delta = 0;
  for (const option of item.options ?? []) {
    if (!option.required || !option.choices?.length) continue;
    const first = [...option.choices].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))[0];
    choiceIds.push(first.id);
    choiceNames.push(first.name);
    delta += Number(first.price_delta) || 0;
  }
  return { choiceIds, choiceNames, delta };
}

/**
 * Quick add from a list card. Always adds: a dish with required choices goes in with the first
 * choice of each required option (same line key as picking those choices on the dish screen).
 * Carts open at other venues are left as they are.
 */
export function quickAddDishAlways(owner: string, restaurant: Pick<Restaurant, "id" | "name">, item: MenuItem, expiryHours: number): string {
  const key = `peebee-food-cart:${owner}:${restaurant.id}`;
  const saved = readFoodCart(key, isLine);
  let lines = saved.lines;
  if (lines.length && !isFoodCartFresh(saved, expiryHours)) { setAsideFoodCart(owner, restaurant.id, restaurant.name, saved); lines = []; }
  const picks = defaultRequiredChoices(item);
  const lineKey = `${item.id}:${[...picks.choiceIds].sort().join(",")}`;
  const existing = lines.find((l) => l.key === lineKey);
  const next = existing
    ? lines.map((l) => (l.key === lineKey ? { ...l, quantity: Math.min(50, l.quantity + 1) } : l))
    : [...lines, { key: lineKey, menuItemId: item.id, name: item.name, choiceNames: picks.choiceNames, photoKey: item.photo_key, photoRevision: item.updated_at, unitPrice: Number(item.price) + picks.delta, quantity: 1, choiceIds: picks.choiceIds }];
  writeFoodCart(key, next, undefined, restaurant.name);
  try { window.dispatchEvent(new Event(FOOD_CART_EVENT)); } catch {}
  return lineKey;
}

/** How many of a dish (any choices) are in its venue's cart. */
export function foodCartDishCount(owner: string, restaurantId: string, itemId: string): number {
  return readFoodCart(`peebee-food-cart:${owner}:${restaurantId}`, isLine).lines
    .filter((l) => l.menuItemId === itemId)
    .reduce((n, l) => n + (Number(l.quantity) || 0), 0);
}
