"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  AppMode,
  CourseData,
  LearnCourseNarrationReadiness,
  LearnStudioCourseDetail,
} from "../ai/providers.js";
import { ApiError, friendlyErrorMessage } from "../api-client.js";
import type { DeepLearnPassStatus, learnStudioMethods } from "../learn-studio-client.js";
import { PeebeeStagePlayer } from "./PeebeeStagePlayer.js";
import { CourseEntryScreen } from "./CourseEntryScreen.js";
import { SharedPublishModal } from "./SharedPublishModal.js";
import { GoDeeperPanel } from "./GoDeeperPanel.js";
import { CourseCommunityPanels } from "./CourseCommunityPanels.js";
import {CourseResourcesPanel} from "./CourseResourcesPanel.js";
import {StudyCompanionPanel,useStudyPosition} from "./StudyCompanionPanel.js";
export {StudyCompanionPanel,useStudyPosition} from "./StudyCompanionPanel.js";
export {CourseResourcesPanel} from "./CourseResourcesPanel.js";
export {useAuthorizedSlideVisuals,useLearnVisualDisplayUrl,LearnVisualImage} from "./visual-display.js";
export {useFormativeState} from "./formative-state.js";
import {studyRevision} from "../learn-study-plan.js";
export {StudioBlockControls,editStudioBlocks,type StudioBlockAction} from "./StudioBlockControls.js";
import { buildCoursePatchFromStageData, courseDetailToStageData } from "./courseAdapter.js";

type LearnStudioApi = ReturnType<typeof learnStudioMethods>;

type BlockedNarrationState = {
  title: string;
  isOwner: boolean;
  narration: LearnCourseNarrationReadiness;
};

