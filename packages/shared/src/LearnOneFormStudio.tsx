"use client";

import { ChevronRight, Loader2, Mic, Square, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { LearnStudioCourseSummary, LearnStudioJobStatus } from "./ai/providers.js";
import { friendlyErrorMessage } from "./api-client.js";
import type { learnStudioMethods } from "./learn-studio-client.js";

type LearnStudioApi = ReturnType<typeof learnStudioMethods>;

type SpeechRecognitionCtor = new () => {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

function getSpeechCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const emptySubscribe = () => () => {};

function stageSummary(stage?: string): string {
  switch (stage) {
    case "transcribe":
    case "research":
    case "outline":
      return "Planning modules…";
    case "slides":
      return "Writing lessons…";
    case "audio":
    case "video":
      return "Adding visuals and audio…";
    case "assessment":
    case "finalizing":
      return "Preparing quiz and exam…";
    default:
      return "Planning modules…";
  }
}

export function LearnOneFormStudio({
  api,
  initialTopic = "",
  autoStart = false,
  title = "Create a course",
  customerTitleOnly = false,
  compact = false,
  playHref,
  onCourseReady,
  onGeneratingChange,
}: {
  api: LearnStudioApi;
  initialTopic?: string;
  autoStart?: boolean;
  title?: string;
  customerTitleOnly?: boolean;
  compact?: boolean;
  playHref: (courseId: string) => string;
  onCourseReady: (courseId: string) => void;
  onGeneratingChange?: (generating: boolean) => void;
}) {
  const [topic, setTopic] = useState(initialTopic);
  const [courseId, setCourseId] = useState<string>("");
  const [job, setJob] = useState<LearnStudioJobStatus | null>(null);
  const [courses, setCourses] = useState<LearnStudioCourseSummary[]>([]);
  const [generating, setGenerating] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasSpeech = useSyncExternalStore(
    emptySubscribe,
    () => Boolean(getSpeechCtor()),
    () => false,
  );
  const recognitionRef = useRef<InstanceType<SpeechRecognitionCtor> | null>(null);
  const autoStartedRef = useRef(false);
  const completedSentRef = useRef(false);
  const onReadyRef = useRef(onCourseReady);

  useEffect(() => {
    onReadyRef.current = onCourseReady;
  }, [onCourseReady]);

  useEffect(() => {
    onGeneratingChange?.(generating);
  }, [generating, onGeneratingChange]);

  // Smooth client-side progress tick while waiting on synchronous course generation
  useEffect(() => {
    if (!generating) return;
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [generating]);

  // Load existing courses quietly in the background (full page mode only)
  useEffect(() => {
    if (compact) return;
    let active = true;
    (async () => {
      try {
        const res = await api.learnStudioMyCourses();
        if (!active) return;
        const seen = new Set<string>();
        const combined: LearnStudioCourseSummary[] = [];
        for (const item of [...res.enrolled, ...res.created]) {
          if (!seen.has(item.id) && (item.status === "ready" || item.status === "published")) {
            seen.add(item.id);
            combined.push(item);
          }
        }
        setCourses(combined);
      } catch {
        /* signed-out or unavailable: leave empty quietly */
      }
    })();
    return () => {
      active = false;
    };
  }, [api, compact]);

  // Stop speech recognition if component unmounts
  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        /* ignore */
      }
    };
  }, []);

  const startCourseGeneration = useCallback(
    async (rawTopic: string) => {
      const cleaned = rawTopic.trim();
      if (cleaned.length < 2 || generating) {
        if (cleaned.length < 2) setError("Enter what you want to study.");
        return;
      }
      completedSentRef.current = false;
      setElapsedSec(0);
      setGenerating(true);
      setError(null);
      setJob(null);
      try {
        const res = await api.learnStudioGenerateCourse({ topic: cleaned });
        setCourseId(res.courseId);
        setJob(res.job);
        if (res.job.status === "completed") {
          completedSentRef.current = true;
          onReadyRef.current(res.courseId);
        } else if (res.job.status === "failed") {
          setGenerating(false);
          setError(res.job.errorMessage || "Could not create this course. Please try again.");
        }
      } catch (err) {
        setGenerating(false);
        setError(friendlyErrorMessage(err));
      }
    },
    [api, generating],
  );

  useEffect(() => {
    if (autoStart && initialTopic.trim().length >= 2 && !autoStartedRef.current) {
      autoStartedRef.current = true;
      queueMicrotask(() => void startCourseGeneration(initialTopic));
    }
  }, [autoStart, initialTopic, startCourseGeneration]);

  // Poll job status if backend returned an async job (with 45s safety timeout)
  useEffect(() => {
    if (!generating || !courseId) return;
    if (job && (job.status === "completed" || job.status === "failed")) return;

    let active = true;
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      if (Date.now() - startedAt > 45_000) {
        setGenerating(false);
        setError("Creating this course took longer than expected. Please try again.");
        return;
      }
      api
        .learnStudioCourseStatus(courseId)
        .then((res) => {
          if (!active) return;
          setJob(res.job);
          if (res.job.status === "completed" && !completedSentRef.current) {
            completedSentRef.current = true;
            onReadyRef.current(courseId);
          } else if (res.job.status === "failed") {
            setGenerating(false);
            setError(res.job.errorMessage || "Could not create this course. Please try again.");
          }
        })
        .catch(() => {
          /* keep polling cleanly on transient network blips */
        });
    }, 2000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [api, generating, courseId, job]);

  const toggleVoice = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const Ctor = getSpeechCtor();
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = "en-UG";
    rec.interimResults = false;
    rec.continuous = false;
    recognitionRef.current = rec;
    rec.onresult = (event) => {
      const spoken = Array.from(event.results)
        .map((res) => res[0]?.transcript ?? "")
        .join(" ")
        .trim();
      if (spoken) {
        setTopic((prev) => (prev ? `${prev} ${spoken}` : spoken));
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    setListening(true);
    try {
      rec.start();
    } catch {
      setListening(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void startCourseGeneration(topic);
  };

  const cardCls =
    "rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] shadow-sm";

  return (
    <div className={compact ? "space-y-3" : "mx-auto max-w-2xl space-y-6 pb-8"}>
      {!compact && (
        <header>
          <h1 className={customerTitleOnly ? "page-title" : "text-2xl font-black text-ink sm:text-3xl"}>
            {title}
          </h1>
        </header>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm font-medium text-ink"
        >
          {error}
        </div>
      )}

      {generating ? (
        <section className={compact ? "space-y-4 py-2" : `${cardCls} space-y-4 p-6`} aria-live="polite">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gold/15 text-gold">
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-extrabold text-ink">Creating your course…</h2>
              <p className="text-sm text-ink-500">
                {job?.stage
                  ? stageSummary(job.stage)
                  : elapsedSec < 4
                    ? "Planning modules…"
                    : elapsedSec < 9
                      ? "Writing lessons…"
                      : elapsedSec < 14
                        ? "Adding visuals and audio…"
                        : "Preparing quiz and exam…"}
              </p>
            </div>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-[rgb(var(--surface-muted))]">
            <div
              className="h-full rounded-full bg-gold transition-all duration-500"
              style={{
                width: `${Math.max(
                  14,
                  job?.progressPct ?? Math.min(90, 16 + elapsedSec * 5),
                )}%`,
              }}
            />
          </div>
        </section>
      ) : (
        <form onSubmit={handleSubmit} className={compact ? "space-y-3" : `${cardCls} space-y-3 p-4 sm:p-5`}>
          <div className="field-box flex items-end gap-1 rounded-2xl border border-[var(--border-faint)] px-3 py-2">
            <textarea
              rows={3}
              value={topic}
              autoFocus={compact}
              onChange={(e) => setTopic(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void startCourseGeneration(topic);
                }
              }}
              placeholder="What do you want to study?"
              aria-label="What do you want to study?"
              className="w-full resize-none py-1.5 text-base text-ink"
            />
            {hasSpeech && (
              <button
                type="button"
                onClick={toggleVoice}
                aria-label={listening ? "Stop voice input" : "Speak topic"}
                className={`flex h-11 w-11 shrink-0 items-center justify-center bg-transparent transition ${
                  listening ? "text-gold" : "text-ink-500 hover:text-ink"
                }`}
              >
                {listening ? (
                  <Square className="h-4 w-4 fill-current animate-pulse" aria-hidden />
                ) : (
                  <Mic className="h-5 w-5" aria-hidden />
                )}
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={topic.trim().length < 2}
            className="inline-flex min-h-14 w-full items-center justify-center rounded-2xl bg-gold px-6 text-base font-extrabold text-ink-gold transition active:scale-[0.98] disabled:opacity-50"
          >
            Create course
          </button>
        </form>
      )}

      {!compact && !generating && courses.length > 0 && (
        <section aria-labelledby="recent-courses-h" className="space-y-3">
          <h2 id="recent-courses-h" className="text-lg font-extrabold text-ink">
            Your courses
          </h2>
          <div className="space-y-2">
            {courses.map((c) => {
              const pct = Math.min(100, Math.max(0, Math.round(c.progressPct ?? 0)));
              return (
                <Link
                  key={c.id}
                  href={playHref(c.id)}
                  className={`${cardCls} flex items-center justify-between gap-3 px-4 py-3.5 transition hover:border-gold`}
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="truncate text-base font-bold text-ink">{c.title}</p>
                    <p className="text-xs text-ink-500">
                      {c.moduleCount} {c.moduleCount === 1 ? "module" : "modules"} · {pct}% complete
                    </p>
                  </div>
                  <ChevronRight className="h-5 w-5 shrink-0 text-ink-500" aria-hidden />
                </Link>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

export function LearnOneFormModal({
  open,
  onClose,
  api,
  playHref,
  onCourseReady,
  title = "Create a course",
}: {
  open: boolean;
  onClose: () => void;
  api: LearnStudioApi;
  playHref: (courseId: string) => string;
  onCourseReady: (courseId: string) => void;
  title?: string;
}) {
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, busy, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="learn-create-modal-title"
      className="fixed inset-0 z-[90] flex items-end justify-center bg-black/55 backdrop-blur-[2px] sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <style>{`
        @keyframes pbSheetUp {
          from { transform: translateY(100%); opacity: 0.6; }
          to { transform: translateY(0); opacity: 1; }
        }
      `}</style>
      <div
        className="w-full max-w-xl rounded-t-[28px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl sm:rounded-[28px]"
        style={{ animation: "pbSheetUp 220ms cubic-bezier(0.22, 1, 0.36, 1) both" }}
      >
        <div className="mx-auto mb-3 h-1.5 w-11 rounded-full bg-[rgb(var(--surface-muted))]" aria-hidden />
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 id="learn-create-modal-title" className="text-lg font-extrabold text-ink">
            {title}
          </h2>
          {!busy && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-[rgb(var(--surface-muted))] text-ink-500 transition hover:text-ink"
            >
              <X className="h-5 w-5" aria-hidden />
            </button>
          )}
        </div>
        <LearnOneFormStudio
          api={api}
          compact
          playHref={playHref}
          onGeneratingChange={setBusy}
          onCourseReady={(id) => {
            setBusy(false);
            onClose();
            onCourseReady(id);
          }}
        />
      </div>
    </div>
  );
}
