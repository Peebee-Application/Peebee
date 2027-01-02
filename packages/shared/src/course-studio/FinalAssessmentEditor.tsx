"use client";

import { useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  GraduationCap,
  Minus,
  Pencil,
  Plus,
  Sparkles,
} from "lucide-react";
import { StudioCard } from "./studio-ui";

export type FinalAssessmentQuestion = {
  id: string;
  prompt: string;
  moduleTag?: string;
};

export type FinalAssessmentConfig = {
  questionCount: number;
  timeLimitMinutes: number;
  passScorePct: number;
  questions: FinalAssessmentQuestion[];
};

function SliderCard({
  label,
  valueLabel,
  value,
  min,
  max,
  step = 1,
  onChange,
}: {
  label: string;
  valueLabel: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (next: number) => void;
}) {
  return (
    <StudioCard className="space-y-3 p-4">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-bold text-ink-500">{label}</span>
        <span className="text-xl font-black tabular-nums text-ink">{valueLabel}</span>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onChange(Math.max(min, value - step))}
          aria-label={`Decrease ${label}`}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink hover:border-gold"
        >
          <Minus className="h-4 w-4" />
        </button>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          aria-label={label}
          className="h-2 flex-1 cursor-pointer accent-[#C9A227]"
        />
        <button
          type="button"
          onClick={() => onChange(Math.min(max, value + step))}
          aria-label={`Increase ${label}`}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink hover:border-gold"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>
      <div className="flex justify-between text-[11px] font-semibold tabular-nums text-ink-500">
        <span>{min}{label.includes("Pass") ? "%" : ""}</span>
        <span>{max}{label.includes("Pass") ? "%" : ""}</span>
      </div>
    </StudioCard>
  );
}

/**
 * Shared Final Assessment Editor (Screen 09 — Desktop & Mobile, Light & Dark).
 * Matches the 3-card slider header (Questions 10–20, Time limit 5–45 min, Pass score 50–100%)
 * and expandable question list with module tags.
 */
export function FinalAssessmentEditor({
  value,
  onChange,
  onAiRegenerate,
  onEditQuestion,
}: {
  value: FinalAssessmentConfig;
  onChange: (next: FinalAssessmentConfig) => void;
  onAiRegenerate?: () => void;
  onEditQuestion?: (question: FinalAssessmentQuestion) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const visibleQuestions = expanded ? value.questions : value.questions.slice(0, 8);
  const hiddenCount = Math.max(0, value.questions.length - visibleQuestions.length);

  function addQuestion() {
    const id = `fq-${Date.now()}`;
    onChange({
      ...value,
      questionCount: Math.min(20, Math.max(value.questionCount, value.questions.length + 1)),
      questions: [
        ...value.questions,
        { id, prompt: "New final assessment question", moduleTag: "M1" },
      ],
    });
  }

  return (
    <div className="space-y-4">
      {/* 3-card parameter header */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <SliderCard
          label="Questions"
          valueLabel={String(value.questionCount)}
          value={value.questionCount}
          min={10}
          max={20}
          step={1}
          onChange={(v) => onChange({ ...value, questionCount: v })}
        />
        <SliderCard
          label="Time limit"
          valueLabel={`${value.timeLimitMinutes} min`}
          value={value.timeLimitMinutes}
          min={5}
          max={45}
          step={5}
          onChange={(v) => onChange({ ...value, timeLimitMinutes: v })}
        />
        <SliderCard
          label="Pass score"
          valueLabel={`${value.passScorePct}%`}
          value={value.passScorePct}
          min={50}
          max={100}
          step={5}
          onChange={(v) => onChange({ ...value, passScorePct: v })}
        />
      </div>

      {/* Expandable question list */}
      <StudioCard className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <GraduationCap className="h-4 w-4 text-gold" aria-hidden />
            <h3 className="text-sm font-extrabold text-ink">Final assessment</h3>
            <span className="rounded-full bg-[rgb(var(--surface-muted))] px-2 py-0.5 text-[11px] font-bold tabular-nums text-ink-500">
              {value.questions.length}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!onAiRegenerate}
              onClick={onAiRegenerate}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 text-xs font-bold text-ink hover:border-gold disabled:opacity-45"
            >
              <Sparkles className="h-3.5 w-3.5 text-gold" aria-hidden />
              <span>AI regenerate</span>
            </button>
            <button
              type="button"
              onClick={addQuestion}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-gold px-3.5 text-xs font-extrabold text-[#0A0A0A]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden />
              <span>Add</span>
            </button>
          </div>
        </div>

        <div className="divide-y divide-[var(--border-faint)]">
          {visibleQuestions.map((q, idx) => (
            <div key={q.id} className="flex items-center gap-3 py-2.5">
              <span className="w-6 shrink-0 font-mono text-xs font-bold tabular-nums text-ink-500">
                {String(idx + 1).padStart(2, "0")}
              </span>
              <p className="min-w-0 flex-1 truncate text-xs font-semibold text-ink sm:text-sm">
                {q.prompt}
              </p>
              {q.moduleTag && (
                <span className="hidden shrink-0 rounded-full bg-[rgb(var(--surface-muted))] px-2 py-0.5 text-[10px] font-bold text-ink-500 sm:inline">
                  {q.moduleTag}
                </span>
              )}
              <button
                type="button"
                onClick={() => onEditQuestion?.(q)}
                aria-label={`Edit question ${idx + 1}`}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-ink-500 hover:border-gold hover:text-ink"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>

        {value.questions.length > 8 && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-extrabold text-gold hover:underline"
          >
            {expanded ? (
              <>
                <ChevronUp className="h-4 w-4" aria-hidden />
                <span>Show fewer questions</span>
              </>
            ) : (
              <>
                <ChevronDown className="h-4 w-4" aria-hidden />
                <span>{hiddenCount} more questions</span>
              </>
            )}
          </button>
        )}
      </StudioCard>
    </div>
  );
}
