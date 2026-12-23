"use client";

import type { ClarionComment, ClarionCommentPolicy, ClarionEngagement, ClarionEntityType } from "@peebee/shared";
import { friendlyErrorMessage } from "@peebee/shared";
import { BadgeCheck, Globe, HandCoins, HandHeart, Heart, Lock, MessageCircle, PenLine, SendHorizontal, Share2, UsersRound, X, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { api } from "../../lib/api";
import { reviewAge } from "../../lib/dish-feedback-demo";
import { subscribePracticeClarion } from "../../lib/practice/clarion-engagement";
import { isCustomerUiPractice } from "../../lib/practice/mode";
import "../food/dish-cart-reviews.css";
import "./clarion-engagement.css";

/** The kinds of Clarion call. Each names its own action-takers for comments. */
export type ClarionKind = "campaign" | "project" | "petition" | "group" | "circle";

type KindMeta = { rule: string; ruleSub: string; badge: string; cta: string; icon: LucideIcon };
export const CLARION_KIND_META: Record<ClarionKind, KindMeta> = {
  campaign: { rule: "Donors only", ruleSub: "Only people who donated", badge: "Donated", cta: "Donate to comment", icon: HandHeart },
  project: { rule: "Contributors only", ruleSub: "Only people who contributed", badge: "Contributor", cta: "Contribute to comment", icon: HandCoins },
  petition: { rule: "Signers only", ruleSub: "Only people who signed", badge: "Signed", cta: "Sign to comment", icon: PenLine },
  group: { rule: "Members only", ruleSub: "Only people who joined", badge: "Member", cta: "Join to comment", icon: UsersRound },
  circle: { rule: "Contributors only", ruleSub: "Only members who bought shares", badge: "Contributor", cta: "Contribute to comment", icon: HandCoins },
};

const BADGE_ICON: Record<string, LucideIcon> = { Donated: Heart, Contributor: HandCoins, Signed: PenLine, Member: UsersRound };
const count = (n: number) => n.toLocaleString("en-UG");
const absolute = (url: string) => (/^https?:\/\//i.test(url) ? url : new URL(url, window.location.origin).toString());

export type ShareInfo = { url: string; title: string; text: string };
/** Use the same OS share and clipboard fallback on all Clarion details. */
export async function shareClarionLink(info: ShareInfo): Promise<"shared" | "copied" | "cancelled" | "unavailable"> {
  const data = { title: info.title, text: info.text, url: absolute(info.url) };
  if (typeof navigator.share === "function" && (!navigator.canShare || navigator.canShare(data))) {
    try { await navigator.share(data); return "shared"; }
    catch (err) { if (err instanceof DOMException && err.name === "AbortError") return "cancelled"; }
  }
  try { await navigator.clipboard.writeText(data.url); return "copied"; }
  catch { return "unavailable"; }
}

export type PostResult = { ok: true } | { ok: false; code: string; message: string };

/**
 * Likes, shares and comments for one Clarion call, through /v1/clarion/engagement. Practice answers the same
 * calls in memory, so the screens behave the same in both modes.
 */
export function useClarionEngagement(type: ClarionEntityType, id: string | null | undefined) {
  const [engagement, setEngagement] = useState<ClarionEngagement | null>(null);
  const [comments, setComments] = useState<ClarionComment[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const wantComments = useRef(false);
  const liking = useRef(false);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      setEngagement((await api.clarionEngagement(type, id)).engagement);
      setError(null);
    } catch (err) {
      setError(friendlyErrorMessage(err));
    }
  }, [type, id]);

  const loadComments = useCallback(async () => {
    if (!id) return;
    wantComments.current = true;
    try {
      setComments((await api.clarionComments(type, id)).comments);
      setError(null);
    } catch (err) {
      setError(friendlyErrorMessage(err));
    }
  }, [type, id]);

  useEffect(() => {
    if (!id) return;
    let active = true;
    api.clarionEngagement(type, id).then(
      (r) => { if (active) { setEngagement(r.engagement); setError(null); } },
      (err: unknown) => { if (active) setError(friendlyErrorMessage(err)); },
    );
    return () => { active = false; };
  }, [type, id]);
  // In practice, taking the call's action elsewhere on the screen unlocks comments straight away.
  useEffect(() => {
    if (!isCustomerUiPractice()) return;
    return subscribePracticeClarion(() => { void load(); if (wantComments.current) void loadComments(); });
  }, [load, loadComments]);

  const toggleLike = useCallback(async () => {
    if (!id || !engagement || liking.current) return;
    liking.current = true;
    const before = engagement;
    setEngagement({ ...before, liked: !before.liked, likes: Math.max(0, before.likes + (before.liked ? -1 : 1)) });
    try {
      const r = await api.toggleClarionLike(type, id);
      setEngagement((current) => (current ? { ...current, liked: r.liked, likes: r.likes } : current));
    } catch (err) {
      setEngagement(before);
      setError(friendlyErrorMessage(err));
    } finally {
      liking.current = false;
    }
  }, [type, id, engagement]);

  const share = useCallback(async (info: ShareInfo) => {
    if (!id) return;
    const result = await shareClarionLink(info);
    if (result === "cancelled" || result === "unavailable") return;
    if (result === "copied") { setCopied(true); window.setTimeout(() => setCopied(false), 1800); }
    try {
      const r = await api.recordClarionShare(type, id);
      setEngagement((current) => (current ? { ...current, shares: r.shares } : current));
    } catch { /* the share itself went through */ }
  }, [type, id]);

  const post = useCallback(async (body: string): Promise<PostResult> => {
    if (!id) return { ok: false, code: "missing", message: "" };
    try {
      const r = await api.postClarionComment(type, id, body);
      setComments((current) => [r.comment, ...(current ?? []).filter((c) => c.id !== r.comment.id)]);
      setEngagement((current) => (current ? { ...current, comments: r.comments } : current));
      return { ok: true };
    } catch (err) {
      const code = String((err as { code?: string; error?: string })?.code ?? (err as { error?: string })?.error ?? "");
      if (/supporters_only/.test(code) || /supporters_only|Only supporters/i.test(String((err as Error)?.message ?? ""))) {
        void load();
        return { ok: false, code: "comments_supporters_only", message: "Only supporters can comment on this call." };
      }
      return { ok: false, code: code || "failed", message: friendlyErrorMessage(err) };
    }
  }, [type, id, load]);

  return { engagement, comments, error, copied, load, loadComments, toggleLike, share, post };
}

