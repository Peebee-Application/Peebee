"use client";

import type { FoodItemReview } from "@peebee/shared";
import { BadgeCheck, Heart, Lock, SendHorizontal, ShoppingBag, Star, ThumbsUp, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { reviewAge } from "../../lib/dish-feedback-demo";
import type { DishFeedbackState } from "./useDishFeedback";
import "./dish-cart-reviews.css";

const compact = (n: number) => n.toLocaleString("en-UG");

function Stars({ value, size = 14, className = "" }: { value: number; size?: number; className?: string }) {
  return (
    <span className={`dish-rv-stars ${className}`} aria-label={`${value} out of 5 stars`} role="img">
      {[1, 2, 3, 4, 5].map((i) => <Star key={i} size={size} aria-hidden data-on={i <= Math.round(value) ? "true" : undefined} />)}
    </span>
  );
}

function ReviewCard({ review }: { review: FoodItemReview }) {
  return (
    <article className="dish-rv-card">
      <div className="dish-rv-card__top">
        <span className="dish-rv-card__avatar" aria-hidden>{review.authorName.slice(0, 1).toUpperCase()}</span>
        <div className="dish-rv-card__who">
          <strong>{review.authorName}<BadgeCheck size={15} aria-label="Verified order" /></strong>
          <span>{reviewAge(review.createdAt)}</span>
        </div>
        <Stars value={review.rating} />
      </div>
      {review.comment && <p>{review.comment}</p>}
    </article>
  );
}

/**
 * The dish reviews drawer. The dish page slides left to uncover it (the page owns that push); this is the
 * panel underneath: stats, Like / Recommend, the reviews and a chat-style composer docked at the bottom.
 * Anyone can type, but only a customer who has received this dish can post.
 */
export function DishReviewsDrawer({ open, itemName, state, onClose, reactions = true, noun = "dish" }: {
  open: boolean;
  itemName: string;
  state: DishFeedbackState;
  onClose: () => void;
  /** Buy products have no likes or recommends yet: hide the Orders / Likes / Recommends tiles and the Like / Recommend pair. */
  reactions?: boolean;
  /** What the locked composer says to order ("Order this dish…" / "Order this item…"). */
  noun?: "dish" | "item";
}) {
  const { feedback, error, toggle, post, reload } = state;
  const [text, setText] = useState("");
  const [rating, setRating] = useState(0);
  const [hint, setHint] = useState(false);
  const [needStars, setNeedStars] = useState(false);
  const [sending, setSending] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const canReview = !!feedback?.canReview;
  const hasText = text.trim().length > 0;
  const sendActive = canReview && hasText && !sending;
  const showHint = !canReview && (hint || hasText);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!needStars) return;
    const timeout = window.setTimeout(() => setNeedStars(false), 900);
    return () => window.clearTimeout(timeout);
  }, [needStars]);

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!canReview) { setHint(true); return; }
    if (!hasText || sending) return;
    const stars = rating || feedback?.myReview?.rating || 0;
    if (!stars) { setNeedStars(true); return; }
    setSending(true);
    const ok = await post({ rating: stars, comment: text.trim() });
    setSending(false);
    if (ok) { setText(""); setRating(0); }
  }

  if (typeof document === "undefined") return null;
  const shownRating = rating || feedback?.myReview?.rating || 0;
  return createPortal(
    <div className="dish-push-clip dish-push-clip--side">
    <aside className="dish-rv-drawer" data-open={open ? "true" : undefined} role="dialog" aria-modal="true" aria-label={`Reviews for ${itemName}`} aria-hidden={!open} inert={!open}>
      <div className="dish-rv-drawer__head">
        <button ref={closeRef} type="button" className="dish-rv-close" aria-label="Close reviews" onClick={onClose}><X size={22} aria-hidden /></button>
      </div>
      <div className="dish-rv-drawer__scroll">
        <h2 className="dish-rv-title">Reviews</h2>
        <p className="dish-rv-dish">{itemName}</p>
        {!feedback && !error && <div className="dish-rv-loading" role="status" aria-label="Loading reviews"><span /><span /><span /></div>}
        {error && !feedback && (
          <p className="dish-rv-error" role="alert">{error}<button type="button" onClick={reload}>Retry</button></p>
        )}
        {feedback && (
          <>
            <div className="dish-rv-score">
              <b>{feedback.averageRating != null ? feedback.averageRating.toFixed(1) : "New"}</b>
              <div>
                <Stars value={feedback.averageRating ?? 0} />
                <small>{compact(feedback.ratingCount)} {feedback.ratingCount === 1 ? "rating" : "ratings"}</small>
              </div>
            </div>
            {reactions && <div className="dish-rv-stats">
              <div className="dish-rv-stat"><ShoppingBag size={20} aria-hidden /><b>{compact(feedback.orderCount)}</b><span>Orders</span></div>
              <div className="dish-rv-stat"><Heart size={20} aria-hidden /><b>{compact(feedback.likeCount)}</b><span>Likes</span></div>
              <div className="dish-rv-stat"><ThumbsUp size={20} aria-hidden /><b>{compact(feedback.recommendCount)}</b><span>Recommends</span></div>
            </div>}
            {reactions && <div className="dish-rv-pair">
              <button type="button" className="dish-rv-toggle" aria-pressed={feedback.myReactions.like} onClick={() => toggle("like")}><Heart size={20} aria-hidden />Like</button>
              <button type="button" className="dish-rv-toggle" aria-pressed={feedback.myReactions.recommend} onClick={() => toggle("recommend")}><ThumbsUp size={20} aria-hidden />Recommend</button>
            </div>}
            {error && <p className="dish-rv-error" role="alert">{error}</p>}
            <div className="dish-rv-list">
              {feedback.reviews.map((review) => <ReviewCard key={review.id} review={review} />)}
              {feedback.reviews.length === 0 && <p className="dish-rv-empty">No reviews yet</p>}
            </div>
          </>
        )}
      </div>
      <div className="dish-rv-fade" aria-hidden />
      <form className="dish-rv-dock" onSubmit={submit}>
        <div className="dish-rv-field field-box" data-state={hasText ? (canReview ? "typing" : "locked") : undefined}>
          <div className="dish-rv-field__col">
            <div className="dish-rv-field__top">
              <span className="dish-rv-rate" role="radiogroup" aria-label="Your rating" data-attention={needStars ? "true" : undefined}>
                {[1, 2, 3, 4, 5].map((value) => (
                  <button key={value} type="button" role="radio" aria-checked={shownRating === value} aria-label={`${value} star${value === 1 ? "" : "s"}`} onClick={() => { if (!canReview) { setHint(true); return; } setRating(value); }}>
                    <Star size={16} aria-hidden data-on={value <= shownRating ? "true" : undefined} />
                  </button>
                ))}
              </span>
              {showHint && <span className="dish-rv-hint" role="status"><Lock size={13} aria-hidden />Order to post</span>}
            </div>
            <input
              className="dish-rv-input"
              value={text}
              maxLength={2000}
              placeholder="Write a review…"
              aria-label="Write a review"
              enterKeyHint="send"
              onChange={(event) => setText(event.target.value)}
            />
          </div>
          <button type="submit" className="dish-rv-send" aria-label={canReview ? "Post review" : `Order this ${noun} to post a review`} aria-disabled={!sendActive} data-active={sendActive ? "true" : undefined}>
            <SendHorizontal size={24} aria-hidden />
          </button>
        </div>
      </form>
    </aside>
    </div>,
    document.body,
  );
}

/** The header button that opens the drawer: a gold star and the dish rating. */
export function DishReviewsButton({ rating, open, onClick }: { rating: number | null | undefined; open: boolean; onClick: () => void }) {
  return (
    <button type="button" className="menu-item-cart-trigger dish-rv-trigger" aria-label={rating != null ? `Reviews, rated ${rating.toFixed(1)}` : "Reviews"} aria-haspopup="dialog" aria-expanded={open} onClick={onClick}>
      <Star size={20} aria-hidden />
      {rating != null && <span>{rating.toFixed(1)}</span>}
    </button>
  );
}
