/** Only use a quote for the pinned route that produced it. */
export function matchingParcelQuote<T extends { key: string }>(key: string | null, quote: T | null): T | null {
  return key != null && quote?.key === key ? quote : null;
}
