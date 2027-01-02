"use client";

import { ChevronRight, Clock, Film, Lock, MessageSquare, X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";

export interface LessonDrawerSlide {
  id: string;
  title: string;
}

export interface LessonDrawerModule {
  stageNumber: number;
  title: string;
  subtitle: string;
  slides: LessonDrawerSlide[];
  isLocked?: boolean;
}

export interface LessonDrawerProps {
  open: boolean;
  onClose: () => void;
  /** Element to return focus to when the drawer closes (e.g. the nav Lessons button). */
  returnFocusRef?: React.RefObject<HTMLElement | null>;
  isDaylight?: boolean;
  courseTitle: string;
  courseSubtitle?: string;
  category?: string;
  depth?: string;
  estimatedMinutes?: number;
  doneCount: number;
  totalCount: number;
  modules: LessonDrawerModule[];
  currentStageNumber: number;
  currentSlideIndex: number;
  onSelectSlide: (stageNumber: number, slideIndex: number) => void;
  onOpenReview?: () => void;
  onOpenChapters?: () => void;
  footer?: ReactNode;
}

function firstSentence(text?: string): string {
  if (!text) return "";
  const cleaned = text.replace(/\s+/g, " ").trim();
  const match = cleaned.match(/^[^.!?]+[.!?]/);
  return (match ? match[0] : cleaned).trim();
}

/**
 * Refined left-sliding Lessons drawer (Screen C):
 * - Rounded top-right only (`rounded-tr-[28px] rounded-br-none`).
 * - Holds course identity, chips, primary Review & feedback button, optional Video Chapters row,
 *   and module cards with the current module expanded under a 2px gold rail.
 */
export function LessonDrawer({
  open,
  onClose,
  returnFocusRef,
  isDaylight = true,
  courseTitle,
  courseSubtitle,
  category,
  depth,
  estimatedMinutes,
  doneCount,
  totalCount,
  modules,
  currentStageNumber,
  currentSlideIndex,
  onSelectSlide,
  onOpenReview,
  onOpenChapters,
  footer,
}: LessonDrawerProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === "Tab" && panelRef.current) {
        const focusables = panelRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
      returnFocusRef?.current?.focus();
    };
  }, [open, onClose, returnFocusRef]);

  if (!open) return null;

  const chipText = [category, depth].filter(Boolean).join(" · ").toUpperCase();
  const subtitle = firstSentence(courseSubtitle);

  return (
    <div
      className="fixed inset-0 z-50 flex"
      role="presentation"
      onTouchStart={(e) => {
        touchStartX.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        if (touchStartX.current === null) return;
        const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
        if (touchStartX.current - endX > 60) {
          onClose();
        }
        touchStartX.current = null;
      }}
    >
      {/* Scrim over everything including the nav */}
      <button
        type="button"
        aria-label="Close lessons drawer"
        onClick={onClose}
        className="fixed inset-0 bg-black/50 backdrop-blur-[1px] transition-opacity"
      />

      <div
        ref={panelRef}
        id="lesson-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="lesson-drawer"
        className={`relative z-10 flex h-full w-[min(85vw,360px)] flex-col overflow-hidden rounded-tr-[28px] rounded-br-none shadow-[12px_0_32px_-12px_rgba(0,0,0,0.45)] transition-transform duration-200 ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-opacity ${
          isDaylight ? "bg-[#FBF9F4] text-[#0A0A0A]" : "bg-[#171717] text-[#F5F5F5]"
        }`}
      >
        {/* Top course header */}
        <div className="shrink-0 px-5 pb-4 pt-[max(20px,env(safe-area-inset-top))]">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className={`text-[11px] font-extrabold uppercase tracking-[0.12em] ${isDaylight ? "text-[#8A6A10]" : "text-[#E0B93D]"}`}>
                Peebee Learn
              </p>
              <h2
                id={titleId}
                className="mt-1 line-clamp-2 text-[22px] font-extrabold leading-[1.15] tracking-[-0.02em]"
                title={courseTitle}
              >
                {courseTitle}
              </h2>
              {subtitle && (
                <p className={`mt-1.5 line-clamp-2 text-[14px] leading-[1.35] ${isDaylight ? "text-[#5B5648]" : "text-[#B5B0A3]"}`}>
                  {subtitle}
                </p>
              )}
            </div>
            <button
              ref={closeBtnRef}
              type="button"
              onClick={onClose}
              aria-label="Close lessons"
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition ${
                isDaylight ? "bg-black/5 text-[#0A0A0A] hover:bg-black/10" : "bg-white/10 text-[#F5F5F5] hover:bg-white/15"
              }`}
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {(chipText || (estimatedMinutes && estimatedMinutes > 0)) && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {chipText && (
                <span
                  className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-[0.06em] ${
                    isDaylight ? "bg-[#F6EDD0] text-[#8A6A10]" : "bg-[rgba(201,162,39,0.16)] text-[#E0B93D]"
                  }`}
                >
                  {chipText}
                </span>
              )}
              {estimatedMinutes && estimatedMinutes > 0 ? (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                    isDaylight ? "bg-black/5 text-[#5B5648]" : "bg-white/10 text-[#B5B0A3]"
                  }`}
                >
                  <Clock className="h-3 w-3" aria-hidden />
                  {estimatedMinutes} min
                </span>
              ) : null}
            </div>
          )}

          {onOpenReview && (
            <button
              type="button"
              data-testid="lesson-drawer-review"
              onClick={() => {
                onOpenReview();
              }}
              className="mt-4 flex h-[56px] w-full items-center justify-between gap-3 rounded-[18px] bg-[#C9A227] px-4 text-[15px] font-extrabold text-[#0A0A0A] transition active:scale-[0.99]"
            >
              <span className="flex items-center gap-2.5">
                <MessageSquare className="h-5 w-5" strokeWidth={2.2} aria-hidden />
                <span>Review &amp; feedback</span>
              </span>
              <ChevronRight className="h-5 w-5" aria-hidden />
            </button>
          )}

          {onOpenChapters && (
            <button
              type="button"
              onClick={() => {
                onOpenChapters();
                onClose();
              }}
              className={`mt-2 flex h-[48px] w-full items-center justify-between gap-3 rounded-[14px] border px-3.5 text-[14px] font-bold transition ${
                isDaylight
                  ? "border-black/10 bg-white text-[#0A0A0A] hover:bg-black/5"
                  : "border-white/10 bg-[#222222] text-[#F5F5F5] hover:bg-white/10"
              }`}
            >
              <span className="flex items-center gap-2">
                <Film className="h-4 w-4 text-[#C9A227]" aria-hidden />
                <span>Video chapters</span>
              </span>
              <ChevronRight className="h-4 w-4 opacity-60" aria-hidden />
            </button>
          )}
        </div>

        {/* Lessons list */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6">
          <div className="mb-2.5 flex items-center justify-between">
            <span className={`text-[11px] font-extrabold uppercase tracking-[0.1em] ${isDaylight ? "text-[#5B5648]" : "text-[#B5B0A3]"}`}>
              Lessons
            </span>
            <span className={`text-[12px] font-bold ${isDaylight ? "text-[#5B5648]" : "text-[#B5B0A3]"}`}>
              {doneCount} of {totalCount} done
            </span>
          </div>

          <div className="space-y-2.5">
            {modules.map((mod) => {
              const isCurrent = mod.stageNumber === currentStageNumber;
              return (
                <div
                  key={mod.stageNumber}
                  className={`rounded-[18px] transition ${
                    isCurrent
                      ? isDaylight
                        ? "border-2 border-[#C9A227] bg-[#F6EDD0]"
                        : "border-2 border-[#C9A227] bg-[rgba(201,162,39,0.16)]"
                      : isDaylight
                        ? "border border-black/10 bg-white"
                        : "border border-white/10 bg-[#222222]"
                  }`}
                >
                  <button
                    type="button"
                    disabled={mod.isLocked}
                    onClick={() => {
                      onSelectSlide(mod.stageNumber, 0);
                      onClose();
                    }}
                    className="flex min-h-[60px] w-full items-center gap-3 px-3 py-2.5 text-left disabled:opacity-55"
                  >
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] text-[14px] font-extrabold ${
                        isCurrent
                          ? "bg-[#C9A227] text-[#0A0A0A]"
                          : isDaylight
                            ? "bg-black/5 text-[#0A0A0A]"
                            : "bg-white/10 text-[#F5F5F5]"
                      }`}
                    >
                      {mod.isLocked ? <Lock className="h-4 w-4" aria-hidden /> : mod.stageNumber}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-extrabold leading-tight" title={mod.title}>
                        {mod.title}
                      </p>
                      <p className={`mt-0.5 truncate text-[12px] font-medium ${isDaylight ? "text-[#5B5648]" : "text-[#B5B0A3]"}`}>
                        {mod.subtitle}
                      </p>
                    </div>
                    <ChevronRight className={`h-4 w-4 shrink-0 ${isCurrent ? "rotate-90 text-[#8A6A10] dark:text-[#E0B93D]" : "opacity-50"}`} aria-hidden />
                  </button>

                  {isCurrent && mod.slides.length > 0 && (
                    <div className="pb-3 pl-[30px] pr-3">
                      <div className="border-l-2 border-[#C9A227] pl-3.5 space-y-1">
                        {mod.slides.map((slide, idx) => {
                          const activeSlide = idx === currentSlideIndex;
                          return (
                            <button
                              key={slide.id}
                              type="button"
                              onClick={() => {
                                onSelectSlide(mod.stageNumber, idx);
                                onClose();
                              }}
                              className={`flex min-h-[36px] w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-[13px] transition ${
                                activeSlide
                                  ? "font-extrabold"
                                  : isDaylight
                                    ? "font-medium text-[#5B5648] hover:text-[#0A0A0A]"
                                    : "font-medium text-[#B5B0A3] hover:text-[#F5F5F5]"
                              }`}
                            >
                              <span className="truncate">{slide.title}</span>
                              {activeSlide && (
                                <span className="h-2 w-2 shrink-0 rounded-full bg-[#C9A227]" aria-hidden />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {footer && <div className="mt-4">{footer}</div>}
        </div>
      </div>
    </div>
  );
}
