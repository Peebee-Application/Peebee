import type { FoodItemFeedback, FoodItemReview } from "@peebee/shared";

/**
 * Practice and demo dishes never touch the real review endpoints. Each dish gets steady, believable
 * numbers from its id, so the reviews drawer looks the same every visit. The practice customer has
 * "ordered before" the first and sixth dish of each demo kitchen (for example Chicken pilau and Beef
 * samosas at Lakeview), so both the can-review and the order-first states can be tried.
 */
const PAST_ORDER = /-item-(1|6)$/;

const SAMPLE_REVIEWS: Array<Omit<FoodItemReview, "id" | "createdAt"> & { daysAgo: number }> = [
  { authorName: "Amina", rating: 5, comment: "Perfect. Nicely spiced and it arrived hot.", recommended: true, daysAgo: 0 },
  { authorName: "Brian", rating: 4, comment: "Big portion. I would add extra sauce next time.", recommended: true, daysAgo: 3 },
  { authorName: "Sarah", rating: 5, comment: "Best in town, and fast delivery too.", recommended: true, daysAgo: 14 },
  { authorName: "David", rating: 4, comment: "Tasty and filling.", recommended: false, daysAgo: 31 },
  { authorName: "Grace", rating: 5, comment: "Fresh every single time.", recommended: true, daysAgo: 45 },
];

function seed(id: string): number {
  let hash = 0;
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return hash;
}

export function demoCanReview(itemId: string): boolean {
  return PAST_ORDER.test(itemId);
}

export function demoFoodItemFeedback(itemId: string, now = Date.now()): FoodItemFeedback {
  const n = seed(itemId);
  const ratingCount = 60 + (n % 120);
  const orderCount = ratingCount * 9 + (n % 97);
  const likeCount = Math.round(orderCount * 0.72);
  const recommendCount = Math.round(likeCount * 0.86);
  const averageRating = 4.4 + ((n >>> 3) % 5) / 10;
  const start = n % SAMPLE_REVIEWS.length;
  const reviews = Array.from({ length: 4 }, (_, i) => SAMPLE_REVIEWS[(start + i) % SAMPLE_REVIEWS.length])
    .sort((a, b) => a.daysAgo - b.daysAgo)
    .map((r, i) => ({ id: `demo-review-${itemId}-${i}`, authorName: r.authorName, rating: r.rating, comment: r.comment, recommended: r.recommended, createdAt: new Date(now - r.daysAgo * 86_400_000).toISOString() }));
  const canReview = demoCanReview(itemId);
  return {
    available: true,
    averageRating: Math.round(averageRating * 10) / 10,
    ratingCount,
    orderCount,
    likeCount,
    recommendCount,
    myReactions: { like: false, recommend: false },
    reviews,
    myReview: null,
    eligibleOrderId: canReview ? `demo-order-${itemId}` : null,
    canReview,
  };
}

/** "Today", "3 days ago", "2 weeks ago", "1 month ago". */
export function reviewAge(createdAt: string, now = Date.now()): string {
  const iso = /[zZ]|[+-]\d\d:?\d\d$/.test(createdAt) ? createdAt : `${createdAt.replace(" ", "T")}Z`;
  const days = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 86_400_000));
  if (!Number.isFinite(days) || days === 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  if (days < 30) { const w = Math.floor(days / 7); return `${w} week${w === 1 ? "" : "s"} ago`; }
  if (days < 365) { const m = Math.floor(days / 30); return `${m} month${m === 1 ? "" : "s"} ago`; }
  const y = Math.floor(days / 365);
  return `${y} year${y === 1 ? "" : "s"} ago`;
}
