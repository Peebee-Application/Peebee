"use client";

import { AlertCircle } from "lucide-react";

export interface NarrationSlideDotsProps {
  slides: Array<{ id: string }>;
  activeIndex: number;
  /** Current slide narration progress from 0 to 1. */
  progress: number;
  /** True while audio is preparing / loading. */
  loading?: boolean;
  isDaylight?: boolean;
}

/**
 * Slide indicator row with narration progress living inside the active 33x8px gold pill.
 * Inactive slides stay 8x8px round dots with 6px gaps.
 */
export function NarrationSlideDots({
  slides,
  activeIndex,
  progress,
  loading = false,
  isDaylight = true,
}: NarrationSlideDotsProps) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  const pct = Math.round(clamped * 100);

  return (
    <div
      className="flex items-center gap-[6px]"
      aria-label={`Slide ${activeIndex + 1} of ${slides.length}`}
    >
      <style>{`
        @keyframes lr-pill-shimmer {
          0% { transform: translateX(-100%); }
          100% { transform: translateX(200%); }
        }
        .lr-pill-shimmer {
          background: linear-gradient(90deg, transparent 0%, rgba(201,162,39,0.95) 50%, transparent 100%);
          animation: lr-pill-shimmer 1.15s ease-in-out infinite;
        }
        @media (prefers-reduced-motion: reduce) {
          .lr-pill-shimmer {
            animation: none;
            transform: none !important;
            width: 50% !important;
            background: rgba(201,162,39,0.65);
          }
        }
      `}</style>
      {slides.map((sl, i) => {
        const active = i === activeIndex;
        if (!active) {
          return (
            <span
              key={sl.id}
              aria-hidden="true"
              className={`h-[8px] w-[8px] rounded-full ${
                isDaylight ? "bg-black/15" : "bg-white/20"
              }`}
            />
          );
        }
        return (
          <span
            key={sl.id}
            role="progressbar"
            aria-label="Narration progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={loading ? undefined : pct}
            data-testid="narration-progress-pill"
            data-state={loading ? "loading" : clamped > 0 ? "progress" : "idle"}
            className="relative h-[8px] w-[33px] overflow-hidden rounded-full bg-[#C9A227]/[0.28]"
          >
            {loading ? (
              <span
                aria-hidden="true"
                className="lr-pill-shimmer block h-full w-1/2 rounded-full"
              />
            ) : (
              <span
                aria-hidden="true"
                className="block h-full rounded-[inherit] bg-[#C9A227] transition-[width] duration-200 ease-linear motion-reduce:transition-none"
                style={{ width: `${clamped * 100}%` }}
              />
            )}
          </span>
        );
      })}
    </div>
  );
}

/**
 * Splits a caption/narration string into clean ~2-line chunks at word boundaries
 * so captions switch parts smoothly instead of truncating with ellipsis.
 */
export function splitCaptionIntoParts(text: string, maxChars = 76): string[] {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxChars) return [cleaned];

  const words = cleaned.split(" ");
  const parts: string[] = [];
  let current = "";

  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current = `${current} ${word}`;
    } else {
      parts.push(current);
      current = word;
    }
  }
  if (current) parts.push(current);
  return parts;
}

/**
 * Returns the active 2-line caption part synced to playback progress (0..1).
 */
export function getSyncedCaptionPart(text: string, progress: number, maxChars = 76): string {
  const parts = splitCaptionIntoParts(text, maxChars);
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0];
  const clamped = Math.max(0, Math.min(0.9999, Number.isFinite(progress) ? progress : 0));
  const idx = Math.floor(clamped * parts.length);
  return parts[idx] ?? parts[parts.length - 1];
}

export interface AudioErrorLineProps {
  isDaylight?: boolean;
  onRetry: () => void;
}

/**
 * Plain red inline audio error message centred just above the nav bar
 * with a soft page-background fade behind it (no card, border, shadow, or bubble).
 */
export function AudioErrorLine({ isDaylight = true, onRetry }: AudioErrorLineProps) {
  return (
    <div
      aria-live="polite"
      data-testid="audio-error-line"
      className={`pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-end justify-center px-5 pb-3 pt-12 bg-gradient-to-t ${
        isDaylight
          ? "from-[#FBF9F4] via-[#FBF9F4]/92 to-transparent text-[#D93025]"
          : "from-[#171717] via-[#171717]/92 to-transparent text-[#FF6B5E]"
      }`}
    >
      <div className="pointer-events-auto flex items-center justify-center gap-1.5 text-[14px] font-medium leading-snug">
        <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={2.2} aria-hidden />
        <span>Audio couldn&apos;t load.</span>
        <button
          type="button"
          onClick={onRetry}
          className="ml-0.5 font-semibold underline underline-offset-2 transition hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current rounded"
        >
          Retry
        </button>
      </div>
    </div>
  );
}
