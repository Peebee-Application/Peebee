"use client";

import { donationCountLabel } from "../../lib/fundraiser-count";

/* eslint-disable @next/next/no-img-element */
import type { CauseView } from "@peebee/shared";
import {
  ArrowUpDown,
  Bell,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Expand,
  Flag,
  HandCoins,
  Heart,
  HeartHandshake,
  MapPin,
  MessageCircle,
  SendHorizontal,
  Share2,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { timeAgo, ugx } from "../../lib/channels";
import { reviewAge } from "../../lib/dish-feedback-demo";
import type { EngagementState } from "./ClarionEngagement";
import { shortDate, useClarionUpdates, type UpdatesSource } from "./ClarionUpdates";
import type { ProjectDetailModel } from "./ClarionProjectDetail";

type SupporterFilter = "recent" | "top" | "repeat" | "order" | "alpha";

const initialsOf = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("") || "A";

/** Shared In-Page Updates & Comments Tabbed Card for Desktop & Tablet */
function DesktopEngagementTabs({
  updatesSource,
  fallbackUpdates,
  engagement,
  onSignIn,
  onAction,
  actionLabel,
}: {
  updatesSource: UpdatesSource;
  fallbackUpdates?: Array<{ id: string; body: string; createdAt: string }>;
  engagement: EngagementState;
  onSignIn?: () => void;
  onAction?: () => void;
  actionLabel: string;
}) {
  const [tab, setTab] = useState<"updates" | "comments">("updates");
  const updates = useClarionUpdates(updatesSource);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (tab === "comments" && engagement.comments === null) {
      void engagement.loadComments();
    }
  }, [tab, engagement]);

  const e = engagement.engagement;
  const liked = !!e?.liked;
  const locked = !!e && e.signedIn && !e.canComment;
  const signedOut = !!e && !e.signedIn;
  const totalUpdates = updates.updates.length || (fallbackUpdates?.length ?? 0);

  async function submitComment(ev: FormEvent) {
    ev.preventDefault();
    if (signedOut) {
      onSignIn?.();
      return;
    }
    if (!text.trim() || sending || !e?.canComment) return;
    setSending(true);
    setNotice(null);
    const res = await engagement.post(text.trim());
    setSending(false);
    if (res.ok) setText("");
    else setNotice(res.message);
  }

  return (
    <section className="overflow-hidden rounded-[28px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[rgba(10,10,10,0.13)] px-6 py-4 dark:border-white/[0.055]">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTab("updates")}
            className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-extrabold transition ${
              tab === "updates" ? "bg-[#C9A227] text-[#0A0A0A]" : "bg-[rgb(var(--surface-muted))] text-ink-500"
            }`}
          >
            <Bell size={14} aria-hidden />
            <span>Updates ({totalUpdates})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("comments")}
            className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-extrabold transition ${
              tab === "comments" ? "bg-[#C9A227] text-[#0A0A0A]" : "bg-[rgb(var(--surface-muted))] text-ink-500"
            }`}
          >
            <MessageCircle size={14} aria-hidden />
            <span>Comments ({e?.comments ?? 0})</span>
          </button>
        </div>

        <button
          type="button"
          disabled={!e}
          aria-pressed={liked}
          onClick={() => {
            if (e && !e.signedIn && onSignIn) onSignIn();
            else void engagement.toggleLike();
          }}
          className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-extrabold transition ${
            liked
              ? "border border-[#C9A227]/40 bg-[#C9A227]/15 text-[#C9A227]"
              : "bg-[rgb(var(--surface-muted))] text-ink-500"
          }`}
        >
          <Heart size={14} fill={liked ? "currentColor" : "none"} aria-hidden />
          <span>{(e?.likes ?? 0).toLocaleString("en-UG")} Likes</span>
        </button>
      </div>

      <div className="p-6">
        {tab === "updates" ? (
          <div className="space-y-3.5">
            {updates.status === "loading" && <p className="py-4 text-center text-sm text-ink-500">Loading updates…</p>}
            {updates.updates.length > 0 ? (
              updates.updates.map((u) => (
                <div key={u.id} className="space-y-1.5 rounded-2xl bg-[rgb(var(--surface-muted))] p-4">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-extrabold uppercase tracking-wider text-[#C9A227]">
                      {u.kind === "milestone" ? "Milestone" : u.kind === "gallery" ? "Photo Gallery" : "Update"}
                    </span>
                    <span className="text-ink-500">{shortDate(u.createdAt)}</span>
                  </div>
                  {(u.title || u.milestoneLabel) && (
                    <p className="text-[15px] font-extrabold text-ink">{u.title ?? u.milestoneLabel}</p>
                  )}
                  {(u.body || u.milestoneDetail) && (
                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink-500">{u.body ?? u.milestoneDetail}</p>
                  )}
                </div>
              ))
            ) : fallbackUpdates && fallbackUpdates.length > 0 ? (
              fallbackUpdates.map((u) => (
                <div key={u.id} className="space-y-1 rounded-2xl bg-[rgb(var(--surface-muted))] p-4">
                  <span className="text-xs font-semibold text-ink-500">{timeAgo(u.createdAt)} ago</span>
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">{u.body}</p>
                </div>
              ))
            ) : (
              updates.status !== "loading" && (
                <p className="py-4 text-center text-sm text-ink-500">No updates posted yet.</p>
              )
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {notice && <p className="rounded-xl bg-[#C9A227]/15 px-3 py-2 text-xs font-bold text-ink">{notice}</p>}
            {locked ? (
              <div className="flex items-center justify-between gap-3 rounded-2xl bg-[rgb(var(--surface-muted))] px-4 py-3 text-xs">
                <span className="font-semibold text-ink-500">Only supporters can comment here.</span>
                {onAction && (
                  <button
                    type="button"
                    onClick={onAction}
                    className="rounded-full bg-[#C9A227] px-4 py-2 text-xs font-extrabold text-[#0A0A0A]"
                  >
                    {actionLabel}
                  </button>
                )}
              </div>
            ) : signedOut ? (
              <div className="flex items-center justify-between gap-3 rounded-2xl bg-[rgb(var(--surface-muted))] px-4 py-3 text-xs">
                <span className="font-semibold text-ink-500">Sign in to share words of support.</span>
                {onSignIn && (
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="rounded-full bg-[#C9A227] px-4 py-2 text-xs font-extrabold text-[#0A0A0A]"
                  >
                    Sign in
                  </button>
                )}
              </div>
            ) : (
              <form onSubmit={submitComment} className="flex items-center gap-2.5">
                <input
                  value={text}
                  onChange={(ev) => setText(ev.target.value)}
                  maxLength={1000}
                  placeholder="Write words of support…"
                  className="flex-1 rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-4 py-2.5 text-sm text-ink outline-none focus:border-[#C9A227]"
                />
                <button
                  type="submit"
                  disabled={!text.trim() || sending}
                  className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#C9A227] px-5 text-xs font-extrabold text-[#0A0A0A] disabled:opacity-50"
                >
                  <SendHorizontal size={14} aria-hidden />
                  <span>Post</span>
                </button>
              </form>
            )}

            {engagement.comments === null ? (
              <p className="py-4 text-center text-sm text-ink-500">Loading comments…</p>
            ) : engagement.comments.length === 0 ? (
              <p className="py-4 text-center text-sm text-ink-500">No comments yet. Be the first to share encouragement.</p>
            ) : (
              <div className="divide-y divide-[rgba(10,10,10,0.09)] dark:divide-white/[0.055]">
                {engagement.comments.map((c) => (
                  <div key={c.id} className="flex items-start gap-3 py-3.5 first:pt-1">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#C9A227]/15 text-xs font-black text-ink">
                      {initialsOf(c.authorName)}
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2">
                          <b className="font-extrabold text-ink">{c.authorName}</b>
                          {c.badge && (
                            <span className="rounded-full bg-[#C9A227]/15 px-2 py-0.5 text-[10px] font-extrabold text-[#C9A227]">
                              {c.badge}
                            </span>
                          )}
                        </div>
                        <span className="text-ink-500">{reviewAge(c.createdAt)}</span>
                      </div>
                      <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink/85">{c.body}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

/** Shared Supporters / Contributors Card for the right rail */
function DesktopSupportersCard({
  title,
  subtitle,
  items,
  enabledFilters,
}: {
  title: string;
  subtitle: string;
  items: Array<{ id: string; seq: number; name: string; amountUgx: number; message: string | null; timeLabel: string; repeat?: boolean }>;
  enabledFilters: SupporterFilter[];
}) {
  const [activeFilter, setActiveFilter] = useState<SupporterFilter>(enabledFilters[0] ?? "recent");
  const [orderAsc, setOrderAsc] = useState(false);
  const [alphaAsc, setAlphaAsc] = useState(true);

  const displayed = useMemo(() => {
    const arr = [...items];
    switch (activeFilter) {
      case "top":
        return arr.sort((a, b) => b.amountUgx - a.amountUgx);
      case "repeat":
        return arr.filter((d) => d.repeat);
      case "order":
        return arr.sort((a, b) => (orderAsc ? a.seq - b.seq : b.seq - a.seq));
      case "alpha":
        return arr.sort((a, b) => (alphaAsc ? a.name.localeCompare(b.name) : b.name.localeCompare(a.name)));
      case "recent":
      default:
        return arr.sort((a, b) => b.seq - a.seq);
    }
  }, [items, activeFilter, orderAsc, alphaAsc]);

  const select = (k: SupporterFilter) => {
    if (k === "order") {
      if (activeFilter === "order") setOrderAsc((v) => !v);
      else {
        setActiveFilter("order");
        setOrderAsc(true);
      }
    } else if (k === "alpha") {
      if (activeFilter === "alpha") setAlphaAsc((v) => !v);
      else {
        setActiveFilter("alpha");
        setAlphaAsc(true);
      }
    } else {
      setActiveFilter(k);
    }
  };

  return (
    <section className="space-y-4 rounded-[28px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <div>
          <b className="block text-base font-extrabold leading-tight text-ink">{title}</b>
          <span className="text-xs font-medium text-ink-500">{subtitle}</span>
        </div>
        {items.length > 0 && (
          <div className="clr-proj-avatars" aria-hidden>
            {items.slice(0, 3).map((d) => (
              <span key={d.id}>{initialsOf(d.name)}</span>
            ))}
            {items.length > 3 && <span className="is-gold">+{items.length - 3}</span>}
          </div>
        )}
      </div>

      {enabledFilters.length > 0 && items.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`Filter ${title.toLowerCase()}`}>
          {enabledFilters.includes("recent") && (
            <button
              type="button"
              onClick={() => select("recent")}
              className={`h-8 rounded-full px-3 text-xs font-bold transition ${
                activeFilter === "recent" ? "bg-[#C9A227] text-[#0A0A0A]" : "bg-[rgb(var(--surface-muted))] text-ink-500"
              }`}
            >
              Recent
            </button>
          )}
          {enabledFilters.includes("top") && (
            <button
              type="button"
              onClick={() => select("top")}
              className={`h-8 rounded-full px-3 text-xs font-bold transition ${
                activeFilter === "top" ? "bg-[#C9A227] text-[#0A0A0A]" : "bg-[rgb(var(--surface-muted))] text-ink-500"
              }`}
            >
              Top
            </button>
          )}
          {enabledFilters.includes("repeat") && (
            <button
              type="button"
              onClick={() => select("repeat")}
              className={`h-8 rounded-full px-3 text-xs font-bold transition ${
                activeFilter === "repeat" ? "bg-[#C9A227] text-[#0A0A0A]" : "bg-[rgb(var(--surface-muted))] text-ink-500"
              }`}
            >
              Repeat
            </button>
          )}
          {enabledFilters.includes("order") && (
            <button
              type="button"
              title={orderAsc ? "First to last" : "Last to first"}
              aria-label="Sort by order"
              onClick={() => select("order")}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-full transition ${
                activeFilter === "order" ? "bg-[#C9A227] text-[#0A0A0A]" : "bg-[rgb(var(--surface-muted))] text-ink-500"
              }`}
            >
              <ArrowUpDown size={14} aria-hidden />
            </button>
          )}
          {enabledFilters.includes("alpha") && (
            <button
              type="button"
              onClick={() => select("alpha")}
              className={`h-8 rounded-full px-3 text-xs font-bold transition ${
                activeFilter === "alpha" ? "bg-[#C9A227] text-[#0A0A0A]" : "bg-[rgb(var(--surface-muted))] text-ink-500"
              }`}
            >
              {alphaAsc ? "A–Z" : "Z–A"}
            </button>
          )}
        </div>
      )}

      {displayed.length === 0 ? (
        <p className="py-3 text-center text-xs text-ink-500">No supporters match this filter yet.</p>
      ) : (
        <div className="max-h-[300px] divide-y divide-[rgba(10,10,10,0.09)] overflow-y-auto pr-1 dark:divide-white/[0.055]">
          {displayed.map((d) => (
            <div key={d.id} className="flex items-center justify-between gap-2.5 py-3 text-xs first:pt-1">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#C9A227]/15 text-[11px] font-black text-ink">
                  {initialsOf(d.name)}
                </span>
                <div className="min-w-0">
                  <p className="truncate font-extrabold text-ink">
                    {d.name}
                    {d.repeat && (
                      <span className="ml-1.5 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9.5px] font-bold text-emerald-600 dark:text-emerald-400">
                        Repeat
                      </span>
                    )}
                  </p>
                  <p className="truncate text-[11px] text-ink-500">
                    #{d.seq} · {d.timeLabel}
                    {d.message ? ` · “${d.message}”` : ""}
                  </p>
                </div>
              </div>
              <b className="shrink-0 font-extrabold text-ink">{ugx(d.amountUgx)}</b>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** Dedicated Desktop & Tablet Campaign View */
export function ClarionCampaignDesktop({
  cause,
  accepting,
  statusLabel,
  needsSignIn,
  organizerName,
  organizerVerified,
  enabledFilters,
  engagement,
  updatesSource,
  receiptNode,
  onBack,
  onGive,
  onShare,
  onReport,
  onSignIn,
}: {
  cause: CauseView;
  accepting: boolean;
  statusLabel: string;
  needsSignIn: boolean;
  organizerName: string;
  organizerVerified: boolean;
  enabledFilters: SupporterFilter[];
  engagement: EngagementState;
  updatesSource?: UpdatesSource;
  receiptNode?: ReactNode;
  onBack: () => void;
  onGive: () => void;
  onShare: () => void;
  onReport: () => void;
  onSignIn: () => void;
}) {
  const [verifiedOpen, setVerifiedOpen] = useState(true);
  const [aboutOpen, setAboutOpen] = useState(false);

  const paragraphs = cause.story
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  const isLongStory = cause.story.length > 200 || paragraphs.length > 1;
  const supporters = cause.donors.map((d, i) => ({
    id: `${d.seq ?? i}-${d.createdAt}`,
    seq: d.seq ?? cause.donors.length - i,
    name: d.name,
    amountUgx: d.amountUgx,
    message: d.message,
    timeLabel: `${timeAgo(d.createdAt)} ago`,
    repeat: d.repeat,
  }));

  return (
    <div className="mx-auto hidden max-w-[1260px] px-6 py-7 md:block">
      {/* Breadcrumb Bar */}
      <div className="mb-5 flex items-center justify-between text-xs font-bold">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1 text-ink-500 hover:underline">
          <ChevronLeft size={15} aria-hidden />
          <span>Back to Clarion / Campaigns</span>
        </button>
        <button type="button" onClick={onReport} className="inline-flex items-center gap-1.5 text-red-500 hover:underline">
          <Flag size={13} aria-hidden />
          <span>Report this cause</span>
        </button>
      </div>

      {/* 12-col Grid: Left 7 cols (Thumbnail + Donation Details + Tabs) | Right 5 cols (Retractable About + Supporters). Both scroll together. */}
      <div className="grid grid-cols-12 items-start gap-5 lg:gap-7">
        {/* LEFT WIDER COLUMN (7 cols) */}
        <div className="col-span-7 space-y-6">
          <div className="overflow-hidden rounded-[28px] shadow-sm">
            {/* Top piece: Cover + Donation Details */}
            <div className="overflow-hidden rounded-t-[28px] border border-b-0 border-[var(--border-faint)] bg-[rgb(var(--surface-card))]">
              <section className="relative h-[300px] overflow-hidden bg-[#1a1815] lg:h-[380px]">
                {cause.coverUrl ? (
                  <img src={cause.coverUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-[#C9A227]/45" aria-hidden>
                    <HeartHandshake size={64} />
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-black/15" aria-hidden />
                <div className="relative z-10 flex h-full flex-col justify-between p-6 text-white">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-black/50 px-3.5 py-1.5 text-xs font-bold backdrop-blur">
                      <span className={`h-2 w-2 rounded-full ${accepting ? "bg-emerald-400" : "bg-white/50"}`} />
                      {statusLabel}
                    </span>
                    <span className="rounded-full bg-[#C9A227] px-3.5 py-1.5 text-xs font-extrabold text-[#0A0A0A]">
                      Campaign
                    </span>
                  </div>
                  <div className="max-w-2xl space-y-1.5">
                    <h1 className="text-[28px] font-black leading-tight tracking-tight drop-shadow lg:text-[32px]">
                      {cause.title}
                    </h1>
                    <p className="text-sm font-medium text-white/80">
                      Organized by <b className="text-white">{organizerName}</b>
                      {cause.beneficiary ? (
                        <>
                          {" "}
                          · For <b className="text-white">{cause.beneficiary}</b>
                        </>
                      ) : null}
                    </p>
                  </div>
                </div>
              </section>

              {/* Attached Donation Figures & Actions */}
              <div className="space-y-4 p-6">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-2.5">
                    <b className="text-[28px] font-black leading-none tracking-tight text-ink lg:text-[30px]">
                      {ugx(cause.raisedUgx)}
                    </b>
                    <span className="text-xs font-bold text-ink-500">of {ugx(cause.goalUgx)}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-ink-500">
                    <span className="inline-flex items-center gap-1">
                      <Users size={14} aria-hidden />
                      <b className="text-ink">{donationCountLabel(cause.donorCount)}</b>
                    </span>
                    {(cause.todayDonorCount ?? 0) > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold text-[#C9A227]">
                        <Sparkles size={12} aria-hidden />
                        {donationCountLabel(cause.todayDonorCount ?? 0)} today
                      </span>
                    )}
                    {accepting && (
                      <span className="inline-flex items-center gap-1">
                        <Clock size={14} aria-hidden />
                        <b className="text-ink">{cause.daysLeft}d</b> left
                      </span>
                    )}
                  </div>
                </div>

                <div className="clr-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={cause.percent}>
                  <span style={{ width: `${Math.max(cause.percent, 2)}%` }} />
                </div>

                <div className="flex items-center gap-2.5 pt-1">
                  {accepting ? (
                    <button
                      type="button"
                      onClick={needsSignIn ? onSignIn : onGive}
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-[#C9A227] py-3.5 text-sm font-extrabold text-[#0A0A0A] shadow-lg shadow-[#C9A227]/25 transition hover:brightness-105"
                    >
                      <HeartHandshake size={18} aria-hidden />
                      <span>{needsSignIn ? "Sign in to give" : "Give now"}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-[#C9A227] py-3.5 text-sm font-extrabold text-[#0A0A0A] opacity-55"
                    >
                      <HeartHandshake size={18} aria-hidden />
                      <span>{statusLabel}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onShare}
                    className="inline-flex items-center justify-center gap-2 rounded-full bg-[rgb(var(--surface-muted))] px-6 py-3.5 text-sm font-extrabold text-ink transition hover:opacity-85"
                  >
                    <Share2 size={16} aria-hidden />
                    <span>Share</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Attached Gray/Charcoal Verified & Protected Extension (2 columns for Organizer & Beneficiary on Desktop!) */}
            <div className="rounded-b-[28px] border border-[var(--border-faint)] border-t-[rgba(10,10,10,0.09)] bg-[#ECECE9] text-[#0A0A0A] dark:border-t-white/[0.06] dark:bg-[#2B2C30] dark:text-[#F5F5F5]">
              <button
                type="button"
                aria-expanded={verifiedOpen}
                onClick={() => setVerifiedOpen((v) => !v)}
                className="flex w-full items-center justify-between gap-3 px-6 py-3.5 text-left"
              >
                <div className="flex items-center gap-2.5">
                  <ShieldCheck size={16} className="text-[#9A7610] dark:text-[#E0B93D]" aria-hidden />
                  <span className="text-xs font-extrabold">Verified &amp; Protected</span>
                  <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300">
                    Escrow
                  </span>
                </div>
                <ChevronDown size={16} className={`transition-transform duration-200 ${verifiedOpen ? "rotate-180" : ""}`} aria-hidden />
              </button>

              {verifiedOpen && (
                <div className="space-y-3.5 border-t border-[rgba(10,10,10,0.09)] px-6 pb-5 pt-4 text-xs dark:border-white/[0.06]">
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-5">
                    <div className="flex items-center justify-between gap-2 lg:border-r lg:border-[rgba(10,10,10,0.09)] lg:pr-5 dark:lg:border-white/[0.06]">
                      <div className="min-w-0">
                        <p className="text-[10px] font-bold uppercase tracking-wider opacity-60">Organizer</p>
                        <b className="block truncate font-extrabold">{organizerName}</b>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                        <Check size={11} aria-hidden />
                        {cause.organizerAccountType === "company"
                          ? "Company KYC"
                          : organizerVerified
                            ? "NIN Verified"
                            : "Pending KYC"}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-[rgba(10,10,10,0.09)] pt-3 dark:border-white/[0.06] lg:border-t-0 lg:pt-0">
                      <div className="min-w-0">
                        <p className="text-[10px] font-bold uppercase tracking-wider opacity-60">Beneficiary</p>
                        <b className="block truncate font-extrabold">{cause.beneficiary ?? organizerName}</b>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                        <Check size={11} aria-hidden />
                        Direct Payout
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between border-t border-[rgba(10,10,10,0.09)] pt-3 dark:border-white/[0.06]">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider opacity-60">Amount Released</p>
                      <b className="font-extrabold text-[#9A7610] dark:text-[#E0B93D]">{ugx(cause.releasedUgx ?? 0)}</b>
                    </div>
                    <span className="inline-flex items-center gap-1 font-extrabold text-[#9A7610] dark:text-[#E0B93D]">
                      Audit <Check size={12} aria-hidden />
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {receiptNode}

          {/* In-Page Updates & Comments Tabbed Card */}
          <DesktopEngagementTabs
            updatesSource={updatesSource ?? { mode: "live", entityType: "cause", id: cause.id }}
            fallbackUpdates={cause.updates}
            engagement={engagement}
            onSignIn={onSignIn}
            onAction={accepting ? (needsSignIn ? onSignIn : onGive) : undefined}
            actionLabel="Give to comment"
          />
        </div>

        {/* RIGHT SMALLER COLUMN (5 cols): Retractable About + Supporters */}
        <aside className="col-span-5 space-y-5">
          <section className="space-y-3 rounded-[28px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-6 shadow-sm">
            <h2 className="text-base font-extrabold tracking-tight text-ink">About this cause</h2>
            <div className="relative">
              <div
                className={`space-y-3 text-[15.5px] leading-[1.65] text-ink/85 transition-all ${
                  !aboutOpen && isLongStory ? "max-h-[116px] overflow-hidden" : ""
                }`}
              >
                {paragraphs.map((p, idx) => (
                  <p key={idx} className="whitespace-pre-wrap break-words">
                    {p}
                  </p>
                ))}
              </div>
              {!aboutOpen && isLongStory && (
                <div
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-b from-transparent to-[rgb(var(--surface-card))]"
                  aria-hidden
                />
              )}
            </div>
            {isLongStory && (
              <button
                type="button"
                aria-expanded={aboutOpen}
                onClick={() => setAboutOpen((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-extrabold text-[#C9A227] hover:underline"
              >
                <span>{aboutOpen ? "Show less" : "See more"}</span>
                <ChevronDown size={14} className={`transition-transform ${aboutOpen ? "rotate-180" : ""}`} aria-hidden />
              </button>
            )}
          </section>

          <DesktopSupportersCard
            title="Recent donations"
            subtitle={donationCountLabel(cause.donorCount)}
            items={supporters}
            enabledFilters={enabledFilters}
          />
        </aside>
      </div>
    </div>
  );
}

/** Dedicated Desktop & Tablet Project View */
export function ClarionProjectDesktop({
  project,
  updatesSource,
  enabledFilters,
  engagement,
  volunteered = false,
  fundLabel = "Fund project",
  fundDisabled = false,
  onBack,
  onFund,
  onShare,
  onReport,
  onSignIn,
  onVolunteerToggle,
}: {
  project: ProjectDetailModel;
  updatesSource: UpdatesSource;
  enabledFilters: SupporterFilter[];
  engagement: EngagementState;
  volunteered?: boolean;
  fundLabel?: string;
  fundDisabled?: boolean;
  onBack?: () => void;
  onFund?: () => void;
  onShare?: () => void;
  onReport?: () => void;
  onSignIn?: () => void;
  onVolunteerToggle?: () => void;
}) {
  const [aboutOpen, setAboutOpen] = useState(false);
  const [galleryMode, setGalleryMode] = useState<null | { kind: "grid" } | { kind: "single"; index: number }>(null);

  const pct = project.goalUgx > 0 ? Math.min(100, Math.round((project.raisedUgx / project.goalUgx) * 100)) : 0;
  const ringR = 28;
  const ringCirc = 2 * Math.PI * ringR;
  const fullAbout = project.aboutParagraphs.join("\n\n");
  const isLongAbout = fullAbout.length > 180 || project.aboutParagraphs.length > 1;
  const activeStage = project.stages.find((s) => s.status === "active") ?? project.stages[0];

  return (
    <div className="mx-auto hidden max-w-[1260px] px-6 py-7 md:block">
      {/* Breadcrumb Bar */}
      <div className="mb-5 flex items-center justify-between text-xs font-bold">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1 text-ink-500 hover:underline">
          <ChevronLeft size={15} aria-hidden />
          <span>Back to Clarion / Projects</span>
        </button>
        {onReport && (
          <button type="button" onClick={onReport} className="inline-flex items-center gap-1.5 text-red-500 hover:underline">
            <Flag size={13} aria-hidden />
            <span>Report this project</span>
          </button>
        )}
      </div>

      {/* 12-col Grid: Left 7 cols (Tall Thumbnail + Fund Bar + Gallery + Tabs) | Right 5 cols (Title + Retractable About + Escrow + Milestones + Contributors). Both scroll together. */}
      <div className="grid grid-cols-12 items-start gap-5 lg:gap-7">
        {/* LEFT WIDER COLUMN (7 cols) */}
        <div className="col-span-7 space-y-6">
          {/* Tall Signature Project Thumbnail with Amount + Circular Progress Ring closing the base */}
          <section className="relative h-[330px] overflow-hidden rounded-[28px] border border-[var(--border-faint)] bg-[#142630] shadow-sm lg:h-[420px]">
            {project.image && <img src={project.image} alt="" className="absolute inset-0 h-full w-full object-cover" />}
            <div className="absolute inset-0 bg-gradient-to-t from-black/92 via-black/28 to-black/20" aria-hidden />
            <div className="relative z-10 flex h-full flex-col justify-between p-6 text-white">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-black/50 px-3.5 py-1.5 text-xs font-bold backdrop-blur">
                  <MapPin size={13} aria-hidden />
                  <span>{project.location}</span>
                </span>
                <span className="rounded-full border border-[#E0B93D]/40 bg-[#C9A227]/25 px-3.5 py-1.5 text-xs font-extrabold text-[#FCE694] backdrop-blur-md">
                  Stage {project.step[0]} of {project.step[1]} · {project.stage}
                </span>
              </div>

              <div className="flex items-end justify-between gap-4">
                <div className="space-y-1.5">
                  <b className="block text-[30px] font-black leading-none tracking-tight lg:text-[34px]">
                    {ugx(project.raisedUgx)}
                  </b>
                  <p className="text-sm font-semibold text-white/80">
                    of {ugx(project.goalUgx)} · <b className="text-white">{project.entityType === "cause" ? donationCountLabel(project.contributorCount) : `${project.contributorCount} backers`}</b> ·{" "}
                    <b className="text-white">{project.daysLeft}d</b> left
                  </p>
                </div>
                <div className="relative h-[72px] w-[72px] shrink-0" aria-label={`${pct}% funded`}>
                  <svg viewBox="0 0 68 68" className="h-[72px] w-[72px] -rotate-90" aria-hidden>
                    <circle cx="34" cy="34" r={ringR} fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="5.5" />
                    <circle
                      cx="34"
                      cy="34"
                      r={ringR}
                      fill="none"
                      stroke="#E0B93D"
                      strokeWidth="5.5"
                      strokeLinecap="round"
                      strokeDasharray={`${(pct / 100) * ringCirc} ${ringCirc}`}
                    />
                  </svg>
                  <b className="absolute inset-0 grid place-items-center text-[15px] font-black text-white">{pct}%</b>
                </div>
              </div>
            </div>
          </section>

          {/* Primary Fund / Share / Volunteer Action Bar */}
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-[28px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-sm">
            <div>
              <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#C9A227]">
                Active Stage {project.step[0]} of {project.step[1]}
              </span>
              <p className="text-base font-extrabold text-ink">
                {activeStage ? `${activeStage.name} · ${ugx(activeStage.budgetUgx)}` : project.stage}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {project.canVolunteer && onVolunteerToggle && (
                <button
                  type="button"
                  onClick={onVolunteerToggle}
                  className={`rounded-full border px-4 py-2.5 text-xs font-extrabold transition ${
                    volunteered
                      ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-500"
                      : "border-[rgba(10,10,10,0.13)] text-ink dark:border-white/10"
                  }`}
                >
                  {volunteered ? "Going" : `+ Volunteer (${project.volunteerCount ?? 0})`}
                </button>
              )}
              <button
                type="button"
                onClick={onShare}
                className="inline-flex items-center gap-1.5 rounded-full bg-[rgb(var(--surface-muted))] px-4 py-2.5 text-xs font-extrabold text-ink"
              >
                <Share2 size={14} aria-hidden />
                <span>Share</span>
              </button>
              <button
                type="button"
                disabled={fundDisabled}
                onClick={onFund}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#C9A227] px-6 py-2.5 text-xs font-extrabold text-[#0A0A0A] shadow-md shadow-[#C9A227]/25 transition hover:brightness-105 disabled:opacity-55"
              >
                <HandCoins size={15} aria-hidden />
                <span>{fundLabel}</span>
              </button>
            </div>
          </section>

          {/* Project Gallery Card */}
          {project.gallery.length > 0 && (
            <section className="space-y-4 rounded-[28px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-6 shadow-sm">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-extrabold text-ink">Project Gallery</h2>
                <button
                  type="button"
                  onClick={() => setGalleryMode({ kind: "grid" })}
                  className="inline-flex items-center gap-0.5 text-xs font-extrabold text-[#C9A227] hover:underline"
                >
                  <span>See all ({project.gallery.length})</span>
                  <ChevronRight size={14} aria-hidden />
                </button>
              </div>
              <div className="grid grid-cols-3 gap-3">
                {project.gallery.slice(0, 6).map((photo, idx) => (
                  <button
                    key={photo.id}
                    type="button"
                    onClick={() => setGalleryMode({ kind: "single", index: idx })}
                    className="relative aspect-[4/3] overflow-hidden rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-left transition hover:scale-[1.02]"
                  >
                    <img src={photo.url} alt={photo.title} className="absolute inset-0 h-full w-full object-cover" loading="lazy" />
                    <span className="absolute left-2.5 top-2.5 rounded-full border border-[#E0B93D]/40 bg-[#C9A227]/25 px-2 py-0.5 text-[10px] font-extrabold text-[#FCE694] backdrop-blur">
                      {photo.tag}
                    </span>
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent p-3">
                      <p className="truncate text-xs font-extrabold text-white">{photo.title}</p>
                      <p className="text-[10px] text-white/70">{photo.date}</p>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* In-Page Updates & Comments Tabs */}
          <DesktopEngagementTabs
            updatesSource={updatesSource}
            engagement={engagement}
            onSignIn={onSignIn}
            onAction={onFund}
            actionLabel="Contribute to comment"
          />
        </div>

        {/* RIGHT SMALLER COLUMN (5 cols): Title + Retractable About + Escrow + Milestones + Contributors */}
        <aside className="col-span-5 space-y-5">
          {/* Title + Faint Horizontal Rule + Retractable About */}
          <section className="space-y-3.5 rounded-[28px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-6 shadow-sm">
            <div className="space-y-1">
              <h1 className="text-[24px] font-black leading-tight tracking-tight text-ink">{project.title}</h1>
              <p className="text-xs font-semibold text-ink-500">
                By <b className="text-ink">{project.lead}</b> · {project.category}
              </p>
            </div>
            <hr className="border-0 border-t border-[rgba(10,10,10,0.13)] dark:border-white/[0.055]" />
            <div className="space-y-2">
              <div className="relative">
                <div
                  className={`space-y-3 text-[15.5px] leading-[1.65] text-ink/85 ${
                    !aboutOpen && isLongAbout ? "max-h-[116px] overflow-hidden" : ""
                  }`}
                >
                  {project.aboutParagraphs.map((para, idx) => (
                    <p key={idx}>{para}</p>
                  ))}
                </div>
                {!aboutOpen && isLongAbout && (
                  <div
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-b from-transparent to-[rgb(var(--surface-card))]"
                    aria-hidden
                  />
                )}
              </div>
              {isLongAbout && (
                <button
                  type="button"
                  aria-expanded={aboutOpen}
                  onClick={() => setAboutOpen((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-extrabold text-[#C9A227] hover:underline"
                >
                  <span>{aboutOpen ? "Show less" : "See more"}</span>
                  <ChevronDown size={14} className={`transition-transform ${aboutOpen ? "rotate-180" : ""}`} aria-hidden />
                </button>
              )}
            </div>
          </section>

          {/* Milestone Escrow Protected Card */}
          <section className="space-y-3 rounded-[28px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 text-xs shadow-sm">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck size={16} className="text-[#C9A227]" aria-hidden />
                <b className="text-sm font-extrabold text-ink">Milestone Escrow Protected</b>
              </div>
              <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300">
                Tranche
              </span>
            </div>
            <div className="divide-y divide-[rgba(10,10,10,0.11)] dark:divide-white/[0.055]">
              <div className="flex items-center justify-between gap-2 py-2.5">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-ink-500">Project Lead</p>
                  <b className="font-extrabold text-ink">{project.lead}</b>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                  <Check size={11} aria-hidden />
                  {project.leadBadge}
                </span>
              </div>
              {project.contractor && (
                <div className="flex items-center justify-between gap-2 py-2.5">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-ink-500">Verified Contractor</p>
                    <b className="font-extrabold text-ink">{project.contractor}</b>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                    <Check size={11} aria-hidden />
                    Stage Payout
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2 py-2.5">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-ink-500">Amount Released</p>
                  <b className="font-extrabold text-[#9A7610] dark:text-[#E0B93D]">
                    {ugx(project.releasedUgx)}
                    {project.releasedLabel ? ` · ${project.releasedLabel}` : ""}
                  </b>
                </div>
                <span className="inline-flex items-center gap-1 font-extrabold text-[#9A7610] dark:text-[#E0B93D]">
                  Receipt <Check size={12} aria-hidden />
                </span>
              </div>
            </div>
          </section>

          {/* Sleek Vertical Project Milestones Card with Connecting Lines */}
          {project.stages.length > 0 && (
            <section className="clr-proj-panel clr-proj-ms-card">
              <div className="clr-proj-ms-head">
                <div>
                  <h3>Project Milestones</h3>
                  <span>
                    Stage {project.step[0]} of {project.step[1]} · {project.stage}
                  </span>
                </div>
                <span className="clr-proj-ms-pill">
                  <i aria-hidden />
                  In Progress
                </span>
              </div>
              <div className="clr-proj-ms-list">
                {project.stages.map((s) => (
                  <div
                    key={s.n}
                    className={`clr-proj-ms-row ${
                      s.status === "done" ? "is-done" : s.status === "active" ? "is-active" : ""
                    }`}
                  >
                    <div className="clr-proj-ms-rail" aria-hidden>
                      <span
                        className={`clr-proj-ms-node ${
                          s.status === "done" ? "is-done" : s.status === "active" ? "is-active" : "is-upcoming"
                        }`}
                      >
                        {s.status === "done" ? <Check size={13} strokeWidth={3} /> : s.n}
                      </span>
                    </div>
                    <div className="clr-proj-ms-copy">
                      <div className="clr-proj-ms-top">
                        <b className={s.status === "upcoming" ? "is-muted" : ""}>{s.name}</b>
                        <strong className={s.status === "active" ? "is-gold" : s.status === "done" ? "is-green" : "is-muted"}>
                          {ugx(s.budgetUgx)}
                        </strong>
                      </div>
                      <p>{s.note}</p>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Contributors Card */}
          <DesktopSupportersCard
            title="Contributors"
            subtitle={project.entityType === "cause" ? donationCountLabel(project.contributorCount) : `${project.contributorCount} people backing this project`}
            items={project.contributors}
            enabledFilters={enabledFilters}
          />
        </aside>
      </div>

      {/* Headerless Frosted-Blur Lightbox for Desktop Gallery */}
      {galleryMode &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="clr-proj-lb"
            role="dialog"
            aria-modal="true"
            aria-label="Project gallery"
            onClick={(ev) => {
              if (ev.target === ev.currentTarget) setGalleryMode(null);
            }}
          >
            {galleryMode.kind === "grid" ? (
              <>
                <button type="button" className="clr-proj-lb__close" aria-label="Close" onClick={() => setGalleryMode(null)}>
                  <X size={18} aria-hidden />
                </button>
                <div
                  className="clr-proj-lb__scroll"
                  onClick={(ev) => {
                    if (ev.target === ev.currentTarget) setGalleryMode(null);
                  }}
                >
                  <div
                    className="mx-auto grid max-w-4xl grid-cols-2 gap-4 md:grid-cols-3"
                    onClick={(ev) => {
                      if (ev.target === ev.currentTarget) setGalleryMode(null);
                    }}
                  >
                    {project.gallery.map((photo, idx) => (
                      <button
                        key={photo.id}
                        type="button"
                        className="clr-proj-lb__tile"
                        onClick={() => setGalleryMode({ kind: "single", index: idx })}
                      >
                        <img src={photo.url} alt={photo.title} loading="lazy" />
                        <span className="clr-proj-lb__tag">{photo.tag}</span>
                        <span className="clr-proj-lb__exp" aria-hidden>
                          <Expand size={13} />
                        </span>
                        <span className="clr-proj-lb__cap">
                          <b>{photo.title}</b>
                          <small>{photo.date}</small>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              (() => {
                const idx = galleryMode.index;
                const photo = project.gallery[idx] ?? project.gallery[0];
                const prev = (idx - 1 + project.gallery.length) % project.gallery.length;
                const next = (idx + 1) % project.gallery.length;
                return (
                  <>
                    <button type="button" className="clr-proj-lb__back" onClick={() => setGalleryMode({ kind: "grid" })}>
                      <ChevronLeft size={16} aria-hidden />
                      <span>All ({project.gallery.length})</span>
                    </button>
                    <button type="button" className="clr-proj-lb__close" aria-label="Close" onClick={() => setGalleryMode(null)}>
                      <X size={18} aria-hidden />
                    </button>
                    <div
                      className="clr-proj-lb__single"
                      onClick={(ev) => {
                        if (ev.target === ev.currentTarget) setGalleryMode(null);
                      }}
                    >
                      <figure className="clr-proj-lb__fig">
                        <img src={photo.url} alt={photo.title} />
                        <div className="clr-proj-lb__figtop">
                          <span className="clr-proj-lb__tag">{photo.tag}</span>
                          <span className="clr-proj-lb__idx">
                            {idx + 1} / {project.gallery.length} · {photo.date}
                          </span>
                        </div>
                        <figcaption className="clr-proj-lb__figcap">
                          <b>{photo.title}</b>
                          {photo.caption && <p>{photo.caption}</p>}
                        </figcaption>
                      </figure>
                      {project.gallery.length > 1 && (
                        <div className="clr-proj-lb__nav">
                          <button type="button" className="clr-proj-lb__navbtn" onClick={() => setGalleryMode({ kind: "single", index: prev })}>
                            <ChevronLeft size={16} aria-hidden />
                            <span>Previous</span>
                          </button>
                          <button type="button" className="clr-proj-lb__navbtn is-gold" onClick={() => setGalleryMode({ kind: "single", index: next })}>
                            <span>Next</span>
                            <ChevronRight size={16} aria-hidden />
                          </button>
                        </div>
                      )}
                    </div>
                  </>
                );
              })()
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
