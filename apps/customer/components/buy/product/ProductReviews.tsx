"use client";

import type { ProductReviewSummary } from "@peebee/shared";
import { BadgeCheck, Star } from "lucide-react";
import { useState } from "react";
import { api, errorMessage } from "../../../lib/api";

function Stars({ value, size = 16 }: { value: number; size?: number }) {
  return (
    <span className="pdp-stars" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((n) => <Star key={n} size={size} strokeWidth={1.75} fill={value >= n - 0.25 ? "currentColor" : "none"} />)}
    </span>
  );
}

function when(iso: string): string {
  const t = Date.parse(iso.includes("T") ? iso : `${iso.replace(" ", "T")}Z`);
  if (!Number.isFinite(t)) return "";
  const days = Math.floor((Date.now() - t) / 86_400_000);
  if (days < 1) return "Today";
  if (days < 2) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  if (days < 30) return `${Math.floor(days / 7)} week${days < 14 ? "" : "s"} ago`;
  return new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** Verified product reviews, following the DishReviews pattern. Renders nothing until there is real data
 * (a review, or a delivered order the shopper can review), so the page never shows an empty shell. */
export function ProductReviews({ productId, summary, onSaved }: { productId: string; summary: ProductReviewSummary | null; onSaved: () => Promise<void> }) {
  const [rating, setRating] = useState(summary?.myReview?.rating ?? 0);
  const [comment, setComment] = useState(summary?.myReview?.comment ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  if (!summary?.available) return null;
  if (summary.ratingCount === 0 && !summary.eligibleOrderId) return null;

  async function save() {
    if (!summary?.eligibleOrderId || rating === 0) return;
    setBusy(true);
    setError(null);
    try {
      await api.saveProductReview(productId, { orderId: summary.eligibleOrderId, rating, comment: comment.trim() || undefined });
      await onSaved();
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const max = Math.max(1, ...summary.distribution);
  return (
    <section id="reviews" className="pdp-sec" aria-labelledby="pdp-reviews-h">
      <div className="pdp-sec-h"><h2 id="pdp-reviews-h">Reviews</h2></div>
      {summary.ratingCount > 0 && summary.averageRating != null && (
        <div className="pdp-card pdp-sum">
          <div>
            <p className="pdp-sum__big">{summary.averageRating.toFixed(1)}</p>
            <Stars value={summary.averageRating} />
            <small>{summary.ratingCount} {summary.ratingCount === 1 ? "review" : "reviews"}</small>
          </div>
          <div className="pdp-bars" aria-label="Ratings breakdown">
            {summary.distribution.map((count, i) => (
              <div key={i} className="pdp-bar">
                <span>{5 - i}</span>
                <i aria-hidden="true"><u style={{ width: `${(count / max) * 100}%` }} /></i>
                <span className="sr-only">{`${5 - i} stars: ${count}`}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {summary.eligibleOrderId && (
        <div className="pdp-card pdp-rv pdp-rv-form">
          <h3>{summary.myReview ? "Update your review" : "You bought this. How was it?"}</h3>
          <div role="radiogroup" aria-label="Your rating" className="pdp-rate">
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n === 1 ? "" : "s"}`} disabled={busy} onClick={() => { setRating(n); setSaved(false); }}>
                <Star size={26} strokeWidth={1.75} fill={rating >= n ? "currentColor" : "none"} />
              </button>
            ))}
          </div>
          <textarea className="field-box pdp-textarea" aria-label="Your review" placeholder="What did you like, or not?" maxLength={2000} value={comment} disabled={busy} onChange={(e) => { setComment(e.target.value); setSaved(false); }} />
          <p className="pdp-fine">Your first name appears with your review.</p>
          <button type="button" className="pdp-cta pdp-cta--small" disabled={busy || rating === 0} onClick={() => void save()}>
            {busy ? "Saving…" : summary.myReview ? "Update review" : "Post review"}
          </button>
          {saved && <p role="status" className="pdp-fine">Thanks, your review is saved.</p>}
          {error && <p role="alert" className="pdp-fine pdp-error">{error}</p>}
        </div>
      )}
      {summary.reviews.map((review) => (
        <article key={review.id} className="pdp-card pdp-rv">
          <div className="pdp-rv__h">
            <span className="pdp-rv__av" aria-hidden="true">{review.authorName.charAt(0).toUpperCase()}</span>
            <div><strong>{review.authorName}</strong><small>{when(review.createdAt)}</small></div>
            <span className="pdp-rv__stars"><Stars value={review.rating} size={14} /><span className="sr-only">{review.rating} out of 5</span></span>
          </div>
          {review.comment && <p>{review.comment}</p>}
          <p className="pdp-rv__ver"><BadgeCheck size={15} strokeWidth={1.75} />Verified purchase</p>
        </article>
      ))}
      {summary.ratingCount > summary.reviews.length && <p className="pdp-fine">Showing the latest {summary.reviews.length} reviews.</p>}
    </section>
  );
}
