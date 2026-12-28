/** Present recorded fulfilment without treating released commitments as received. */
export function recordedResourceOutcome(quantity: number, received: number, status: string): string | null {
  if (!Number.isSafeInteger(quantity) || quantity < 1 || !Number.isSafeInteger(received) || received < 0 || received > quantity) return null;
  if (status === "delivered") {
    return received === quantity
      ? `${received} of ${quantity} received · complete`
      : `${received} of ${quantity} received · ${quantity - received} not received; no longer reserved`;
  }
  if (status === "cancelled" && received === 0) return `${quantity} commitment cancelled; nothing reserved or received`;
  return null;
}
