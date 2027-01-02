"use client";

import { useState } from "react";
import { RotateCcw } from "lucide-react";

export type LearnerQuickReviewOption = {
  id: string;
  label: string;
};

const LETTERS = ["A", "B", "C", "D"];

/**
 * Shared Learner Player chapter-end Quick Review sheet (Screen 13).
 * Centered overlay on desktop, rounded bottom sheet with grab handle on mobile.
 */
export function LearnerQuickReviewSheet({
  questionIndex = 0,
  totalQuestions = 3,
  prompt,
  options,
  correctOptionId,
  explanation,
  onRewatch,
  onNext,
}: {
  questionIndex?: number;
  totalQuestions?: number;
  prompt: string;
  options: LearnerQuickReviewOption[];
  correctOptionId?: string;
  explanation?: string;
  onRewatch: () => void;
  onNext: (isCorrect: boolean) => void;
}) {
  const [selectedId, setSelectedId] = useState<string>(options[0]?.id ?? "");
  const [checked, setChecked] = useState(false);

  const isCorrect = Boolean(correctOptionId && selectedId === correctOptionId);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quick review"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4"
    >
      <div className="w-full max-w-lg space-y-4 rounded-t-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5 shadow-2xl sm:rounded-3xl sm:p-6">
        {/* Grab handle */}
        <div className="flex justify-center" aria-hidden>
          <span className="h-1.5 w-12 rounded-full bg-ink-500/25" />
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-gold">
            Quick Review · {questionIndex + 1} of {totalQuestions}
          </span>
          <div className="flex items-center gap-1.5" aria-hidden>
            {Array.from({ length: totalQuestions }).map((_, i) => (
              <span
                key={i}
                className={`h-1.5 w-6 rounded-full ${
                  i <= questionIndex ? "bg-gold" : "bg-[rgb(var(--surface-muted))]"
                }`}
              />
            ))}
          </div>
        </div>

        <h3 className="text-lg font-black leading-snug text-ink sm:text-xl">
          {prompt}
        </h3>

        <div className="space-y-2.5">
          {options.slice(0, 4).map((opt, idx) => {
            const letter = LETTERS[idx] ?? String(idx + 1);
            const selected = selectedId === opt.id;
            const showCorrect = checked && correctOptionId === opt.id;
            const showWrong = checked && selected && !isCorrect;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={checked}
                onClick={() => setSelectedId(opt.id)}
                className={`flex w-full items-center gap-3 rounded-2xl border p-3.5 text-left transition ${
                  showCorrect
                    ? "border-emerald-500 bg-emerald-500/10"
                    : showWrong
                      ? "border-red-500 bg-red-500/10"
                      : selected
                        ? "border-gold bg-gold/10 ring-1 ring-gold/25"
                        : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]/30 hover:border-gold/40"
                }`}
              >
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-black ${
                    showCorrect
                      ? "bg-emerald-500 text-white"
                      : showWrong
                        ? "bg-red-500 text-white"
                        : selected
                          ? "bg-gold text-[#0A0A0A]"
                          : "bg-[rgb(var(--surface-muted))] text-ink-500"
                  }`}
                >
                  {letter}
                </span>
                <span className="min-w-0 flex-1 text-sm font-bold text-ink">
                  {opt.label}
                </span>
              </button>
            );
          })}
        </div>

        {checked && explanation && (
          <p className="rounded-xl border border-gold/25 bg-gold/10 px-3.5 py-2.5 text-xs font-medium text-ink">
            {explanation}
          </p>
        )}

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={onRewatch}
            className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-sm font-bold text-ink"
          >
            <RotateCcw className="h-4 w-4" aria-hidden />
            <span>Rewatch</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (!checked) {
                setChecked(true);
              } else {
                onNext(isCorrect);
              }
            }}
            className="min-h-12 rounded-xl bg-gold text-sm font-extrabold text-[#0A0A0A]"
          >
            {checked ? "Continue" : "Check answer"}
          </button>
        </div>
      </div>
    </div>
  );
}
