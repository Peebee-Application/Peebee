/** Financial disclosure only: quote totals are not payment or clinical evidence. */
export function pharmacyQuoteDisclosure(rx: { quotedItems: unknown; quotedTotalUgx: unknown; deliveryAddress: unknown; deliveryFeeUgx: unknown }) {
  const whole = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  const items = Array.isArray(rx.quotedItems) ? rx.quotedItems : [];
  let total = 0;
  let valid = items.length > 0 && items.length <= 30;
  for (const item of items) {
    const quantity = item?.quantity, unit = item?.unitPrice;
    if (!whole(quantity) || quantity < 1 || quantity > 100 || !whole(unit) || unit > 10_000_000) { valid = false; break; }
    total += quantity * unit;
  }
  const medicineSubtotal = valid && whole(rx.quotedTotalUgx) && total === rx.quotedTotalUgx ? total : null;
  const deliveryRequested = typeof rx.deliveryAddress === "string" && rx.deliveryAddress.trim().length > 0;
  const deliveryEstimate = deliveryRequested && whole(rx.deliveryFeeUgx) ? rx.deliveryFeeUgx : null;
  return { medicineSubtotal, deliveryRequested, deliveryEstimate };
}
