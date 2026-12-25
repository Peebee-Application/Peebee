"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Award,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  HelpCircle,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import type {
  DynamicQuizAnswer,
  DynamicQuizData,
  DynamicQuizQuestion,
  TemplateEvidenceEvent,
} from "./types.js";
import { VoiceDictationField } from "./VoiceDictationField.js";

export interface DynamicQuizPlayerProps {
  data: DynamicQuizData;
  blockId?: string;
  attemptId?: string;
  onEvidence?: (event: TemplateEvidenceEvent) => void;
  onSubmitServer?: (payload: {
    quizId: string;
    attemptId: string;
    policyVersion: string;
    answers: Record<string, DynamicQuizAnswer>;
  }) => Promise<void>;
}

const LETTERS = ["A", "B", "C", "D", "E", "F", "G", "H"];
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, "0")}`;
}

export function evaluateQuestionLocal(
  q: DynamicQuizQuestion,
  answer: DynamicQuizAnswer,
): { correct: boolean; pendingReview?: boolean; correctSummary: string } {
  switch (q.type) {
    case "single": {
      const idx = q.correctIndex ?? 0;
      return {
        correct: answer === idx,
        correctSummary: q.options?.[idx] ?? "",
      };
    }
    case "multiple": {
      const expected = [...(q.correctIndexes ?? [])].sort((a, b) => a - b);
      const picked = Array.isArray(answer) ? [...answer].sort((a, b) => a - b) : [];
      const correct =
        expected.length === picked.length && expected.every((v, i) => v === picked[i]);
      return {
        correct,
        correctSummary: expected.map((i) => q.options?.[i]).filter(Boolean).join(", "),
      };
    }
    case "true_false":
      return {
        correct: answer === q.answerBool,
        correctSummary: q.answerBool ? "True" : "False",
      };
    case "fill_blank":
    case "short_answer": {
      const text = typeof answer === "string" ? norm(answer) : "";
      const accepted = (q.accepted ?? []).map(norm);
      return {
        correct: Boolean(text) && accepted.includes(text),
        correctSummary: q.accepted?.[0] ?? "",
      };
    }
    case "numerical": {
      const raw =
        typeof answer === "object" && answer !== null && !Array.isArray(answer)
          ? answer.value
          : typeof answer === "string"
            ? answer
            : "";
      const parsed = Number(String(raw).trim());
      const target = q.numericAnswer ?? 0;
      const tol = q.numericTolerance ?? 0.01;
      return {
        correct: String(raw).trim() !== "" && Number.isFinite(parsed) && Math.abs(parsed - target) <= tol,
        correctSummary: `${target}${q.unit ? ` ${q.unit}` : ""}`,
      };
    }
    case "ordering": {
      const opts = q.options ?? [];
      const order = Array.isArray(answer) ? answer : [];
      const correct =
        order.length === opts.length && order.every((pos, idx) => pos === idx);
      return {
        correct,
        correctSummary: opts.join(" → "),
      };
    }
    case "matching": {
      const pairs = q.pairs ?? [];
      const picks = Array.isArray(answer) ? answer : [];
      const correct =
        picks.length === pairs.length && picks.every((rightIdx, leftIdx) => rightIdx === leftIdx);
      return {
        correct,
        correctSummary: pairs.map((p) => `${p.left} — ${p.right}`).join("; "),
      };
    }
    case "extended_response": {
      const text = typeof answer === "string" ? answer.trim() : "";
      return {
        correct: false,
        pendingReview: text.length > 0,
        correctSummary: "Educator rubric review required.",
      };
    }
  }
}

function isQuestionAnswered(q: DynamicQuizQuestion, answer: DynamicQuizAnswer): boolean {
  if (answer === undefined || answer === null) return false;
  if (q.type === "multiple") return Array.isArray(answer) && answer.length > 0;
  if (q.type === "matching") return Array.isArray(answer) && answer.every((v) => v >= 0);
  if (q.type === "ordering") return Array.isArray(answer) && answer.length > 0;
  if (q.type === "numerical") {
    const val = typeof answer === "object" && !Array.isArray(answer) ? answer.value : String(answer);
    return val.trim().length > 0;
  }
  if (typeof answer === "string") return answer.trim().length > 0;
  return true;
}

export const DynamicQuizPlayer: React.FC<DynamicQuizPlayerProps> = ({
  data,
  blockId = "block-quiz-36",
  attemptId = "attempt-local-1",
  onEvidence,
  onSubmitServer,
}) => {
  const draftKey = `peebee:quiz-draft:${data.id}:${attemptId}`;
  const isFormal = data.mode === "formal";

  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, DynamicQuizAnswer>>(() => {
    if (typeof window === "undefined") return {};
    try {
      const raw = window.localStorage.getItem(draftKey);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });
  const [flagged, setFlagged] = useState<Record<string, boolean>>({});
  const [checkedPracticeIds, setCheckedPracticeIds] = useState<Record<string, boolean>>({});
  const [revealedHints, setRevealedHints] = useState<Record<string, boolean>>({});
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState<number>(
    data.timeLimitMinutes ? data.timeLimitMinutes * 60 : 0,
  );
  const [selectedLeftMatch, setSelectedLeftMatch] = useState<number | null>(null);

  const questions = data.questions;
  const activeQuestion = questions[currentIndex];

  // Persist durable draft locally so resize/rotate/reload never loses work
  useEffect(() => {
    if (typeof window === "undefined" || submitted) return;
    try {
      window.localStorage.setItem(draftKey, JSON.stringify(answers));
    } catch {
      // ignore storage quota errors
    }
  }, [answers, draftKey, submitted]);

  const emitEvidence = useCallback(
    (stage: TemplateEvidenceEvent["stage"], payload?: Record<string, unknown>) => {
      onEvidence?.({
        eventId: `${blockId}-${stage}-${Date.now()}`,
        attemptId,
        blockId,
        templateId:
          data.mode === "formal"
            ? "exam_simulator"
            : data.mode === "diagnostic"
              ? "diagnostic_check"
              : "quick_knowledge_check",
        templateVersion: "1.0.0",
        stage,
        timestamp: new Date().toISOString(),
        privacyScope: isFormal ? "school_official" : "learner_private",
        progressAnchor: activeQuestion?.id,
        payload,
      });
    },
    [activeQuestion?.id, attemptId, blockId, data.mode, isFormal, onEvidence],
  );

  useEffect(() => {
    emitEvidence("visited", { mode: data.mode, policyVersion: data.policyVersion });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blockId, data.id]);

  // Formal exam countdown timer
  useEffect(() => {
    if (!isFormal || !data.timeLimitMinutes || submitted) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((s) => {
        if (s <= 1) {
          window.clearInterval(timer);
          setSubmitted(true);
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isFormal, data.timeLimitMinutes, submitted]);

  const setAnswer = (questionId: string, val: DynamicQuizAnswer) => {
    if (submitted) return;
    setAnswers((prev) => ({ ...prev, [questionId]: val }));
    emitEvidence("interacted", { questionId });
  };

  const results = useMemo(() => {
    let earned = 0;
    let total = 0;
    const byId: Record<string, ReturnType<typeof evaluateQuestionLocal>> = {};
    for (const q of questions) {
      const ev = evaluateQuestionLocal(q, answers[q.id]);
      byId[q.id] = ev;
      if (!ev.pendingReview) {
        total += q.points;
        if (ev.correct) earned += q.points;
      }
    }
    const pct = total > 0 ? Math.round((earned / total) * 100) : 0;
    return { earned, total, pct, passed: pct >= data.passingScorePercent, byId };
  }, [answers, data.passingScorePercent, questions]);

  const answeredCount = useMemo(
    () => questions.filter((q) => isQuestionAnswered(q, answers[q.id])).length,
    [answers, questions],
  );

  const handleFinalSubmit = async () => {
    if (submitted || submitting) return;
    setSubmitting(true);
    try {
      if (onSubmitServer) {
        await onSubmitServer({
          quizId: data.id,
          attemptId,
          policyVersion: data.policyVersion,
          answers,
        });
      }
      setSubmitted(true);
      if (typeof window !== "undefined") {
        try {
          window.localStorage.removeItem(draftKey);
        } catch {
          // ignore
        }
      }
      emitEvidence("submitted", {
        policyVersion: data.policyVersion,
        answeredCount,
        totalQuestions: questions.length,
        scorePercent: results.pct,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetry = () => {
    if (!data.allowRetry && isFormal) return;
    setAnswers({});
    setFlagged({});
    setCheckedPracticeIds({});
    setRevealedHints({});
    setSubmitted(false);
    setCurrentIndex(0);
    if (data.timeLimitMinutes) setSecondsLeft(data.timeLimitMinutes * 60);
  };

  const canShowFeedbackFor = (qId: string) => {
    if (submitted) return true;
    if (isFormal) return false;
    return Boolean(data.showImmediateFeedback && checkedPracticeIds[qId]);
  };

  // Deterministic initial shuffled order for ordering questions (rotated by 1 so it's never pre-solved)
  const getOrderValue = (q: DynamicQuizQuestion): number[] => {
    const existing = answers[q.id];
    if (Array.isArray(existing) && existing.length === (q.options?.length ?? 0)) {
      return existing;
    }
    const len = q.options?.length ?? 0;
    if (len <= 1) return [0];
    return [...Array.from({ length: len - 1 }, (_, i) => i + 1), 0];
  };

  const renderQuestionInput = (q: DynamicQuizQuestion) => {
    const val = answers[q.id];
    const locked = submitted;

    switch (q.type) {
      case "single":
        return (
          <div className="space-y-2.5" role="radiogroup" aria-label={q.prompt}>
            {(q.options ?? []).map((opt, idx) => {
              const selected = val === idx;
              const showFb = canShowFeedbackFor(q.id);
              const isRight = showFb && idx === q.correctIndex;
              const isWrong = showFb && selected && idx !== q.correctIndex;
              return (
                <button
                  key={idx}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={locked}
                  onClick={() => setAnswer(q.id, idx)}
                  className={`flex w-full items-center gap-3 rounded-[18px] border px-4 py-3.5 text-left text-sm font-semibold transition ${
                    isRight
                      ? "border-[#1B7A4E] bg-[#1B7A4E]/15 text-[#1B7A4E]"
                      : isWrong
                        ? "border-rose-500 bg-rose-500/15 text-rose-600 dark:text-rose-400"
                        : selected
                          ? "border-[#C9A227] bg-[#C9A227]/12 ring-2 ring-[#C9A227]/35"
                          : "border-[var(--border-faint,rgba(10,10,10,0.1))] hover:border-[#C9A227]"
                  }`}
                >
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-xl text-xs font-black ${
                      selected
                        ? "bg-[#C9A227] text-[#0A0A0A]"
                        : "bg-[rgb(var(--surface-muted,242_242_242))]"
                    }`}
                  >
                    {LETTERS[idx] ?? idx + 1}
                  </span>
                  <span className="flex-1 leading-snug">{opt}</span>
                  {isRight && <CheckCircle2 className="h-4 w-4 shrink-0" />}
                  {isWrong && <XCircle className="h-4 w-4 shrink-0" />}
                </button>
              );
            })}
          </div>
        );

      case "multiple": {
        const picked = Array.isArray(val) ? val : [];
        return (
          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-[rgb(var(--color-ink-500,92_102_112))]">
              Select every correct option
            </p>
            {(q.options ?? []).map((opt, idx) => {
              const on = picked.includes(idx);
              const showFb = canShowFeedbackFor(q.id);
              const shouldPick = (q.correctIndexes ?? []).includes(idx);
              const isRight = showFb && shouldPick;
              const isWrong = showFb && on && !shouldPick;
              return (
                <button
                  key={idx}
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  disabled={locked}
                  onClick={() =>
                    setAnswer(q.id, on ? picked.filter((p) => p !== idx) : [...picked, idx])
                  }
                  className={`flex w-full items-center gap-3 rounded-[18px] border px-4 py-3.5 text-left text-sm font-semibold transition ${
                    isRight
                      ? "border-[#1B7A4E] bg-[#1B7A4E]/15 text-[#1B7A4E]"
                      : isWrong
                        ? "border-rose-500 bg-rose-500/15 text-rose-600 dark:text-rose-400"
                        : on
                          ? "border-[#C9A227] bg-[#C9A227]/12 ring-2 ring-[#C9A227]/35"
                          : "border-[var(--border-faint,rgba(10,10,10,0.1))] hover:border-[#C9A227]"
                  }`}
                >
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border text-xs font-black ${
                      on
                        ? "border-[#C9A227] bg-[#C9A227] text-[#0A0A0A]"
                        : "border-[var(--border-faint,rgba(10,10,10,0.22))]"
                    }`}
                  >
                    {on ? "✓" : ""}
                  </span>
                  <span className="flex-1 leading-snug">{opt}</span>
                </button>
              );
            })}
          </div>
        );
      }

      case "true_false":
        return (
          <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label={q.prompt}>
            {[true, false].map((boolVal) => {
              const selected = val === boolVal;
              return (
                <button
                  key={String(boolVal)}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={locked}
                  onClick={() => setAnswer(q.id, boolVal)}
                  className={`min-h-[54px] rounded-[18px] border text-base font-extrabold transition ${
                    selected
                      ? "border-[#C9A227] bg-[#C9A227]/15 ring-2 ring-[#C9A227]/35"
                      : "border-[var(--border-faint,rgba(10,10,10,0.1))] hover:border-[#C9A227]"
                  }`}
                >
                  {boolVal ? "True" : "False"}
                </button>
              );
            })}
          </div>
        );

      case "fill_blank":
      case "short_answer":
        return q.allowDictation ? (
          <VoiceDictationField
            id={`${blockId}-${q.id}`}
            value={typeof val === "string" ? val : ""}
            onChange={(next) => setAnswer(q.id, next)}
            ariaLabel={q.prompt}
            disabled={locked}
            isPracticeSandbox={Boolean(data.isPracticeSandbox)}
            practiceSampleText={q.accepted?.[0] ?? "Napoleonic Code"}
          />
        ) : (
          <div className="field-box rounded-2xl border border-[var(--border-faint,rgba(10,10,10,0.14))] p-3.5 focus-within:border-[#C9A227]">
            <input
              type="text"
              value={typeof val === "string" ? val : ""}
              disabled={locked}
              onChange={(e) => setAnswer(q.id, e.target.value)}
              placeholder="Type your answer…"
              aria-label={q.prompt}
              className="w-full text-sm font-medium outline-none"
            />
          </div>
        );

      case "numerical": {
        const currentStr =
          typeof val === "object" && val !== null && !Array.isArray(val)
            ? val.value
            : typeof val === "string"
              ? val
              : "";
        return (
          <div className="flex items-center gap-3">
            <div className="field-box flex-1 rounded-2xl border border-[var(--border-faint,rgba(10,10,10,0.14))] p-3.5 focus-within:border-[#C9A227]">
              <input
                type="number"
                inputMode="decimal"
                step="any"
                value={currentStr}
                disabled={locked}
                onChange={(e) => setAnswer(q.id, { value: e.target.value, unit: q.unit })}
                placeholder="Enter numeric value"
                aria-label={q.prompt}
                className="w-full font-mono-tabular text-base font-bold outline-none"
              />
            </div>
            {q.unit && (
              <span className="rounded-2xl bg-[rgb(var(--surface-muted,242_242_242))] px-4 py-3.5 font-mono-tabular text-sm font-extrabold">
                {q.unit}
              </span>
            )}
          </div>
        );
      }

      case "ordering": {
        const order = getOrderValue(q);
        const move = (from: number, delta: number) => {
          const to = from + delta;
          if (to < 0 || to >= order.length || locked) return;
          const next = [...order];
          [next[from], next[to]] = [next[to], next[from]];
          setAnswer(q.id, next);
        };
        return (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[rgb(var(--color-ink-500,92_102_112))]">
              Use the Up and Down buttons to arrange items in the right sequence
            </p>
            {order.map((itemIdx, pos) => (
              <div
                key={itemIdx}
                className="flex items-center gap-3 rounded-[18px] border border-[var(--border-faint,rgba(10,10,10,0.1))] bg-[rgb(var(--surface-card,255_255_255))] px-3.5 py-3"
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-[#C9A227]/15 font-mono-tabular text-xs font-black text-[#9A7815] dark:text-[#E0B93D]">
                  {pos + 1}
                </span>
                <span className="flex-1 text-sm font-semibold">{q.options?.[itemIdx]}</span>
                <button
                  type="button"
                  disabled={locked || pos === 0}
                  onClick={() => move(pos, -1)}
                  aria-label={`Move ${q.options?.[itemIdx]} up`}
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-faint,rgba(10,10,10,0.12))] disabled:opacity-30"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={locked || pos === order.length - 1}
                  onClick={() => move(pos, 1)}
                  aria-label={`Move ${q.options?.[itemIdx]} down`}
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-faint,rgba(10,10,10,0.12))] disabled:opacity-30"
                >
                  <ArrowDown className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        );
      }

      case "matching": {
        const pairs = q.pairs ?? [];
        const picks: number[] = Array.isArray(val) ? val : pairs.map(() => -1);
        // Display right side rotated so learners actually match
        const rightOrder = pairs.map((_, i) => (i + 1) % pairs.length);
        return (
          <div className="space-y-3">
            <p className="text-xs font-semibold text-[rgb(var(--color-ink-500,92_102_112))]">
              Tap an item on the left, then tap its matching partner on the right (keyboard & touch friendly)
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                {pairs.map((pair, leftIdx) => {
                  const active = selectedLeftMatch === leftIdx;
                  const matchedRight = picks[leftIdx];
                  return (
                    <button
                      key={leftIdx}
                      type="button"
                      disabled={locked}
                      onClick={() => setSelectedLeftMatch(leftIdx)}
                      aria-pressed={active}
                      className={`w-full rounded-[16px] border p-3 text-left text-xs font-bold transition ${
                        active
                          ? "border-[#C9A227] bg-[#C9A227]/15 ring-2 ring-[#C9A227]/40"
                          : matchedRight >= 0
                            ? "border-[#1B7A4E]/45 bg-[#1B7A4E]/10"
                            : "border-[var(--border-faint,rgba(10,10,10,0.1))]"
                      }`}
                    >
                      <div>{pair.left}</div>
                      <div className="mt-1 text-[11px] font-semibold text-[rgb(var(--color-ink-500,92_102_112))]">
                        {matchedRight >= 0 ? `→ ${pairs[matchedRight]?.right}` : "Not matched yet"}
                      </div>
                    </button>
                  );
                })}
              </div>
              <div className="space-y-2">
                {rightOrder.map((origRightIdx) => {
                  const pair = pairs[origRightIdx];
                  const isUsed = picks.includes(origRightIdx);
                  return (
                    <button
                      key={origRightIdx}
                      type="button"
                      disabled={locked || selectedLeftMatch === null}
                      onClick={() => {
                        if (selectedLeftMatch === null) return;
                        const next = [...picks];
                        next[selectedLeftMatch] = origRightIdx;
                        setAnswer(q.id, next);
                        setSelectedLeftMatch(null);
                      }}
                      className={`w-full rounded-[16px] border p-3 text-left text-xs font-bold transition disabled:opacity-60 ${
                        isUsed
                          ? "border-[#1B7A4E]/40 bg-[#1B7A4E]/10"
                          : "border-[var(--border-faint,rgba(10,10,10,0.1))] hover:border-[#C9A227]"
                      }`}
                    >
                      {pair.right}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        );
      }

      case "extended_response": {
        const text = typeof val === "string" ? val : "";
        const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;
        return (
          <div className="space-y-2.5">
            <VoiceDictationField
              id={`${blockId}-${q.id}`}
              value={text}
              onChange={(next) => setAnswer(q.id, next)}
              ariaLabel={q.prompt}
              multiline
              rows={5}
              disabled={locked}
              isPracticeSandbox={Boolean(data.isPracticeSandbox)}
              practiceSampleText="Clear evidence and structured reasoning support this conclusion."
            />
            <div className="flex items-center justify-between text-xs text-[rgb(var(--color-ink-500,92_102_112))]">
              <span>Words: {wordCount}</span>
              <span>Educator rubric review (not auto-graded)</span>
            </div>
          </div>
        );
      }
    }
  };

  return (
    <section
      aria-label={data.title}
      className="pb-tpl-shell w-full text-[rgb(var(--color-ink,10_10_10))]"
    >
      {/* Header & Policy Summary */}
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#9A7815] dark:text-[#E0B93D]">
              {isFormal ? "38 · Formal Exam" : data.mode === "diagnostic" ? "37 · Diagnostic" : "36 · Dynamic Quiz"}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-[rgb(var(--surface-muted,242_242_242))] px-2.5 py-1 text-[11px] font-bold text-[rgb(var(--color-ink-500,92_102_112))]">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
              Policy {data.policyVersion}
            </span>
          </div>
          <h2 className="text-xl font-extrabold tracking-tight sm:text-2xl">{data.title}</h2>
          {data.subtitle && (
            <p className="max-w-2xl text-sm leading-relaxed text-[rgb(var(--color-ink-500,92_102_112))]">
              {data.subtitle}
            </p>
          )}
        </div>

        {isFormal && data.timeLimitMinutes && (
          <div className="inline-flex items-center gap-2 rounded-2xl border border-[#C9A227]/45 bg-[rgb(var(--surface-card,255_255_255))] px-4 py-2.5 font-mono-tabular text-sm font-black">
            <Clock className="h-4 w-4 text-[#C9A227]" aria-hidden />
            <span>{formatClock(secondsLeft)}</span>
          </div>
        )}
      </div>

      {/* Submitted Result Banner */}
      {submitted && (
        <div
          className={`mb-4 rounded-[24px] border p-5 space-y-3 ${
            results.passed
              ? "border-[#1B7A4E]/45 bg-[#1B7A4E]/12"
              : "border-[#C9A227]/50 bg-[#C9A227]/15"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Award className="h-6 w-6 text-[#C9A227]" aria-hidden />
              <div>
                <div className="text-lg font-black">
                  Score: {results.pct}% ({results.earned}/{results.total} pts)
                </div>
                <div className="text-xs font-semibold opacity-85">
                  {results.passed
                    ? `Passed (threshold: ${data.passingScorePercent}%)`
                    : `Review explanations below (passing threshold: ${data.passingScorePercent}%)`}
                </div>
              </div>
            </div>
            {(data.allowRetry || !isFormal) && (
              <button
                type="button"
                onClick={handleRetry}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[rgb(var(--surface-card,255_255_255))] px-4 text-xs font-extrabold shadow-sm"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                <span>Retry Practice</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Adaptive 3-breakpoint composition:
          - Phone: Single focused question + compact progress + Next/Prev
          - Tablet / Desktop: Focused Question Column (8 cols) + Navigator & Policy Panel (4 cols) */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-12 md:items-start">
        {/* Main Question Column */}
        <div className="space-y-4 md:col-span-8">
          {activeQuestion && (
            <div className="rounded-[24px] border border-[var(--border-faint,rgba(10,10,10,0.08))] bg-[rgb(var(--surface-card,255_255_255))] p-5 shadow-[var(--shadow-card)] space-y-4">
              {/* Question meta bar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-[rgb(var(--surface-muted,242_242_242))] px-3 py-1 font-mono-tabular text-xs font-extrabold">
                    Question {currentIndex + 1} / {questions.length}
                  </span>
                  <span className="text-xs font-bold text-[rgb(var(--color-ink-500,92_102_112))]">
                    {activeQuestion.points} {activeQuestion.points === 1 ? "pt" : "pts"} ·{" "}
                    {activeQuestion.type.replace("_", " ")}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setFlagged((prev) => ({
                      ...prev,
                      [activeQuestion.id]: !prev[activeQuestion.id],
                    }))
                  }
                  aria-pressed={Boolean(flagged[activeQuestion.id])}
                  className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-bold transition ${
                    flagged[activeQuestion.id]
                      ? "border-[#C9A227] bg-[#C9A227]/15 text-[#9A7815] dark:text-[#E0B93D]"
                      : "border-[var(--border-faint,rgba(10,10,10,0.1))]"
                  }`}
                >
                  <Flag className="h-3.5 w-3.5" aria-hidden />
                  <span>{flagged[activeQuestion.id] ? "Flagged" : "Flag"}</span>
                </button>
              </div>

              {activeQuestion.stimulus && (
                <div className="rounded-2xl bg-[rgb(var(--surface-muted,242_242_242))] px-4 py-3 text-xs leading-relaxed">
                  {activeQuestion.stimulus}
                </div>
              )}

              <h3 className="text-base font-extrabold leading-snug sm:text-lg">
                {activeQuestion.prompt}
              </h3>

              {renderQuestionInput(activeQuestion)}

              {/* Practice Hint & Immediate Check (STRICTLY disabled in Formal mode) */}
              {!isFormal && !submitted && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  {data.allowHints && activeQuestion.hint ? (
                    <button
                      type="button"
                      onClick={() =>
                        setRevealedHints((prev) => ({
                          ...prev,
                          [activeQuestion.id]: !prev[activeQuestion.id],
                        }))
                      }
                      className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#9A7815] dark:text-[#E0B93D]"
                    >
                      <HelpCircle className="h-4 w-4" aria-hidden />
                      <span>{revealedHints[activeQuestion.id] ? "Hide Hint" : "Show Hint"}</span>
                    </button>
                  ) : (
                    <span />
                  )}

                  {data.showImmediateFeedback && (
                    <button
                      type="button"
                      disabled={!isQuestionAnswered(activeQuestion, answers[activeQuestion.id])}
                      onClick={() =>
                        setCheckedPracticeIds((prev) => ({ ...prev, [activeQuestion.id]: true }))
                      }
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#C9A227] bg-[#C9A227]/15 px-4 text-xs font-extrabold text-[#9A7815] disabled:opacity-40 dark:text-[#E0B93D]"
                    >
                      <CheckCircle2 className="h-4 w-4" aria-hidden />
                      <span>Check Question</span>
                    </button>
                  )}
                </div>
              )}

              {!isFormal && revealedHints[activeQuestion.id] && activeQuestion.hint && (
                <div className="rounded-2xl bg-[rgb(var(--surface-muted,242_242_242))] p-3 text-xs leading-relaxed">
                  <strong>Hint: </strong>
                  {activeQuestion.hint}
                </div>
              )}

              {/* Feedback Panel (shown only when permitted by policy) */}
              {canShowFeedbackFor(activeQuestion.id) && (
                <div
                  className={`rounded-2xl border p-3.5 text-xs leading-relaxed ${
                    results.byId[activeQuestion.id]?.correct
                      ? "border-[#1B7A4E]/45 bg-[#1B7A4E]/12"
                      : "border-rose-500/40 bg-rose-500/10"
                  }`}
                >
                  <div className="font-extrabold">
                    {results.byId[activeQuestion.id]?.correct
                      ? "Correct!"
                      : `Expected: ${results.byId[activeQuestion.id]?.correctSummary}`}
                  </div>
                  {activeQuestion.explanation && (
                    <p className="mt-1 opacity-90">{activeQuestion.explanation}</p>
                  )}
                </div>
              )}

              {/* Prev / Next / Submit Navigation */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-faint,rgba(10,10,10,0.08))] pt-4">
                <button
                  type="button"
                  disabled={currentIndex === 0}
                  onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-2xl border border-[var(--border-faint,rgba(10,10,10,0.12))] px-4 text-xs font-extrabold disabled:opacity-35"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden />
                  <span>Previous</span>
                </button>

                {currentIndex < questions.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => setCurrentIndex((i) => Math.min(questions.length - 1, i + 1))}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-2xl bg-[#C9A227] px-5 text-xs font-extrabold text-[#0A0A0A]"
                  >
                    <span>Next Question</span>
                    <ChevronRight className="h-4 w-4" aria-hidden />
                  </button>
                ) : (
                  !submitted && (
                    <button
                      type="button"
                      disabled={submitting || answeredCount === 0}
                      onClick={handleFinalSubmit}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl bg-[#C9A227] px-6 text-xs font-extrabold text-[#0A0A0A] disabled:opacity-40"
                    >
                      <span>
                        {submitting
                          ? "Submitting…"
                          : `Submit Assessment (${answeredCount}/${questions.length})`}
                      </span>
                    </button>
                  )
                )}
              </div>
            </div>
          )}
        </div>

        {/* Question Navigator & Assessment Policy Sidebar */}
        <aside className="space-y-3.5 md:col-span-4">
          <div className="rounded-[22px] border border-[var(--border-faint,rgba(10,10,10,0.08))] bg-[rgb(var(--surface-card,255_255_255))] p-4 shadow-[var(--shadow-card)] space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[rgb(var(--color-ink-500,92_102_112))]">
                Question Navigator
              </h3>
              <span className="font-mono-tabular text-xs font-bold">
                {answeredCount}/{questions.length} answered
              </span>
            </div>

            <div className="grid grid-cols-5 gap-2 sm:grid-cols-7 md:grid-cols-4">
              {questions.map((q, idx) => {
                const answered = isQuestionAnswered(q, answers[q.id]);
                const isCurrent = idx === currentIndex;
                const isFlagged = Boolean(flagged[q.id]);
                const showResult = submitted;
                const isRight = showResult && results.byId[q.id]?.correct;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setCurrentIndex(idx)}
                    aria-label={`Question ${idx + 1}${answered ? ", answered" : ""}${isFlagged ? ", flagged" : ""}`}
                    aria-current={isCurrent ? "step" : undefined}
                    className={`relative flex h-10 items-center justify-center rounded-xl border font-mono-tabular text-xs font-extrabold transition ${
                      isCurrent
                        ? "border-[#C9A227] bg-[#C9A227] text-[#0A0A0A]"
                        : showResult
                          ? isRight
                            ? "border-[#1B7A4E] bg-[#1B7A4E]/15 text-[#1B7A4E]"
                            : "border-rose-500 bg-rose-500/12 text-rose-600 dark:text-rose-400"
                          : answered
                            ? "border-[#1B7A4E]/45 bg-[#1B7A4E]/12 text-[#1B7A4E]"
                            : "border-[var(--border-faint,rgba(10,10,10,0.1))] bg-[rgb(var(--surface-muted,242_242_242))]"
                    }`}
                  >
                    {idx + 1}
                    {isFlagged && (
                      <span
                        className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-[#C9A227]"
                        aria-hidden
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {!submitted && (
              <button
                type="button"
                disabled={submitting || answeredCount === 0}
                onClick={handleFinalSubmit}
                className="min-h-[44px] w-full rounded-2xl border border-[#C9A227] bg-[#C9A227]/15 text-xs font-extrabold text-[#9A7815] transition hover:bg-[#C9A227] hover:text-[#0A0A0A] disabled:opacity-40 dark:text-[#E0B93D]"
              >
                Finish & Submit ({answeredCount}/{questions.length})
              </button>
            )}
          </div>

          <div className="rounded-[22px] border border-[var(--border-faint,rgba(10,10,10,0.08))] bg-[rgb(var(--surface-card,255_255_255))] p-4 text-xs leading-relaxed text-[rgb(var(--color-ink-500,92_102_112))] space-y-1.5">
            <div className="font-extrabold uppercase tracking-wider text-[rgb(var(--color-ink,10_10_10))]">
              Assessment Policy
            </div>
            <p>
              Mode: <strong className="capitalize">{data.mode}</strong> · Pass mark:{" "}
              <strong>{data.passingScorePercent}%</strong>
            </p>
            <p>
              {isFormal
                ? "Hints and answer keys stay locked until final submission. Drafts save automatically."
                : "Practice mode provides immediate explanations and retry without affecting official grades."}
            </p>
          </div>
        </aside>
      </div>
    </section>
  );
};
