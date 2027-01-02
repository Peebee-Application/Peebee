"use client";

import {
  AlertTriangle,
  Award,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Globe,
  List,
  Pause,
  Pencil,
  Play,
  Printer,
  Volume2,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LearnStudioCourseDetail, LearnStudioExamSubmissionResult } from "./ai/providers.js";
import { friendlyErrorMessage } from "./api-client.js";
import { lessonProgressPct } from "./learn-study-plan.js";
import type { learnStudioMethods } from "./learn-studio-client.js";

type LearnStudioApi = ReturnType<typeof learnStudioMethods>;
const SPEEDS = [0.75, 1, 1.25, 1.5] as const;

function AudioLessonBar({
  title,
  script,
  resolvedAudioUrl,
  authorizeAudio,
  language,
}: {
  title: string;
  script: string;
  resolvedAudioUrl: string | null;
  authorizeAudio: (url:string)=>Promise<string|null>;
  language: string;
}) {
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<number>(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [activeSentence, setActiveSentence] = useState(-1);
  const [error, setError] = useState<string | null>(null);
  const [cachedOffline, setCachedOffline] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const AUDIO_CACHE_NAME = "peebee-learn-audio-v1";

  useEffect(() => {
    if (!resolvedAudioUrl || typeof window === "undefined") return;
    let active = true;
    const loadAndCache = async () => {
      try {
        // 1) Serve instantly from Cache API if already saved (works completely offline).
        if ("caches" in window) {
          const cache = await window.caches.open(AUDIO_CACHE_NAME);
          const hit = await cache.match(resolvedAudioUrl);
          if (hit && active) {
            const blob = await hit.blob();
            if (!active) return;
            if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
            const objUrl = URL.createObjectURL(blob);
            blobUrlRef.current = objUrl;
            if (audioRef.current && !audioRef.current.src) audioRef.current.src = objUrl;
            setCachedOffline(true);
            return;
          }
        }
        // 2) Otherwise authorize, download, and cache once in the background for seamless & offline playback.
        const signedUrl = await authorizeAudio(resolvedAudioUrl);
        if (!signedUrl || !active) return;
        const res = await fetch(signedUrl);
        if (!res.ok || !active) return;
        const clone = res.clone();
        const blob = await res.blob();
        if (!active) return;
        if ("caches" in window) {
          const cache = await window.caches.open(AUDIO_CACHE_NAME);
          await cache.put(resolvedAudioUrl, clone).catch(() => undefined);
        }
        if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
        const objUrl = URL.createObjectURL(blob);
        blobUrlRef.current = objUrl;
        if (audioRef.current) {
          audioRef.current.src = objUrl;
          audioRef.current.preload = "auto";
        }
        setCachedOffline(true);
      } catch {
        /* ignore preload errors; togglePlay falls back to live authorizeAudio */
      }
    };
    void loadAndCache();
    return () => {
      active = false;
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
    };
  }, [authorizeAudio, resolvedAudioUrl]);

  const sentences = useMemo(
    () =>
      script
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.trim())
        .filter(Boolean),
    [script],
  );

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = speed;
  }, [speed]);

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, []);

  if (!script.trim()) return null;

  const stopSpeech = () => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setPlaying(false);
  };

  const playSpeech = () => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      setError("Audio playback is unavailable on this device.");
      return;
    }
    stopSpeech();
    const utter = new SpeechSynthesisUtterance(`${title}. ${script}`);
    utter.rate = speed;
    utter.lang = language.toLowerCase().startsWith("sw") ? "sw" : "en-UG";
    const words = script.trim().split(/\s+/).length;
    const estSeconds = Math.max(4, Math.round((words / (140 * speed)) * 60));
    setDuration(estSeconds);
    setCurrentTime(0);
    setPlaying(true);

    const started = Date.now();
    timerRef.current = window.setInterval(() => {
      const elapsed = Math.min(estSeconds, (Date.now() - started) / 1000);
      setCurrentTime(elapsed);
      if (sentences.length > 0) {
        const idx = Math.min(sentences.length - 1, Math.floor((elapsed / estSeconds) * sentences.length));
        setActiveSentence(idx);
      }
    }, 350);

    utter.onend = () => {
      stopSpeech();
      setCurrentTime(estSeconds);
      setActiveSentence(-1);
    };
    utter.onerror = () => stopSpeech();
    window.speechSynthesis.speak(utter);
  };

  const togglePlay = async () => {
    setError(null);
    if (resolvedAudioUrl && audioRef.current) {
      if (playing) {
        audioRef.current.pause();
        setPlaying(false);
      } else {
        try {
          let url = blobUrlRef.current;
          if (!url) {
            if (typeof window !== "undefined" && "caches" in window) {
              const cache = await window.caches.open(AUDIO_CACHE_NAME);
              const hit = await cache.match(resolvedAudioUrl);
              if (hit) {
                const blob = await hit.blob();
                url = URL.createObjectURL(blob);
                blobUrlRef.current = url;
                setCachedOffline(true);
              }
            }
          }
          if (!url) {
            url = await authorizeAudio(resolvedAudioUrl);
          }
          if (!url || !audioRef.current) throw new Error("Audio access unavailable");
          if (audioRef.current.src !== url) audioRef.current.src = url;
          audioRef.current.playbackRate = speed;
          await audioRef.current.play();
          setPlaying(true);
        } catch {
          setPlaying(false);
          setError("Saved audio access could not be verified. Try again when connected.");
        }
      }
      return;
    }
    if (playing) stopSpeech();
    else playSpeech();
  };

  const formatTime = (s: number) => {
    const whole = Math.max(0, Math.floor(s));
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
  };

  return (
    <section className="space-y-3 rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gold/15 text-gold">
            <Volume2 className="h-5 w-5" aria-hidden />
          </span>
          <h3 className="text-sm font-bold text-ink">Audio Lesson</h3>
        </div>
        {cachedOffline && (
          <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
            Ready offline
          </span>
        )}
      </div>

      {resolvedAudioUrl && (
        <audio
          ref={audioRef}
          preload="auto"
          onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
          onTimeUpdate={(e) => {
            const t = e.currentTarget.currentTime;
            const d = e.currentTarget.duration || 1;
            setCurrentTime(t);
            if (sentences.length > 0) {
              setActiveSentence(Math.min(sentences.length - 1, Math.floor((t / d) * sentences.length)));
            }
          }}
          onEnded={() => {
            setPlaying(false);
            setActiveSentence(-1);
          }}
        />
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={togglePlay}
          className="inline-flex h-11 min-w-24 items-center justify-center gap-1.5 rounded-xl bg-gold px-4 text-sm font-bold text-ink-gold"
        >
          {playing ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}
          <span>{playing ? "Pause" : "Play"}</span>
        </button>

        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="text-xs tabular-nums text-ink-500">{formatTime(currentTime)}</span>
          <input
            type="range"
            min={0}
            max={Math.max(1, Math.floor(duration || 100))}
            value={Math.min(Math.floor(currentTime), Math.max(1, Math.floor(duration || 100)))}
            onChange={(e) => {
              const target = Number(e.target.value);
              setCurrentTime(target);
              if (audioRef.current && resolvedAudioUrl) {
                audioRef.current.currentTime = target;
              }
            }}
            aria-label="Audio scrub bar"
            className="h-2 w-full accent-gold"
          />
          <span className="text-xs tabular-nums text-ink-500">{formatTime(duration)}</span>
        </div>

        <div
          role="group"
          aria-label="Playback speed"
          className="filter-bar flex items-center gap-1 rounded-xl bg-[rgb(var(--surface-muted))] p-1"
        >
          {SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={speed === s}
              onClick={() => setSpeed(s)}
              className={`min-h-8 rounded-lg px-2 text-xs font-bold ${speed === s ? "bg-gold text-ink-gold" : "text-ink-500"}`}
            >
              {s}x
            </button>
          ))}
        </div>
      </div>

      {error && <p className="text-xs text-red-600">{error}</p>}

      {sentences.length > 0 && (
        <div className="max-h-40 space-y-1 overflow-y-auto rounded-xl bg-[rgb(var(--surface-muted))] p-3 text-sm leading-relaxed">
          {sentences.map((sentence, idx) => (
            <span
              key={idx}
              className={`mr-1 inline rounded px-1 transition ${
                idx === activeSentence ? "bg-gold/30 font-semibold text-ink" : "text-ink-500"
              }`}
            >
              {sentence}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

export function LearnCoursePlayer({
  api,
  courseId,
  customerTitleOnly = false,
  examHref,
  editHref,
  onOpenPublish,
}: {
  api: LearnStudioApi;
  courseId: string;
  customerTitleOnly?: boolean;
  examHref: (courseId: string) => string;
  editHref?: (courseId: string) => string;
  onOpenPublish?: (course: LearnStudioCourseDetail) => void;
}) {
  const [course, setCourse] = useState<LearnStudioCourseDetail | null>(null);
  const [activeLessonId, setActiveLessonId] = useState("");
  const [slideIdx, setSlideIdx] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [selectedPoll, setSelectedPoll] = useState("");
  const [reflection, setReflection] = useState("");
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [quizResult, setQuizResult] = useState<LearnStudioExamSubmissionResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [offlineSaving, setOfflineSaving] = useState(false);
  const [offlineSaved, setOfflineSaved] = useState(false);
  const [offlineProgress, setOfflineProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || !courseId) return;
    try {
      setOfflineSaved(Boolean(window.localStorage.getItem(`peebee_learn_offline_course_${courseId}`)));
    } catch {
      /* ignore */
    }
  }, [courseId]);

  const handleDownloadCourseOffline = async () => {
    if (!course || offlineSaving) return;
    setOfflineSaving(true);
    setError(null);
    setNotice(null);
    setOfflineProgress("Preparing…");
    try {
      const bundle = await api.learnStudioOfflineBundle(course.id);
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(
            `peebee_learn_offline_course_${course.id}`,
            JSON.stringify(bundle),
          );
        } catch {
          /* ignore storage quota */
        }
      }
      const urls = Array.isArray(bundle.mediaUrls) ? bundle.mediaUrls : [];
      if (typeof window !== "undefined" && "caches" in window && urls.length > 0) {
        const cache = await window.caches.open("peebee-learn-audio-v1");
        let done = 0;
        for (const rawUrl of urls) {
          done += 1;
          setOfflineProgress(`${done}/${urls.length}`);
          const resolved = api.learnStudioMediaUrl(rawUrl);
          if (!resolved) continue;
          try {
            const signed = await api.learnStudioAudioPlaybackUrl(resolved, { courseId: course.id });
            if (!signed) continue;
            const res = await fetch(signed);
            if (res.ok) await cache.put(resolved, res);
          } catch {
            /* keep downloading remaining assets */
          }
        }
      }
      setOfflineSaved(true);
      setNotice(`Course saved offline (${urls.length || flatLessons.length} audio/media files cached).`);
    } catch (err) {
      setError(friendlyErrorMessage(err));
    } finally {
      setOfflineSaving(false);
      setOfflineProgress(null);
    }
  };

  const selectLesson = useCallback(
    (
      nextId: string,
      target?: { pollResponse?: string | null; reflectionResponse?: string | null } | null,
    ) => {
      setActiveLessonId(nextId);
      setSlideIdx(0);
      setQuizAnswers({});
      setQuizResult(null);
      setSelectedPoll(target?.pollResponse || "");
      setReflection(target?.reflectionResponse || "");
    },
    [],
  );

  useEffect(() => {
    if (!courseId) return;
    let active = true;
    (async () => {
      try {
        const res = await api.learnStudioCourseDetail(courseId);
        if (!active) return;
        setCourse(res.course);
        setError(null);
        const all = res.course.modules.flatMap((m) => m.lessons);
        const firstIncomplete = all.find((l) => !l.isCompleted) ?? all[0];
        if (firstIncomplete) selectLesson(firstIncomplete.id, firstIncomplete);
      } catch (err) {
        if (active) setError(friendlyErrorMessage(err));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [api, courseId, selectLesson]);

  const flatLessons = useMemo(
    () => (course ? course.modules.flatMap((m) => m.lessons.map((l) => ({ ...l, moduleTitle: m.title }))) : []),
    [course],
  );
  const activeIdx = flatLessons.findIndex((l) => l.id === activeLessonId);
  const lesson = activeIdx >= 0 ? flatLessons[activeIdx] : flatLessons[0] ?? null;

  const cardCls =
    "rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] shadow-sm";

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-24 animate-pulse rounded-[24px] bg-[rgb(var(--surface-muted))]" />
        <div className="h-72 animate-pulse rounded-[24px] bg-[rgb(var(--surface-muted))]" />
      </div>
    );
  }

  if (!course) {
    return (
      <div className={`${cardCls} space-y-3 p-5`}>
        {customerTitleOnly && (
          <header>
            <h1 className="page-title">Course</h1>
          </header>
        )}
        <p className="text-sm text-ink-500">{error || "Course could not be loaded."}</p>
      </div>
    );
  }

  const handleEnrollFree = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.learnStudioEnroll(course.id);
      const res = await api.learnStudioCourseDetail(course.id);
      setCourse(res.course);
      const all = res.course.modules.flatMap((m) => m.lessons);
      if (all[0]) selectLesson(all[0].id, all[0]);
    } catch (err) {
      setError(friendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (!course.hasAccess) {
    return (
      <div className="space-y-5">
        <header>
          <h1 className={customerTitleOnly ? "page-title" : "text-2xl font-black text-ink"}>
            {course.title}
          </h1>
        </header>
        <section className={`${cardCls} space-y-4 p-5`}>
          {course.description && <p className="text-sm text-ink-500">{course.description}</p>}
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleEnrollFree()}
            className="inline-flex min-h-12 w-full items-center justify-center rounded-2xl bg-gold px-5 font-extrabold text-ink-gold disabled:opacity-50"
          >
            {busy ? "Opening…" : "Start course"}
          </button>
        </section>
      </div>
    );
  }

  const handleSaveAndAdvance = async () => {
    if (!lesson) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.learnStudioCompleteLesson(lesson.id, {
        pollResponse: selectedPoll || undefined,
        reflectionResponse: reflection || undefined,
        completed: true,
      });
      setCourse({
        ...course,
        progressPct: res.progressPct,
        modules: course.modules.map((m) => ({
          ...m,
          lessons: m.lessons.map((l) =>
            l.id === lesson.id
              ? { ...l, isCompleted: true, pollResponse: selectedPoll || l.pollResponse, reflectionResponse: reflection || l.reflectionResponse }
              : l,
          ),
        })),
      });
      if (activeIdx >= 0 && activeIdx < flatLessons.length - 1) {
        const next = flatLessons[activeIdx + 1];
        selectLesson(next.id, next);
      } else {
        setNotice("Lesson completed.");
      }
    } catch (err) {
      setError(friendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitQuiz = async () => {
    if (!lesson?.quiz) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.learnStudioSubmitAssessment(lesson.quiz.id, quizAnswers);
      setQuizResult(res);
    } catch (err) {
      setError(friendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const downloadNotes = () => {
    if (!lesson) return;
    const blob = new Blob([`${course.title}\n${lesson.title}\n\n${lesson.content.studyNotes}`], {
      type: "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${lesson.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-notes.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const slides = lesson?.content.slides ?? [];
  const activeSlide = slides[Math.min(slideIdx, Math.max(0, slides.length - 1))];
  const mediaImgUrl = api.learnStudioMediaUrl(lesson?.mediaUrl || course.coverImageUrl);
  const completedCount = flatLessons.filter((l) => l.isCompleted).length;
  const progressPct =
    flatLessons.length > 0 ? lessonProgressPct(completedCount, flatLessons.length) : course.progressPct ?? 0;

  return (
    <div className="space-y-5 pb-10">
      <header>
        <h1 className={customerTitleOnly ? "page-title" : "text-2xl font-black text-ink sm:text-3xl"}>
          {course.title}
        </h1>
      </header>

      <div className={`${cardCls} space-y-3 p-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-ink-500">
            {completedCount} of {flatLessons.length} lessons · {progressPct}%
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {course.isOwner && editHref && (
              <Link
                href={editHref(course.id)}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs font-bold text-ink"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit
              </Link>
            )}
            {course.isOwner && onOpenPublish && (
              <button
                type="button"
                onClick={() => onOpenPublish(course)}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-gold px-3 text-xs font-bold text-ink-gold"
              >
                <Globe className="h-3.5 w-3.5" aria-hidden /> Publish
              </button>
            )}
            <button
              type="button"
              disabled={offlineSaving}
              onClick={() => void handleDownloadCourseOffline()}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs font-bold text-ink disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5 text-gold" aria-hidden />
              <span>
                {offlineSaving
                  ? offlineProgress
                    ? `Saving ${offlineProgress}`
                    : "Saving…"
                  : offlineSaved
                    ? "Saved offline"
                    : "Save offline"}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setDrawerOpen((v) => !v)}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs font-bold text-ink"
            >
              <List className="h-3.5 w-3.5" aria-hidden /> Syllabus
            </button>
          </div>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-[rgb(var(--surface-muted))]">
          <div className="h-full rounded-full bg-gold transition-all" style={{ width: `${progressPct}%` }} />
        </div>
      </div>

      {course.safetyDisclaimer && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-gold/40 bg-gold/10 px-4 py-3 text-xs text-ink">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-gold" aria-hidden />
          <p>{course.safetyDisclaimer}</p>
        </div>
      )}

      {error && (
        <p role="alert" className="rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-ink">
          {error}
        </p>
      )}
      {notice && (
        <p className="rounded-2xl border border-green/40 bg-green/10 px-4 py-3 text-sm font-medium text-ink">
          {notice}
        </p>
      )}

      {drawerOpen && (
        <nav className={`${cardCls} space-y-3 p-4`} aria-label="Course syllabus">
          {course.modules.map((m, mi) => (
            <div key={m.id} className="space-y-1.5">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-ink-500">
                Module {mi + 1}: {m.title}
              </h2>
              <div className="space-y-1">
                {m.lessons.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => {
                      selectLesson(l.id, l);
                      setDrawerOpen(false);
                    }}
                    className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm font-semibold ${
                      l.id === lesson?.id ? "bg-gold text-ink-gold" : "bg-[rgb(var(--surface-muted))] text-ink"
                    }`}
                  >
                    <span className="truncate">{l.title}</span>
                    {l.isCompleted && <CheckCircle2 className="h-4 w-4 shrink-0 text-green" aria-label="Completed" />}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </nav>
      )}

      {lesson && (
        <div className="space-y-5">
          <section className={`${cardCls} space-y-4 p-5`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-ink-500">
                  {lesson.moduleTitle} · ~{lesson.estimatedMinutes} min
                </p>
                <h2 className="text-xl font-black text-ink">{lesson.title}</h2>
              </div>
              {slides.length > 0 && (
                <span className="rounded-full bg-gold/15 px-3 py-1 text-xs font-bold text-ink">
                  Card {Math.min(slideIdx + 1, slides.length)} of {slides.length}
                </span>
              )}
            </div>

            {lesson.videoUrl ? (
              <video
                src={api.learnStudioMediaUrl(lesson.videoUrl) || undefined}
                controls
                className="max-h-72 w-full rounded-2xl bg-black"
                aria-label={lesson.title}
              />
            ) : mediaImgUrl ? (
              <figure className="space-y-1.5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={mediaImgUrl}
                  alt={activeSlide?.visualPrompt || lesson.title}
                  className="max-h-64 w-full rounded-2xl border border-[var(--border-faint)] object-cover"
                />
                {(() => {
                  const attr = lesson.mediaUrl ? lesson.mediaAttribution : course.coverAttribution;
                  if (!attr) return null;
                  return (
                    <figcaption className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 px-1 text-[11px] text-ink-500">
                      <span>
                        <span className="font-semibold">Source:</span> {attr.title}
                        {attr.author ? ` — ${attr.author}` : ""}
                        {attr.date ? ` (${attr.date})` : ""}
                        {attr.license ? ` · ${attr.license}` : ""}
                        {attr.source_name ? ` · ${attr.source_name}` : ""}
                      </span>
                      {attr.source_url && (
                        <>
                          <span aria-hidden>•</span>
                          <a
                            href={attr.source_url}
                            target="_blank"
                            rel="noreferrer noopener"
                            className="font-semibold text-gold hover:underline"
                          >
                            View Original ↗
                          </a>
                        </>
                      )}
                    </figcaption>
                  );
                })()}
              </figure>
            ) : null}

            {activeSlide && (
              <div className="space-y-3 rounded-2xl bg-[rgb(var(--surface-muted))] p-4">
                <h3 className="text-lg font-extrabold text-ink">{activeSlide.heading}</h3>
                <ul className="space-y-2 text-sm text-ink">
                  {activeSlide.bullets.map((b, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-gold" aria-hidden />
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
                <div className="rounded-xl border border-gold/40 bg-[rgb(var(--surface-card))] p-3 text-sm">
                  <span className="font-extrabold text-gold">Key takeaway: </span>
                  <span className="font-semibold text-ink">{activeSlide.takeaway}</span>
                </div>
              </div>
            )}

            {slides.length > 1 && (
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={slideIdx === 0}
                  onClick={() => setSlideIdx((i) => Math.max(0, i - 1))}
                  className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-4 text-sm font-bold text-ink disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden /> Prev card
                </button>
                <div className="flex gap-1.5">
                  {slides.map((s, idx) => (
                    <button
                      key={s.id}
                      type="button"
                      aria-label={`Go to card ${idx + 1}`}
                      onClick={() => setSlideIdx(idx)}
                      className={`h-2.5 rounded-full transition-all ${
                        idx === slideIdx ? "w-6 bg-gold" : "w-2.5 bg-[rgb(var(--surface-muted))]"
                      }`}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  disabled={slideIdx >= slides.length - 1}
                  onClick={() => setSlideIdx((i) => Math.min(slides.length - 1, i + 1))}
                  className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-gold px-4 text-sm font-bold text-ink-gold disabled:opacity-40"
                >
                  Next card <ChevronRight className="h-4 w-4" aria-hidden />
                </button>
              </div>
            )}
          </section>

          <AudioLessonBar
            key={`${lesson.id}:${lesson.audioUrl ?? ""}`}
            title={lesson.title}
            script={lesson.audioScript}
            resolvedAudioUrl={api.learnStudioMediaUrl(lesson.audioUrl)}
            authorizeAudio={url=>api.learnStudioAudioPlaybackUrl(url,{courseId:course.id,lessonId:lesson.id})}
            language={course.language}
          />

          <section className={`${cardCls} space-y-3 p-4`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setNotesOpen((v) => !v)}
                className="flex items-center gap-2 text-base font-extrabold text-ink"
              >
                <FileText className="h-5 w-5 text-gold" aria-hidden />
                <span>{notesOpen ? "Hide Study Notes" : "Open Study Notes"}</span>
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={downloadNotes}
                  className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs font-bold text-ink"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden /> Download
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNotesOpen(true);
                    window.setTimeout(() => window.print(), 150);
                  }}
                  className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs font-bold text-ink"
                >
                  <Printer className="h-3.5 w-3.5" aria-hidden /> Print
                </button>
              </div>
            </div>
            {notesOpen && (
              <pre className="whitespace-pre-wrap rounded-xl bg-[rgb(var(--surface-muted))] p-4 font-sans text-sm leading-relaxed text-ink">
                {lesson.content.studyNotes}
              </pre>
            )}
          </section>

          {lesson.content.poll && (
            <section className={`${cardCls} space-y-3 p-4`}>
              <h3 className="text-base font-extrabold text-ink">Quick Check</h3>
              <p className="text-sm font-semibold text-ink">{lesson.content.poll.question}</p>
              <div className="space-y-2" role="radiogroup" aria-label="Quick poll">
                {lesson.content.poll.options.map((opt) => {
                  const chosen = selectedPoll === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      role="radio"
                      aria-checked={chosen}
                      onClick={() => setSelectedPoll(opt)}
                      className={`min-h-11 w-full rounded-xl border px-3.5 py-2 text-left text-sm font-semibold transition ${
                        chosen
                          ? "border-gold bg-gold text-ink-gold"
                          : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink"
                      }`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
              <input
                type="text"
                value={reflection}
                onChange={(e) => setReflection(e.target.value)}
                placeholder={lesson.content.poll.reflectionPrompt || "Add a quick reflection…"}
                className="min-h-11 w-full rounded-xl border border-[var(--border-faint)] text-sm text-ink"
              />
            </section>
          )}

          {lesson.quiz && lesson.quiz.questions.length > 0 && (
            <section className={`${cardCls} space-y-4 p-4`}>
              <h3 className="text-base font-extrabold text-ink">
                Lesson Quiz ({lesson.quiz.questions.length} questions)
              </h3>
              <div className="space-y-4">
                {lesson.quiz.questions.map((q, qi) => {
                  const fb = quizResult?.feedback.find((f) => f.questionId === q.id);
                  return (
                    <fieldset key={q.id} className="space-y-2 rounded-2xl border border-[var(--border-faint)] p-3.5">
                      <legend className="px-1 text-sm font-bold text-ink">
                        {qi + 1}. {q.prompt}
                      </legend>
                      <div className="space-y-1.5">
                        {q.options.map((opt, oi) => {
                          const selected = quizAnswers[q.id] === oi;
                          return (
                            <button
                              key={oi}
                              type="button"
                              onClick={() => setQuizAnswers((prev) => ({ ...prev, [q.id]: oi }))}
                              className={`min-h-10 w-full rounded-xl border px-3 py-2 text-left text-sm font-medium transition ${
                                selected
                                  ? "border-gold bg-gold/20 font-bold text-ink"
                                  : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] text-ink"
                              }`}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                      {fb && (
                        <p className={`text-xs font-semibold ${fb.correct ? "text-green" : "text-red-600"}`}>
                          {fb.correct ? "Correct! " : "Review: "}
                          {fb.explanation}
                        </p>
                      )}
                    </fieldset>
                  );
                })}
              </div>
              <button
                type="button"
                disabled={busy || Object.keys(quizAnswers).length < lesson.quiz.questions.length}
                onClick={() => void handleSubmitQuiz()}
                className="inline-flex min-h-12 w-full items-center justify-center rounded-2xl border border-gold bg-gold/15 px-4 text-sm font-extrabold text-ink disabled:opacity-50"
              >
                Check Quiz Answers
              </button>
              {quizResult && (
                <div className="rounded-xl bg-[rgb(var(--surface-muted))] p-3 text-sm font-bold text-ink">
                  Quiz score: {quizResult.scorePct}% ({quizResult.rating})
                </div>
              )}
            </section>
          )}

          <div className="flex flex-col gap-2.5 sm:flex-row">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSaveAndAdvance()}
              className="inline-flex min-h-14 flex-1 items-center justify-center gap-2 rounded-2xl bg-gold px-5 text-base font-extrabold text-ink-gold disabled:opacity-50"
            >
              <CheckCircle2 className="h-5 w-5" aria-hidden />
              <span>
                {activeIdx < flatLessons.length - 1
                  ? lesson.isCompleted
                    ? "Next lesson"
                    : "Complete & next lesson"
                  : lesson.isCompleted
                    ? "Lesson completed"
                    : "Mark lesson complete"}
              </span>
            </button>
            <Link
              href={examHref(course.id)}
              className="inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl border border-gold bg-[rgb(var(--surface-card))] px-5 text-base font-extrabold text-ink"
            >
              <Award className="h-5 w-5 text-gold" aria-hidden />
              <span>{course.certificate ? "View Certificate" : "Final Exam"}</span>
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
