"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type {learnStudioMethods} from "../learn-studio-client.js";
import {useLearnVisualDisplayUrl} from "./visual-display.js";

export type CourseGlassTone = "gold" | "green" | "dark" | "red";

const GLASS_TONE_CLS: Record<CourseGlassTone, string> = {
  gold: "border border-amber-200/30 bg-amber-900/75 text-amber-50",
  green: "border border-emerald-300/30 bg-emerald-950/75 text-emerald-50",
  dark: "border border-white/15 bg-black/55 text-white/95",
  red: "border border-red-300/40 bg-red-950/80 text-red-100",
};

export function CourseGlassBadge({
  tone = "dark",
  className = "",
  title,
  children,
}: {
  tone?: CourseGlassTone;
  className?: string;
  title?: string;
  children: ReactNode;
}) {
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold backdrop-blur-md ${GLASS_TONE_CLS[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export interface CourseCardProps {
  /** Link target when clicking the cover or title. Omit when course cannot be opened yet. */
  href?: string;
  title: string;
  description?: string | null;
  /** Standard image URL rendered inside the 16:9 cover frame. */
  coverUrl?: string | null;
  coverAccess?:{api:ReturnType<typeof learnStudioMethods>;courseId:string};
  /** Custom cover element (e.g. LearnThumb) rendered inside the 16:9 cover frame. */
  coverNode?: ReactNode;
  /** Top-left frosted category/subject pill on the cover. */
  badge?: string | null;
  /** Top-right frosted badges (visibility, price, offline, language). */
  topRightBadges?: ReactNode;
  /** Bottom-left overlay badge on the cover (e.g. narration progress). */
  bottomOverlay?: ReactNode;
  /** Optional 0–100 completion progress. Draws a 4px gold bar on the cover edge and a % readout. */
  progressPct?: number | null;
  /** Left side of compact metadata row (e.g. "4 modules · 12 lessons"). */
  metaLeft?: ReactNode;
  /** Right side of compact metadata row. Defaults to `${Math.round(progressPct)}%` when progressPct is set. */
  metaRight?: ReactNode;
  /** Optional secondary byline row (e.g. author name + rating). */
  bylineLeft?: ReactNode;
  bylineRight?: ReactNode;
  /** Single-line app-like footer (Study CTA + optional owner dock or price). */
  footer?: ReactNode;
  /** Inline badges rendered above the title only when there is no cover. */
  fallbackHeader?: ReactNode;
  /** Extra classes on the card root (e.g. `pb-ai-rail-card`). */
  className?: string;
}

export function CourseCard({
  href,
  title,
  description,
  coverUrl,
  coverAccess,
  coverNode,
  badge,
  topRightBadges,
  bottomOverlay,
  progressPct,
  metaLeft,
  metaRight,
  bylineLeft,
  bylineRight,
  footer,
  fallbackHeader,
  className = "",
}: CourseCardProps) {
  const displayCover=useLearnVisualDisplayUrl(coverUrl,coverAccess?.api,coverAccess?.courseId);
  const hasCover = Boolean(displayCover || coverNode || coverUrl);
  const clampedProgress =
    typeof progressPct === "number" && Number.isFinite(progressPct)
      ? Math.max(0, Math.min(100, progressPct))
      : null;

  const resolvedMetaRight =
    metaRight !== undefined ? (
      metaRight
    ) : clampedProgress !== null ? (
      <span className="shrink-0 font-bold tabular-nums text-gold">
        {Math.round(clampedProgress)}%
      </span>
    ) : null;

  const coverInner = (
    <>
      {coverNode ? (
        <div className="h-full w-full [&>*]:h-full [&>*]:w-full">{coverNode}</div>
      ) : (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={displayCover??undefined}
          referrerPolicy="no-referrer"
          alt={title}
          loading="lazy"
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
      )}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-black/25" />

      {(badge || topRightBadges) && (
        <div className="pointer-events-none absolute inset-x-2.5 top-2.5 flex items-center justify-between gap-1.5">
          {badge ? (
            <span className="inline-flex max-w-[58%] items-center truncate rounded-full border border-amber-200/30 bg-amber-900/75 px-2.5 py-0.5 text-[10px] font-extrabold tracking-wide text-amber-50 backdrop-blur-md">
              {badge}
            </span>
          ) : (
            <span />
          )}
          {topRightBadges && (
            <div className="flex shrink-0 items-center gap-1">{topRightBadges}</div>
          )}
        </div>
      )}

      {bottomOverlay && (
        <div className="pointer-events-none absolute bottom-2.5 left-2.5 right-2.5 flex items-center">
          {bottomOverlay}
        </div>
      )}

      {clampedProgress !== null && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1 bg-black/35">
          <div
            className="h-full rounded-r-full bg-gold transition-all"
            style={{ width: `${clampedProgress}%` }}
          />
        </div>
      )}
    </>
  );

  const titleAndMeta = (
    <>
      <h3 className="line-clamp-2 text-[15px] font-extrabold leading-snug text-ink transition group-hover:text-gold">
        {title}
      </h3>
      {description && (
        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-ink-500">
          {description}
        </p>
      )}
      {(metaLeft || resolvedMetaRight) && (
        <div className="mt-1 flex items-center justify-between gap-2 text-[11.5px] font-medium text-ink-500">
          <span className="truncate">{metaLeft}</span>
          {resolvedMetaRight}
        </div>
      )}
    </>
  );

  return (
    <article
      className={`flex flex-col justify-between overflow-hidden rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] shadow-sm transition hover:border-gold ${className}`}
    >
      {hasCover &&
        (href ? (
          <Link
            href={href}
            className="group relative block aspect-[16/9] w-full overflow-hidden bg-[rgb(var(--surface-muted))]"
          >
            {coverInner}
          </Link>
        ) : (
          <div className="relative block aspect-[16/9] w-full overflow-hidden bg-[rgb(var(--surface-muted))]">
            {coverInner}
          </div>
        ))}

      <div className="flex flex-1 flex-col justify-between gap-3 p-3.5">
        <div className="space-y-1.5">
          {!hasCover && fallbackHeader}

          {href ? (
            <Link href={href} className="group block">
              {titleAndMeta}
            </Link>
          ) : (
            <div className="block">{titleAndMeta}</div>
          )}

          {(bylineLeft || bylineRight) && (
            <div className="flex items-center justify-between gap-2 pt-0.5 text-[11.5px] text-ink-500">
              <div className="min-w-0 truncate font-semibold text-ink">{bylineLeft}</div>
              {bylineRight && <div className="shrink-0 font-bold">{bylineRight}</div>}
            </div>
          )}

          {!hasCover && clampedProgress !== null && (
            <div className="h-1 w-full overflow-hidden rounded-full bg-[rgb(var(--surface-muted))]">
              <div
                className="h-full rounded-full bg-gold transition-all"
                style={{ width: `${clampedProgress}%` }}
              />
            </div>
          )}
        </div>

        {footer && (
          <div className="border-t border-[var(--border-faint)] pt-2.5">{footer}</div>
        )}
      </div>
    </article>
  );
}
