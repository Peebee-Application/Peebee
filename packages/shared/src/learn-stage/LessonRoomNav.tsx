"use client";

import Link from "next/link";
import { ArrowLeft, ArrowRight, ChevronLeft, Flag, GraduationCap, List, Pause, Play, type LucideIcon } from "lucide-react";
import { useState } from "react";
import type React from "react";

export interface LessonRoomCenterAction {
  label: string;
  icon: LucideIcon;
  onPress: () => void;
  disabled?: boolean;
  /** Screen H wide upgrade tile: removes Finish/Next and stretches to the right edge with icon-left, 17px label. */
  wide?: boolean;
}

export interface LessonRoomNextOverride {
  kind: "exam" | "finish";
  href?: string;
  onPress?: () => void;
}

export interface LessonRoomSingleCta {
  label: string;
  icon?: LucideIcon;
  href?: string;
  onPress?: () => void;
  disabled?: boolean;
}

export interface LessonRoomNavProps {
  /** Where the back chevron goes (leaves the course). */
  exitHref: string;
  /** Optional handler instead of navigating via exitHref. */
  onExit?: () => void;
  /** Opens the left Lessons drawer from the black section. */
  onOpenLessons?: () => void;
  /** Controls aria-expanded and active styling on the Lessons button. */
  lessonsOpen?: boolean;
  onPrevLesson: () => void;
  prevDisabled?: boolean;
  onNextLesson: () => void;
  nextDisabled?: boolean;
  /** Narration is playing right now. */
  playing: boolean;
  onTogglePlay: () => void;
  /** No narration audio for this lesson: Play is shown disabled, layout unchanged. */
  playDisabled?: boolean;
  /** Narration progress 0..1, shown as a thin gold line above the bar while playing. */
  progress?: number;
  /** Optional template/quiz/upgrade action that takes the bright-gold tile in place of Play. */
  centerAction?: LessonRoomCenterAction | null;
  /** Last-slide override for Next: shows GraduationCap ("Exam") or Flag ("Finish") with its label. */
  nextOverride?: LessonRoomNextOverride | null;
  /** Course Entry screen (G): renders a single full-width bright-gold CTA across the gold section. */
  singleGoldCta?: LessonRoomSingleCta | null;
}

type Held = "prev" | "next" | null;

/**
 * Refined Lesson room bottom nav:
 * - Black section: Exit chevron (52px) + optional Lessons drawer button (52px).
 * - Gold section: icon-only Previous & Next, selected rounded #E0B93D centre tile (Play/Pause or centerAction).
 * - Screen H wide mode (`centerAction.wide`): hides Next/Finish and stretches the #E0B93D tile to the right edge
 *   with icon on the left and a 17px bold label.
 * - Screen G mode (`singleGoldCta`): one full-width #E0B93D CTA across the gold section.
 */
