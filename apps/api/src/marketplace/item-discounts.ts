type Item = { price: number; quantity: number };

/** Allocate whole-shilling store discounts while preserving the checkout total. */
export function allocateItemDiscounts(items: Item[], discount: number, kind?: string): Array<{ gross: number; proportional: number; specific: number; freeUnits: number }> {
  const gross = items.map((item) => item.price * item.quantity);
  const total = gross.reduce((sum, amount) => sum + amount, 0);
  if (items.some((item) => !Number.isSafeInteger(item.price) || item.price < 0 || !Number.isSafeInteger(item.quantity) || item.quantity < 1) ||
      !Number.isSafeInteger(total) || !Number.isSafeInteger(discount) || discount < 0 || discount > total) {
    throw new Error("Invalid store discount allocation");
  }

  let through = 0;
  let allocated = 0;
  const proportional = gross.map((amount) => {
    through += amount;
    const cumulative = total ? Number((BigInt(discount) * BigInt(through)) / BigInt(total)) : 0;
    const part = cumulative - allocated;
    allocated = cumulative;
    return part;
  });

  const specific = [...proportional];
  const freeUnits = items.map(() => 0);
  if (kind === "bogo" && discount > 0) {
    const cheapest = items.reduce((best, item, index) => item.price < items[best].price ? index : best, 0);
    specific.fill(0);
    specific[cheapest] = discount;
    freeUnits[cheapest] = 1;
  }
  return gross.map((amount, index) => ({ gross: amount, proportional: proportional[index], specific: specific[index], freeUnits: freeUnits[index] }));
}
