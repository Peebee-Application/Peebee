"use client";

import type { LearnStudioCourseDetail, LearnStudioExamSubmissionResult } from "@peebee/shared";
import {
  AlertTriangle,
  Award,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Globe,
  List,
  Pencil,
  Play,
  Printer,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { LessonAudioPlayer } from "../../../components/learn-studio/LessonAudioPlayer";
import { PublishModal } from "../../../components/learn-studio/PublishModal";
import {
  getOfflineCourse,
  isCourseOffline,
  removeOfflineCourse,
  saveCourseOffline,
} from "../../../components/learn-studio/OfflineCourseManager";
import { VoiceMicButton } from "../../../components/learn-studio/VoiceMicButton";
import { Chip, Notice, Skeleton, cardCls } from "../../../components/ui";
import { api, errorMessage } from "../../../lib/api";

export default function CoursePlayerPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const courseId = String(params?.id || "");

  const [course, setCourse] = useState<LearnStudioCourseDetail | null>(null);
  const [offlineMode, setOfflineMode] = useState(false);
  const [savedOffline, setSavedOffline] = useState(false);
  const [savingOffline, setSavingOffline] = useState(false);

  const [activeLessonId, setActiveLessonId] = useState<string>("");
  const [slideIdx, setSlideIdx] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [selectedPoll, setSelectedPoll] = useState("");
  const [reflection, setReflection] = useState("");
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [quizResult, setQuizResult] = useState<LearnStudioExamSubmissionResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [publishOpen, setPublishOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const selectLesson = useCallback(
    (
      nextId: string,
      targetLesson?: { pollResponse?: string | null; reflectionResponse?: string | null } | null,
    ) => {
      setActiveLessonId(nextId);
      setSlideIdx(0);
      setQuizAnswers({});
      setQuizResult(null);
      setSelectedPoll(targetLesson?.pollResponse || "");
      setReflection(targetLesson?.reflectionResponse || "");
    },
    [],
  );

  const load = useCallback(async () => {
    if (!courseId) return;
    setLoading(true);
    setError(null);
    setSavedOffline(isCourseOffline(courseId));
    try {
      const res = await api.learnStudioCourseDetail(courseId);
      setCourse(res.course);
      setOfflineMode(false);
      const allLessons = res.course.modules.flatMap((m) => m.lessons);
      const firstIncomplete = allLessons.find((l) => !l.isCompleted) ?? allLessons[0];
      if (!activeLessonId && firstIncomplete) {
        selectLesson(firstIncomplete.id, firstIncomplete);
      }
    } catch (err) {
      const cached = getOfflineCourse(courseId);
      if (cached) {
        setCourse(cached.course);
        setOfflineMode(true);
        const allLessons = cached.course.modules.flatMap((m) => m.lessons);
        if (!activeLessonId && allLessons[0]) {
          selectLesson(allLessons[0].id, allLessons[0]);
        }
      } else {
        setError(errorMessage(err));
      }
    } finally {
      setLoading(false);
    }
  }, [courseId, activeLessonId, selectLesson]);

  useEffect(() => {
    if (!courseId) return;
    let active = true;
    (async () => {
      const offlineSaved = isCourseOffline(courseId);
      try {
        const res = await api.learnStudioCourseDetail(courseId);
        if (!active) return;
        setSavedOffline(offlineSaved);
        setCourse(res.course);
        setOfflineMode(false);
        setError(null);
        const allLessons = res.course.modules.flatMap((m) => m.lessons);
        const firstIncomplete = allLessons.find((l) => !l.isCompleted) ?? allLessons[0];
        if (firstIncomplete) {
          selectLesson(firstIncomplete.id, firstIncomplete);
        }
      } catch (err) {
        if (!active) return;
        setSavedOffline(offlineSaved);
        const cached = getOfflineCourse(courseId);
        if (cached) {
          setCourse(cached.course);
          setOfflineMode(true);
          const allLessons = cached.course.modules.flatMap((m) => m.lessons);
          if (allLessons[0]) {
            selectLesson(allLessons[0].id, allLessons[0]);
          }
        } else {
          setError(errorMessage(err));
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [courseId, selectLesson]);

  const flatLessons = useMemo(
    () => (course ? course.modules.flatMap((m) => m.lessons.map((l) => ({ ...l, moduleTitle: m.title }))) : []),
    [course],
  );
  const activeIdx = flatLessons.findIndex((l) => l.id === activeLessonId);
  const lesson = activeIdx >= 0 ? flatLessons[activeIdx] : flatLessons[0] ?? null;

  const toggleOffline = async () => {
    if (!course || savingOffline) return;
    if (savedOffline) {
      removeOfflineCourse(course.id);
      setSavedOffline(false);
      setNotice("Removed offline copy.");
      return;
    }
    setSavingOffline(true);
    setError(null);
    try {
      const bundle = await api.learnStudioOfflineBundle(course.id);
      await saveCourseOffline(bundle, (p) => api.learnStudioMediaUrl(p));
      setSavedOffline(true);
      setNotice("Course saved for offline study!");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSavingOffline(false);
    }
  };

  const handleEnrollFree = async () => {
    if (!course) return;
    setBusy(true);
    setError(null);
    try {
      await api.learnStudioEnroll(course.id);
      await load();
      setNotice("Enrolled! You can now study every lesson.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSavePollAndComplete = async (advance = false) => {
    if (!lesson || !course) return;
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
      if (advance && activeIdx >= 0 && activeIdx < flatLessons.length - 1) {
        const next = flatLessons[activeIdx + 1];
        selectLesson(next.id, next);
      } else {
        setNotice("Lesson marked complete.");
      }
    } catch (err) {
      setError(errorMessage(err));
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
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const downloadNotes = () => {
    if (!lesson || !course) return;
    const text = `${course.title}\n${lesson.title}\n\n${lesson.content.studyNotes}`;
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${lesson.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-notes.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24" />
        <Skeleton className="h-80" />
      </div>
    );
  }

  if (!course) {
    return (
      <div className="space-y-4">
        <Notice tone="error">
          <p className="text-sm">{error || "Course could not be loaded."}</p>
        </Notice>
        <Link href="/" className="inline-flex min-h-11 items-center rounded-xl bg-gold px-4 text-sm font-bold text-ink-gold">
          Back home
        </Link>
      </div>
    );
  }

  if (!course.hasAccess) {
    return (
      <section className={`${cardCls} space-y-4 p-6`}>
        <h1 className="text-2xl font-black text-ink">{course.title}</h1>
        <p className="text-sm text-ink-500">{course.description}</p>
        {course.monetizationType === "paid" && course.priceAmount > 0 ? (
          <Link
            href={`/c/${encodeURIComponent(course.slug)}`}
            className="inline-flex min-h-12 items-center justify-center rounded-2xl bg-gold px-5 font-extrabold text-ink-gold"
          >
            Enroll / Purchase for UGX {course.priceAmount.toLocaleString("en-UG")}
          </Link>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleEnrollFree()}
            className="inline-flex min-h-12 items-center justify-center rounded-2xl bg-gold px-5 font-extrabold text-ink-gold"
          >
            {busy ? "Enrolling…" : "Enroll for free & start"}
          </button>
        )}
      </section>
    );
  }

  const slides = lesson?.content.slides ?? [];
  const activeSlide = slides[Math.min(slideIdx, Math.max(0, slides.length - 1))];
  const mediaImgUrl = api.learnStudioMediaUrl(lesson?.mediaUrl || course.coverImageUrl);
  const completedCount = flatLessons.filter((l) => l.isCompleted).length;
  const progressPct = flatLessons.length > 0 ? Math.round((completedCount / flatLessons.length) * 100) : course.progressPct ?? 0;

  return (
    <div className="space-y-5 pb-10">
      {/* Top progress & controls */}
      <header className={`${cardCls} space-y-3 p-4`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-bold uppercase tracking-wider text-gold">
              {course.category} · {course.language} {offlineMode ? "· Offline copy" : ""}
            </p>
            <h1 className="truncate text-xl font-black text-ink">{course.title}</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {course.isOwner && (
              <Link
                href={`/create?edit=${encodeURIComponent(course.id)}`}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs font-bold text-ink"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden />
                <span>Edit</span>
              </Link>
            )}
            {course.isOwner && (
              <button
                type="button"
                onClick={() => setPublishOpen(true)}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-gold px-3 text-xs font-bold text-ink-gold"
              >
                <Globe className="h-3.5 w-3.5" aria-hidden />
                <span>Publish</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void toggleOffline()}
              disabled={savingOffline}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs font-bold text-ink"
            >
              {savedOffline ? <Trash2 className="h-4 w-4 text-green" aria-hidden /> : <Download className="h-4 w-4" aria-hidden />}
              <span>{savingOffline ? "Saving…" : savedOffline ? "Saved offline" : "Save offline"}</span>
            </button>
            <button
              type="button"
              onClick={() => setDrawerOpen((v) => !v)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs font-bold text-ink"
            >
              <List className="h-4 w-4" aria-hidden />
              <span>Syllabus</span>
            </button>
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex justify-between text-xs font-bold text-ink-500">
            <span>{completedCount} of {flatLessons.length} lessons completed</span>
            <span>{progressPct}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[rgb(var(--surface-muted))]">
            <div className="h-full rounded-full bg-gold transition-all" style={{ width: `${progressPct}%` }} />
          </div>
        </div>
      </header>

      {course.safetyDisclaimer && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-gold/40 bg-gold/10 px-4 py-3 text-xs text-ink">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-gold" aria-hidden />
          <p>{course.safetyDisclaimer}</p>
        </div>
      )}

      {error && (
        <Notice tone="error" onClose={() => setError(null)}>
          <p className="text-sm">{error}</p>
        </Notice>
      )}
      {notice && (
        <Notice tone="success" onClose={() => setNotice(null)}>
          <p className="text-sm">{notice}</p>
        </Notice>
      )}

      {/* Module / Lesson Drawer */}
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
          {/* Card-by-card Slide Deck */}
          <section className={`${cardCls} space-y-4 p-5`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-ink-500">
                  {lesson.moduleTitle} · ~{lesson.estimatedMinutes} min
                </p>
                <h2 className="text-xl font-black text-ink">{lesson.title}</h2>
              </div>
              {slides.length > 0 && (
                <Chip tone="gold">
                  Card {Math.min(slideIdx + 1, slides.length)} of {slides.length}
                </Chip>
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
              <img
                src={mediaImgUrl}
                alt={activeSlide?.visualPrompt || lesson.title}
                className="max-h-64 w-full rounded-2xl border border-[var(--border-faint)] object-cover"
              />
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

          {/* Audio Player (4-Tier TTS + Transcript highlighting) */}
          <LessonAudioPlayer
            key={`${lesson.id}:${lesson.audioUrl ?? ""}`}
            lessonId={lesson.id}
            title={lesson.title}
            script={lesson.audioScript}
            initialAudioUrl={lesson.audioUrl}
            initialProvider={lesson.audioProvider}
            language={course.language}
          />

          {/* Study Notes Sheet */}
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

          {/* Interactive Poll & Voice Reflection */}
          {lesson.content.poll && (
            <section className={`${cardCls} space-y-3 p-4`}>
              <h3 className="text-base font-extrabold text-ink">Quick Check &amp; Reflection</h3>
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
              <div className="space-y-1">
                <label htmlFor="lesson-reflection" className="block text-xs font-bold text-ink-500">
                  {lesson.content.poll.reflectionPrompt || "Speak or type a quick note on what you will apply:"}
                </label>
                <div className="field-box min-h-12 px-2">
                  <input
                    id="lesson-reflection"
                    type="text"
                    value={reflection}
                    onChange={(e) => setReflection(e.target.value)}
                    placeholder="Type or tap the mic to reflect…"
                    className="w-full px-2 py-2 text-sm text-ink"
                  />
                  <VoiceMicButton
                    inline
                    language={course.language}
                    label="Dictate reflection"
                    onTranscript={(t) => setReflection((p) => (p ? `${p} ${t}` : t))}
                    onError={setError}
                  />
                </div>
              </div>
            </section>
          )}

          {/* Inline Lesson Quiz */}
          {lesson.quiz && lesson.quiz.questions.length > 0 && (
            <section className={`${cardCls} space-y-4 p-4`}>
              <h3 className="text-base font-extrabold text-ink">Lesson Quiz ({lesson.quiz.questions.length} questions)</h3>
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

          {/* Complete Lesson & Exam Navigation */}
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSavePollAndComplete(true)}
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
            <button
              type="button"
              onClick={() => router.push(`/play/${encodeURIComponent(course.id)}/exam`)}
              className="inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl border border-gold bg-[rgb(var(--surface-card))] px-5 text-base font-extrabold text-ink"
            >
              <Award className="h-5 w-5 text-gold" aria-hidden />
              <span>{course.certificate ? "View Exam & Certificate" : "Take Final Exam"}</span>
            </button>
          </div>
        </div>
      )}

      {publishOpen && course && (
        <PublishModal
          course={course}
          platformFeePct={course.platformFeePct}
          onClose={() => setPublishOpen(false)}
          onSaved={(updated) => {
            setCourse(updated);
            setNotice("Publishing settings updated.");
          }}
        />
      )}
    </div>
  );
}
