"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { AppMode, CourseData, LearnStudioCourseDetail } from "../ai/providers.js";
import { friendlyErrorMessage } from "../api-client.js";
import type { learnStudioMethods } from "../learn-studio-client.js";
import { PeebeeStagePlayer } from "./PeebeeStagePlayer.js";
import { SharedPublishModal } from "./SharedPublishModal.js";
import { GoDeeperPanel } from "./GoDeeperPanel.js";
import { CourseCommunityPanels } from "./CourseCommunityPanels.js";
import { buildCoursePatchFromStageData, courseDetailToStageData } from "./courseAdapter.js";

type LearnStudioApi = ReturnType<typeof learnStudioMethods>;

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
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [publishOpen, setPublishOpen] = useState(false);
  const [communityOpen, setCommunityOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!courseId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.learnStudioCourseDetail(courseId);
      setCourse(res.course);
    } catch (err) {
      setError(friendlyErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [api, courseId]);

  useEffect(() => {
    void load();
  }, [load]);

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
      await load();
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
  };

  if (loading) {
    return (
      <div className="min-h-dvh bg-[#0B0A08] text-[#F7F5EE] flex items-center justify-center p-6 text-sm font-semibold">
        Loading Peebee Stage…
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
    return (
      <div className="min-h-dvh p-6 max-w-xl mx-auto flex items-center">
        <section className="w-full rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] space-y-4 p-6 shadow-xl">
          <h1 className="text-2xl font-black text-ink">{course.title}</h1>
          <p className="text-sm text-ink-500">{course.description}</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleEnrollFree()}
              className="inline-flex min-h-12 items-center justify-center rounded-2xl bg-gold px-5 font-extrabold text-ink-gold"
            >
              {busy ? "Enrolling…" : "Enroll for free & start"}
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-40">
      <PeebeeStagePlayer
        key={course.id}
        api={api}
        initialCourse={stageData}
        language={course.language}
        visibility={course.visibility}
        isOwner={course.isOwner}
        initialMode={initialMode}
        initialTrailerMode={initialTrailerMode}
        backHref={backHref}
        examHref={examHref}
        onSaveCourse={course.isOwner ? handleSaveStage : undefined}
        onOpenPublish={course.isOwner ? () => setPublishOpen(true) : undefined}
      />

      <button
        type="button"
        onClick={() => setCommunityOpen(true)}
        className="fixed bottom-20 right-4 z-50 rounded-full bg-gold px-4 py-2.5 text-xs font-black text-ink-gold shadow-lg"
      >
        {(course.originMode ?? "explorer") === "explorer" ? "Go deeper & Feedback" : "Task, Q&A & Feedback"}
      </button>

      {communityOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Course community, feedback, and next steps"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-3 sm:items-center"
        >
          <div className="max-h-[88dvh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-3xl bg-[rgb(var(--surface-base))] p-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-black text-ink">{course.title}</h2>
              <button
                type="button"
                onClick={() => setCommunityOpen(false)}
                className="rounded-full bg-[rgb(var(--surface-muted))] px-3 py-1 text-xs font-bold text-ink"
              >
                Close
              </button>
            </div>
            {(course.originMode ?? "explorer") === "explorer" && (
              <GoDeeperPanel
                courseId={course.id}
                apiBase={`${process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000"}/v1/learn`}
              />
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
        </div>
      )}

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
