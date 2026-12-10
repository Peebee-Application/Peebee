"use client";

import type { FoodItemFeedback, FoodItemReview, ProductReviewSummary } from "@peebee/shared";
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "./api";
import { demoFoodItemFeedback } from "./dish-feedback-demo";
import { isCustomerUiPractice } from "./practice/mode";
import type { DishFeedbackState } from "../components/food/useDishFeedback";

const toReview = (r: ProductReviewSummary["reviews"][number]): FoodItemReview => ({ id: r.id, rating: r.rating, comment: r.comment, recommended: false, authorName: r.authorName, createdAt: r.createdAt });

/** Maps the Buy product reviews API onto the dish reviews drawer's shape. Products have no likes, recommends or order counts yet. */
export function productFeedbackFromSummary(summary: ProductReviewSummary): FoodItemFeedback {
  return {
    available: summary.available,
    averageRating: summary.averageRating,
    ratingCount: summary.ratingCount,
    orderCount: 0,
    likeCount: 0,
    recommendCount: 0,
    myReactions: { like: false, recommend: false },
    reviews: summary.reviews.map(toReview),
    myReview: summary.myReview ? toReview(summary.myReview) : null,
    eligibleOrderId: summary.eligibleOrderId,
    canReview: !!summary.eligibleOrderId,
  };
}

/**
 * Reviews for one Buy product, from GET /v1/marketplace/products/:id/reviews (store_product_reviews, migration 0189).
 * Posting uses PUT /v1/marketplace/products/:id/review (delivered-order gated). Practice mode shows local sample reviews.
 */
export function useProductFeedback(productId: string): DishFeedbackState {
  const isLocal = isCustomerUiPractice();
  const [loaded, setLoaded] = useState<{ id: string; feedback: FoodItemFeedback } | null>(null);
  const [failure, setFailure] = useState<{ id: string; message: string } | null>(null);
  const [revision, setRevision] = useState(0);
  const feedback = loaded?.id === productId ? loaded.feedback : isLocal ? demoFoodItemFeedback(productId) : null;
  const error = failure?.id === productId ? failure.message : null;

  useEffect(() => {
    if (isLocal || !productId) return;
    let live = true;
    api.getProductReviews(productId)
      .then((s) => { if (live) { setLoaded({ id: productId, feedback: productFeedbackFromSummary(s) }); setFailure(null); } })
      .catch((err) => { if (live) setFailure({ id: productId, message: errorMessage(err) }); });
    return () => { live = false; };
  }, [isLocal, productId, revision]);

  const reload = useCallback(() => setRevision((n) => n + 1), []);

  const post = useCallback(async ({ rating, comment }: { rating: number; comment: string }) => {
    if (!feedback?.canReview || !feedback.eligibleOrderId) return false;
    if (isLocal) {
      const mine: FoodItemReview = { id: `demo-mine-${productId}`, authorName: "You", rating, comment, recommended: false, createdAt: new Date().toISOString() };
      const had = !!feedback.myReview;
      setLoaded({ id: productId, feedback: { ...feedback, myReview: mine, ratingCount: feedback.ratingCount + (had ? 0 : 1), reviews: [mine, ...feedback.reviews.filter((r) => r.id !== mine.id)] } });
      return true;
    }
    try {
      await api.saveProductReview(productId, { orderId: feedback.eligibleOrderId, rating, comment });
      reload();
      return true;
    } catch (err) {
      setFailure({ id: productId, message: errorMessage(err) });
      return false;
    }
  }, [feedback, isLocal, productId, reload]);

  // Products have no like/recommend reactions (no table or endpoint); the drawer hides those controls for products.
  const toggle = useCallback(() => {}, []);
  return { feedback, error, reload, toggle, post };
}
