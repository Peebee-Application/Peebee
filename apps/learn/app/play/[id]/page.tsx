"use client";

import { ApiError, type AppMode, type CourseData, type DeepLearnPassStatus, type LearnCourseNarrationReadiness, type LearnStudioCourseDetail } from "@peebee/shared";
import { Loader2 } from "lucide-react";
import {studyRevision} from "@peebee/shared/learn-study-plan";
import {CourseEntryScreen,CourseResourcesPanel,StudyCompanionPanel,useStudyPosition} from "@peebee/shared/learn-stage";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import {
  getOfflineCourse,
  saveCourseOffline,
  removeOfflineCourse,
  revokeOfflineMedia,getOfflinePosition,saveOfflinePosition,clearOfflinePosition,
} from "../../../components/learn-studio/OfflineCourseManager";
import { PublishModal } from "../../../components/learn-studio/PublishModal";
import { CourseVideoChaptersDialog } from "../../../components/learn-studio/CourseVideoChaptersDialog";
import { PeebeeStagePlayer } from "../../../components/stage/PeebeeStagePlayer";
import {
  buildCoursePatchFromStageData,
  courseDetailToStageData,
} from "../../../components/stage/courseAdapter";
import { Notice, Skeleton, cardCls } from "../../../components/ui";
import { api, errorMessage } from "../../../lib/api";

type BlockedNarrationState = {
  title: string;
  isOwner: boolean;
  narration: LearnCourseNarrationReadiness;
};

