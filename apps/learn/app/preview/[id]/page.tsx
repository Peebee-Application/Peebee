"use client";

import type { LearnStudioCourseDetail } from "@peebee/shared";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { PeebeeStagePlayer } from "../../../components/stage/PeebeeStagePlayer";
import { courseDetailToStageData } from "../../../components/stage/courseAdapter";
import { Notice, Skeleton } from "../../../components/ui";
import { api, errorMessage } from "../../../lib/api";

function PreviewCourseInner() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const courseId = String(params?.id || "");
  const trailerParam = searchParams.get("mode") !== "learner";

  const [course, setCourse] = useState<LearnStudioCourseDetail | null>(null);
  const [isTrailer, setIsTrailer] = useState(trailerParam);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!courseId) return;
    let active = true;
    (async () => {
      try {
        const res = await api.learnStudioPreviewCourse(courseId);
        if (!active) return;
        setCourse(res.course);
        setIsTrailer(trailerParam || res.isTrailer);
      } catch (err) {
        if (active) setError(errorMessage(err));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [courseId, trailerParam]);

  const stageData = useMemo(
    () => (course ? courseDetailToStageData(course, (u) => api.learnStudioMediaUrl(u)) : null),
    [course],
  );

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
          <p className="text-sm">{error || "Preview unavailable for this course."}</p>
        </Notice>
        <Link href="/explore" className="inline-flex min-h-11 items-center rounded-xl bg-gold px-4 text-sm font-bold text-ink-gold">
          Browse Peebee Learn Marketplace
        </Link>
      </div>
    );
  }

  return (
    <PeebeeStagePlayer
      key={course.id}
      initialCourse={stageData}
      language={course.language}
      isOwner={false}
      initialMode="learner"
      initialTrailerMode={isTrailer}
      backHref={course.slug ? `/c/${encodeURIComponent(course.slug)}` : "/explore"}
    />
  );
}

export default function CoursePreviewPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh p-6 text-sm text-ink-500">Loading interactive preview…</div>}>
      <PreviewCourseInner />
    </Suspense>
  );
}
