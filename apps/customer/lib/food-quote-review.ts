type Shared = { firstPickup: { fee: number }; addedStop: { fee: number } };
type Mode = "single" | "combined" | "join";
/** Per-order accepted menu + delivery values; never pass the whole bundle as one order's total. */
export function reviewedFoodTotals(mode: Mode, items: number, otherItems: number, fee: number | null, shared: Shared | null) {
  const valid = (n: number | null | undefined): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  if (!valid(items) || !valid(fee)) return null;
  if (mode === "single") {
    const current = items + fee;
    return valid(current) ? { current, first: null } : null;
  }
  if (!shared || !valid(shared.firstPickup.fee) || !valid(shared.addedStop.fee) || shared.firstPickup.fee + shared.addedStop.fee !== fee) return null;
  const current = items + shared.addedStop.fee;
  if (mode === "join") return valid(current) ? { current, first: null } : null;
  const first = otherItems + shared.firstPickup.fee;
  return valid(otherItems) && valid(first) && valid(current) ? { current, first } : null;
}
/** Distance absence is an explicit configured-rate fallback, not route proof. */
export function foodQuoteBasis(distanceKm: number | null, shared: boolean) {
  if (shared) return "One shared delivery. The first pickup keeps its quoted fee; the added stop cannot reduce it.";
  return distanceKm == null ? "Configured delivery fee; route distance could not be calculated." : "Distance-based delivery quote; actual route may differ.";
}
