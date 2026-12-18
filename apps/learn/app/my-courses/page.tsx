"use client";

import type { LearnStudioCourseSummary } from "@peebee/shared";
import { ChevronLeft, Plus } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { MyCoursesLibrary } from "../../components/learn-studio/MyCoursesLibrary";
import { api } from "../../lib/api";
import { useLearnAuth } from "../../lib/auth-context";

export default function MyCoursesArchivePage() {
  const { user } = useLearnAuth();
  const [createdCourses, setCreatedCourses] = useState<LearnStudioCourseSummary[]>([]);
  const [enrolledCourses, setEnrolledCourses] = useState<LearnStudioCourseSummary[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await api.learnStudioMyCourses();
      setCreatedCourses(res.created ?? []);
      setEnrolledCourses(res.enrolled ?? []);
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="mx-auto max-w-4xl px-4 pb-24 pt-4 space-y-5">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            href="/"
            aria-label="Back to Learn"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-ink"
          >
            <ChevronLeft className="h-5 w-5" />
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-black text-ink">AI Courses &amp; Archive</h1>
            <p className="text-xs text-ink-500">All your generated, saved, and archived courses</p>
          </div>
        </div>
        <Link
          href="/create"
          className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-2xl bg-gold px-3.5 text-xs font-extrabold text-ink-gold"
        >
          <Plus className="h-4 w-4" aria-hidden />
          <span>New course</span>
        </Link>
      </header>

      {loading ? (
        <div className="rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-6 text-sm text-ink-500">
          Loading your AI courses…
        </div>
      ) : (
        <MyCoursesLibrary
          createdCourses={createdCourses}
          enrolledCourses={enrolledCourses}
          currentUserId={user?.id}
          onRefresh={load}
          layout="grid"
        />
      )}
    </div>
  );
}
