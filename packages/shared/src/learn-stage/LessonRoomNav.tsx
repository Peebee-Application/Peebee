"use client";

import Link from "next/link";
import { ArrowLeft, ArrowRight, ChevronLeft } from "lucide-react";
import type React from "react";

export interface LessonRoomNavProps {
  exitHref: string;
  onPrev: () => void;
  prevDisabled?: boolean;
  onNext: () => void;
  nextDisabled?: boolean;
  /** Main action in the centre of the gold section. */
  actionLabel: string;
  onAction?: () => void;
  actionHref?: string;
  actionDisabled?: boolean;
  actionIcon?: React.ReactNode;
  actionPressed?: boolean;
}

/**
 * Lesson room bottom nav: a black part with only the Exit chevron (leaves the course), and a gold
 * section with Previous at its left edge, the main action in the centre and Next at its right edge.
 */
export function LessonRoomNav({
  exitHref,
  onPrev,
  prevDisabled,
  onNext,
  nextDisabled,
  actionLabel,
  onAction,
  actionHref,
  actionDisabled,
  actionIcon,
  actionPressed,
}: LessonRoomNavProps) {
  const arrow =
    "flex h-[54px] w-[54px] shrink-0 items-center justify-center rounded-[16px] bg-black/[0.13] text-[#0A0A0A] transition active:scale-95 hover:bg-black/20 disabled:opacity-35 disabled:hover:bg-black/[0.13]";
  const action =
    "flex h-[54px] min-w-0 flex-1 items-center justify-center gap-2 rounded-[16px] px-2 text-[17px] sm:text-[19px] font-black leading-tight text-[#0A0A0A] transition active:scale-[0.98] hover:bg-black/[0.08] disabled:opacity-45";
  return (
    <nav aria-label="Course navigation" className="safe-bottom shrink-0 px-3 pb-[max(12px,env(safe-area-inset-bottom))] pt-1 flex justify-center z-30">
      <div className="w-full max-w-[540px] h-[78px] p-[6px] rounded-[26px] bg-[#0A0A0A] shadow-[0_12px_32px_-4px_rgba(10,10,10,0.28),0_4px_12px_rgba(10,10,10,0.14)] flex items-stretch gap-[8px]">
        <Link
          href={exitHref}
          aria-label="Exit course"
          className="flex w-[52px] shrink-0 items-center justify-center rounded-[20px] text-white transition hover:bg-white/10 active:scale-95"
        >
          <ChevronLeft className="h-[26px] w-[26px]" strokeWidth={2.4} />
        </Link>
        <div className="flex min-w-0 flex-1 items-center gap-[8px] rounded-[20px] bg-[#C9A227] p-[6px]" data-testid="lesson-room-gold">
          <button type="button" aria-label="Previous" disabled={prevDisabled} onClick={onPrev} className={arrow}>
            <ArrowLeft className="h-[26px] w-[26px]" strokeWidth={2.4} />
          </button>
          {actionHref && !actionDisabled ? (
            <Link href={actionHref} className={action}>
              {actionIcon}
              <span className="truncate">{actionLabel}</span>
            </Link>
          ) : (
            <button
              type="button"
              disabled={actionDisabled || !onAction}
              onClick={onAction}
              aria-pressed={actionPressed}
              className={action + (actionPressed ? " bg-[#E0B93D]" : "")}
            >
              {actionIcon}
              <span className="truncate">{actionLabel}</span>
            </button>
          )}
          <button type="button" aria-label="Next" disabled={nextDisabled} onClick={onNext} className={arrow}>
            <ArrowRight className="h-[26px] w-[26px]" strokeWidth={2.4} />
          </button>
        </div>
      </div>
    </nav>
  );
}