export function LessonRoomNav({
  exitHref,
  onExit,
  onOpenLessons,
  lessonsOpen = false,
  onPrevLesson,
  prevDisabled,
  onNextLesson,
  nextDisabled,
  playing,
  onTogglePlay,
  playDisabled,
  progress = 0,
  centerAction = null,
  nextOverride = null,
  singleGoldCta = null,
}: LessonRoomNavProps) {
  const [held, setHeld] = useState<Held>(null);
  const selected: "prev" | "center" | "next" = held ?? "center";

  const base =
    "flex h-full min-h-[48px] min-w-[48px] flex-col items-center justify-center gap-[4px] text-[#0A0A0A] outline-none transition-[background-color,border-radius] duration-150 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0A0A0A]/60 disabled:cursor-default";
  const tile = (on: boolean) =>
    on ? "rounded-[21px] bg-[#E0B93D]" : "rounded-none bg-[#B8921F]";

  const holdProps = (which: "prev" | "next", disabled?: boolean) => ({
    onPointerDown: () => { if (!disabled) setHeld(which); },
    onPointerUp: () => setHeld((h) => (h === which ? null : h)),
    onPointerCancel: () => setHeld((h) => (h === which ? null : h)),
    onPointerLeave: () => setHeld((h) => (h === which ? null : h)),
    onFocus: (e: React.FocusEvent<HTMLButtonElement>) => {
      if (!disabled && e.currentTarget.matches(":focus-visible")) setHeld(which);
    },
    onBlur: () => setHeld((h) => (h === which ? null : h)),
    onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => {
      if (!disabled && (e.key === " " || e.key === "Enter")) setHeld(which);
    },
    onKeyUp: () => setHeld((h) => (h === which ? null : h)),
  });

  const pct = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0)) * 100;
  const isWideAction = Boolean(centerAction?.wide);
  const progressLeftClass = onOpenLessons ? "left-[125px]" : "left-[76px]";
  const CenterIcon = centerAction?.icon ?? null;
  const SingleIcon = singleGoldCta?.icon ?? Play;

  return (
    <nav
      aria-label="Lesson navigation"
      className="safe-bottom relative z-30 flex shrink-0 justify-center px-3 pb-[max(12px,env(safe-area-inset-bottom))] pt-1"
    >
      <div
        className="relative flex h-[84px] w-full max-w-[540px] items-stretch gap-[8px] rounded-[26px] bg-[#0A0A0A] p-[6px] shadow-[0_12px_32px_-4px_rgba(10,10,10,0.28),0_4px_12px_rgba(10,10,10,0.14)]"
        data-testid="lesson-room-nav"
      >
        {playing && !playDisabled && !centerAction && !singleGoldCta ? (
          <span
            aria-hidden="true"
            data-testid="lesson-room-progress"
            className={`absolute ${progressLeftClass} right-[12px] top-[-9px] block h-[3px] overflow-hidden rounded-[3px] bg-[rgba(10,10,10,0.14)] [[data-theme=dark]_&]:bg-[rgba(255,255,255,0.16)]`}
          >
            <i className="block h-full rounded-[3px] bg-[#C9A227] transition-[width] duration-300" style={{ width: pct + "%" }} />
          </span>
        ) : null}

        <div className="flex shrink-0 items-center gap-[7px]">
          {onExit ? (
            <button
              type="button"
              onClick={onExit}
              aria-label="Exit course"
              className="flex h-full w-[52px] shrink-0 items-center justify-center rounded-[20px] text-white transition hover:bg-white/10 active:scale-95"
            >
              <ChevronLeft className="h-[28px] w-[28px]" strokeWidth={2.4} />
            </button>
          ) : (
            <Link
              href={exitHref}
              aria-label="Exit course"
              className="flex h-full w-[52px] shrink-0 items-center justify-center rounded-[20px] text-white transition hover:bg-white/10 active:scale-95"
            >
              <ChevronLeft className="h-[28px] w-[28px]" strokeWidth={2.4} />
            </Link>
          )}

          {onOpenLessons ? (
            <button
              type="button"
              onClick={onOpenLessons}
              aria-label="Course lessons"
              aria-controls="lesson-drawer"
              aria-expanded={lessonsOpen}
              data-testid="lesson-nav-drawer-btn"
              className={`flex h-full w-[52px] shrink-0 items-center justify-center rounded-[20px] transition active:scale-95 ${
                lessonsOpen
                  ? "bg-[rgba(224,185,61,0.18)] text-[#E0B93D]"
                  : "text-white hover:bg-white/10"
              }`}
            >
              <List className="h-[26px] w-[26px]" strokeWidth={2.2} />
            </button>
          ) : null}
        </div>

        <div
          className="flex min-w-0 flex-1 items-stretch gap-0 overflow-hidden rounded-[21px] bg-[#B8921F] p-0"
          data-testid="lesson-room-gold"
        >
          {singleGoldCta ? (
            singleGoldCta.href ? (
              <Link
                href={singleGoldCta.href}
                aria-disabled={singleGoldCta.disabled || undefined}
                data-selected="true"
                className="flex h-full min-h-[48px] flex-1 items-center justify-center gap-2.5 rounded-[21px] bg-[#E0B93D] px-4 text-[16px] font-extrabold text-[#0A0A0A] outline-none transition active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0A0A0A]/60"
              >
                <SingleIcon className="h-[20px] w-[20px] shrink-0" strokeWidth={2.3} aria-hidden />
                <span className="truncate">{singleGoldCta.label}</span>
              </Link>
            ) : (
              <button
                type="button"
                disabled={singleGoldCta.disabled}
                aria-disabled={singleGoldCta.disabled || undefined}
                onClick={singleGoldCta.onPress}
                data-selected="true"
                className="flex h-full min-h-[48px] flex-1 items-center justify-center gap-2.5 rounded-[21px] bg-[#E0B93D] px-4 text-[16px] font-extrabold text-[#0A0A0A] outline-none transition active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0A0A0A]/60 disabled:opacity-60"
              >
                <SingleIcon className="h-[20px] w-[20px] shrink-0" strokeWidth={2.3} aria-hidden />
                <span className="truncate">{singleGoldCta.label}</span>
              </button>
            )
          ) : (
            <>
              <button
                type="button"
                aria-label="Previous"
                disabled={prevDisabled}
                aria-disabled={prevDisabled || undefined}
                onClick={onPrevLesson}
                {...holdProps("prev", prevDisabled)}
                data-selected={selected === "prev" ? "true" : "false"}
                className={base + (isWideAction ? " w-[64px] shrink-0 " : " flex-1 basis-0 ") + tile(selected === "prev") + " disabled:opacity-45"}
              >
                <ArrowLeft className="h-[28px] w-[28px]" strokeWidth={2.25} aria-hidden />
              </button>

              {centerAction && CenterIcon ? (
                <button
                  type="button"
                  aria-label={centerAction.label}
                  disabled={centerAction.disabled}
                  aria-disabled={centerAction.disabled || undefined}
                  onClick={centerAction.onPress}
                  data-selected={selected === "center" ? "true" : "false"}
                  data-testid="lesson-nav-center-action"
                  className={
                    isWideAction
                      ? `flex h-full min-h-[48px] min-w-0 flex-1 flex-row items-center justify-center gap-2.5 px-4 text-[#0A0A0A] outline-none transition-[background-color,border-radius] duration-150 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0A0A0A]/60 disabled:opacity-45 ${tile(selected === "center")}`
                      : base + " flex-[1.35] basis-0 px-1 " + tile(selected === "center") + " disabled:opacity-45"
                  }
                >
                  <CenterIcon className={isWideAction ? "h-[22px] w-[22px] shrink-0" : "h-[26px] w-[26px] shrink-0"} strokeWidth={2.25} aria-hidden />
                  <span
                    className={
                      isWideAction
                        ? "whitespace-nowrap text-[17px] font-extrabold leading-none tracking-[-0.01em]"
                        : "whitespace-nowrap text-[12px] font-extrabold leading-none tracking-[0.01em]"
                    }
                  >
                    {centerAction.label}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  aria-label={playDisabled ? "Play narration (no audio for this lesson)" : playing ? "Pause narration" : "Play narration"}
                  aria-pressed={playing}
                  disabled={playDisabled}
                  aria-disabled={playDisabled || undefined}
                  onClick={onTogglePlay}
                  data-selected={selected === "center" ? "true" : "false"}
                  className={base + " flex-[1.3] basis-0 " + tile(selected === "center") + " disabled:opacity-45"}
                >
                  {playing && !playDisabled ? (
                    <Pause className="h-[28px] w-[28px]" strokeWidth={2.25} aria-hidden />
                  ) : (
                    <Play className="h-[28px] w-[28px]" strokeWidth={2.25} aria-hidden />
                  )}
                  <span className="text-[13px] font-extrabold leading-none tracking-[0.01em]">
                    {playing && !playDisabled ? "Pause" : "Play"}
                  </span>
                </button>
              )}

              {!isWideAction && (
                nextOverride ? (
                  nextOverride.href ? (
                    <Link
                      href={nextOverride.href}
                      aria-label={nextOverride.kind === "exam" ? "Take exam" : "Finish"}
                      data-selected={selected === "next" ? "true" : "false"}
                      className={base + " flex-1 basis-0 " + tile(selected === "next")}
                    >
                      {nextOverride.kind === "exam" ? (
                        <GraduationCap className="h-[26px] w-[26px]" strokeWidth={2.25} aria-hidden />
                      ) : (
                        <Flag className="h-[26px] w-[26px]" strokeWidth={2.25} aria-hidden />
                      )}
                      <span className="whitespace-nowrap text-[12px] font-extrabold leading-none tracking-[0.01em]">
                        {nextOverride.kind === "exam" ? "Exam" : "Finish"}
                      </span>
                    </Link>
                  ) : (
                    <button
                      type="button"
                      aria-label={nextOverride.kind === "exam" ? "Take exam" : "Finish"}
                      onClick={nextOverride.onPress}
                      {...holdProps("next", false)}
                      data-selected={selected === "next" ? "true" : "false"}
                      className={base + " flex-1 basis-0 " + tile(selected === "next")}
                    >
                      {nextOverride.kind === "exam" ? (
                        <GraduationCap className="h-[26px] w-[26px]" strokeWidth={2.25} aria-hidden />
                      ) : (
                        <Flag className="h-[26px] w-[26px]" strokeWidth={2.25} aria-hidden />
                      )}
                      <span className="whitespace-nowrap text-[12px] font-extrabold leading-none tracking-[0.01em]">
                        {nextOverride.kind === "exam" ? "Exam" : "Finish"}
                      </span>
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    aria-label="Next"
                    disabled={nextDisabled}
                    aria-disabled={nextDisabled || undefined}
                    onClick={onNextLesson}
                    {...holdProps("next", nextDisabled)}
                    data-selected={selected === "next" ? "true" : "false"}
                    className={base + " flex-1 basis-0 " + tile(selected === "next") + " disabled:opacity-45"}
                  >
                    <ArrowRight className="h-[28px] w-[28px]" strokeWidth={2.25} aria-hidden />
                  </button>
                )
              )}
            </>
          )}
        </div>
      </div>
    </nav>
  );
}
