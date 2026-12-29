export type ReceiptLine = { productId: string; quantity: number };
/** This interim flow supports only full, operator-confirmed ordered quantities. */
export function reviewedPurchaseReceipt(storedItems: unknown, receivedItems: unknown): ReceiptLine[] | null {
  let raw: unknown;
  try { raw = JSON.parse(String(storedItems)); } catch { return null; }
  if (!Array.isArray(raw) || raw.length === 0 || !Array.isArray(receivedItems) || receivedItems.length !== raw.length) return null;
  const result: ReceiptLine[] = [];
  for (let i=0;i<raw.length;i++) {
    const expected=raw[i], received=receivedItems[i];
    if (typeof expected?.productId !== "string" || !expected.productId.trim() || !Number.isSafeInteger(expected.quantity) || expected.quantity<=0 || received?.productId!==expected.productId || received.quantity!==expected.quantity) return null;
    result.push({productId: expected.productId, quantity: expected.quantity});
  }
  return result;
}
