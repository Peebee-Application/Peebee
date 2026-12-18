"use client";

import type { AppMode, CourseData, LearnStudioCourseDetail } from "@peebee/shared";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import {
  getOfflineCourse,
  saveCourseOffline,
} from "../../../components/learn-studio/OfflineCourseManager";
import { PublishModal } from "../../../components/learn-studio/PublishModal";
import { PeebeeStagePlayer } from "../../../components/stage/PeebeeStagePlayer";
import {
  buildCoursePatchFromStageData,
  courseDetailToStageData,
} from "../../../components/stage/courseAdapter";
import { Notice, Skeleton, cardCls } from "../../../components/ui";
import { api, errorMessage } from "../../../lib/api";

function CoursePlayerInner() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const courseId = String(params?.id || "");
  const requestedMode: AppMode = searchParams.get("mode") === "studio" ? "studio" : "learner";
  const requestedTrailer = searchParams.get("mode") === "trailer";

  const [course, setCourse] = useState<LearnStudioCourseDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [publishOpen, setPublishOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!courseId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.learnStudioCourseDetail(courseId);
      setCourse(res.course);
    } catch (err) {
      const cached = getOfflineCourse(courseId);
      if (cached) {
        setCourse(cached.course);
      } else {
        setError(errorMessage(err));
      }
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    void load();
  }, [load]);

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
      await load();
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
  };

  const handleSaveOffline = async (): Promise<string> => {
    if (!course) return "Course unavailable.";
    const bundle = await api.learnStudioOfflineBundle(course.id);
    await saveCourseOffline(bundle, (p) => api.learnStudioMediaUrl(p));
    return `Saved "${course.title}" (${bundle.mediaUrls.length} media assets) for offline study.`;
  };

  if (loading) {
    return (
      <div className="min-h-dvh p-6 max-w-4xl mx-auto space-y-4">
        <Skeleton className="h-14" />
        <Skeleton className="h-[75dvh]" />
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
    return (
      <div className="min-h-dvh p-6 max-w-xl mx-auto flex items-center">
        <section className={`${cardCls} w-full space-y-4 p-6`}>
          <h1 className="text-2xl font-black text-ink">{course.title}</h1>
          <p className="text-sm text-ink-500">{course.description}</p>
          <div className="flex flex-wrap gap-2">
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
            <Link
              href={`/preview/${encodeURIComponent(course.id)}?mode=trailer`}
              className="inline-flex min-h-12 items-center justify-center rounded-2xl border border-[var(--border-faint)] px-5 text-sm font-bold text-ink"
            >
              Watch Interactive Trailer
            </Link>
          </div>
        </section>
      </div>
    );
  }

  return (
    <>
      <PeebeeStagePlayer
        key={course.id}
        initialCourse={stageData}
        language={course.language}
        visibility={course.visibility}
        isOwner={course.isOwner}
        initialMode={requestedMode}
        initialTrailerMode={requestedTrailer}
        backHref="/"
        examHref={`/play/${encodeURIComponent(course.id)}/exam`}
        onSaveCourse={course.isOwner ? handleSaveStage : undefined}
        onOpenPublish={course.isOwner ? () => setPublishOpen(true) : undefined}
        onSaveOffline={handleSaveOffline}
      />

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
