/** Derived amount-mode quantity at whole-millilitre resolution. Not pump readback. */
export function estimatedFuelLitres(totalUgx: number, pricePerLitre: number): number {
  if (!Number.isSafeInteger(totalUgx) || totalUgx <= 0 || !Number.isSafeInteger(pricePerLitre) || pricePerLitre <= 0) return 0;
  return Math.round(totalUgx / pricePerLitre * 1000) / 1000;
}
