import type { VipBookingQuote } from "@peebee/shared";

export type VipReview = { key: string; quote: VipBookingQuote };
export type VipReviewState = "missing" | "changed" | "expired" | "ready";

/** The reviewed quote is session-local and applies only to the unchanged itinerary. */
export function vipReviewState(review: VipReview | null, inputKey: string, now: number): VipReviewState {
  if (!review) return "missing";
  if (review.key !== inputKey) return "changed";
  const expiry = Date.parse(review.quote.expiresAt);
  return Number.isFinite(expiry) && expiry > now ? "ready" : "expired";
}

export function canSubmitVipReview(review: VipReview | null, inputKey: string, approvedQuoteId: string | null, now: number): boolean {
  return vipReviewState(review, inputKey, now) === "ready" && approvedQuoteId === review?.quote.quoteId;
}
