"use client";

import Link from "next/link";
import { ArrowLeft, ArrowRight, ChevronLeft, Pause, Play } from "lucide-react";
import { useState } from "react";
import type React from "react";

export interface LessonRoomNavProps {
  /** Where the back chevron goes (leaves the course). */
  exitHref: string;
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
}

type Held = "prev" | "next" | null;

/**
 * Lesson room bottom nav (approved v5 design):
 * black floating bar with the Exit chevron on the left; a darker-gold (#B8921F) section on the right
 * holding Previous lesson, Play/Pause and Next lesson, edge to edge and touching.
 * Only the selected button is a rounded bright-gold (#E0B93D) tile. Play/Pause is selected by default;
 * Previous or Next becomes the rounded tile while it is pressed or focused.
 */
export function LessonRoomNav({
  exitHref,
  onPrevLesson,
  prevDisabled,
  onNextLesson,
  nextDisabled,
  playing,
  onTogglePlay,
  playDisabled,
  progress = 0,
}: LessonRoomNavProps) {
  const [held, setHeld] = useState<Held>(null);
  const selected: "prev" | "play" | "next" = held ?? "play";

  const base =
    "flex h-full min-w-0 flex-col items-center justify-center gap-[4px] text-[#0A0A0A] outline-none transition-[background-color,border-radius] duration-150 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0A0A0A]/60 disabled:cursor-default";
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

  return (
    <nav
      aria-label="Lesson navigation"
      className="safe-bottom relative z-30 flex shrink-0 justify-center px-3 pb-[max(12px,env(safe-area-inset-bottom))] pt-1"
    >
      <div
        className="relative flex h-[84px] w-full max-w-[540px] items-stretch gap-[8px] rounded-[26px] bg-[#0A0A0A] p-[6px] shadow-[0_12px_32px_-4px_rgba(10,10,10,0.28),0_4px_12px_rgba(10,10,10,0.14)]"
        data-testid="lesson-room-nav"
      >
        {playing && !playDisabled ? (
          <span
            aria-hidden="true"
            data-testid="lesson-room-progress"
            className="absolute left-[76px] right-[12px] top-[-9px] block h-[3px] overflow-hidden rounded-[3px] bg-[rgba(10,10,10,0.14)] [[data-theme=dark]_&]:bg-[rgba(255,255,255,0.16)]"
          >
            <i className="block h-full rounded-[3px] bg-[#C9A227] transition-[width] duration-300" style={{ width: pct + "%" }} />
          </span>
        ) : null}
        <Link
          href={exitHref}
          aria-label="Exit course"
          className="flex w-[56px] shrink-0 items-center justify-center rounded-[20px] text-white transition hover:bg-white/10 active:scale-95"
        >
          <ChevronLeft className="h-[28px] w-[28px]" strokeWidth={2.4} />
        </Link>
        <div
          className="flex min-w-0 flex-1 items-stretch gap-0 overflow-hidden rounded-[21px] bg-[#B8921F] p-0"
          data-testid="lesson-room-gold"
        >
          <button
            type="button"
            aria-label="Previous lesson"
            disabled={prevDisabled}
            onClick={onPrevLesson}
            {...holdProps("prev", prevDisabled)}
            data-selected={selected === "prev" ? "true" : "false"}
            className={base + " flex-1 basis-0 " + tile(selected === "prev") + " disabled:opacity-45"}
          >
            <ArrowLeft className="h-[26px] w-[26px]" strokeWidth={2.25} />
            <span className="text-[12px] font-extrabold leading-none tracking-[0.01em]">Previous</span>
          </button>
          <button
            type="button"
            aria-label={playDisabled ? "Play narration (no audio for this lesson)" : playing ? "Pause narration" : "Play narration"}
            aria-pressed={playing}
            disabled={playDisabled}
            onClick={onTogglePlay}
            data-selected={selected === "play" ? "true" : "false"}
            className={base + " flex-[1.3] basis-0 " + tile(selected === "play") + " disabled:opacity-45"}
          >
            {playing && !playDisabled ? (
              <Pause className="h-[28px] w-[28px]" strokeWidth={2.25} />
            ) : (
              <Play className="h-[28px] w-[28px]" strokeWidth={2.25} />
            )}
            <span className="text-[13px] font-extrabold leading-none tracking-[0.01em]">
              {playing && !playDisabled ? "Pause" : "Play"}
            </span>
          </button>
          <button
            type="button"
            aria-label="Next lesson"
            disabled={nextDisabled}
            onClick={onNextLesson}
            {...holdProps("next", nextDisabled)}
            data-selected={selected === "next" ? "true" : "false"}
            className={base + " flex-1 basis-0 " + tile(selected === "next") + " disabled:opacity-45"}
          >
            <ArrowRight className="h-[26px] w-[26px]" strokeWidth={2.25} />
            <span className="text-[12px] font-extrabold leading-none tracking-[0.01em]">Next</span>
          </button>
        </div>
      </div>
    </nav>
  );
}
