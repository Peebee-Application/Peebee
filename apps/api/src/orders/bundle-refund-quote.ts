type Policy = "proportional" | "item_discount" | "support";
type Item = { id: string; unitPrice: number; quantity: number; proportionalDiscount?: number; specificDiscount?: number; specificFreeUnits?: number };
type Quote = { amount: number } | { support: true; reason: string };

/** Quote the merchandise part of a pickup, preserving the delivery fare. */
export function bundleRefundQuote(input: {
  items: Item[];
  merchandiseTotal: number;
  policy: Policy;
  itemId?: string;
  quantity?: number;
}): Quote {
  const gross = input.items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  if (!Number.isSafeInteger(gross) || !Number.isSafeInteger(input.merchandiseTotal) || input.merchandiseTotal < 0 || input.merchandiseTotal > gross ||
      input.items.some((item) => !Number.isSafeInteger(item.unitPrice) || item.unitPrice < 0 || !Number.isSafeInteger(item.quantity) || item.quantity < 1)) {
    return { support: true, reason: "The order's item prices need review." };
  }
  if (input.policy === "support" && gross > input.merchandiseTotal) return { support: true, reason: "This discounted order requires support review." };
  const recorded = input.items.map((item) => input.policy === "item_discount" ? item.specificDiscount : item.proportionalDiscount);
  if (recorded.some((value, index) => value != null && (!Number.isSafeInteger(value) || value < 0 || value > input.items[index].unitPrice * input.items[index].quantity)) ||
      (recorded.some((value) => value != null) && (recorded.some((value) => value == null) || recorded.reduce<number>((sum, value) => sum + Number(value ?? 0), 0) !== gross - input.merchandiseTotal))) {
    return { support: true, reason: "The saved discount allocation needs review." };
  }
  if (!input.itemId) return { amount: input.merchandiseTotal };
  const item = input.items.find((row) => row.id === input.itemId);
  const quantity = input.quantity;
  if (!item || !quantity || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > item.quantity) {
    return { support: true, reason: "The unavailable item or quantity changed." };
  }

  const snapshot = input.policy === "item_discount" ? item.specificDiscount : item.proportionalDiscount;
  let discount = snapshot;
  if (discount == null) {
    if (input.policy === "item_discount" && gross > input.merchandiseTotal) return { support: true, reason: "This older order has no item-level discount record." };
    let before = 0;
    for (const row of input.items) {
      const after = before + row.unitPrice * row.quantity;
      if (row.id === item.id) {
        const totalDiscount = gross - input.merchandiseTotal;
        discount = gross ? Number(BigInt(totalDiscount) * BigInt(after) / BigInt(gross) - BigInt(totalDiscount) * BigInt(before) / BigInt(gross)) : 0;
        break;
      }
      before = after;
    }
  }
  const itemGross = item.unitPrice * item.quantity;
  if (discount == null || !Number.isSafeInteger(discount) || discount < 0 || discount > itemGross) return { support: true, reason: "The item discount needs review." };
  if (input.policy === "item_discount" && item.specificFreeUnits) {
    if (!Number.isSafeInteger(item.specificFreeUnits) || item.specificFreeUnits < 0 || item.specificFreeUnits > item.quantity || item.specificFreeUnits * item.unitPrice !== discount) {
      return { support: true, reason: "The free-item allocation needs review." };
    }
    return { amount: item.unitPrice * Math.max(0, quantity - item.specificFreeUnits) };
  }
  return { amount: Number(BigInt(itemGross - discount) * BigInt(quantity) / BigInt(item.quantity)) };
}
