"use client";

import type { LearnStudioCourseDetail } from "@peebee/shared";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { PeebeeStagePlayer } from "../../../components/stage/PeebeeStagePlayer";
import { courseDetailToStageData } from "../../../components/stage/courseAdapter";
import { Notice, Skeleton } from "../../../components/ui";
import { api, errorMessage } from "../../../lib/api";
import { buildTemplateDemoCourse, TEMPLATE_DEMO_COURSE_ID } from "@peebee/shared/learn-templates";

/** Public practice lesson room: built-in demo course, blue practice frame and badge, no sign-in. */
function TemplateDemoRoom() {
  const course = useMemo(() => buildTemplateDemoCourse(), []);
  return (
    <>
      <PeebeeStagePlayer key={course.id} initialCourse={course} language="English" isOwner={false} initialMode="learner" initialTrailerMode={false} backHref="/explore" />
      <div aria-hidden="true" style={{ position: "fixed", inset: 0, border: "3px solid #2563EB", pointerEvents: "none", zIndex: 80 }} />
      <div role="status" aria-label="Practice mode is on" style={{ position: "fixed", top: 6, right: 6, zIndex: 81, display: "inline-flex", alignItems: "center", gap: 6, borderRadius: 999, background: "#1E3A8A", color: "#fff", font: "700 11px/1 Roboto, system-ui, sans-serif", padding: "5px 6px 5px 10px" }}>
        Practice mode
        <Link href="/explore" aria-label="Exit practice mode" style={{ display: "inline-grid", placeItems: "center", width: 18, height: 18, borderRadius: 999, background: "rgba(255,255,255,.18)", color: "#fff" }}>
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
        </Link>
      </div>
    </>
  );
}

function PreviewCourseInner() {
  const params = useParams<{ id: string }>();
  if (String(params?.id || "") === TEMPLATE_DEMO_COURSE_ID) return <TemplateDemoRoom />;
  return <PreviewCourseLoader />;
}

function PreviewCourseLoader() {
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