export type EngagementState = ReturnType<typeof useClarionEngagement>;

/** Like, Comment and Share: three equal buttons above the call's latest update. */
export function ClarionActionRow({ state, onComments, onShare, onSignIn }: {
  state: EngagementState;
  onComments: () => void;
  onShare?: () => void;
  onSignIn?: () => void;
}) {
  const e = state.engagement;
  const liked = !!e?.liked;
  return (
    <div className="clr-eng-actions" role="group" aria-label={onShare ? "Like, comment and share" : "Like and comment"} style={onShare ? undefined : { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
      <button type="button" className="clr-eng-act" aria-pressed={liked} aria-label={`Like, ${count(e?.likes ?? 0)}`} disabled={!e}
        onClick={() => { if (e && !e.signedIn && onSignIn) onSignIn(); else void state.toggleLike(); }}>
        <Heart aria-hidden /><span>{count(e?.likes ?? 0)}</span>
      </button>
      <button type="button" className="clr-eng-act" aria-haspopup="dialog" aria-label={`Comments, ${count(e?.comments ?? 0)}`} onClick={onComments}>
        <MessageCircle aria-hidden /><span>{count(e?.comments ?? 0)}</span>
      </button>
      {onShare && <button type="button" className="clr-eng-act" aria-label={state.copied ? "Link copied" : "Share"} onClick={onShare}>
        <Share2 aria-hidden /><span>{state.copied ? "Copied" : "Share"}</span>
      </button>}
    </div>
  );
}

function CommentCard({ comment }: { comment: ClarionComment }) {
  const BadgeIcon = comment.badge ? BADGE_ICON[comment.badge] ?? Heart : null;
  return (
    <article className="clr-eng-card">
      <div className="clr-eng-card__top">
        <span className="clr-eng-card__av" aria-hidden>{comment.authorName.slice(0, 1).toUpperCase()}</span>
        <div className="clr-eng-card__who">
          <strong>
            <span className="clr-eng-card__name">{comment.authorName}</span>
            {comment.creator && <span className="clr-eng-pill"><BadgeCheck aria-hidden />Organizer</span>}
            {!comment.creator && comment.badge && BadgeIcon && <span className="clr-eng-pill"><BadgeIcon aria-hidden />{comment.badge}</span>}
          </strong>
          <span>{reviewAge(comment.createdAt)}</span>
        </div>
      </div>
      <p>{comment.body}</p>
    </article>
  );
}

/** Locks background scroll while a bottom sheet is open. */
function useSheetBodyLock(open: boolean) {
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [open]);
}

/**
 * The comments bottom sheet: pulls up smoothly from the bottom with scrim and handle, matching ClarionUpdatesSheet.
 * Comments are always readable. A call open to supporters only swaps the composer for its action button.
 */
export function ClarionCommentsDrawer({ open, onClose, title, kind, state, onAction, onSignIn, side = false, hideShares = false }: {
  /** Slide in from the right (Circles), like the dish reviews drawer, instead of rising as a bottom sheet. */
  side?: boolean;
  /** Private items are never shared publicly, so the Shares stat is left out. */
  hideShares?: boolean;
  open: boolean;
  onClose: () => void;
  title: string;
  kind: ClarionKind;
  state: EngagementState;
  /** Take the call's action (donate, sign, join, contribute) from the locked composer. */
  onAction?: () => void;
  onSignIn?: () => void;
}) {
  const meta = CLARION_KIND_META[kind];
  const ActionIcon = meta.icon;
  const { engagement: e, comments, error, loadComments, post } = state;
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useSheetBodyLock(open);

  useEffect(() => {
    if (!open) return;
    void loadComments();
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, loadComments]);

  const restricted = e?.commentPolicy === "supporters_only";
  const locked = !!e && e.signedIn && !e.canComment;
  const signedOut = !!e && !e.signedIn;
  const hasText = text.trim().length > 0;
  const sendActive = hasText && !sending && !!e?.canComment;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (signedOut) { onSignIn?.(); return; }
    if (!sendActive) return;
    setSending(true);
    setNotice(null);
    const r = await post(text.trim());
    setSending(false);
    if (r.ok) setText("");
    else setNotice(r.message);
  }

  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <>
      <div className="clr-eng-scrim" onClick={onClose} aria-hidden />
      <aside className={side ? "clr-eng-sheet clr-eng-sheet--side" : "clr-eng-sheet"} role="dialog" aria-modal="true" aria-label={`Comments for ${title}`}>
        {!side && <span className="clr-eng-handle" aria-hidden />}
        <div className="clr-eng-sheet__head">
          <div className="clr-eng-sheet__tx">
            <div className="clr-eng-titlerow">
              <h2 className="clr-eng-sheet__title">Comments</h2>
              <span className="clr-eng-count">{count(e?.comments ?? 0)}</span>
            </div>
            <p className="clr-eng-sheet__sub">{title}</p>
          </div>
          <button ref={closeRef} type="button" className="clr-eng-close" aria-label="Close comments" onClick={onClose}>
            <X size={20} aria-hidden />
          </button>
        </div>
        <div className="clr-eng-sheet__scroll">
          {restricted && <span className="clr-eng-rule"><Lock aria-hidden />{meta.rule}</span>}
          <div className="dish-rv-stats" style={hideShares ? { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" } : undefined}>
            <div className="dish-rv-stat"><Heart size={20} aria-hidden className="clr-eng-fill" /><b>{count(e?.likes ?? 0)}</b><span>Likes</span></div>
            <div className="dish-rv-stat"><MessageCircle size={20} aria-hidden /><b>{count(e?.comments ?? 0)}</b><span>Comments</span></div>
            {!hideShares && <div className="dish-rv-stat"><Share2 size={20} aria-hidden /><b>{count(e?.shares ?? 0)}</b><span>Shares</span></div>}
          </div>
          {!comments && !error && <div className="dish-rv-loading" role="status" aria-label="Loading comments"><span /><span /><span /></div>}
          {error && <p className="dish-rv-error" role="alert">{error}<button type="button" onClick={() => void loadComments()}>Retry</button></p>}
          {comments && (
            <div className="dish-rv-list">
              {comments.map((comment) => <CommentCard key={comment.id} comment={comment} />)}
              {comments.length === 0 && <p className="dish-rv-empty">No comments yet</p>}
            </div>
          )}
        </div>
        <div className="clr-eng-fade" aria-hidden />
        <div className="clr-eng-dock">
          {notice && <p className="clr-eng-notice" role="status">{notice}</p>}
          {locked ? (
            <div className="clr-eng-locked">
              <span className="clr-eng-lock" aria-label={meta.rule}><Lock aria-hidden /></span>
              <button type="button" className="clr-eng-cta" onClick={() => { onClose(); onAction?.(); }}><ActionIcon aria-hidden />{meta.cta}</button>
            </div>
          ) : signedOut ? (
            <div className="clr-eng-locked">
              <span className="clr-eng-lock" aria-hidden><Lock aria-hidden /></span>
              <button type="button" className="clr-eng-cta" onClick={() => onSignIn?.()}>Sign in to comment</button>
            </div>
          ) : (
            <form className="clr-eng-field" onSubmit={submit}>
              <input className="clr-eng-input" value={text} maxLength={1000} placeholder="Write a comment…" aria-label="Write a comment" enterKeyHint="send" onChange={(event) => setText(event.target.value)} />
              <button type="submit" className="clr-eng-send" aria-label="Post comment" aria-disabled={!sendActive} data-active={sendActive ? "true" : undefined}>
                <SendHorizontal aria-hidden />
              </button>
            </form>
          )}
        </div>
      </aside>
    </>,
    document.body,
  );
}

/** Creator setting: who can comment. Two stacked choice cards; the gold border shows the choice. */
export function ClarionCommentRules({ kind, value, onChange }: { kind: ClarionKind; value: ClarionCommentPolicy; onChange: (value: ClarionCommentPolicy) => void }) {
  const meta = CLARION_KIND_META[kind];
  const Icon = meta.icon;
  return (
    <div className="clr-panel space-y-3">
      <p className="clr-label-text" id="clr-who-comment"><MessageCircle size={18} aria-hidden /> Who can comment?</p>
      <div className="clr-eng-who" role="radiogroup" aria-labelledby="clr-who-comment">
        <button type="button" className="clr-eng-choice" role="radio" aria-checked={value === "public"} onClick={() => onChange("public")}>
          <span className="clr-eng-chip"><Globe aria-hidden /></span>
          <span className="clr-eng-tx"><b>Anyone on Peebee</b><small>Any signed-in Peebee user</small></span>
        </button>
        <button type="button" className="clr-eng-choice" role="radio" aria-checked={value === "supporters_only"} onClick={() => onChange("supporters_only")}>
          <span className="clr-eng-chip"><Icon aria-hidden /></span>
          <span className="clr-eng-tx"><b>{meta.rule}</b><small>{meta.ruleSub}</small></span>
        </button>
      </div>
    </div>
  );
}

/** The whole set for one call: the action row plus its drawer. */
export function ClarionEngagementBar({ type, id, kind, title, share, onAction, onSignIn, side, hideShares }: {
  side?: boolean;
  hideShares?: boolean;
  type: ClarionEntityType;
  id: string;
  kind: ClarionKind;
  title: string;
  share?: ShareInfo;
  onAction?: () => void;
  onSignIn?: () => void;
}) {
  const state = useClarionEngagement(type, id);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <ClarionActionRow state={state} onComments={() => setOpen(true)} onShare={share ? () => void state.share(share) : undefined} onSignIn={onSignIn} />
      <ClarionCommentsDrawer open={open} onClose={close} title={title} kind={kind} state={state} onAction={onAction} onSignIn={onSignIn} side={side} hideShares={hideShares} />
    </>
  );
}
