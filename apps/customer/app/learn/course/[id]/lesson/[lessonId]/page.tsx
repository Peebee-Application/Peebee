"use client";

import type { LearnerCourse, LearnerLessonDetail } from "@peebee/shared";
import { LearnThumb } from "@peebee/shared/learn-thumb";
import { CheckCircle2, ChevronRight, ExternalLink, MessageCircle, Radio } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { homeFont } from "../../../../../../components/home/home-font";
import { AssignmentView } from "../../../../../../components/learn/AssignmentView";
import { AudioPlayer } from "../../../../../../components/learn/AudioPlayer";
import { KIND_LABEL, whenLabel } from "../../../../../../components/learn/kinds";
import { QuizRunner } from "../../../../../../components/learn/QuizRunner";
import { SlideDeck } from "../../../../../../components/learn/SlideDeck";
import { api, errorMessage } from "../../../../../../lib/api";
import { useRegisterNavBack, useRegisterNavPrimaryAction } from "../../../../../../lib/nav-primary-action";

function Media({ lesson, onEnded }: { lesson: LearnerLessonDetail; onEnded: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setUrl(null);
    setError(null);
    if (!lesson.hasMedia) return;
    let cancelled = false;
    api
      .learnLessonMediaUrl(lesson.id)
      .then((r) => !cancelled && setUrl(r.url))
      .catch((err) => !cancelled && setError(errorMessage(err)));
    return () => {
      cancelled = true;
    };
  }, [lesson.id, lesson.hasMedia]);

  if (error) return <p role="alert" className="rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-ink">{error}</p>;
  if (lesson.hasMedia && !url) return <div className="ph-skeleton aspect-video w-full" />;
  if (url && lesson.contentType === "audio") {
    return (
      <AudioPlayer
        src={url}
        art={<LearnThumb src={api.learnArtUrl("lesson", lesson.id)} ratio="1 / 1" className="h-full w-full" />}
        onEnded={onEnded}
      />
    );
  }
  if (url) return <video controls playsInline preload="metadata" src={url} onEnded={onEnded} className="aspect-video w-full rounded-[24px] bg-black" />;
  return null;
}

function LiveLessonCard({ lesson, onJoined }: { lesson: LearnerLessonDetail; onJoined: () => void }) {
  const live = lesson.live!;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const join = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.learnJoinLive(lesson.id);
      window.open(res.url, "_blank", "noopener,noreferrer");
      onJoined();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }, [lesson.id, onJoined]);

  useRegisterNavPrimaryAction(
    {
      tone: "gold",
      label: live.joinOpen ? (busy ? "Opening…" : lesson.completed ? "Join again" : "Join live lesson") : Date.parse(live.startsAt) > Date.now() ? "Opens shortly" : "Lesson finished",
      sublabel: `${whenLabel(live.startsAt)} · ${live.durationMinutes} min`,
      disabled: busy || !live.joinOpen,
      busy,
      onClick: () => void join(),
    },
    20,
  );

  return (
    <div className="ln-active-card items-center text-center">
      <span className="ph-icon-chip is-gold !h-14 !w-14 !basis-14" aria-hidden>
        <Radio size={26} />
      </span>
      <div className="space-y-1">
        <p className="text-xs font-bold uppercase tracking-wider text-gold">Live video lesson</p>
        <h2 className="text-xl font-bold text-white">{whenLabel(live.startsAt)}</h2>
        <p className="text-sm text-white/75">{live.durationMinutes} minutes</p>
      </div>
      {live.notes && <p className="whitespace-pre-line text-sm text-white/85">{live.notes}</p>}
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      {live.joinOpen && (
        <button type="button" onClick={() => void join()} disabled={busy} className="ph-primary !min-h-[48px] !text-base disabled:opacity-50">
          {busy ? "Opening…" : "Open live room"} <ExternalLink size={16} aria-hidden />
        </button>
      )}
    </div>
  );
}

/**
 * Lesson player rendered cleanly inside the standard Peebee sheet (header & bottom nav remain untouched).
 * Primary lesson/quiz/assignment CTAs and Back live in the main BottomNav via useRegisterNavPrimaryAction / useRegisterNavBack.
 */
