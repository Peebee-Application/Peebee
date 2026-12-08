import { roundFare, type FoodNearbyItem } from "@peebee/shared";

/** Food-item chips on the Eat home. `q` is sent to /v1/food/nearby-items, which matches dish name or menu section. */
export const EAT_CHIPS = [
  { id: "all", label: "All", q: "" },
  { id: "rolex", label: "Rolex", q: "rolex" },
  { id: "pilau", label: "Pilau", q: "pilau" },
  { id: "burger", label: "Burger", q: "burger" },
  { id: "pizza", label: "Pizza", q: "pizza" },
  { id: "chicken", label: "Chicken", q: "chicken" },
  { id: "juice", label: "Juice", q: "juice" },
  { id: "chapati", label: "Chapati", q: "chapati" },
] as const;
export type EatChipId = (typeof EAT_CHIPS)[number]["id"];

/** Splits the API's list (featured first, then nearest) into the three Eat home sections. */
export function eatSections(items: FoodNearbyItem[], hasPhoto: (i: FoodNearbyItem) => boolean = () => true) {
  // A featured dish with a photo leads; one without still shows, just later.
  const featured = items.filter((i) => i.isFeatured).sort((a, b) => Number(hasPhoto(b)) - Number(hasPhoto(a))).slice(0, 6);
  const slider = featured.length ? featured : items.slice(0, Math.min(3, items.length));
  const rest = items.filter((i) => !slider.includes(i))
    .sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
  return { slider, best: rest.slice(0, 4), more: rest.slice(4) };
}

export function kmLabel(km: number | null): string | null {
  if (km == null || !Number.isFinite(km)) return null;
  return km < 0.1 ? "< 0.1 km" : `${km.toFixed(1)} km`;
}

export const ugx = (n: number) => Math.round(n).toLocaleString("en-UG");
export const dishHref = (i: Pick<FoodNearbyItem, "restaurantId" | "id">) => `/restaurants/${encodeURIComponent(i.restaurantId)}/items/${encodeURIComponent(i.id)}`;

/** The distances a customer can pick on the Eat home (the API accepts up to 25 km). */
export const EAT_RADII = [2, 5, 10] as const;

/** The stop closest to a dragged distance (a tie goes to the nearer, smaller stop). */
export function nearestStop(km: number, stops: readonly number[] = EAT_RADII): number {
  return stops.reduce((best, s) => (Math.abs(s - km) < Math.abs(best - km) ? s : best), stops[0]);
}

/** Estimated delivery for a distance: km x the admin's delivery rate, never below the minimum fee, shared fare rounding.
 * Straight-line km on purpose (no road factor): the real fee is worked out from the route at checkout. */
export function deliveryEstimate(km: number, ratePerKm: number | null | undefined, minimum: number | null | undefined): number | null {
  if (!Number.isFinite(km) || km <= 0 || ratePerKm == null || !Number.isFinite(ratePerKm) || ratePerKm <= 0) return null;
  return roundFare(km * ratePerKm, minimum != null && Number.isFinite(minimum) ? minimum : undefined);
}

/** What a screen reader hears on the distance slider. */
export function radiusValueText(km: number, fee: number | null): string {
  return `${km} kilometre${km === 1 ? "" : "s"}${fee != null ? `, estimated delivery UGX ${ugx(fee)}` : ""}`;
}

/** Which card of a snapping rail is in front, from its scroll position (for the dots). */
export function railIndex(scrollLeft: number, cardWidth: number, gap: number, count: number): number {
  if (count <= 0 || cardWidth <= 0) return 0;
  return Math.min(count - 1, Math.max(0, Math.round(scrollLeft / (cardWidth + gap))));
}
