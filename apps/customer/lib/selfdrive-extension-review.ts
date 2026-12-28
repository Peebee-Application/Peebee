export type ExtensionQuote = {
  rentalId: string;
  currentEndsAt: string;
  requestedEndsAt: string;
  additionalRent: number;
  termsVersion: string;
};

export function extensionEnd(currentEnd: string, hours: string): string | null {
  const count = Number(hours);
  const start = Date.parse(currentEnd);
  if (!Number.isInteger(count) || count < 1 || count > 72 || !Number.isFinite(start)) return null;
  return new Date(start + count * 3_600_000).toISOString();
}

export function matchesExtensionReview(quote: ExtensionQuote, rental: { id: string; ends_at: string; status: string }, hours: string): boolean {
  const end = extensionEnd(rental.ends_at, hours);
  return rental.status === "active" && quote.rentalId === rental.id
    && Date.parse(quote.currentEndsAt) === Date.parse(rental.ends_at)
    && end !== null && Date.parse(quote.requestedEndsAt) === Date.parse(end)
    && Number.isSafeInteger(quote.additionalRent) && quote.additionalRent >= 0
    && Boolean(quote.termsVersion.trim());
}

export function extensionStatus(status: string, expiresAt: string | null | undefined, now: number): string {
  if (status === "requested") return expiresAt && Date.parse(expiresAt) <= now ? "Expired · request a new quote" : "Awaiting owner approval · original return time still applies";
  if (status === "approved") return "Approved";
  if (status === "declined") return "Declined";
  return "Cancelled";
}
