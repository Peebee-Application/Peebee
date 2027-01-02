"use client";

import { Check, History, ListChecks, Loader2, RotateCcw, X } from "lucide-react";
import { StudioCard, StudioObsidianSurface, studioStatusChipClass } from "./studio-ui";

export type GenerationStageItem = {
  key: string;
  label: string;
  status: "done" | "active" | "pending" | "failed";
  meta?: string;
};

export type GenerationLessonItem = {
  index: number;
  title?: string;
  status: "ready" | "quiz" | "pending";
};

const DEFAULT_STAGES: GenerationStageItem[] = [
  { key: "queued", label: "Queued", status: "done" },
  { key: "outline", label: "Outline", status: "done" },
  { key: "lessons", label: "Lessons", status: "done" },
  { key: "quizzes", label: "Quizzes", status: "active" },
  { key: "images", label: "Images", status: "pending" },
  { key: "audio", label: "Audio", status: "pending" },
  { key: "done", label: "Done", status: "pending" },
];

/**
 * Shared Generation Progress view (Screen 02 — Desktop & Mobile, Light & Dark).
 */
export function GenerationProgressCard({
  title,
  progressPct,
  stageLabel = "Quizzes",
  etaText = "About 3 min left",
  requestKey,
  lessons = [],
  totalLessons,
  stages = DEFAULT_STAGES,
  canRetry = false,
  onCancel,
  onRetry,
}: {
  title: string;
  progressPct: number;
  stageLabel?: string;
  etaText?: string;
  requestKey?: string;
  lessons?: GenerationLessonItem[];
  totalLessons?: number;
  stages?: GenerationStageItem[];
  canRetry?: boolean;
  onCancel?: () => void;
  onRetry?: () => void;
}) {
  const pct = Math.min(100, Math.max(0, Math.round(progressPct)));
  const readyCount = lessons.filter((l) => l.status !== "pending").length;
  const total = totalLessons ?? Math.max(lessons.length, 1);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Obsidian hero progress card + Lessons so far */}
        <div className="space-y-4 lg:col-span-7">
          <StudioObsidianSurface className="space-y-4 p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#E6C554]">
                  Generating
                </p>
                <h2 className="truncate text-lg font-black text-white sm:text-xl">
                  {title}
                </h2>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#E6C554]/20 px-3 py-1 text-xs font-bold text-[#F0CF65]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                <span>{stageLabel}</span>
              </span>
            </div>

            <div className="flex items-end justify-between gap-2">
              <span className="text-4xl font-black tabular-nums text-white sm:text-5xl">
                {pct}%
              </span>
              <span className="text-xs font-medium text-white/60">{etaText}</span>
            </div>

            <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full bg-gold transition-all duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>

            {requestKey && (
              <p className="font-mono text-xs text-white/55">
                requestKey · <span className="text-white/80">{requestKey}</span>
              </p>
            )}
          </StudioObsidianSurface>

          <StudioCard className="space-y-3 p-4">
            <div className="flex items-center gap-2">
              <ListChecks className="h-4 w-4 text-gold" aria-hidden />
              <h3 className="text-sm font-extrabold text-ink">Lessons so far</h3>
              <span className="rounded-full bg-[rgb(var(--surface-muted))] px-2 py-0.5 text-[11px] font-bold text-ink-500">
                {readyCount} of {total}
              </span>
            </div>

            <div className="space-y-2">
              {lessons.map((lesson) => (
                <div
                  key={lesson.index}
                  className="flex items-center gap-3 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]/45 px-3 py-2.5"
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gold/15 text-xs font-extrabold tabular-nums text-gold">
                    {lesson.index}
                  </span>
                  {lesson.status === "pending" ? (
                    <div className="h-3.5 flex-1 animate-pulse rounded-full bg-[rgb(var(--surface-muted))]" />
                  ) : (
                    <>
                      <span className="min-w-0 flex-1 truncate text-xs font-bold text-ink sm:text-sm">
                        {lesson.title}
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${studioStatusChipClass(
                          lesson.status === "quiz" ? "published" : "ready",
                        )}`}
                      >
                        {lesson.status === "quiz" ? "Quiz" : "Ready"}
                      </span>
                    </>
                  )}
                </div>
              ))}
            </div>
          </StudioCard>
        </div>

        {/* Right: Vertical Stage Log */}
        <StudioCard className="space-y-4 p-4 lg:col-span-5">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-gold" aria-hidden />
            <h3 className="text-sm font-extrabold text-ink">Stage log</h3>
          </div>

          <ol className="relative space-y-4 pl-1">
            {stages.map((st, idx) => {
              const isLast = idx === stages.length - 1;
              return (
                <li key={st.key} className="relative flex items-center gap-3">
                  {!isLast && (
                    <span
                      aria-hidden
                      className={`absolute left-[15px] top-8 h-[calc(100%-8px)] w-0.5 ${
                        st.status === "done" ? "bg-gold" : "bg-[var(--border-faint)]"
                      }`}
                    />
                  )}
                  <span
                    className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-extrabold ${
                      st.status === "done"
                        ? "bg-gold text-[#0A0A0A]"
                        : st.status === "active"
                          ? "border-2 border-gold bg-[#0A0A0A] text-[#E6C554]"
                          : st.status === "failed"
                            ? "bg-red-500 text-white"
                            : "bg-[rgb(var(--surface-muted))] text-ink-500"
                    }`}
                  >
                    {st.status === "done" ? (
                      <Check className="h-4 w-4 stroke-[3]" />
                    ) : st.status === "active" ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      idx + 1
                    )}
                  </span>
                  <span
                    className={`min-w-0 flex-1 text-sm ${
                      st.status === "done" || st.status === "active"
                        ? "font-extrabold text-ink"
                        : "font-semibold text-ink-500"
                    }`}
                  >
                    {st.label}
                  </span>
                  {st.meta && (
                    <span className="shrink-0 font-mono text-xs text-ink-500">
                      {st.meta}
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
        </StudioCard>
      </div>

      {/* Action footer */}
      {(onCancel || onRetry) && (
        <div className="flex items-center justify-end gap-2.5">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-5 text-sm font-bold text-ink"
            >
              <X className="h-4 w-4" aria-hidden />
              <span>Cancel</span>
            </button>
          )}
          {onRetry && (
            <button
              type="button"
              disabled={!canRetry}
              onClick={onRetry}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[rgb(var(--surface-muted))] px-5 text-sm font-bold text-ink transition enabled:bg-gold enabled:text-[#0A0A0A] disabled:opacity-60"
            >
              <RotateCcw className="h-4 w-4" aria-hidden />
              <span>Retry</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