function CoursePlayerInner() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const courseId = String(params?.id || "");
  const requestedMode: AppMode = searchParams.get("mode") === "studio" ? "studio" : "learner";
  const requestedTrailer = searchParams.get("mode") === "trailer";

  const [course, setCourse] = useState<LearnStudioCourseDetail | null>(null);
  const [offlineUntil,setOfflineUntil]=useState<string|null>(null);
  const [offlineTarget,setOfflineTarget]=useState<{lessonId:string;blockId:string}|null>(null);
  const study=useStudyPosition(api,course);
  const [blocked, setBlocked] = useState<BlockedNarrationState | null>(null);
  const [busy, setBusy] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [loading, setLoading] = useState(true);
  const [publishOpen, setPublishOpen] = useState(false);
  const [chaptersOpen, setChaptersOpen] = useState(false);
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
  }, []);

  const load = useCallback(
    async (silent = false) => {
      if (!courseId) return;
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const res = await api.learnStudioCourseDetail(courseId);
        revokeOfflineMedia();setOfflineUntil(null);setOfflineTarget(null);
        if(!res.course.hasAccess)removeOfflineCourse(courseId);
        else{
          const pending=getOfflinePosition(courseId);
          if(pending){
            const revision=Number((res.course.isOwner?res.course.currentRevision:res.course.publishedRevision)||1);
            if(pending.revision===revision){setOfflineTarget(pending);void api.learnStudioSaveResume(courseId,pending).then(()=>clearOfflinePosition(courseId)).catch(err=>{if(err instanceof ApiError&&[403,404,409,410].includes(err.status))clearOfflinePosition(courseId);});}
            else clearOfflinePosition(courseId);
          }
        }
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
        // A definitive server denial is never a reason to reopen a private
        // cached edition. Only a genuine network failure allows leased playback.
        const cached=err instanceof TypeError?await getOfflineCourse(courseId,u=>api.learnStudioMediaUrl(u)):null;
        if(cached){setCourse(cached.course);setOfflineUntil(cached.validUntil??null);setBlocked(null);setError(null);const p=getOfflinePosition(courseId);if(p)setOfflineTarget(p);}
        else{
          if(err instanceof ApiError&&[401,403,404,410].includes(err.status))removeOfflineCourse(courseId);
          revokeOfflineMedia();setOfflineUntil(null);setCourse(null);setError(errorMessage(err));
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [courseId],
  );

  useEffect(() => {
    void load(false);
    const reconnect=()=>void load(true);
    window.addEventListener("online",reconnect);
    return()=>{window.removeEventListener("online",reconnect);revokeOfflineMedia();};
  }, [load]);
  useEffect(()=>{
    if(!offlineUntil)return;
    const delay=Math.max(0,Date.parse(offlineUntil)-Date.now());
    const timer=window.setTimeout(()=>{revokeOfflineMedia();removeOfflineCourse(courseId);setCourse(null);setOfflineUntil(null);setError("Offline access expired. Reconnect to verify access.");},delay);
    return()=>window.clearTimeout(timer);
  },[offlineUntil,courseId]);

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
    [course],
  );

  const handleEnrollFree = async () => {
    if (!course) return;
    setBusy(true);
    setError(null);
    try {
      await api.learnStudioEnroll(course.id);
      await load(false);
    } catch (err) {
      setError(errorMessage(err));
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

  const handleSaveOffline = async (): Promise<string> => {
    if (!course||offlineUntil) return "Reconnect to download or refresh your offline study access.";
    const bundle = await api.learnStudioOfflineBundle(course.id);
    const result = await saveCourseOffline(bundle, (p) => api.learnStudioMediaUrl(p), {authorizeAudio:p=>api.learnStudioAudioPlaybackUrl(p,{courseId:course.id}),authorizeVisual:p=>api.learnStudioAudioPlaybackUrl(p,{courseId:course.id})});
    return result.message;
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
      setError(errorMessage(err));
    } finally {
      setRetrying(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-dvh p-6 max-w-4xl mx-auto space-y-4">
        <Skeleton className="h-14" />
        <Skeleton className="h-[75dvh]" />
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
        <section aria-live="polite" className={`${cardCls} w-full space-y-4 p-6`}>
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
            <Notice tone="error">
              <p className="text-xs">{error}</p>
            </Notice>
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
              href="/"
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
      <div className="min-h-dvh p-6 max-w-2xl mx-auto space-y-4">
        <Notice tone="error">
          <p className="text-sm">{error || "Course could not be loaded."}</p>
        </Notice>
        <Link href="/" className="inline-flex min-h-11 items-center rounded-xl bg-gold px-4 text-sm font-bold text-ink-gold">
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
        trailerHref={`/preview/${encodeURIComponent(course.id)}?mode=trailer`}
        backHref="/"
        ctaLabel={
          isPaid
            ? `Enroll · ${course.currency || "UGX"} ${course.priceAmount.toLocaleString("en-UG")}`
            : "Enroll for free & start"
        }
        ctaHref={isPaid ? `/c/${encodeURIComponent(course.slug)}` : undefined}
        onCtaPress={isPaid ? undefined : () => void handleEnrollFree()}
        ctaBusy={busy}
      />
    );
  }

  const isFree = course.monetizationType === "free";
  const hasChapters = course.hasAccess && course.modules.some((m) => m.lessons.some((l) => Boolean(l.sourceAssetId)));
  const upgradeHref = `/create?topic=${encodeURIComponent(course.promptTopic || course.title)}&mode=deep&upsellFrom=${encodeURIComponent(course.id)}`;
  const reviewContent = (
    <div className="space-y-4">
      <StudyCompanionPanel
        course={course}
        api={api}
        syncWarning={study.syncWarning}
        onOpenBlock={(p) => {
          setOfflineTarget(null);
          study.select(p);
        }}
        onUpdated={() => load(true)}
      />
      {(course.originMode !== "explorer" ||
        course.modules.some((m) => m.lessons.some((l) => l.attachments?.length))) && (
        <CourseResourcesPanel course={course} api={api} onUpdated={() => load(true)} />
      )}
    </div>
  );

  return (
    <>
      {offlineUntil&&<div role="status" className="fixed top-0 left-0 right-0 z-50 bg-gold text-ink-gold text-center text-xs py-1">Offline study copy · reconnect to sync or take assessments</div>}
      <PeebeeStagePlayer
        key={course.id}
        initialCourse={stageData}
        language={course.language}
        visibility={course.visibility}
        isOwner={course.isOwner}
        canEdit={!offlineUntil&&course.isOwner && course.originMode!==undefined && course.originMode!=="explorer"}
        initialMode={requestedMode}
        initialTrailerMode={requestedTrailer}
        backHref="/"
        examHref={offlineUntil?undefined:`/play/${encodeURIComponent(course.id)}/exam`}
        onSaveCourse={course.isOwner && course.originMode!==undefined && course.originMode!=="explorer" ? handleSaveStage : undefined}
        onOpenPublish={course.isOwner ? () => setPublishOpen(true) : undefined}
        onSaveOffline={handleSaveOffline}
        onRetryLessonNarration={course.isOwner ? (lessonId) => handleRetryNarration(lessonId) : undefined}
        formativeScope={course.viewerId&&course.hasAccess&&(!course.isOwner||course.originMode==="explorer")?{viewerId:course.viewerId,courseId:course.id,revision:studyRevision(course)}:null}
        studyTarget={offlineTarget??study.target} onStudyPosition={offlineUntil?p=>saveOfflinePosition(courseId,p):study.save}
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
        onOpenChapters={hasChapters ? () => setChaptersOpen(true) : undefined}
      />

      {chaptersOpen && (
        <CourseVideoChaptersDialog
          course={course}
          onClose={() => setChaptersOpen(false)}
          onUpdated={() => void load(true)}
        />
      )}

      {publishOpen && (
        <PublishModal
          course={course}
          platformFeePct={course.platformFeePct}
          onClose={() => setPublishOpen(false)}
          onSaved={(updated) => setCourse(updated)}
        />
      )}
    </>
  );
}

export default function CoursePlayerPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh p-6 text-sm text-ink-500">Loading Peebee Stage…</div>}>
      <CoursePlayerInner />
    </Suspense>
  );
}
