"use client";

import type { LearnStudioCourseDetail, LearnStudioCourseSummary } from "@peebee/shared";
import { providerHosted } from "@peebee/shared/provider-path";
import {
  Archive,
  ArchiveRestore,
  Download,
  Edit3,
  Globe,
  Link2,
  Lock,
  Play,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { Chip, Notice, cardCls } from "../ui";
import { isCourseOffline } from "./OfflineCourseManager";
import { PublishModal } from "./PublishModal";

interface MyCoursesLibraryProps {
  createdCourses: LearnStudioCourseSummary[];
  enrolledCourses: LearnStudioCourseSummary[];
  currentUserId?: string;
  onRefresh: () => Promise<void> | void;
  layout?: "carousel" | "grid";
  maxItems?: number;
  seeAllHref?: string;
}

export function MyCoursesLibrary({
  createdCourses,
  enrolledCourses,
  currentUserId,
  onRefresh,
  layout = "grid",
  maxItems,
  seeAllHref,
}: MyCoursesLibraryProps) {
  const [tab, setTab] = useState<"active" | "archived">("active");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [publishCourse, setPublishCourse] = useState<LearnStudioCourseDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const activeCourses = useMemo(() => {
    const seen = new Set<string>();
    const list: LearnStudioCourseSummary[] = [];
    for (const c of [...createdCourses, ...enrolledCourses]) {
      if (!seen.has(c.id) && (c.status === "ready" || c.status === "published" || c.status === "generating")) {
        seen.add(c.id);
        list.push(c);
      }
    }
    return list;
  }, [createdCourses, enrolledCourses]);

  const archivedCourses = useMemo(
    () => createdCourses.filter((c) => c.status === "draft"),
    [createdCourses],
  );

  const visibleCourses = tab === "active" ? activeCourses : archivedCourses;

  if (activeCourses.length === 0 && archivedCourses.length === 0) {
    return null;
  }

  const openPublish = async (courseId: string) => {
    setBusyId(courseId);
    setError(null);
    try {
      const res = await api.learnStudioCourseDetail(courseId);
      setPublishCourse(res.course);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleArchiveToggle = async (course: LearnStudioCourseSummary) => {
    setBusyId(course.id);
    setError(null);
    setNotice(null);
    try {
      if (course.status === "draft") {
        await api.learnStudioRestoreCourse(course.id);
        setNotice(`Restored "${course.title}" to your active courses.`);
      } else {
        await api.learnStudioArchiveCourse(course.id);
        setNotice(`Archived "${course.title}" and set it to Private.`);
      }
      await onRefresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (course: LearnStudioCourseSummary) => {
    setBusyId(course.id);
    setError(null);
    setNotice(null);
    try {
      await api.learnStudioDeleteCourse(course.id);
      setConfirmDeleteId(null);
      setNotice(`Deleted "${course.title}".`);
      await onRefresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const isCarousel = layout === "carousel";
  const displayCourses = (() => {
    const base = isCarousel ? activeCourses : visibleCourses;
    return typeof maxItems === "number" ? base.slice(0, maxItems) : base;
  })();

  return (
    <section aria-labelledby="my-ai-courses-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 id="my-ai-courses-heading" className="text-xl font-extrabold text-ink">
            Your AI courses
          </h2>
          {!isCarousel && archivedCourses.length > 0 && (
            providerHosted ? (
              <div role="tablist" aria-label="Course status" className="filter-bar">
                <button type="button" role="tab" aria-selected={tab === "active"} onClick={() => setTab("active")}>
                  Active ({activeCourses.length})
                </button>
                <button type="button" role="tab" aria-selected={tab === "archived"} onClick={() => setTab("archived")}>
                  Archived ({archivedCourses.length})
                </button>
              </div>
            ) : (
              <div className="inline-flex rounded-xl bg-[rgb(var(--surface-muted))] p-0.5 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setTab("active")}
                  className={`rounded-lg px-2.5 py-1 transition ${
                    tab === "active" ? "bg-gold text-ink-gold" : "text-ink-500"
                  }`}
                >
                  Active ({activeCourses.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTab("archived")}
                  className={`rounded-lg px-2.5 py-1 transition ${
                    tab === "archived" ? "bg-gold text-ink-gold" : "text-ink-500"
                  }`}
                >
                  Archived ({archivedCourses.length})
                </button>
              </div>
            )
          )}
        </div>
        <div className="flex items-center gap-3 text-sm font-bold text-gold">
          {seeAllHref ? (
            <Link href={seeAllHref} className="hover:underline">
              See all
            </Link>
          ) : (
            <>
              <Link href="/explore" className="hover:underline">
                Explore
              </Link>
              <Link href="/earnings" className="hover:underline">
                Earnings
              </Link>
            </>
          )}
        </div>
      </div>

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

      {displayCourses.length === 0 ? (
        <div className={`${cardCls} p-4 text-sm text-ink-500`}>
          {tab === "archived" ? "No archived courses." : "No active courses yet."}
        </div>
      ) : (
        <div
          className={isCarousel ? "pb-ai-rail" : "grid gap-3 sm:grid-cols-2"}
        >
          {displayCourses.map((course) => {
            const offline = isCourseOffline(course.id);
            const progress = course.progressPct ?? 0;
            const isCreator = Boolean(currentUserId && course.creatorId === currentUserId) ||
              createdCourses.some((c) => c.id === course.id);
            const isBusy = busyId === course.id;
            const isArchived = course.status === "draft";
            const isLegacySvg = /svg-diagram/i.test(course.coverProvider || "");
            const thumbUrl = isLegacySvg ? null : api.learnStudioMediaUrl(course.coverImageUrl);

            return (
              <div
                key={course.id}
                className={`${cardCls} flex flex-col justify-between overflow-hidden transition hover:border-gold ${
                  isCarousel ? "pb-ai-rail-card" : ""
                }`}
              >
                {thumbUrl && (
                  <Link href={`/play/${encodeURIComponent(course.id)}`} className="relative block aspect-[16/10] w-full overflow-hidden bg-[rgb(var(--surface-muted))]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={thumbUrl}
                      alt={course.title}
                      loading="lazy"
                      className="h-full w-full object-cover transition-transform duration-300 hover:scale-[1.03]"
                    />
                  </Link>
                )}

                <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Chip tone="gold">{course.category}</Chip>
                      {isCreator && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                            course.visibility === "public"
                              ? "bg-green/15 text-green"
                              : course.visibility === "unlisted"
                                ? "bg-gold/20 text-ink"
                                : "bg-[rgb(var(--surface-muted))] text-ink-500"
                          }`}
                        >
                          {course.visibility === "public" ? (
                            <>
                              <Globe className="h-3 w-3" aria-hidden /> Public
                            </>
                          ) : course.visibility === "unlisted" ? (
                            <>
                              <Link2 className="h-3 w-3" aria-hidden /> Shared link
                            </>
                          ) : (
                            <>
                              <Lock className="h-3 w-3" aria-hidden /> Private
                            </>
                          )}
                        </span>
                      )}
                      {course.narration && course.narration.status !== "not_required" && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                            course.narration.phase === "needs_attention"
                              ? "bg-red-500/15 text-red-600 dark:text-red-300"
                              : course.narration.phase === "ready_to_play"
                                ? "bg-green/15 text-green"
                                : "bg-gold/20 text-ink"
                          }`}
                        >
                          {course.narration.phase === "setup_pending"
                            ? "Narration setup pending"
                            : course.narration.phase === "creating_course"
                              ? "Creating course"
                              : course.narration.phase === "preparing_narration"
                                ? `Preparing narration (${course.narration.readyLessons} of ${course.narration.totalLessons})`
                                : course.narration.phase === "needs_attention"
                                  ? "Narration needs attention"
                                  : "Ready to play"}
                        </span>
                      )}
                    </div>
                    {offline && (
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-green">
                        <Download className="h-3.5 w-3.5" aria-hidden /> Ready offline
                      </span>
                    )}
                  </div>

                  {course.narration && !course.narration.canOpenCourse ? (
                    <div className="block">
                      <h3 className="line-clamp-2 text-base font-extrabold text-ink">{course.title}</h3>
                      <p className="mt-0.5 text-xs text-ink-500">
                        {course.moduleCount} modules · {course.lessonCount} lessons
                        {course.enrollCount > 0 ? ` · ${course.enrollCount} learners` : ""}
                      </p>
                    </div>
                  ) : (
                    <Link href={`/play/${encodeURIComponent(course.id)}`} className="block group">
                      <h3 className="line-clamp-2 text-base font-extrabold text-ink group-hover:text-gold transition">
                        {course.title}
                      </h3>
                      <p className="mt-0.5 text-xs text-ink-500">
                        {course.moduleCount} modules · {course.lessonCount} lessons
                        {course.enrollCount > 0 ? ` · ${course.enrollCount} learners` : ""}
                      </p>
                    </Link>
                  )}

                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[rgb(var(--surface-muted))]">
                    <div className="h-full rounded-full bg-gold transition-all" style={{ width: `${progress}%` }} />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[var(--border-faint)]">
                  {course.narration && !course.narration.canOpenCourse ? (
                    course.narration.phase === "needs_attention" && isCreator ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          setBusyId(course.id);
                          setError(null);
                          try {
                            await api.learnStudioRetryNarration(course.id, { wait: false });
                            setNotice("Retrying missing lesson narration…");
                            await onRefresh();
                          } catch (err) {
                            setError(errorMessage(err));
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        className="inline-flex min-h-9 items-center gap-1 rounded-xl bg-gold px-3 text-xs font-extrabold text-ink-gold disabled:opacity-50"
                      >
                        <span>{isBusy ? "Retrying…" : "Retry missing audio"}</span>
                      </button>
                    ) : (
                      <span className="inline-flex min-h-9 items-center rounded-xl bg-[rgb(var(--surface-muted))] px-3 text-xs font-bold text-ink-500">
                        {course.narration.phase === "setup_pending"
                          ? "Narration setup pending"
                          : course.narration.phase === "creating_course"
                            ? "Creating course…"
                            : `Preparing narration (${course.narration.readyLessons}/${course.narration.totalLessons})`}
                      </span>
                    )
                  ) : (
                    <Link
                      href={`/play/${encodeURIComponent(course.id)}`}
                      className="inline-flex min-h-9 items-center gap-1 rounded-xl bg-gold px-3 text-xs font-extrabold text-ink-gold"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" aria-hidden />
                      <span>Study</span>
                    </Link>
                  )}

                  {isCreator && (
                    <>
                      <Link
                        href={`/play/${encodeURIComponent(course.id)}?mode=studio`}
                        className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-2.5 text-xs font-bold text-ink"
                      >
                        <Edit3 className="h-3.5 w-3.5" aria-hidden />
                        <span>Modify</span>
                      </Link>

                      {!isArchived && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void openPublish(course.id)}
                          className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-gold/50 bg-gold/15 px-2.5 text-xs font-bold text-ink disabled:opacity-50"
                        >
                          <Globe className="h-3.5 w-3.5 text-gold" aria-hidden />
                          <span>{course.visibility === "private" ? "Share" : "Sharing"}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleArchiveToggle(course)}
                        title={isArchived ? "Restore course" : "Archive course"}
                        className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-[var(--border-faint)] px-2.5 text-xs font-semibold text-ink-500 hover:text-ink disabled:opacity-50"
                      >
                        {isArchived ? (
                          <>
                            <ArchiveRestore className="h-3.5 w-3.5" aria-hidden />
                            <span>Restore</span>
                          </>
                        ) : (
                          <>
                            <Archive className="h-3.5 w-3.5" aria-hidden />
                            <span>Archive</span>
                          </>
                        )}
                      </button>

                      {confirmDeleteId === course.id ? (
                        <div className="flex items-center gap-1 ml-auto">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDelete(course)}
                            className="inline-flex min-h-8 items-center rounded-lg bg-red-600 px-2.5 text-[11px] font-bold text-white"
                          >
                            Confirm delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="inline-flex min-h-8 items-center rounded-lg border border-[var(--border-faint)] px-2 text-[11px] font-semibold text-ink-500"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(course.id)}
                          aria-label={`Delete ${course.title}`}
                          title="Delete course"
                          className="ml-auto inline-flex h-9 w-9 items-center justify-center rounded-xl text-ink-500 hover:bg-red-500/10 hover:text-red-600 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        </button>
                      )}
                    </>
                  )}
                </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {publishCourse && (
        <PublishModal
          course={publishCourse}
          platformFeePct={publishCourse.platformFeePct}
          onClose={() => setPublishCourse(null)}
          onSaved={() => {
            setPublishCourse(null);
            setNotice("Course sharing & visibility updated.");
            void onRefresh();
          }}
        />
      )}
    </section>
  );
}
