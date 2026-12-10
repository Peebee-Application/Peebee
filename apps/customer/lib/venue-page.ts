import type { FoodBusinessType, FoodItemInsight, MenuItem, Restaurant } from "@peebee/shared";

/** What a venue type is called on its own page: a small gold singular label. */
const TYPE_LABEL: Record<FoodBusinessType, string> = {
  restaurant: "Restaurant",
  kitchen: "Kitchen",
  street_food: "Street food",
  bakery: "Bakery",
  juices: "Juice bar",
};

/** The cluster home a venue's page goes back to (the Eat dock's tabs). */
const TYPE_HOME: Record<FoodBusinessType, string> = {
  restaurant: "/restaurants",
  kitchen: "/kitchens",
  street_food: "/streetfood",
  bakery: "/bakeries",
  juices: "/juices",
};

/** Generic scene for a venue with no image of its own at all (daytime for light mode, evening for dark). */
const TYPE_SCENE: Record<FoodBusinessType, { light: string; dark: string }> = {
  restaurant: { light: "/eat-venues/restaurant-light.webp", dark: "/eat-venues/restaurant-dark.webp" },
  kitchen: { light: "/eat-venues/kitchen-light.webp", dark: "/eat-venues/kitchen-dark.webp" },
  street_food: { light: "/eat-venues/street-light.webp", dark: "/eat-venues/street-dark.webp" },
  bakery: { light: "/eat-venues/bakery-light.webp", dark: "/eat-venues/bakery-dark.webp" },
  juices: { light: "/eat-venues/juices-light.webp", dark: "/eat-venues/juices-dark.webp" },
};

const knownType = (type?: string | null): FoodBusinessType => (type && type in TYPE_LABEL ? (type as FoodBusinessType) : "restaurant");

export const venueTypeLabel = (type?: string | null) => TYPE_LABEL[knownType(type)];
export const venueClusterHref = (type?: string | null) => TYPE_HOME[knownType(type)];
export const venueGenericScene = (type?: string | null, dark = false) => TYPE_SCENE[knownType(type)][dark ? "dark" : "light"];
/** "See all": the venue's full menu (the storefront list with ratings and every category). */
export const venueMenuHref = (restaurantId: string) => `/restaurants/${restaurantId}?view=menu`;

/** The short line under the name: the venue's description (else its cuisine), cut at a word to fit. */
export function venueTagline(restaurant: Pick<Restaurant, "description" | "cuisine">, max = 96): string {
  const raw = (restaurant.description?.trim() || restaurant.cuisine?.trim() || "").replace(/\s+/g, " ");
  if (raw.length <= max) return raw;
  const cut = raw.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.\-–—]+$/, "")}…`;
}

export const MAX_SIGNATURE_CARDS = 12;
export const MAX_TOP_CARDS = 8;

/**
 * The venue's own signature dishes (menu_items.signature_rank, in rank order). A venue that hasn't chosen any
 * shows its top dishes by orders instead (then featured, trending, and menu order). Sold-out dishes are left out.
 */
export function pickVenueDishes(items: MenuItem[], insights: Record<string, FoodItemInsight | undefined> = {}): { items: MenuItem[]; source: "signature" | "top" } {
  const available = items.filter((item) => item.available === 1);
  const signature = available.filter((item) => item.signature_rank != null).sort((a, b) => (a.signature_rank ?? 0) - (b.signature_rank ?? 0));
  if (signature.length) return { items: signature.slice(0, MAX_SIGNATURE_CARDS), source: "signature" };
  const position = new Map(items.map((item, index) => [item.id, index]));
  const top = [...available].sort((a, b) =>
    (insights[b.id]?.orderCount ?? 0) - (insights[a.id]?.orderCount ?? 0)
    || Number(b.is_featured ?? 0) - Number(a.is_featured ?? 0)
    || Number(b.badge === "trending") - Number(a.badge === "trending")
    || (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0));
  return { items: top.slice(0, MAX_TOP_CARDS), source: "top" };
}
