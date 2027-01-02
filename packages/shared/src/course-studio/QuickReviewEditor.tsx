"use client";

import { useState } from "react";
import {
  CheckCircle2,
  GripVertical,
  ListChecks,
  Lock,
  Minus,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { StudioCard, StudioToggle } from "./studio-ui";

export type QuickReviewOption = {
  id: string;
  label: string;
};

export type QuickReviewQuestion = {
  id: string;
  prompt: string;
  options: QuickReviewOption[];
  correctOptionId: string;
  explanation: string;
};

export type QuickReviewConfig = {
  questions: QuickReviewQuestion[];
  passScorePct: number;
  lockNextUntilPassed: boolean;
  maxSlots?: number;
};

const OPTION_LETTERS = ["A", "B", "C", "D"];

function makeEmptyQuestion(idx: number): QuickReviewQuestion {
  const opts = OPTION_LETTERS.map((letter) => ({
    id: `opt-${letter.toLowerCase()}-${Date.now()}-${idx}`,
    label: "",
  }));
  return {
    id: `qq-${Date.now()}-${idx}`,
    prompt: "",
    options: opts,
    correctOptionId: opts[0].id,
    explanation: "",
  };
}

/**
 * Shared Quick Review Quiz Editor (Screen 08 — Desktop & Mobile, Light & Dark).
 * Supports up to 5 MCQs per lesson, tap-to-mark correct answer, explanation,
 * and pass-score gate with "Lock next lesson until passed".
 */
export function QuickReviewEditor({
  lessonTitle,
  value,
  onChange,
  onAiWrite,
}: {
  lessonTitle: string;
  value: QuickReviewConfig;
  onChange: (next: QuickReviewConfig) => void;
  onAiWrite?: () => void;
}) {
  const maxSlots = value.maxSlots ?? 5;
  const [selectedId, setSelectedId] = useState<string>(value.questions[0]?.id ?? "");

  const activeQuestion =
    value.questions.find((q) => q.id === selectedId) ?? value.questions[0] ?? null;

  function updateQuestion(id: string, patch: Partial<QuickReviewQuestion>) {
    onChange({
      ...value,
      questions: value.questions.map((q) => (q.id === id ? { ...q, ...patch } : q)),
    });
  }

  function addQuestion() {
    if (value.questions.length >= maxSlots) return;
    const nextQ = makeEmptyQuestion(value.questions.length + 1);
    onChange({ ...value, questions: [...value.questions, nextQ] });
    setSelectedId(nextQ.id);
  }

  function removeQuestion(id: string) {
    const remaining = value.questions.filter((q) => q.id !== id);
    onChange({ ...value, questions: remaining });
    if (selectedId === id) {
      setSelectedId(remaining[0]?.id ?? "");
    }
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Left: Question editor */}
      <StudioCard className="space-y-4 p-4 sm:p-5 lg:col-span-7">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ListChecks className="h-4 w-4 text-gold" aria-hidden />
            <h3 className="text-sm font-extrabold text-ink">
              {activeQuestion
                ? `Question ${value.questions.findIndex((q) => q.id === activeQuestion.id) + 1}`
                : "Quick Review Question"}
            </h3>
          </div>
          {activeQuestion && value.questions.length > 1 && (
            <button
              type="button"
              onClick={() => removeQuestion(activeQuestion.id)}
              aria-label="Delete question"
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-red-500/20 bg-red-500/10 text-red-500 hover:bg-red-500/20"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {!activeQuestion ? (
          <div className="rounded-2xl border border-dashed border-[var(--border-faint)] p-8 text-center text-sm text-ink-500">
            No questions yet. Click <strong>+ Add question</strong> or <strong>AI write</strong> to start.
          </div>
        ) : (
          <div className="space-y-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-ink-500">Question</span>
              <input
                type="text"
                value={activeQuestion.prompt}
                onChange={(e) => updateQuestion(activeQuestion.id, { prompt: e.target.value })}
                placeholder="Before sending, what should the learner check first?"
                className="min-h-11 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] px-3.5 text-sm font-semibold text-ink outline-none focus:border-gold"
              />
            </label>

            <div className="space-y-2">
              <span className="text-xs font-bold text-ink-500">
                Answers · tap the correct one
              </span>
              <div className="space-y-2">
                {activeQuestion.options.slice(0, 4).map((opt, idx) => {
                  const letter = OPTION_LETTERS[idx] ?? String(idx + 1);
                  const isCorrect = activeQuestion.correctOptionId === opt.id;
                  return (
                    <div
                      key={opt.id}
                      onClick={() =>
                        updateQuestion(activeQuestion.id, { correctOptionId: opt.id })
                      }
                      className={`flex cursor-pointer items-center gap-3 rounded-2xl border p-2.5 transition ${
                        isCorrect
                          ? "border-gold bg-gold/10 ring-1 ring-gold/25"
                          : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]/35 hover:border-gold/40"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          updateQuestion(activeQuestion.id, { correctOptionId: opt.id })
                        }
                        aria-label={`Mark option ${letter} as correct`}
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-black transition ${
                          isCorrect
                            ? "bg-gold text-[#0A0A0A]"
                            : "bg-[rgb(var(--surface-card))] text-ink-500 ring-1 ring-[var(--border-faint)]"
                        }`}
                      >
                        {letter}
                      </button>
                      <input
                        type="text"
                        value={opt.label}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => {
                          const label = e.target.value;
                          updateQuestion(activeQuestion.id, {
                            options: activeQuestion.options.map((o) =>
                              o.id === opt.id ? { ...o, label } : o,
                            ),
                          });
                        }}
                        placeholder={`Option ${letter}`}
                        className="min-w-0 flex-1 bg-transparent text-sm font-semibold text-ink outline-none"
                      />
                      {isCorrect && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-gold/25 px-2.5 py-0.5 text-[11px] font-bold text-[#7A5E08] dark:text-[#F0CF65]">
                          <CheckCircle2 className="h-3 w-3" aria-hidden />
                          <span>Correct</span>
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-ink-500">Explanation</span>
              <textarea
                rows={3}
                value={activeQuestion.explanation}
                onChange={(e) =>
                  updateQuestion(activeQuestion.id, { explanation: e.target.value })
                }
                placeholder="Explain why the correct answer matters so learners retain it."
                className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-input))] p-3 text-sm text-ink outline-none focus:border-gold"
              />
            </label>
          </div>
        )}
      </StudioCard>

      {/* Right: Question slot list + Gate card */}
      <div className="space-y-4 lg:col-span-5">
        <StudioCard className="space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-sm font-extrabold text-ink">{lessonTitle}</span>
            <div className="flex shrink-0 items-center gap-2">
              <span className="text-[11px] font-bold tabular-nums text-ink-500">
                {value.questions.length} of {maxSlots}
              </span>
              <div className="flex items-center gap-1">
                {Array.from({ length: maxSlots }).map((_, i) => (
                  <span
                    key={i}
                    className={`h-1.5 w-4 rounded-full ${
                      i < value.questions.length ? "bg-gold" : "bg-[rgb(var(--surface-muted))]"
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-2">
            {value.questions.map((q, idx) => {
              const active = q.id === activeQuestion?.id;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setSelectedId(q.id)}
                  className={`flex w-full items-center gap-2.5 rounded-xl border p-2.5 text-left transition ${
                    active
                      ? "border-gold bg-gold/10"
                      : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]/40 hover:border-gold/40"
                  }`}
                >
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold tabular-nums ${
                      active
                        ? "bg-gold text-[#0A0A0A]"
                        : "bg-[rgb(var(--surface-card))] text-ink-500 ring-1 ring-[var(--border-faint)]"
                    }`}
                  >
                    {idx + 1}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-xs font-bold text-ink sm:text-sm">
                    {q.prompt || `Untitled question ${idx + 1}`}
                  </span>
                  <GripVertical className="h-4 w-4 shrink-0 text-ink-500/60" aria-hidden />
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={onAiWrite}
              disabled={!onAiWrite}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 text-xs font-bold text-ink hover:border-gold disabled:opacity-45"
            >
              <Sparkles className="h-3.5 w-3.5 text-gold" aria-hidden />
              <span>AI write</span>
            </button>
            <button
              type="button"
              disabled={value.questions.length >= maxSlots}
              onClick={addQuestion}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 text-xs font-bold text-ink hover:border-gold disabled:opacity-45"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden />
              <span>Add question</span>
            </button>
          </div>
        </StudioCard>

        {/* Gate Card */}
        <StudioCard className="space-y-4 p-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-gold" aria-hidden />
            <h4 className="text-sm font-extrabold text-ink">Gate</h4>
          </div>

          <div className="space-y-2">
            <div className="flex items-baseline justify-between">
              <span className="text-xs font-bold text-ink-500">Pass score</span>
              <span className="text-xl font-black tabular-nums text-ink">
                {value.passScorePct}%
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onChange({ ...value, passScorePct: Math.max(40, value.passScorePct - 10) })
                }
                aria-label="Decrease pass score"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink hover:border-gold"
              >
                <Minus className="h-4 w-4" />
              </button>
              <input
                type="range"
                min={40}
                max={100}
                step={5}
                value={value.passScorePct}
                onChange={(e) => onChange({ ...value, passScorePct: Number(e.target.value) })}
                aria-label="Quick review pass score"
                className="h-2 flex-1 cursor-pointer accent-[#C9A227]"
              />
              <button
                type="button"
                onClick={() =>
                  onChange({ ...value, passScorePct: Math.min(100, value.passScorePct + 10) })
                }
                aria-label="Increase pass score"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink hover:border-gold"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]/55 px-3.5 py-2.5">
            <div className="flex items-center gap-2 text-xs font-bold text-ink sm:text-sm">
              <Lock className="h-4 w-4 shrink-0 text-gold" aria-hidden />
              <span>Lock next lesson until passed</span>
            </div>
            <StudioToggle
              checked={value.lockNextUntilPassed}
              onChange={(next) => onChange({ ...value, lockNextUntilPassed: next })}
              ariaLabel="Lock next lesson until passed"
            />
          </div>
        </StudioCard>
      </div>
    </div>
  );
}
