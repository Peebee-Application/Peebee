"use client";

import type { FoodItemFeedback, FoodItemReactionKind } from "@peebee/shared";
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { demoFoodItemFeedback } from "../../lib/dish-feedback-demo";
import { isCustomerUiPractice } from "../../lib/practice/mode";

export type DishFeedbackState = {
  feedback: FoodItemFeedback | null;
  error: string | null;
  reload: () => void;
  toggle: (kind: FoodItemReactionKind) => void;
  /** Posts (or updates) this customer's review. Resolves false with `error` set when it fails. */
  post: (input: { rating: number; comment: string }) => Promise<boolean>;
};

/**
 * Reviews, likes and recommends for one dish. Practice and demo dishes use local data only and never call
 * the real write endpoints.
 */
export function useDishFeedback(restaurantId: string, itemId: string, isDemo: boolean, enabled = true): DishFeedbackState {
  const [loaded, setLoaded] = useState<{ itemId: string; feedback: FoodItemFeedback } | null>(null);
  const [failure, setFailure] = useState<{ itemId: string; message: string } | null>(null);
  const [revision, setRevision] = useState(0);
  const isLocal = isDemo || isCustomerUiPractice();
  const feedback = loaded?.itemId === itemId ? loaded.feedback : isLocal ? demoFoodItemFeedback(itemId) : null;
  const error = failure?.itemId === itemId ? failure.message : null;
  const setError = useCallback((message: string | null) => setFailure(message ? { itemId, message } : null), [itemId]);

  useEffect(() => {
    if (!enabled || isLocal) return;
    let alive = true;
    api.foodItemFeedback(restaurantId, itemId)
      .then((result) => { if (alive) { setLoaded({ itemId, feedback: result }); setFailure(null); } })
      .catch((err) => { if (alive) setFailure({ itemId, message: errorMessage(err) }); });
    return () => { alive = false; };
  }, [enabled, isLocal, restaurantId, itemId, revision]);

  const reload = useCallback(() => setRevision((n) => n + 1), []);

  const toggle = useCallback((kind: FoodItemReactionKind) => {
    if (!feedback) return;
    const on = !feedback.myReactions[kind];
    const countKey = kind === "like" ? "likeCount" : "recommendCount";
    const optimistic: FoodItemFeedback = { ...feedback, [countKey]: Math.max(0, feedback[countKey] + (on ? 1 : -1)), myReactions: { ...feedback.myReactions, [kind]: on } };
    setLoaded({ itemId, feedback: optimistic });
    if (isLocal) return;
    api.setFoodItemReaction(restaurantId, itemId, kind, on)
      .then((state) => setLoaded((current) => current?.itemId === itemId ? { itemId, feedback: { ...current.feedback, likeCount: state.likeCount, recommendCount: state.recommendCount, myReactions: state.myReactions } } : current))
      .catch((err) => { setLoaded({ itemId, feedback }); setError(errorMessage(err)); });
  }, [feedback, isLocal, restaurantId, itemId, setError]);

  const post = useCallback(async ({ rating, comment }: { rating: number; comment: string }) => {
    if (!feedback?.canReview || !feedback.eligibleOrderId) return false;
    setError(null);
    if (isLocal) {
      const mine = { id: `demo-mine-${itemId}`, authorName: "You", rating, comment, recommended: feedback.myReactions.recommend, createdAt: new Date().toISOString() };
      const hadReview = !!feedback.myReview;
      setLoaded({ itemId, feedback: { ...feedback, myReview: mine, ratingCount: feedback.ratingCount + (hadReview ? 0 : 1), reviews: [mine, ...feedback.reviews.filter((r) => r.id !== mine.id)] } });
      return true;
    }
    try {
      await api.saveFoodItemReview(restaurantId, itemId, { orderId: feedback.eligibleOrderId, rating, comment, recommended: feedback.myReactions.recommend });
      reload();
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    }
  }, [feedback, isLocal, restaurantId, itemId, reload, setError]);

  return { feedback, error, reload, toggle, post };
}
