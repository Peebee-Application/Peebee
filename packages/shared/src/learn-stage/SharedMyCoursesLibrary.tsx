"use client";

import {
  Archive,
  ArchiveRestore,
  Edit3,
  Globe,
  Link2,
  Lock,
  Play,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import type { LearnStudioCourseDetail, LearnStudioCourseSummary } from "../ai/providers.js";
import { friendlyErrorMessage } from "../api-client.js";
import type { learnStudioMethods } from "../learn-studio-client.js";
import { SharedPublishModal } from "./SharedPublishModal.js";

type LearnStudioApi = ReturnType<typeof learnStudioMethods>;

export function SharedMyCoursesLibrary({
  api,
  createdCourses,
  enrolledCourses,
  currentUserId,
  playHref = (id) => `/learn/play/${encodeURIComponent(id)}`,
  shareBasePath = "/learn/play",
  onRefresh,
  layout = "grid",
  maxItems,
  seeAllHref,
}: {
  api: LearnStudioApi;
  createdCourses: LearnStudioCourseSummary[];
  enrolledCourses: LearnStudioCourseSummary[];
  currentUserId?: string;
  playHref?: (courseId: string) => string;
  shareBasePath?: string;
  onRefresh: () => Promise<void> | void;
  layout?: "carousel" | "grid";
  maxItems?: number;
  seeAllHref?: string;
}) {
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
      setError(friendlyErrorMessage(err));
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
      setError(friendlyErrorMessage(err));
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
      setError(friendlyErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const isCarousel = layout === "carousel";
  const baseVisible = isCarousel ? activeCourses : tab === "active" ? activeCourses : archivedCourses;
  const visibleCourses = typeof maxItems === "number" ? baseVisible.slice(0, maxItems) : baseVisible;

  return (
    <section aria-labelledby="shared-ai-courses-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 id="shared-ai-courses-heading" className="text-lg font-extrabold text-ink">
            Your AI courses
          </h2>
          {!isCarousel && archivedCourses.length > 0 && (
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
          )}
        </div>
        {seeAllHref && (
          <Link
            href={seeAllHref}
            className="text-sm font-bold text-gold hover:underline shrink-0"
          >
            See all
          </Link>
        )}
      </div>

      {error && (
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs font-semibold text-red-600">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-2xl border border-green/30 bg-green/10 px-3.5 py-2.5 text-xs font-semibold text-green">
          {notice}
        </div>
      )}

      <div
        className={isCarousel ? "pb-ai-rail" : "grid gap-3 sm:grid-cols-2"}
      >
        {visibleCourses.map((course) => {
          const progress = course.progressPct ?? 0;
          const isCreator = Boolean(
            currentUserId &&
              (course.creatorId === currentUserId || createdCourses.some((c) => c.id === course.id)),
          );
          const isBusy = busyId === course.id;
          const isArchived = course.status === "draft";
          const href = playHref(course.id);
          const isLegacySvg = /svg-diagram/i.test(course.coverProvider || "");
          const thumbUrl = isLegacySvg ? null : api.learnStudioMediaUrl(course.coverImageUrl);
          const isShared = course.visibility !== "private";
          const canOpen = !(course.narration && !course.narration.canOpenCourse);
          const showNarrationBadge = Boolean(
            course.narration && course.narration.status !== "not_required",
          );
          const narrationLabel =
            course.narration?.phase === "setup_pending"
              ? "Narration setup pending"
              : course.narration?.phase === "creating_course"
                ? "Creating course"
                : course.narration?.phase === "preparing_narration"
                  ? `Preparing narration (${course.narration.readyLessons} of ${course.narration.totalLessons})`
                  : course.narration?.phase === "needs_attention"
                    ? "Narration needs attention"
                    : "Ready to play";

          const coverInner = (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={thumbUrl ?? ""}
                alt={course.title}
                loading="lazy"
                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-black/25" />

              <div className="pointer-events-none absolute inset-x-2.5 top-2.5 flex items-center justify-between gap-1.5">
                <span className="inline-flex max-w-[58%] items-center truncate rounded-full border border-amber-200/30 bg-amber-900/75 px-2.5 py-0.5 text-[10px] font-extrabold tracking-wide text-amber-50 backdrop-blur-md">
                  {course.category}
                </span>
                {isCreator && (
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold backdrop-blur-md ${
                      isArchived
                        ? "border border-white/15 bg-black/55 text-white"
                        : course.visibility === "public"
                          ? "border border-emerald-300/30 bg-emerald-950/75 text-emerald-50"
                          : course.visibility === "unlisted"
                            ? "border border-amber-200/30 bg-amber-900/75 text-amber-50"
                            : "border border-white/15 bg-black/55 text-white/95"
                    }`}
                  >
                    {isArchived ? (
                      "Archived"
                    ) : course.visibility === "public" ? (
                      <>
                        <Globe className="h-2.5 w-2.5" aria-hidden /> Public
                      </>
                    ) : course.visibility === "unlisted" ? (
                      <>
                        <Link2 className="h-2.5 w-2.5" aria-hidden /> Shared
                      </>
                    ) : (
                      <>
                        <Lock className="h-2.5 w-2.5" aria-hidden /> Private
                      </>
                    )}
                  </span>
                )}
              </div>

              {showNarrationBadge && (
                <div className="pointer-events-none absolute bottom-2.5 left-2.5 right-2.5 flex items-center">
                  <span
                    className={`inline-flex max-w-full items-center truncate rounded-full px-2 py-0.5 text-[10px] font-bold backdrop-blur-md ${
                      course.narration?.phase === "needs_attention"
                        ? "border border-red-300/40 bg-red-950/80 text-red-100"
                        : course.narration?.phase === "ready_to_play"
                          ? "border border-emerald-300/30 bg-emerald-950/75 text-emerald-50"
                          : "border border-amber-200/30 bg-black/65 text-amber-100"
                    }`}
                  >
                    {narrationLabel}
                  </span>
                </div>
              )}

              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1 bg-black/35">
                <div
                  className="h-full rounded-r-full bg-gold transition-all"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </>
          );

          return (
            <div
              key={course.id}
              className={`rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] shadow-sm flex flex-col justify-between overflow-hidden transition hover:border-gold ${
                isCarousel ? "pb-ai-rail-card" : ""
              }`}
            >
              {thumbUrl &&
                (canOpen ? (
                  <Link
                    href={href}
                    className="group relative block aspect-[16/9] w-full overflow-hidden bg-[rgb(var(--surface-muted))]"
                  >
                    {coverInner}
                  </Link>
                ) : (
                  <div className="relative block aspect-[16/9] w-full overflow-hidden bg-[rgb(var(--surface-muted))]">
                    {coverInner}
                  </div>
                ))}

              <div className="flex flex-1 flex-col justify-between gap-3 p-3.5">
                <div className="space-y-1.5">
                  {!thumbUrl && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-gold/20 px-2.5 py-0.5 text-[11px] font-bold text-ink">
                        {course.category}
                      </span>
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
                      {showNarrationBadge && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                            course.narration?.phase === "needs_attention"
                              ? "bg-red-500/15 text-red-600 dark:text-red-300"
                              : course.narration?.phase === "ready_to_play"
                                ? "bg-green/15 text-green"
                                : "bg-gold/20 text-ink"
                          }`}
                        >
                          {narrationLabel}
                        </span>
                      )}
                    </div>
                  )}

                  {!canOpen ? (
                    <div className="block">
                      <h3 className="line-clamp-2 text-[15px] font-extrabold leading-snug text-ink">
                        {course.title}
                      </h3>
                      <div className="mt-1 flex items-center justify-between gap-2 text-[11.5px] font-medium text-ink-500">
                        <span className="truncate">
                          {course.moduleCount} modules · {course.lessonCount} lessons
                          {course.enrollCount > 0 ? ` · ${course.enrollCount} learners` : ""}
                        </span>
                        <span className="shrink-0 font-bold tabular-nums text-gold">
                          {Math.round(progress)}%
                        </span>
                      </div>
                    </div>
                  ) : (
                    <Link href={href} className="group block">
                      <h3 className="line-clamp-2 text-[15px] font-extrabold leading-snug text-ink transition group-hover:text-gold">
                        {course.title}
                      </h3>
                      <div className="mt-1 flex items-center justify-between gap-2 text-[11.5px] font-medium text-ink-500">
                        <span className="truncate">
                          {course.moduleCount} modules · {course.lessonCount} lessons
                          {course.enrollCount > 0 ? ` · ${course.enrollCount} learners` : ""}
                        </span>
                        <span className="shrink-0 font-bold tabular-nums text-gold">
                          {Math.round(progress)}%
                        </span>
                      </div>
                    </Link>
                  )}

                  {!thumbUrl && (
                    <div className="h-1 w-full overflow-hidden rounded-full bg-[rgb(var(--surface-muted))]">
                      <div
                        className="h-full rounded-full bg-gold transition-all"
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                  )}
                </div>

                <div className="border-t border-[var(--border-faint)] pt-2.5">
                  {isCreator && confirmDeleteId === course.id ? (
                    <div className="flex flex-nowrap items-center justify-between gap-2">
                      <span className="truncate text-xs font-bold text-red-600">
                        Delete course?
                      </span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="inline-flex h-9 items-center rounded-xl bg-[rgb(var(--surface-muted))] px-2.5 text-xs font-semibold text-ink transition active:scale-95"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDelete(course)}
                          className="inline-flex h-9 items-center rounded-xl bg-red-600 px-3 text-xs font-extrabold text-white transition hover:bg-red-700 active:scale-95 disabled:opacity-50"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-nowrap items-center gap-1.5">
                      {!canOpen ? (
                        course.narration?.phase === "needs_attention" && isCreator ? (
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
                                setError(friendlyErrorMessage(err));
                              } finally {
                                setBusyId(null);
                              }
                            }}
                            className="inline-flex h-9 min-w-0 flex-1 items-center justify-center rounded-xl bg-gold px-2.5 text-xs font-extrabold text-ink-gold shadow-sm transition hover:brightness-95 active:scale-[0.97] disabled:opacity-50"
                          >
                            <span className="truncate">
                              {isBusy ? "Retrying…" : "Retry audio"}
                            </span>
                          </button>
                        ) : (
                          <span className="inline-flex h-9 min-w-0 flex-1 items-center justify-center rounded-xl bg-[rgb(var(--surface-muted))] px-2.5 text-xs font-bold text-ink-500">
                            <span className="truncate">
                              {course.narration?.phase === "setup_pending"
                                ? "Audio pending"
                                : course.narration?.phase === "creating_course"
                                  ? "Creating…"
                                  : `Audio ${course.narration?.readyLessons ?? 0}/${course.narration?.totalLessons ?? 0}`}
                            </span>
                          </span>
                        )
                      ) : (
                        <Link
                          href={href}
                          className="inline-flex h-9 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl bg-gold px-3 text-xs font-extrabold text-ink-gold shadow-sm transition hover:brightness-95 active:scale-[0.97]"
                        >
                          <Play className="h-3.5 w-3.5 shrink-0 fill-current" aria-hidden />
                          <span className="truncate">Study</span>
                        </Link>
                      )}

                      {isCreator && (
                        <div className="inline-flex shrink-0 items-center gap-0.5 rounded-xl bg-[rgb(var(--surface-muted))] p-0.5">
                          <Link
                            href={`${href}?mode=studio`}
                            aria-label={`Modify ${course.title}`}
                            title="Modify course"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] text-ink transition hover:bg-black/5 active:scale-95 dark:hover:bg-white/10"
                          >
                            <Edit3 className="h-3.5 w-3.5" aria-hidden />
                          </Link>

                          {!isArchived && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void openPublish(course.id)}
                              aria-label={
                                isShared
                                  ? `Sharing settings for ${course.title}`
                                  : `Share ${course.title}`
                              }
                              title={isShared ? "Sharing settings" : "Share course"}
                              className={`relative inline-flex h-8 w-8 items-center justify-center rounded-[10px] transition active:scale-95 disabled:opacity-50 ${
                                isShared
                                  ? "bg-gold/15 text-gold hover:bg-gold/25"
                                  : "text-ink-500 hover:bg-black/5 hover:text-ink dark:hover:bg-white/10"
                              }`}
                            >
                              <Globe className="h-3.5 w-3.5" aria-hidden />
                              {isShared && (
                                <span
                                  className={`absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full ${
                                    course.visibility === "public" ? "bg-green" : "bg-gold"
                                  }`}
                                  aria-hidden
                                />
                              )}
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleArchiveToggle(course)}
                            aria-label={
                              isArchived
                                ? `Restore ${course.title}`
                                : `Archive ${course.title}`
                            }
                            title={isArchived ? "Restore course" : "Archive course"}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] text-ink-500 transition hover:bg-black/5 hover:text-ink active:scale-95 disabled:opacity-50 dark:hover:bg-white/10"
                          >
                            {isArchived ? (
                              <ArchiveRestore className="h-3.5 w-3.5" aria-hidden />
                            ) : (
                              <Archive className="h-3.5 w-3.5" aria-hidden />
                            )}
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmDeleteId(course.id)}
                            aria-label={`Delete ${course.title}`}
                            title="Delete course"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] text-ink-500 transition hover:bg-red-500/10 hover:text-red-600 active:scale-95 disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden />
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {publishCourse && (
        <SharedPublishModal
          api={api}
          course={publishCourse}
          platformFeePct={publishCourse.platformFeePct}
          shareBasePath={shareBasePath}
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