export default function LessonPage() {
  const { id, lessonId } = useParams<{ id: string; lessonId: string }>();
  const router = useRouter();

  useEffect(() => {
    let active = true;
    api
      .learningPublication(id)
      .then((r) => {
        const found = r.publication.modules.flatMap((m) => m.lessons).find((l) => l.id === lessonId);
        if (active && found && !found.nativeActivity) router.replace(`/learn/study/${encodeURIComponent(id)}`);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [id, lessonId, router]);

  const [course, setCourse] = useState<LearnerCourse | null>(null);
  const [lesson, setLesson] = useState<LearnerLessonDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const [c, l] = await Promise.all([api.learnCourse(id), api.learnLesson(lessonId)]);
    setCourse(c.course);
    setLesson(l.lesson);
  }, [id, lessonId]);

  useEffect(() => {
    setLesson(null);
    setError(null);
    refresh().catch((err) => setError(errorMessage(err)));
  }, [refresh]);

  const items = useMemo(() => course?.modules.flatMap((m) => m.lessons.map((l) => ({ id: l.id, title: l.title, section: m.title }))) ?? [], [course]);
  const at = items.findIndex((i) => i.id === lessonId);
  const prev = at > 0 ? items[at - 1] : null;
  const next = at >= 0 && at < items.length - 1 ? items[at + 1] : null;
  const href = (itemId: string) => `/learn/course/${id}/lesson/${itemId}`;
  const goNext = useCallback(() => router.push(next ? href(next.id) : `/learn/course/${id}`), [router, next, id]);

  // Left circle in main BottomNav steps to previous lesson or back to the course syllabus.
  useRegisterNavBack(
    true,
    () => router.push(prev ? href(prev.id) : `/learn/course/${id}`),
    10,
  );

  const complete = useCallback(async () => {
    try {
      await api.learnCompleteLesson(lessonId);
      await refresh();
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [lessonId, refresh]);

  const markAndContinue = useCallback(async () => {
    setBusy(true);
    try {
      if (!lesson?.completed) await api.learnCompleteLesson(lessonId);
      goNext();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }, [lesson?.completed, lessonId, goNext]);

  const assessment = lesson?.contentType === "quiz" || lesson?.contentType === "exam";
  const ownsBottomAction = Boolean(lesson && !assessment && lesson.contentType !== "live" && lesson.contentType !== "assignment" && !lesson.quiz);

  const bottomAction = useMemo(() => {
    if (!ownsBottomAction || !lesson) return null;
    const positionLabel = at >= 0 ? `Lesson ${at + 1} of ${items.length}` : undefined;
    const nextLabel = next ? `Next: ${next.title}` : "Finish course";
    return {
      tone: "gold" as const,
      label: lesson.completed ? (next ? "Next lesson" : "Finish") : next ? "Mark done & continue" : "Mark done & finish",
      sublabel: positionLabel,
      detail: nextLabel,
      disabled: busy,
      busy,
      onClick: () => void markAndContinue(),
    };
  }, [ownsBottomAction, lesson, at, items.length, next, busy, markAndContinue]);

  useRegisterNavPrimaryAction(bottomAction, 10);

  return (
    <div className={`ln-page ${homeFont.className}`}>
      <header>
        <h1 className="page-title">{lesson?.title ?? "Loading lesson…"}</h1>
      </header>

      {course && (
        <div className="ln-progress" role="progressbar" aria-valuenow={course.progressPercent} aria-valuemin={0} aria-valuemax={100} aria-label="Course progress">
          <span style={{ width: `${course.progressPercent}%` }} />
        </div>
      )}

      {error && (
        <p role="alert" className="rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-ink">
          {error}
        </p>
      )}

      {!lesson && !error && <div className="ph-skeleton h-64" />}

      {lesson && (
        <>
          {lesson.contentType === "assignment" && lesson.assignment && (
            <AssignmentView
              lesson={lesson}
              onChanged={() => void refresh()}
              onClose={() => router.push(`/learn/course/${id}`)}
            />
          )}

          {(lesson.contentType === "video" || lesson.contentType === "audio") && (
            <>
              <Media lesson={lesson} onEnded={() => !lesson.completed && void complete()} />
              {(lesson.summary || lesson.contentUrl || lesson.completed) && (
                <div className="ln-card">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="text-base font-bold text-ink">Lesson notes</strong>
                    <div className="flex items-center gap-2">
                      <span className="ln-pill-soft">
                        {KIND_LABEL[lesson.contentType]} · {lesson.durationMinutes} min
                      </span>
                      {lesson.completed && (
                        <span className="ln-pill-green">
                          <CheckCircle2 size={13} aria-hidden /> Done
                        </span>
                      )}
                    </div>
                  </div>
                  {lesson.summary && <p className="whitespace-pre-line text-sm leading-relaxed text-ink-500">{lesson.summary}</p>}
                  {lesson.contentUrl && (
                    <a href={lesson.contentUrl} target="_blank" rel="noopener noreferrer" className="ph-secondary !min-h-[46px] !text-sm">
                      {lesson.contentType === "audio" ? "Open external audio" : "Open external video"} <ExternalLink size={15} aria-hidden />
                    </a>
                  )}
                </div>
              )}
            </>
          )}

          {lesson.contentType === "text" && (
            <div className="ln-card">
              <div className="flex items-center justify-between gap-2">
                <span className="ln-pill-soft">
                  {KIND_LABEL[lesson.contentType]} · {lesson.durationMinutes} min
                </span>
                {lesson.completed && (
                  <span className="ln-pill-green">
                    <CheckCircle2 size={13} aria-hidden /> Done
                  </span>
                )}
              </div>
              <article className="whitespace-pre-line text-base leading-relaxed text-ink">{lesson.body || lesson.summary}</article>
            </div>
          )}

          {lesson.contentType === "slides" && <SlideDeck slides={lesson.slides} onFinished={() => !lesson.completed && void complete()} />}

          {lesson.contentType === "live" && lesson.live && <LiveLessonCard lesson={lesson} onJoined={() => void refresh()} />}

          {assessment && lesson.quiz && <QuizRunner lesson={lesson} onPassed={() => void refresh()} onContinue={goNext} registerNav />}

          {!assessment && lesson.quiz && (
            <section className="ln-section">
              <h2 className="ln-section-title">Quick check</h2>
              <QuizRunner lesson={lesson} onPassed={() => void refresh()} onContinue={goNext} registerNav />
            </section>
          )}

          <ul className="ph-list-rows">
            <li>
              <Link href={`/learn/course/${id}/discuss?lesson=${lessonId}`}>
                <span className="ph-icon-chip" aria-hidden>
                  <MessageCircle size={20} />
                </span>
                <span>
                  <strong>Ask about this lesson</strong>
                  <small>Open lesson Q&amp;A thread</small>
                </span>
                <ChevronRight size={20} className="shrink-0 text-ink-500" aria-hidden />
              </Link>
            </li>
          </ul>
        </>
      )}
    </div>
  );
}
