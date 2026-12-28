"use client";

import type { LearnerLessonDetail, QuizAnswer, QuizAttemptStart, QuizResult, ServedQuestion } from "@peebee/shared";
import { ArrowDown, ArrowUp, CheckCircle2, ClipboardCheck, Clock, GraduationCap, XCircle } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { quizScoreDisclosure } from "../../lib/quiz-score-disclosure";
import { useRegisterNavBack, useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import { Select } from "@peebee/shared/select";

const LETTERS = ["A", "B", "C", "D", "E", "F", "G", "H"];
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

function Ring({ percent, passed }: { percent: number; passed: boolean }) {
  const r = 48;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative mx-auto h-32 w-32" role="img" aria-label={`${percent} percent`}>
      <svg viewBox="0 0 112 112" className="h-full w-full -rotate-90">
        <circle cx="56" cy="56" r={r} fill="none" strokeWidth="9" className="stroke-[rgb(var(--surface-muted))]" />
        <circle
          cx="56"
          cy="56"
          r={r}
          fill="none"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - percent / 100)}
          className={passed ? "stroke-green" : "stroke-gold"}
          style={{ transition: "stroke-dashoffset .8s ease" }}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-3xl font-extrabold text-ink">{percent}%</span>
    </div>
  );
}

function Question({ q, value, onChange }: { q: ServedQuestion; value: QuizAnswer | undefined; onChange: (v: QuizAnswer) => void }) {
  switch (q.type) {
    case "single":
      return (
        <div className="flex flex-col gap-2.5" role="radiogroup" aria-label={q.question}>
          {q.options!.map((o, i) => (
            <button key={i} type="button" role="radio" aria-checked={value === i} onClick={() => onChange(i)} className={`ln-choice ${value === i ? "is-on" : ""}`}>
              <span className="ln-choice-letter" aria-hidden>{LETTERS[i] ?? i + 1}</span>
              <span className="min-w-0 flex-1">{o}</span>
            </button>
          ))}
        </div>
      );
    case "multiple": {
      const picked = Array.isArray(value) ? value : [];
      return (
        <div className="flex flex-col gap-2.5">
          <p className="text-xs font-semibold text-ink-500">Choose every right answer</p>
          {q.options!.map((o, i) => {
            const on = picked.includes(i);
            return (
              <button
                key={i}
                type="button"
                role="checkbox"
                aria-checked={on}
                onClick={() => onChange(on ? picked.filter((p) => p !== i) : [...picked, i])}
                className={`ln-choice ${on ? "is-on" : ""}`}
              >
                <span className="ln-choice-letter" aria-hidden>{LETTERS[i] ?? i + 1}</span>
                <span className="min-w-0 flex-1">{o}</span>
              </button>
            );
          })}
        </div>
      );
    }
    case "true_false":
      return (
        <div className="ln-grid-2">
          {[true, false].map((b) => (
            <button
              key={String(b)}
              type="button"
              aria-pressed={value === b}
              onClick={() => onChange(b)}
              className={`ln-choice justify-center text-center text-lg ${value === b ? "is-on" : ""}`}
            >
              {b ? "True" : "False"}
            </button>
          ))}
        </div>
      );
    case "fill_blank":
    case "short_answer":
      return (
        <div className="field-box ln-field">
          <input
            type="text"
            value={typeof value === "string" ? value : ""}
            onChange={(e) => onChange(e.target.value)}
            maxLength={300}
            autoCapitalize="none"
            autoComplete="off"
            placeholder="Type your answer"
            aria-label={q.question}
          />
        </div>
      );
    case "ordering": {
      const order = Array.isArray(value) ? value : q.options!.map((_, i) => i);
      const move = (from: number, by: number) => {
        const to = from + by;
        if (to < 0 || to >= order.length) return;
        const next = [...order];
        [next[from], next[to]] = [next[to], next[from]];
        onChange(next);
      };
      return (
        <div className="flex flex-col gap-2.5">
          <p className="text-xs font-semibold text-ink-500">Use the arrows to put these in the right order</p>
          {order.map((pos, i) => (
            <div key={pos} className="ln-choice">
              <span className="ln-choice-letter">{i + 1}</span>
              <span className="min-w-0 flex-1">{q.options![pos]}</span>
              <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up" className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-faint)] disabled:opacity-30">
                <ArrowUp className="h-4 w-4" aria-hidden />
              </button>
              <button type="button" onClick={() => move(i, 1)} disabled={i === order.length - 1} aria-label="Move down" className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-faint)] disabled:opacity-30">
                <ArrowDown className="h-4 w-4" aria-hidden />
              </button>
            </div>
          ))}
        </div>
      );
    }
    case "matching": {
      const picks = Array.isArray(value) ? value : q.left!.map(() => -1);
      return (
        <div className="flex flex-col gap-3">
          <p className="text-xs font-semibold text-ink-500">Match each item with its partner</p>
          {q.left!.map((l, i) => (
            <div key={i} className="ln-card !gap-2 !p-4">
              <p className="text-sm font-bold text-ink">{l}</p>
              <div className="field-box ln-field !min-h-[48px]">
                <Select sizing="stretch"
                  value={picks[i] ?? -1}
                  aria-label={`Partner for ${l}`}
                  onValueChange={(v) => {
                    const next = [...picks];
                    next[i] = Number(v);
                    onChange(next);
                  }}
                >
                  <option value={-1}>Choose…</option>
                  {q.right!.map((r, ri) => (
                    <option key={ri} value={ri}>
                      {r}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          ))}
        </div>
      );
    }
  }
}

const isAnswered = (q: ServedQuestion, v: QuizAnswer | undefined) => {
  if (q.type === "ordering") return true;
  if (q.type === "matching") return Array.isArray(v) && v.length === q.left!.length && v.every((n) => n >= 0);
  if (q.type === "multiple") return Array.isArray(v) && v.length > 0;
  if (q.type === "fill_blank" || q.type === "short_answer") return typeof v === "string" && v.trim() !== "";
  return v !== undefined && v !== null;
};

type Stage = "intro" | "running" | "result";

/** A quiz or exam whose primary CTAs (Start / Next / Submit / Continue) and Back live in the main BottomNav. */
export function QuizRunner({
  lesson,
  onPassed,
  onContinue,
  registerNav = true,
}: {
  lesson: LearnerLessonDetail;
  onPassed: () => void;
  onContinue?: () => void;
  registerNav?: boolean;
}) {
  const info = lesson.quiz!;
  const isExam = lesson.contentType === "exam";
  const [stage, setStage] = useState<Stage>("intro");
  const [attempt, setAttempt] = useState<QuizAttemptStart | null>(null);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, QuizAnswer>>({});
  const [result, setResult] = useState<QuizResult | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submitting = useRef(false);

  const used = result?.attemptsUsed ?? attempt?.attemptsUsed ?? info.attemptsUsed;
  const allowed = result?.attemptsAllowed ?? attempt?.attemptsAllowed ?? info.attemptsAllowed;
  const attemptsLeft = allowed > 0 ? Math.max(0, allowed - used) : null;

  const start = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.learnStartQuiz(lesson.id);
      setAttempt(res);
      setAnswers({});
      setIndex(0);
      setResult(null);
      setLeft(res.timeLimitMinutes > 0 ? res.timeLimitMinutes * 60 : null);
      submitting.current = false;
      setStage("running");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }, [lesson.id]);

  const submit = useCallback(async () => {
    if (!attempt || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await api.learnSubmitAttempt(lesson.id, attempt.attemptToken, answers);
      setResult(res);
      setStage("result");
      if (res.passed) onPassed();
    } catch (err) {
      submitting.current = false;
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }, [attempt, answers, lesson.id, onPassed]);

  useEffect(() => {
    if (stage !== "running" || left === null) return;
    if (left <= 0) {
      void submit();
      return;
    }
    const t = setTimeout(() => setLeft((s) => (s === null ? s : s - 1)), 1000);
    return () => clearTimeout(t);
  }, [stage, left, submit]);

  const q = attempt?.questions[index];
  const answeredCount = useMemo(() => (attempt ? attempt.questions.filter((x) => isAnswered(x, answers[x.id])).length : 0), [attempt, answers]);
  const last = attempt ? index === attempt.questions.length - 1 : false;

  // Step back to previous question via main BottomNav Back button while running past Q1.
  useRegisterNavBack(
    registerNav && stage === "running" && index > 0,
    () => setIndex((i) => Math.max(0, i - 1)),
    20,
  );

  const navAction = useMemo(() => {
    if (!registerNav) return null;
    if (stage === "intro") {
      return {
        tone: "gold" as const,
        label: busy ? "Starting…" : attemptsLeft === 0 ? "No attempts left" : used > 0 ? "Try again" : `Start ${isExam ? "exam" : "quiz"}`,
        sublabel: `${info.questionCount} questions · ${info.passingScorePercent}% to pass`,
        disabled: busy || attemptsLeft === 0,
        busy,
        onClick: () => void start(),
      };
    }
    if (stage === "running" && attempt) {
      const timerDetail = left !== null ? `${clock(left)} left` : `${answeredCount}/${attempt.questions.length} answered`;
      if (last) {
        return {
          tone: "gold" as const,
          label: busy ? "Marking…" : `Submit ${isExam ? "exam" : "quiz"}`,
          sublabel: `Question ${index + 1} of ${attempt.questions.length}`,
          detail: timerDetail,
          disabled: busy,
          busy,
          onClick: () => {
            const skipped = attempt.questions.length - answeredCount;
            if (skipped > 0 && !window.confirm(`${skipped} question${skipped === 1 ? " is" : "s are"} unanswered. Submit anyway?`)) return;
            void submit();
          },
        };
      }
      return {
        tone: "gold" as const,
        label: "Next question",
        sublabel: `Question ${index + 1} of ${attempt.questions.length}`,
        detail: timerDetail,
        onClick: () => setIndex((i) => i + 1),
      };
    }
    if (stage === "result" && result) {
      if (result.passed && onContinue) {
        return {
          tone: "gold" as const,
          label: "Continue",
          sublabel: `Passed · ${result.scorePercent}%`,
          onClick: onContinue,
        };
      }
      if (!result.passed && (attemptsLeft === null || attemptsLeft > 0)) {
        return {
          tone: "gold" as const,
          label: "Try again",
          sublabel: `Scored ${result.scorePercent}% · ${result.passMark}% to pass`,
          disabled: busy,
          busy,
          onClick: () => void start(),
        };
      }
    }
    return null;
  }, [registerNav, stage, busy, attemptsLeft, used, isExam, info.questionCount, info.passingScorePercent, start, attempt, left, answeredCount, last, index, submit, result, onContinue]);

  useRegisterNavPrimaryAction(navAction, 20);

  if (stage === "intro") {
    return (
      <div className="flex flex-col gap-5">
        <div className="ln-card items-center text-center">
          <span className="ph-icon-chip is-gold !h-14 !w-14 !basis-14" aria-hidden>
            {isExam ? <GraduationCap size={26} /> : <ClipboardCheck size={26} />}
          </span>
          <div className="space-y-1">
            <h2 className="text-xl font-bold text-ink">{info.title || lesson.title}</h2>
            {lesson.summary && <p className="text-sm text-ink-500">{lesson.summary}</p>}
          </div>
          {lesson.bestScorePercent !== null && <span className="ln-pill-soft">Best score: {lesson.bestScorePercent}%</span>}
          {isExam && info.timeLimitMinutes > 0 && (
            <p className="text-xs text-ink-500">The clock starts when you press Start and submits automatically when time runs out.</p>
          )}
        </div>

        <dl className="ln-grid-2">
          {[
            ["Questions", String(info.questionCount)],
            ["Pass mark", `${info.passingScorePercent}%`],
            ["Time", info.timeLimitMinutes > 0 ? `${info.timeLimitMinutes} min` : "Untimed"],
            ["Attempts", allowed > 0 ? `${Math.max(0, allowed - used)} of ${allowed} left` : "Unlimited"],
          ].map(([k, v]) => (
            <div key={k} className="ln-tile !min-h-[74px] !flex-col !items-start !gap-1">
              <dt className="text-xs font-semibold text-ink-500">{k}</dt>
              <dd className="text-base font-bold text-ink">{v}</dd>
            </div>
          ))}
        </dl>

        {error && <p role="alert" className="rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-ink">{error}</p>}
        {!registerNav && (
          <button type="button" onClick={() => void start()} disabled={busy || attemptsLeft === 0} className="ph-primary disabled:opacity-50">
            {busy ? "Starting…" : attemptsLeft === 0 ? "No attempts left" : used > 0 ? "Try again" : `Start ${isExam ? "exam" : "quiz"}`}
          </button>
        )}
      </div>
    );
  }

  if (stage === "result" && result) {
    const scoreDisclosure = quizScoreDisclosure(result.earned, result.total, result.scorePercent);
    return (
      <div className="flex flex-col gap-5">
        <div className="ln-card items-center text-center">
          <Ring percent={result.scorePercent} passed={result.passed} />
          <h2 className="text-2xl font-bold text-ink">{result.passed ? "You passed!" : "Not quite yet"}</h2>
          <p className="text-sm text-ink-500">
            {result.earned} of {result.total} points · pass mark {result.passMark}%
            {result.attemptsAllowed > 0 && ` · ${Math.max(0, result.attemptsAllowed - result.attemptsUsed)} attempt${result.attemptsAllowed - result.attemptsUsed === 1 ? "" : "s"} left`}
          </p>
          {scoreDisclosure && <p className="text-xs text-ink-500">{scoreDisclosure}</p>}
          {!result.passed && attemptsLeft === 0 && (
            <p className="text-sm text-ink-500">You&apos;ve used every attempt. Ask your tutor if you need another chance.</p>
          )}
        </div>

        <ol className="ph-list-rows">
          {result.results.map((r, i) => {
            const served = attempt!.questions[i];
            return (
              <li key={r.id} className="flex items-start gap-3 px-4 py-3.5">
                <span className={`ph-icon-chip !h-9 !w-9 !min-w-[36px] !basis-9 ${r.correct ? "is-green" : "is-muted"}`}>
                  {r.correct ? <CheckCircle2 size={18} aria-label="Correct" /> : <XCircle size={18} className="text-red-500" aria-label="Wrong" />}
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-sm font-bold text-ink">
                    {i + 1}. {served.question}
                  </p>
                  {!r.correct && r.reveal && <p className="text-sm font-medium text-ink">Answer: {r.reveal.answer}</p>}
                  {r.reveal?.explanation && <p className="text-xs text-ink-500">{r.reveal.explanation}</p>}
                </div>
              </li>
            );
          })}
        </ol>

        {error && <p role="alert" className="rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-ink">{error}</p>}
      </div>
    );
  }

  if (!attempt || !q) return null;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between text-xs font-bold text-ink-500">
          <span>
            Question {index + 1} of {attempt.questions.length}
          </span>
          {left !== null && (
            <span className={`ln-pill-soft tabular-nums ${left <= 30 ? "!text-red-600 dark:!text-red-400" : ""}`}>
              <Clock size={14} aria-hidden /> {clock(left)}
            </span>
          )}
        </div>
        <div className="ln-progress" role="progressbar" aria-valuenow={index + 1} aria-valuemin={1} aria-valuemax={attempt.questions.length}>
          <span style={{ width: `${((index + 1) / attempt.questions.length) * 100}%` }} />
        </div>
      </div>

      <h2 className="text-xl font-bold leading-snug text-ink">{q.question}</h2>
      <Question q={q} value={answers[q.id]} onChange={(v) => setAnswers((a) => ({ ...a, [q.id]: v }))} />

      {error && <p role="alert" className="rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-ink">{error}</p>}

      <p className="text-center text-xs text-ink-500">
        {index > 0 ? "Use < in the bottom bar to go back a question · " : ""}
        {info.passingScorePercent}% to pass
      </p>
    </div>
  );
}
