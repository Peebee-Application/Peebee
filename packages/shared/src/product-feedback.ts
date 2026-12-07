/** Verified reviews for a store product, shown on the customer product page. */
export type ProductReview = { id: string; rating: number; comment: string | null; authorName: string; createdAt: string };
/** Counts of 5, 4, 3, 2 and 1 star reviews, in that order. */
export type ProductRatingDistribution = [number, number, number, number, number];
export type ProductReviewSummary = {
  /** False until the admin switch is on and the reviews migration has run; the page then hides the section. */
  available: boolean;
  averageRating: number | null;
  ratingCount: number;
  distribution: ProductRatingDistribution;
  reviews: ProductReview[];
  myReview: ProductReview | null;
  /** A delivered order of this product the signed-in customer can review, if any. */
  eligibleOrderId: string | null;
};
export type SavedProductState = { available: boolean; saved: boolean };
