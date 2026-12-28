import type { Fields, Values } from "@peebee/shared";

const monetary = new Set(["deposit", "move_out_cleaning", "projector", "refreshments", "extra_hour"]);

export function isSpacePriceFilter(key: string) {
  return monetary.has(key);
}

const nonnegativeNumber = (value: string | undefined) =>
  typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value)) && Number(value) >= 0
    ? Number(value)
    : null;

/** Match listing attributes only, never convert currencies or treat a missing amount as zero. */
export function matchesSpaceDiscoveryFilters(data: Values, filters: Values, fields: Fields) {
  return Object.entries(filters).every(([key, selected]) => {
    if (!selected) return true;
    const field = fields[key];
    if (Array.isArray(field)) return data[key] === selected;
    if (field !== "number" && field !== "positive") return false;
    const actual = nonnegativeNumber(data[key]);
    const threshold = nonnegativeNumber(selected);
    if (actual === null || threshold === null) return false;
    if (isSpacePriceFilter(key)) {
      const currency = filters.pricing_currency;
      return (currency === "UGX" || currency === "USD") && data.pricing_currency === currency && actual <= threshold;
    }
    return actual >= threshold;
  });
}
