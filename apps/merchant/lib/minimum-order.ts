/** Parse whole UGX only. Leading/trailing whitespace and correctly grouped commas are accepted. */
export function parseMinimumOrderAmount(value: string): number | null {
  const amount = value.trim();
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(amount)) return null;
  const parsed = Number(amount.replaceAll(",", ""));
  return Number.isSafeInteger(parsed) ? parsed : null;
}
