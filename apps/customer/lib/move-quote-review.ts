/** Keep the reviewed Move amount and consents attached to the quote that produced them. */
export function matchingMoveQuote<T>(key: string | null, result: { key: string; quote: T } | null): T | null {
  return key && result?.key === key ? result.quote : null;
}

export type MoveQuoteReview = { quoteId: string; fits: boolean; terms: boolean };

export function moveReviewFor(quoteId: string, review: MoveQuoteReview | null): MoveQuoteReview {
  return review?.quoteId === quoteId ? review : { quoteId, fits: false, terms: false };
}

export function moveQuoteExpired(expiresAt: string, now: number): boolean {
  const expiry = Date.parse(expiresAt);
  return !Number.isFinite(expiry) || expiry <= now;
}

/** The helper count shown on the form is the same count sent for pricing. */
export function moveHelperRequest(requested: number, supported: boolean, maximum: number): number {
  if (!supported || !Number.isFinite(maximum) || !Number.isFinite(requested)) return 0;
  return Math.max(0, Math.min(Math.floor(requested), Math.floor(maximum)));
}

export function moveQuoteReviewKey(input: object | null, revision: number, customerId: string | undefined, recipientName: string, recipientPhone: string): string | null {
  return input ? JSON.stringify([input, revision, customerId, recipientName, recipientPhone]) : null;
}

/** An already-created unpaid/uncertain order must resume its own payment flow. */
export function pendingMoveOrder(step: string, orderId: string | null): string | null {
  return step === "quote" && orderId ? orderId : null;
}