export function LearnStageScreen({
  api,
  courseId,
  initialMode = "learner",
  initialTrailerMode = false,
  backHref = "/learn",
  examHref,
  shareBasePath = "/learn/play",
}: {
  api: LearnStudioApi;
  courseId: string;
  initialMode?: AppMode;
  initialTrailerMode?: boolean;
  backHref?: string;
  examHref?: string;
  shareBasePath?: string;
}) {
  const [course, setCourse] = useState<LearnStudioCourseDetail | null>(null);
  const study=useStudyPosition(api,course);
  const [blocked, setBlocked] = useState<BlockedNarrationState | null>(null);
  const [busy, setBusy] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [loading, setLoading] = useState(true);
  const [publishOpen, setPublishOpen] = useState(false);
  const [deepPass, setDeepPass] = useState<DeepLearnPassStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .learnStudioDeepPass()
      .then((res) => {
        if (active) setDeepPass(res);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [api]);

  const load = useCallback(
    async (silent = false) => {
      if (!courseId) return;
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const res = await api.learnStudioCourseDetail(courseId);
        setCourse(res.course);
        setBlocked(null);
        setError(null);
      } catch (err) {
        if (err instanceof ApiError && err.status === 409 && err.code === "narration_incomplete") {
          const details = err.details ?? {};
          const narration = details.narration as LearnCourseNarrationReadiness | undefined;
          if (narration) {
            setCourse(null);
            setBlocked({
              title: typeof details.title === "string" && details.title ? details.title : "AI Course",
              isOwner: Boolean(details.isOwner),
              narration,
            });
            setError(null);
            return;
          }
        }
        if (!silent) setError(friendlyErrorMessage(err));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [api, courseId],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  // Auto-poll while blocked on ON gate (until ready) OR while opened with OFF gate and narration still rendering
  useEffect(() => {
    const blockedStillWorking =
      Boolean(blocked) &&
      blocked?.narration.phase !== "needs_attention" &&
      blocked?.narration.phase !== "setup_pending" &&
      !blocked?.narration.canOpenCourse;
    const openStillRendering =
      Boolean(course?.narration) &&
      (course?.narration?.status === "pending" || course?.narration?.status === "rendering");

    if (!blockedStillWorking && !openStillRendering) return;
    const timer = window.setInterval(() => {
      void load(true);
    }, 2500);
    return () => window.clearInterval(timer);
  }, [blocked, course, load]);

  const stageData = useMemo<CourseData | null>(
    () => (course ? courseDetailToStageData(course, (u) => api.learnStudioMediaUrl(u)) : null),
    [api, course],
  );

  const handleEnrollFree = async () => {
    if (!course) return;
    setBusy(true);
    setError(null);
    try {
      await api.learnStudioEnroll(course.id);
      await load(false);
    } catch (err) {
      setError(friendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveStage = async (updatedStage: CourseData) => {
    if (!course) return;
    const patch = buildCoursePatchFromStageData(course, updatedStage);
    const res = await api.learnStudioUpdateCourse(course.id, patch);
    setCourse(res.course);
    return res.course.currentRevision;
  };

  const handleRetryNarration = async (lessonId?: string) => {
    if (retrying) return;
    setRetrying(true);
    setError(null);
    try {
      const res = await api.learnStudioRetryNarration(courseId, { lessonId, wait: false });
      if (blocked && res.narration) {
        setBlocked((prev) => (prev ? { ...prev, narration: res.narration } : prev));
      }
      await load(true);
    } catch (err) {
      setError(friendlyErrorMessage(err));
    } finally {
      setRetrying(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-dvh bg-[#0B0A08] text-[#F7F5EE] flex items-center justify-center p-6 text-sm font-semibold">
        Loading Peebee Stage…
      </div>
    );
  }

  if (blocked) {
    const n = blocked.narration;
    const failedLessons = (n.lessons ?? []).filter((l) => l.required && l.status === "failed");
    const isStopped = n.phase === "needs_attention" || n.phase === "setup_pending";
    const heading =
      n.phase === "setup_pending"
        ? "Narration setup pending"
        : n.phase === "creating_course"
          ? "Creating course…"
          : n.phase === "needs_attention"
            ? "Narration needs attention"
            : n.totalLessons > 0
              ? `Preparing narration (${n.readyLessons} of ${n.totalLessons} lessons)`
              : "Preparing narration…";
    const pct =
      n.phase === "creating_course"
        ? 25
        : n.phase === "setup_pending"
          ? n.totalLessons > 0
            ? Math.round((n.readyLessons / n.totalLessons) * 100)
            : 0
          : n.totalLessons > 0
            ? Math.max(15, Math.round((n.readyLessons / n.totalLessons) * 100))
            : 40;

    return (
      <div className="min-h-dvh p-6 max-w-xl mx-auto flex items-center">
        <section
          aria-live="polite"
          className="w-full rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] space-y-4 p-6 shadow-xl"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gold/15 text-gold">
              <Loader2 className={`h-5 w-5 ${isStopped ? "" : "animate-spin"}`} aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-wider text-gold">{blocked.title}</p>
              <h1 className="text-lg font-black text-ink">{heading}</h1>
            </div>
          </div>

          <p className="text-sm text-ink-500">
            {n.phase === "setup_pending"
              ? n.setupMessage ||
                "Narration setup is pending. Complete lesson audio cannot be verified until setup finishes."
              : n.phase === "needs_attention"
                ? `${n.failedLessons} of ${n.totalLessons} narrated lessons could not be prepared yet. Completed recordings are preserved.`
                : "Complete lesson narration is required before opening this course. It will open automatically as soon as every recording is verified."}
          </p>

          <div className="h-2.5 w-full overflow-hidden rounded-full bg-[rgb(var(--surface-muted))]">
            <div className="h-full rounded-full bg-gold transition-all duration-500" style={{ width: `${pct}%` }} />
          </div>

          {error && (
            <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-600">
              {error}
            </div>
          )}

          {failedLessons.length > 0 && (
            <ul className="space-y-2 rounded-2xl bg-[rgb(var(--surface-muted))] p-3.5 text-xs">
              {failedLessons.map((les) => (
                <li key={les.lessonId} className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-ink truncate">{les.title}</p>
                    {les.error && <p className="text-ink-500 truncate">{les.error}</p>}
                  </div>
                  {blocked.isOwner && (
                    <button
                      type="button"
                      disabled={retrying}
                      onClick={() => void handleRetryNarration(les.lessonId)}
                      className="shrink-0 rounded-xl border border-gold bg-gold/15 px-3 py-1.5 font-bold text-ink disabled:opacity-50"
                    >
                      Retry lesson
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}

          <div className="flex flex-wrap gap-2 pt-1">
            {blocked.isOwner && n.phase === "needs_attention" && (
              <button
                type="button"
                disabled={retrying}
                onClick={() => void handleRetryNarration()}
                className="inline-flex min-h-11 items-center rounded-xl bg-gold px-4 text-sm font-extrabold text-ink-gold disabled:opacity-50"
              >
                {retrying ? "Retrying missing audio…" : "Retry missing audio"}
              </button>
            )}
            <Link
              href={backHref}
              className="inline-flex min-h-11 items-center rounded-xl border border-[var(--border-faint)] px-4 text-sm font-bold text-ink"
            >
              Back to Peebee Learn
            </Link>
          </div>
        </section>
      </div>
    );
  }

  if (!course || !stageData) {
    return (
      <div className="min-h-dvh p-6 max-w-xl mx-auto flex flex-col justify-center gap-4">
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-600">
          {error || "Course could not be loaded."}
        </div>
        <Link href={backHref} className="inline-flex min-h-11 w-fit items-center rounded-xl bg-gold px-4 text-sm font-bold text-ink-gold">
          Back to Peebee Learn
        </Link>
      </div>
    );
  }

  if (!course.hasAccess) {
    const goals =
      course.blueprint?.modules?.slice(0, 3).map((m) => m.title) ??
      course.modules?.slice(0, 3).map((m) => m.title) ??
      [];
    const isPaid = course.monetizationType === "paid" && course.priceAmount > 0;
    return (
      <CourseEntryScreen
        title={course.title}
        coverImageUrl={course.coverImageUrl}
        coverProvider={course.coverProvider}
        coverAttribution={
          course.coverAttribution
            ? [course.coverAttribution.author, course.coverAttribution.source_name, course.coverAttribution.license].filter(Boolean).join(" · ")
            : null
        }
        category={course.category}
        depth={course.moduleLength}
        creatorName={course.authorByline || course.creatorName || course.schoolName || "Peebee Learn"}
        creatorSubtitle={course.schoolName || "Course creator"}
        studentsCount={course.enrollCount}
        likesCount={course.ratingCount > 0 ? course.ratingCount : undefined}
        lessonsCount={course.lessonCount}
        learningGoals={goals}
        backHref={backHref}
        ctaLabel={
          isPaid
            ? `Enroll · ${course.currency || "UGX"} ${course.priceAmount.toLocaleString("en-UG")}`
            : "Enroll for free & start"
        }
        onCtaPress={isPaid ? undefined : () => void handleEnrollFree()}
        ctaHref={isPaid ? `/learn/c/${encodeURIComponent(course.slug)}` : undefined}
        ctaBusy={busy}
      />
    );
  }

  const isFree = course.monetizationType === "free";
  const createBasePath = backHref.startsWith("/learn") ? "/learn/create" : "/create";
  const upgradeHref = `${createBasePath}?topic=${encodeURIComponent(course.promptTopic || course.title)}&mode=deep&upsellFrom=${encodeURIComponent(course.id)}`;
  const reviewContent = (
    <div className="space-y-4">
      {(course.originMode ?? "explorer") === "explorer" && (
        <GoDeeperPanel
          courseId={course.id}
          loadRecommendations={api.learnStudioRelatedPaid}
          apiBase={`${process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000"}/v1/learn`}
        />
      )}
      <StudyCompanionPanel
        course={course}
        api={api}
        syncWarning={study.syncWarning}
        onOpenBlock={(p) => {
          study.select(p);
        }}
        onUpdated={() => load(true)}
      />
      {(course.originMode !== "explorer" ||
        course.modules.some((m) => m.lessons.some((l) => l.attachments?.length))) && (
        <CourseResourcesPanel course={course} api={api} onUpdated={() => load(true)} />
      )}
      <CourseCommunityPanels
        courseId={course.id}
        practicalTask={course.practicalTask ?? null}
        hasAccess={course.hasAccess}
        apiBase={`${process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000"}/v1/learn`}
        getAuthHeaders={() => {
          const token =
            typeof window !== "undefined"
              ? localStorage.getItem("peebee_learn_token") || localStorage.getItem("peebee_token")
              : null;
          const hdrs: Record<string, string> = {};
          if (token) hdrs.Authorization = `Bearer ${token}`;
          return hdrs;
        }}
      />
    </div>
  );

  return (
    <div className="fixed inset-0 z-40">
      <PeebeeStagePlayer
        key={course.id}
        api={api}
        initialCourse={stageData}
        language={course.language}
        visibility={course.visibility}
        isOwner={course.isOwner}
        canEdit={course.isOwner && course.originMode!==undefined && course.originMode!=="explorer"}
        initialMode={initialMode}
        initialTrailerMode={initialTrailerMode}
        backHref={backHref}
        examHref={examHref}
        onSaveCourse={course.isOwner && course.originMode!==undefined && course.originMode!=="explorer" ? handleSaveStage : undefined}
        onOpenPublish={course.isOwner ? () => setPublishOpen(true) : undefined}
        onRetryLessonNarration={course.isOwner ? (lessonId) => handleRetryNarration(lessonId) : undefined}
        formativeScope={course.viewerId&&course.hasAccess&&(!course.isOwner||course.originMode==="explorer")?{viewerId:course.viewerId,courseId:course.id,revision:studyRevision(course)}:null}
        studyTarget={study.target} onStudyPosition={study.save}
        courseDescription={course.description}
        courseCategory={course.category}
        courseDepth={course.moduleLength}
        isFreeCourse={isFree}
        proCtaLabel={deepPass?.proCta?.label}
        proCtaIcon={deepPass?.proCta?.icon}
        proPriceUgx={deepPass?.priceUgx}
        proDurationDays={deepPass?.durationDays ?? 30}
        proAutoRenews={deepPass?.autoRenews ?? false}
        onUpgradePro={
          isFree
            ? () => {
                if (typeof window !== "undefined") window.location.assign(upgradeHref);
              }
            : undefined
        }
        reviewContent={reviewContent}
      />

      {publishOpen && (
        <SharedPublishModal
          api={api}
          course={course}
          platformFeePct={course.platformFeePct}
          shareBasePath={shareBasePath}
          onClose={() => setPublishOpen(false)}
          onSaved={(updated) => setCourse(updated)}
        />
      )}
    </div>
  );
}
export { LessonRoomNav } from "./LessonRoomNav.js";
export type { LessonRoomNavProps, LessonRoomCenterAction, LessonRoomNextOverride, LessonRoomSingleCta } from "./LessonRoomNav.js";
export { LessonDrawer } from "./LessonDrawer.js";
export type { LessonDrawerProps, LessonDrawerModule, LessonDrawerSlide } from "./LessonDrawer.js";
export { ReviewFeedbackSheet } from "./ReviewFeedbackSheet.js";
export type { ReviewFeedbackSheetProps } from "./ReviewFeedbackSheet.js";
export { CourseCompleteFree } from "./CourseCompleteFree.js";
export type { CourseCompleteFreeProps } from "./CourseCompleteFree.js";
export { CourseEntryScreen } from "./CourseEntryScreen.js";
export type { CourseEntryScreenProps } from "./CourseEntryScreen.js";
export { resolveProCtaIcon, DEFAULT_PRO_CTA_ICON, DEFAULT_PRO_CTA_LABEL } from "./proCtaIcon.js";
export { NarrationSlideDots, AudioErrorLine, getSyncedCaptionPart, splitCaptionIntoParts } from "./NarrationPill.js";
export { LessonRoomActionProvider, LessonRoomStyles, ImageSlot, MediaCard, FeatureSection, useLessonRoomAction, type LessonRoomAction } from "../learn-templates/lesson-room.js";
