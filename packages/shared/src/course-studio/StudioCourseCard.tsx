"use client";

import type { ReactNode } from "react";
import {
  BookOpen,
  Clock,
  Globe,
  History,
  Image as ImageIcon,
  Link2,
  Lock,
  School,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { studioStatusChipClass } from "./studio-ui";

const CARD_GRADIENTS = [
  "from-[#C7B36C] via-[#9D8534] to-[#594A1E]",
  "from-[#73A385] via-[#476F57] to-[#263C2F]",
  "from-[#DC936D] via-[#B4643E] to-[#63321C]",
  "from-[#C0B9AA] via-[#8F8776] to-[#4E493F]",
  "from-[#9EB4DC] via-[#667DB0] to-[#344162]",
  "from-[#B892BA] via-[#865E8A] to-[#462F48]",
];

export function StudioCourseCard({
  id,
  title,
  status,
  visibility = "private",
  sourceLabel = "AI-generated",
  isSourced = false,
  providerName,
  lessonCount,
  durationLabel,
  coverUrl,
  auditLine,
  onClick,
  onApprove,
  onReject,
  busy = false,
  footerActions,
}: {
  id: string;
  title: string;
  status: string;
  visibility?: string;
  sourceLabel?: string;
  isSourced?: boolean;
  providerName?: string;
  lessonCount?: number | null;
  durationLabel?: string | null;
  coverUrl?: string | null;
  /** Admin-only audit line (omitted in Provider) */
  auditLine?: string | null;
  onClick?: () => void;
  /** Admin-only quick approve (omitted in Provider) */
  onApprove?: () => void;
  /** Admin-only quick reject (omitted in Provider) */
  onReject?: () => void;
  busy?: boolean;
  footerActions?: ReactNode;
}) {
  const gradIdx = Math.abs(
    id.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 0),
  ) % CARD_GRADIENTS.length;
  const grad = CARD_GRADIENTS[gradIdx];

  const VisIcon =
    visibility === "public" ? Globe : visibility === "unlisted" ? Link2 : Lock;
  const visLabel =
    visibility.charAt(0).toUpperCase() + visibility.slice(1).toLowerCase();
  const statusLabel =
    status.charAt(0).toUpperCase() + status.slice(1).toLowerCase();

  return (
    <article
      className={`group flex min-h-[146px] overflow-hidden rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] shadow-sm transition hover:border-gold/45 ${
        onClick ? "cursor-pointer" : ""
      }`}
      onClick={onClick}
    >
      {/* Left 35% image rail */}
      <div
        className={`relative flex w-[35%] shrink-0 items-center justify-center overflow-hidden bg-gradient-to-br ${grad}`}
      >
        {coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={coverUrl} alt="" className="h-full w-full object-cover" />
        ) : (
          <ImageIcon className="h-8 w-8 text-white/75" aria-hidden />
        )}
        <span className="absolute bottom-2 left-2 inline-flex max-w-[calc(100%-16px)] items-center gap-1 truncate rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-bold text-white backdrop-blur-sm">
          {isSourced ? (
            <Link2 className="h-2.5 w-2.5 shrink-0" aria-hidden />
          ) : (
            <Sparkles className="h-2.5 w-2.5 shrink-0" aria-hidden />
          )}
          <span className="truncate">{sourceLabel}</span>
        </span>
      </div>

      {/* Right content column */}
      <div className="flex min-w-0 flex-1 flex-col justify-between gap-2 p-3.5">
        <div className="space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <h3 className="line-clamp-2 text-sm font-extrabold leading-snug text-ink sm:text-[15px]">
              {title}
            </h3>
            <span
              className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${studioStatusChipClass(
                status,
              )}`}
            >
              {statusLabel}
            </span>
          </div>

          {providerName && (
            <p className="flex items-center gap-1.5 truncate text-xs text-ink-500">
              <School className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="truncate">{providerName}</span>
            </p>
          )}

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-500">
            <span className="inline-flex items-center gap-1">
              <BookOpen className="h-3.5 w-3.5" aria-hidden />
              <span>{lessonCount != null ? `${lessonCount} lessons` : "–"}</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" aria-hidden />
              <span>{durationLabel || "–"}</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <VisIcon className="h-3.5 w-3.5" aria-hidden />
              <span>{visLabel}</span>
            </span>
          </div>
        </div>

        {(auditLine || onApprove || onReject || footerActions) && (
          <div
            className="space-y-2 border-t border-dashed border-[var(--border-faint)] pt-2"
            onClick={(e) => e.stopPropagation()}
          >
            {auditLine && (
              <p className="flex items-center gap-1.5 truncate text-[11px] text-ink-500">
                <History className="h-3 w-3 shrink-0" aria-hidden />
                <span className="truncate">{auditLine}</span>
              </p>
            )}
            {(onReject || onApprove) && (
              <div className="grid grid-cols-2 gap-2">
                {onReject && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onReject}
                    className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/10 px-2.5 text-xs font-bold text-red-600 transition hover:bg-red-500/20 disabled:opacity-45 dark:text-red-400"
                  >
                    <ThumbsDown className="h-3.5 w-3.5" aria-hidden />
                    <span>Reject</span>
                  </button>
                )}
                {onApprove && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onApprove}
                    className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-2.5 text-xs font-bold text-white transition hover:bg-emerald-500 disabled:opacity-45"
                  >
                    <ThumbsUp className="h-3.5 w-3.5" aria-hidden />
                    <span>Approve</span>
                  </button>
                )}
              </div>
            )}
            {footerActions}
          </div>
        )}
      </div>
    </article>
  );
}
