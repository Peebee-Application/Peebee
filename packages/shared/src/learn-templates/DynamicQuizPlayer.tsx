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
import { ImageSlot, LessonRoomStyles, MediaCard, useInLessonRoom, useLessonRoomAction } from "./lesson-room.js";
import type {
  DynamicQuizAnswer,
  DynamicQuizData,
  DynamicQuizQuestion,
  ServerQuizResult,
  TemplateEvidenceEvent,
} from "./types.js";
import { VoiceDictationField } from "./VoiceDictationField.js";

export interface DynamicQuizPlayerProps {
  data: DynamicQuizData;
  blockId?: string;
  attemptId?: string;
  onEvidence?: (event: TemplateEvidenceEvent) => void;
  /** Server-authoritative submission handler for official assessments. */
  onSubmitServer?: (payload: {
    quizId: string;
    attemptId: string;
    policyVersion: string;
    answers: Record<string, DynamicQuizAnswer>;
  }) => Promise<ServerQuizResult | void>;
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
    case "single":
    case "evidence_interpretation":
    case "scenario_priority": {
      const idx = q.correctIndex ?? 0;
      return {
        correct: answer === idx,
        correctSummary: q.options?.[idx] ?? "",
      };
    }
    case "image_choice": {
      const idx = q.correctIndex ?? 0;
      return {
        correct: answer === idx,
        correctSummary: q.imageOptions?.[idx]?.label ?? q.options?.[idx] ?? "",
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
        typeof answer === "object" && answer !== null && !Array.isArray(answer) && "value" in answer
          ? answer.value
          : typeof answer === "string"
            ? answer
            : "";
      const cleaned = String(raw).replace(/ugx|shs?|,|\s|_/gi, "");
      const parsed = cleaned === "" ? NaN : Number(cleaned);
      const target = q.numericAnswer ?? 0;
      const tol = q.numericTolerance ?? 0.01;
      return {
        correct:
          String(raw).trim() !== "" && Number.isFinite(parsed) && Math.abs(parsed - target) <= tol,
        correctSummary: `${target}${q.unit ? ` ${q.unit}` : ""}`,
      };
    }
    case "ordering": {
      const opts = q.options ?? [];
      const order = Array.isArray(answer) ? answer : [];
      const correct = order.length === opts.length && order.every((pos, idx) => pos === idx);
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
    case "classification": {
      const items = q.itemsToClassify ?? [];
      const map =
        answer && typeof answer === "object" && !Array.isArray(answer)
          ? (answer as Record<string, string>)
          : {};
      const correct =
        items.length > 0 && items.every((it) => map[it.id] === it.correctCategory);
      return {
        correct,
        correctSummary: items.map((it) => `${it.label} → ${it.correctCategory}`).join("; "),
      };
    }
    case "diagram_label": {
      const targets = q.diagramTargets ?? [];
      const map =
        answer && typeof answer === "object" && !Array.isArray(answer)
          ? (answer as Record<string, string>)
          : {};
      const correct =
        targets.length > 0 &&
        targets.every((t) => t.accepted.map(norm).includes(norm(map[t.id] ?? "")));
      return {
        correct,
        correctSummary: targets.map((t) => `${t.label}: ${t.accepted[0]}`).join("; "),
      };
    }
    case "multi_step": {
      const steps = q.stepPrompts ?? [];
      const map =
        answer && typeof answer === "object" && !Array.isArray(answer)
          ? (answer as Record<string, string>)
          : {};
      const correct =
        steps.length > 0 &&
        steps.every((st) => st.accepted.map(norm).includes(norm(map[st.id] ?? "")));
      return {
        correct,
        correctSummary: steps.map((st, i) => `Step ${i + 1}: ${st.accepted[0]}`).join("; "),
      };
    }
    case "extended_response":
    case "spoken_performance":
    case "practical_portfolio": {
      const text =
        typeof answer === "string"
          ? answer.trim()
          : answer && typeof answer === "object" && "text" in answer
            ? String(answer.text).trim()
            : "";
      return {
        correct: false,
        pendingReview: text.length > 0,
        correctSummary: "Educator rubric review required (never auto-graded).",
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
    const val =
      typeof answer === "object" && !Array.isArray(answer) && "value" in answer
        ? answer.value
        : String(answer);
    return val.trim().length > 0;
  }
  if (q.type === "classification") {
    const map = answer as Record<string, string>;
    return (q.itemsToClassify ?? []).every((it) => Boolean(map?.[it.id]));
  }
  if (q.type === "diagram_label") {
    const map = answer as Record<string, string>;
    return (q.diagramTargets ?? []).every((t) => Boolean(map?.[t.id]?.trim()));
  }
  if (q.type === "multi_step") {
    const map = answer as Record<string, string>;
    return (q.stepPrompts ?? []).every((st) => Boolean(map?.[st.id]?.trim()));
  }
  if (q.type === "spoken_performance" || q.type === "practical_portfolio") {
    const obj = answer as { text?: string; consented?: boolean };
    return Boolean(obj?.text?.trim()) && (!q.requiresConsent || Boolean(obj?.consented));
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
  const deadlineKey = `peebee:quiz-deadline:${data.id}:${attemptId}`;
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
  const [serverResult, setServerResult] = useState<ServerQuizResult | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [selectedLeftMatch, setSelectedLeftMatch] = useState<number | null>(null);

  // Refresh-proof authoritative deadline for formal timed exams
  const [expiresAtMs, setExpiresAtMs] = useState<number | null>(() => {
    if (!isFormal || !data.timeLimitMinutes) return null;
    if (data.serverExpiresAt) {
      const parsed = Date.parse(data.serverExpiresAt);
      if (Number.isFinite(parsed)) return parsed;
    }
    if (typeof window !== "undefined") {
      try {
        const stored = Number(window.localStorage.getItem(deadlineKey));
        if (Number.isFinite(stored) && stored > 0) return stored;
        const created = Date.now() + data.timeLimitMinutes * 60 * 1000;
        window.localStorage.setItem(deadlineKey, String(created));
        return created;
      } catch {
        // fallback below
      }
    }
    return Date.now() + data.timeLimitMinutes * 60 * 1000;
  });

  const [secondsLeft, setSecondsLeft] = useState<number>(() => {
    if (!expiresAtMs) return data.timeLimitMinutes ? data.timeLimitMinutes * 60 : 0;
    return Math.max(0, Math.ceil((expiresAtMs - Date.now()) / 1000));
  });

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

  const handleFinalSubmit = useCallback(async () => {
    if (submitted || submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      if (onSubmitServer) {
        const srv = await onSubmitServer({
          quizId: data.id,
          attemptId,
          policyVersion: data.policyVersion,
          answers,
        });
        if (srv) setServerResult(srv);
      }
      setSubmitted(true);
      if (typeof window !== "undefined") {
        try {
          window.localStorage.removeItem(draftKey);
          window.localStorage.removeItem(deadlineKey);
        } catch {
          // ignore
        }
      }
      emitEvidence("submitted", {
        policyVersion: data.policyVersion,
        answeredCount,
        totalQuestions: questions.length,
        serverGraded: Boolean(onSubmitServer),
      });
    } catch {
      setSubmitError("Could not reach the assessment server. Your answers are saved locally — please retry submission.");
    } finally {
      setSubmitting(false);
    }
  }, [
    answeredCount,
    answers,
    attemptId,
    data.id,
    data.policyVersion,
    deadlineKey,
    draftKey,
    emitEvidence,
    onSubmitServer,
    questions.length,
    submitted,
    submitting,
  ]);

  // Refresh-proof countdown tick against persisted/server deadline
  useEffect(() => {
    if (!isFormal || !expiresAtMs || submitted) return;
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((expiresAtMs - Date.now()) / 1000));
      setSecondsLeft(remaining);
      if (remaining <= 0) {
        void handleFinalSubmit();
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [expiresAtMs, handleFinalSubmit, isFormal, submitted]);

  const setAnswer = (questionId: string, val: DynamicQuizAnswer) => {
    if (submitted) return;
    setAnswers((prev) => ({ ...prev, [questionId]: val }));
    emitEvidence("interacted", { questionId });
  };

  // Lesson room: hand the main action to the bottom nav's gold section.
  const inRoom = useInLessonRoom();
  const activeAnswered = activeQuestion ? isQuestionAnswered(activeQuestion, answers[activeQuestion.id]) : false;
  const needsCheck = Boolean(
    !isFormal && data.showImmediateFeedback && activeQuestion && !checkedPracticeIds[activeQuestion.id],
  );
  const isLastQuestion = currentIndex >= questions.length - 1;
  useLessonRoomAction(
    "quiz-" + blockId,
    submitted || !activeQuestion
      ? null
      : needsCheck
        ? {
            label: "Check answer",
            disabled: !activeAnswered,
            onPress: () => setCheckedPracticeIds((prev) => ({ ...prev, [activeQuestion.id]: true })),
          }
        : !isLastQuestion
          ? { label: "Next question", onPress: () => setCurrentIndex((i) => Math.min(questions.length - 1, i + 1)) }
          : {
              label: submitting ? "Submitting…" : isFormal ? "Submit" : "Finish quiz",
              disabled: submitting || answeredCount === 0,
              onPress: () => void handleFinalSubmit(),
            },
  );

  const handleRetry = () => {
    if (!data.allowRetry && isFormal) return;
    setAnswers({});
    setFlagged({});
    setCheckedPracticeIds({});
    setRevealedHints({});
    setSubmitted(false);
    setServerResult(null);
    setCurrentIndex(0);
    if (data.timeLimitMinutes && !isFormal) {
      const nextDeadline = Date.now() + data.timeLimitMinutes * 60 * 1000;
      setExpiresAtMs(nextDeadline);
      setSecondsLeft(data.timeLimitMinutes * 60);
    }
  };

  const canShowFeedbackFor = (qId: string) => {
    if (submitted) return !isFormal || Boolean(serverResult) || Boolean(data.isPracticeSandbox);
    if (isFormal) return false;
    return Boolean(data.showImmediateFeedback && checkedPracticeIds[qId]);
  };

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
      case "evidence_interpretation":
      case "scenario_priority":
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
                          ? "border-[#C9A227] bg-[#C9A227]/12"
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

      case "image_choice": {
        const opts: { id: string; label: string; imageUrl?: string; alt: string }[] =
          q.imageOptions ?? (q.options ?? []).map((o, i) => ({ id: String(i), label: o, alt: o }));
        return (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" role="radiogroup" aria-label={q.prompt}>
            {opts.map((opt, idx) => {
              const selected = val === idx;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={locked}
                  onClick={() => setAnswer(q.id, idx)}
                  className={`overflow-hidden rounded-[20px] border p-3 text-left transition ${
                    selected
                      ? "border-[#C9A227] bg-[#C9A227]/12"
                      : "border-[var(--border-faint,rgba(10,10,10,0.1))] hover:border-[#C9A227]"
                  }`}
                >
                  <ImageSlot
                    className="mb-2"
                    url={opt.imageUrl}
                    slot={q.images?.[opt.id]}
                    alt={opt.alt}
                    source={q.images?.[opt.id]?.source ?? "sourced"}
                    aspectRatio={q.images?.[opt.id]?.aspectRatio ?? "4:3"}
                    compact
                  />
                  <div className="flex items-center gap-2 text-sm font-bold">
                    <span className="rounded-lg bg-[rgb(var(--surface-muted))] px-2 py-0.5 text-xs font-black">
                      {LETTERS[idx] ?? idx + 1}
                    </span>
                    <span>{opt.label}</span>
                  </div>
                </button>
              );
            })}
          </div>
        );
      }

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
                          ? "border-[#C9A227] bg-[#C9A227]/12"
                          : "border-[var(--border-faint,rgba(10,10,10,0.1))] hover:border-[#C9A227]"
                  }`}
                >
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-xl text-xs font-black ${
                      on ? "bg-[#C9A227] text-[#0A0A0A]" : "bg-[rgb(var(--surface-muted,242_242_242))]"
                    }`}
                  >
                    {LETTERS[idx] ?? idx + 1}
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
                      ? "border-[#C9A227] bg-[#C9A227]/15"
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
          typeof val === "object" && val !== null && !Array.isArray(val) && "value" in val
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
        const rightOrder = pairs.map((_, i) => (i + 1) % pairs.length);
        return (
          <div className="space-y-3">
            <p className="text-xs font-semibold text-[rgb(var(--color-ink-500,92_102_112))]">
              Tap an item on the left, then tap its matching partner on the right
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
                          ? "border-[#C9A227] bg-[#C9A227]/15"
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

      case "classification": {
        const map =
          val && typeof val === "object" && !Array.isArray(val) ? (val as Record<string, string>) : {};
        return (
          <div className="space-y-2.5">
            {(q.itemsToClassify ?? []).map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[18px] border border-[var(--border-faint)] p-3.5"
              >
                <span className="text-sm font-bold">{item.label}</span>
                <div className="flex flex-wrap gap-1.5">
                  {(q.categories ?? []).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      disabled={locked}
                      onClick={() => setAnswer(q.id, { ...map, [item.id]: cat })}
                      aria-pressed={map[item.id] === cat}
                      className={`rounded-full border px-3 py-1 text-xs font-extrabold ${
                        map[item.id] === cat
                          ? "border-[#C9A227] bg-[#C9A227] text-[#0A0A0A]"
                          : "border-[var(--border-faint)]"
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        );
      }

      case "diagram_label":
      case "multi_step": {
        const entries =
          q.type === "diagram_label"
            ? (q.diagramTargets ?? []).map((t) => ({ id: t.id, title: t.label }))
            : (q.stepPrompts ?? []).map((s, i) => ({ id: s.id, title: `Step ${i + 1}: ${s.prompt}` }));
        const map =
          val && typeof val === "object" && !Array.isArray(val) ? (val as Record<string, string>) : {};
        return (
          <div className="space-y-3">
            {entries.map((entry) => (
              <div key={entry.id} className="space-y-1.5">
                <label className="block text-xs font-extrabold">{entry.title}</label>
                <div className="field-box rounded-2xl border border-[var(--border-faint)] p-3">
                  <input
                    type="text"
                    disabled={locked}
                    value={map[entry.id] ?? ""}
                    onChange={(e) => setAnswer(q.id, { ...map, [entry.id]: e.target.value })}
                    placeholder="Enter response…"
                    className="w-full text-sm font-medium outline-none"
                  />
                </div>
              </div>
            ))}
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

      case "spoken_performance":
      case "practical_portfolio": {
        const current =
          val && typeof val === "object" && "text" in val
            ? (val as { text: string; consented: boolean })
            : { text: "", consented: false };
        return (
          <div className="space-y-3">
            <div className="rounded-2xl border border-[#C9A227]/35 bg-[#C9A227]/10 p-3 text-xs font-semibold">
              {q.type === "spoken_performance"
                ? "Spoken Performance Assessment — reviewed by an authorized educator. Accessible typed response always available; no automatic accent grading."
                : "Practical / Portfolio Evidence — permissioned educator review required; no automatic credential from completion."}
            </div>
            <VoiceDictationField
              id={`${blockId}-${q.id}`}
              value={current.text}
              onChange={(next) => setAnswer(q.id, { ...current, text: next })}
              ariaLabel={q.prompt}
              multiline
              rows={4}
              disabled={locked}
              isPracticeSandbox={Boolean(data.isPracticeSandbox)}
              practiceSampleText="Completed demonstration following safety and rubric steps."
            />
            <button
              type="button"
              disabled={locked}
              onClick={() => setAnswer(q.id, { ...current, consented: !current.consented })}
              aria-pressed={current.consented}
              className="flex w-full items-start gap-2.5 rounded-xl border border-[var(--border-faint)] p-3 text-left text-xs font-semibold"
            >
              <span
                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                  current.consented
                    ? "border-[#1B7A4E] bg-[#1B7A4E] text-white"
                    : "border-[var(--border-faint)]"
                }`}
              >
                {current.consented ? <span className="block h-2.5 w-2.5 rounded-full bg-[#0A0A0A]" /> : null}
              </span>
              <span>
                I give explicit consent to share this submission with my authorized educator/examiner under course retention policy.
              </span>
            </button>
          </div>
        );
      }
    }
  };

  const displayScorePct = serverResult ? serverResult.scorePercent : results.pct;
  const displayEarned = serverResult ? serverResult.earned : results.earned;
  const displayTotal = serverResult ? serverResult.total : results.total;
  const displayPassed = serverResult ? serverResult.passed : results.passed;

  return (
    <section
      aria-label={data.title}
      className="pb-tpl-shell w-full text-[rgb(var(--color-ink,10_10_10))]"
    >
      <LessonRoomStyles />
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

      {submitError && (
        <div role="alert" className="mb-4 rounded-2xl border border-rose-500/45 bg-rose-500/10 px-4 py-3 text-xs font-bold text-rose-600 dark:text-rose-400">
          {submitError}
        </div>
      )}

      {/* Submitted Result Banner */}
      {submitted && (
        <div
          className={`mb-4 rounded-[24px] border p-5 space-y-3 ${
            displayPassed
              ? "border-[#1B7A4E]/45 bg-[#1B7A4E]/12"
              : "border-[#C9A227]/50 bg-[#C9A227]/15"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Award className="h-6 w-6 text-[#C9A227]" aria-hidden />
              <div>
                <div className="text-lg font-black">
                  {isFormal && !serverResult && !data.isPracticeSandbox
                    ? "Submission Recorded — Awaiting Official Server Grading"
                    : `Score: ${displayScorePct}% (${displayEarned}/${displayTotal} pts)`}
                </div>
                <div className="text-xs font-semibold opacity-85">
                  {serverResult
                    ? `Server-verified grade (${serverResult.policyVersion})`
                    : isFormal
                      ? "Sandbox preview only — official formal exams are graded exclusively on the server."
                      : displayPassed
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

      {/* Adaptive 3-breakpoint composition */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-12 md:items-start">
        <div className="space-y-4 md:col-span-8">
          {activeQuestion && (
            <div className="rounded-[24px] border border-[var(--border-faint,rgba(10,10,10,0.08))] bg-[rgb(var(--surface-card,255_255_255))] p-5 shadow-[var(--shadow-card)] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-[rgb(var(--surface-muted,242_242_242))] px-3 py-1 font-mono-tabular text-xs font-extrabold">
                    Question {currentIndex + 1} / {questions.length}
                  </span>
                  <span className="text-xs font-bold text-[rgb(var(--color-ink-500,92_102_112))]">
                    {activeQuestion.points} {activeQuestion.points === 1 ? "pt" : "pts"} ·{" "}
                    {activeQuestion.type.replace(/_/g, " ")}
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

              {activeQuestion.images?.stimulus ? (
                activeQuestion.stimulus ? (
                  <MediaCard slot={activeQuestion.images.stimulus}>
                    <p className="text-sm font-semibold leading-relaxed">{activeQuestion.stimulus}</p>
                  </MediaCard>
                ) : (
                  <ImageSlot slot={activeQuestion.images.stimulus} />
                )
              ) : activeQuestion.stimulus ? (
                <div className="rounded-2xl bg-[rgb(var(--surface-muted,242_242_242))] px-4 py-3 text-sm leading-relaxed">
                  {activeQuestion.stimulus}
                </div>
              ) : null}

              <h3 className="text-base font-extrabold leading-snug sm:text-lg">
                {activeQuestion.prompt}
              </h3>

              {renderQuestionInput(activeQuestion)}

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

                  {data.showImmediateFeedback && !inRoom && (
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

              {!inRoom && (<div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-faint,rgba(10,10,10,0.08))] pt-4">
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
                      onClick={() => void handleFinalSubmit()}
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
              </div>)}
            </div>
          )}
        </div>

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
                const showResult = submitted && (!isFormal || Boolean(serverResult));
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

            {!submitted && !inRoom && (
              <button
                type="button"
                disabled={submitting || answeredCount === 0}
                onClick={() => void handleFinalSubmit()}
                className="min-h-[44px] w-full rounded-2xl border border-[#C9A227] bg-[#C9A227]/15 text-xs font-extrabold text-[#9A7815] transition hover:bg-[#C9A227] hover:text-[#0A0A0A] disabled:opacity-40 dark:text-[#E0B93D]"
              >
                Finish & Submit ({answeredCount}/{questions.length})
              </button>
            )}
          </div>

          {!inRoom && <div className="rounded-[22px] border border-[var(--border-faint,rgba(10,10,10,0.08))] bg-[rgb(var(--surface-card,255_255_255))] p-4 text-xs leading-relaxed text-[rgb(var(--color-ink-500,92_102_112))] space-y-1.5">
            <div className="font-extrabold uppercase tracking-wider text-[rgb(var(--color-ink,10_10_10))]">
              Assessment Policy
            </div>
            <p>
              Mode: <strong className="capitalize">{data.mode}</strong> · Pass mark:{" "}
              <strong>{data.passingScorePercent}%</strong>
            </p>
            <p>
              {isFormal
                ? "Timer persists across refresh via deadline timestamp. Official grades require server submission."
                : "Practice mode provides immediate explanations and retry without affecting official grades."}
            </p>
          </div>}
        </aside>
      </div>
    </section>
  );
};
