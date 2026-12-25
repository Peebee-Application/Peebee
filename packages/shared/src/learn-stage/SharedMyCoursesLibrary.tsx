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
import { useEffect, useMemo, useRef, useState } from "react";
import type { LearnStudioCourseDetail, LearnStudioCourseSummary, LearnStudioJobStatus } from "../ai/providers.js";
import { friendlyErrorMessage } from "../api-client.js";
import type { learnStudioMethods } from "../learn-studio-client.js";
import { CourseCard, CourseGlassBadge } from "./CourseCard.js";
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

  const [jobs,setJobs]=useState<Record<string,LearnStudioJobStatus>>({});
  const refreshRef=useRef(onRefresh);
  useEffect(()=>{refreshRef.current=onRefresh;},[onRefresh]);
  const pendingKey=createdCourses.filter(c=>c.status==="generating"||c.status==="failed").map(c=>c.id).slice(0,10).join("|");
  useEffect(()=>{
    if(!pendingKey)return;
    let active=true,busy=false;
    const poll=async()=>{
      if(busy)return;busy=true;
      try{
        const results=await Promise.all(pendingKey.split("|").map(id=>api.learnStudioCourseStatus(id).then(r=>[id,r.job] as const).catch(()=>null)));
        if(!active)return;
        const entries=results.filter((r):r is NonNullable<typeof r>=>r!==null);
        setJobs(prev=>({...prev,...Object.fromEntries(entries)}));
        if(entries.some(([,j])=>j.status==="completed"&&j.narration?.canOpenCourse!==false)) {
          setNotice("Your AI course is ready to study.");
          await refreshRef.current();
        }
      }finally{busy=false;}
    };
    void poll();const interval=setInterval(()=>void poll(),8000);
    return()=>{active=false;clearInterval(interval);};
  },[api,pendingKey]);
  const activeCourses = useMemo(() => {
    const seen = new Set<string>();
    const list: LearnStudioCourseSummary[] = [];
    for (const c of [...createdCourses, ...enrolledCourses]) {
      if (!seen.has(c.id) && (c.status === "ready" || c.status === "published" || c.status === "generating" || (c.status === "failed" && createdCourses.some(owned=>owned.id===c.id)))) {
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
          const generation=jobs[course.id];
          if((course.status==="generating"||course.status==="failed") && createdCourses.some(c=>c.id===course.id)){
            const failed=generation?.status==="failed"||generation?.interrupted||course.status==="failed";
            const pct=Math.max(0,Math.min(100,generation?.progressPct??0));
            const stage=generation?.stageLog?.at(-1)?.label??"Waiting for generation to start";
            return <article key={course.id} aria-label={course.title+" generation status"} className={`${isCarousel?"pb-ai-rail-card ":""}rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 space-y-3`}>
              <span className="text-xs font-bold text-gold">{failed?"Needs attention":generation?.status==="queued"?"Queued":"Creating course"}</span>
              <h3 className="font-extrabold text-ink">{course.title}</h3>
              <p className="text-xs text-ink-500">{failed?(generation?.errorMessage||"Check generation status or retry when available."):stage}</p>
              <div role="progressbar" aria-label="Course generation progress" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="h-2 overflow-hidden rounded-full bg-[rgb(var(--surface-muted))]"><div className="h-full rounded-full bg-gold" style={{width:pct+"%"}}/></div>
              <p className="text-xs font-bold text-ink-500">{pct}% generated</p>
              {generation?.retryEligible&&<button disabled={busyId===course.id} type="button" onClick={async()=>{setBusyId(course.id);try{const r=await api.learnStudioRetryGeneration(course.id,{confirm:true,wait:false});setJobs(prev=>({...prev,[course.id]:r.job}));await refreshRef.current();}catch(err){setError(friendlyErrorMessage(err));}finally{setBusyId(null);}}} className="rounded-xl bg-gold px-3 py-2 text-xs font-bold text-ink-gold">Retry same course</button>}
              {generation?.narration?.phase==="needs_attention"&&<button type="button" onClick={async()=>{try{await api.learnStudioRetryNarration(course.id,{wait:false});await refreshRef.current();}catch(err){setError(friendlyErrorMessage(err));}}} className="rounded-xl bg-gold px-3 py-2 text-xs font-bold text-ink-gold">Retry missing audio</button>}
            </article>;
          }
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

          const narrationTone =
            course.narration?.phase === "needs_attention"
              ? "red"
              : course.narration?.phase === "ready_to_play"
                ? "green"
                : "dark";

          return (
            <CourseCard
              key={course.id}
              href={canOpen ? href : undefined}
              title={course.title}
              coverUrl={thumbUrl}
                    coverAccess={{api,courseId:course.id}}
              badge={course.category}
              progressPct={progress}
              className={isCarousel ? "pb-ai-rail-card" : ""}
              metaLeft={
                <>
                  {course.moduleCount} modules · {course.lessonCount} lessons
                  {course.enrollCount > 0 ? ` · ${course.enrollCount} learners` : ""}
                </>
              }
              topRightBadges={
                isCreator ? (
                  <CourseGlassBadge
                    tone={
                      isArchived
                        ? "dark"
                        : course.visibility === "public"
                          ? "green"
                          : course.visibility === "unlisted"
                            ? "gold"
                            : "dark"
                    }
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
                  </CourseGlassBadge>
                ) : null
              }
              bottomOverlay={
                showNarrationBadge ? (
                  <CourseGlassBadge tone={narrationTone} className="max-w-full truncate">
                    {narrationLabel}
                  </CourseGlassBadge>
                ) : null
              }
              fallbackHeader={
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
              }
              footer={
                isCreator && confirmDeleteId === course.id ? (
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
                )
              }
            />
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
