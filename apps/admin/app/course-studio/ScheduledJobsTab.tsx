"use client";

import {
  AlertCircle,
  CalendarClock,
  Loader2,
  Pause,
  Play,
  Plus,
  RotateCcw,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { adminRequest, requestErrorMessage } from "../../lib/admin-request";

type ScheduleKind = "daily" | "weekdays" | "weekly";
type CourseDepth = "short" | "standard" | "deep";

type ScheduledTopic = {
  id: string;
  position: number;
  topic: string;
  status: "pending" | "running" | "completed" | "failed";
  courseId: string | null;
  courseTitle: string | null;
  errorMessage: string | null;
  attempts: number;
};

type ScheduledRun = {
  id: string;
  triggerKind: string;
  status: string;
  plannedCount: number;
  completedCount: number;
  failedCount: number;
  errorMessage: string | null;
  startedAt: string;
  finishedAt: string | null;
};

type ScheduledJob = {
  id: string;
  name: string;
  schoolId: string | null;
  schoolName: string | null;
  language: string;
  depth: CourseDepth;
  coursesPerRun: number;
  maxCoursesPerDay: number;
  scheduleKind: ScheduleKind;
  scheduleTime: string;
  scheduleWeekday: number;
  timezone: string;
  status: "active" | "paused" | "exhausted" | "error";
  statusReason: string | null;
  nextRunAt: string | null;
  lastRunAt: string | null;
  totalTopics: number;
  pendingCount: number;
  completedCount: number;
  failedCount: number;
  topics: ScheduledTopic[];
  runs: ScheduledRun[];
};

export function ScheduledJobsTab({
  schools,
  languages,
  onMutated,
  onError,
  onNotice,
}: {
  schools: Array<{ id: string; name: string; status: string }>;
  languages: string[];
  onMutated: () => Promise<void>;
  onError: (msg: string | null) => void;
  onNotice: (msg: string | null) => void;
}) {
  const [jobs, setJobs] = useState<ScheduledJob[]>([]);
  const [ready, setReady] = useState(true);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Create job form
  const [name, setName] = useState("");
  const [schoolId, setSchoolId] = useState("");
  const [topicsText, setTopicsText] = useState("");
  const [language, setLanguage] = useState("English");
  const [depth, setDepth] = useState<CourseDepth>("standard");
  const [coursesPerRun, setCoursesPerRun] = useState(1);
  const [maxCoursesPerDay, setMaxCoursesPerDay] = useState(3);
  const [scheduleKind, setScheduleKind] = useState<ScheduleKind>("daily");
  const [scheduleTime, setScheduleTime] = useState("08:00");
  const [scheduleWeekday, setScheduleWeekday] = useState(1);
  const [timezone, setTimezone] = useState("Africa/Kampala");

  const loadJobs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminRequest<{ ready: boolean; jobs: ScheduledJob[] }>("/admin/course-studio/jobs");
      setReady(res.ready);
      setJobs(res.jobs);
    } catch (err) {
      onError(requestErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    void loadJobs();
  }, [loadJobs]);

  async function handleCreateJob(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !topicsText.trim()) return;
    setCreating(true);
    onError(null);
    onNotice(null);
    try {
      await adminRequest("/admin/course-studio/jobs", {
        method: "POST",
        body: {
          name: name.trim(),
          schoolId: schoolId || null,
          topicsText,
          language,
          depth,
          coursesPerRun,
          maxCoursesPerDay,
          scheduleKind,
          scheduleTime,
          scheduleWeekday,
          timezone: timezone.trim() || "Africa/Kampala",
        },
      });
      setName("");
      setTopicsText("");
      onNotice("Scheduled job created. Runs always save private drafts and stop cleanly when topics are exhausted.");
      await loadJobs();
    } catch (err) {
      onError(requestErrorMessage(err));
    } finally {
      setCreating(false);
    }
  }

  async function runAction(jobId: string, action: "pause" | "resume" | "run-now" | "retry-failed") {
    setBusyId(`${jobId}:${action}`);
    onError(null);
    onNotice(null);
    try {
      await adminRequest(`/admin/course-studio/jobs/${encodeURIComponent(jobId)}/${action}`, { method: "POST" });
      onNotice(
        action === "run-now"
          ? "Triggered immediate run — generated courses saved as private drafts."
          : action === "retry-failed"
            ? "Retried failed topics only without duplicating completed courses."
            : action === "pause"
              ? "Job paused."
              : "Job resumed.",
      );
      await Promise.all([loadJobs(), onMutated()]);
    } catch (err) {
      onError(requestErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  const activeSchools = schools.filter((s) => s.status === "active");

  return (
    <div className="space-y-6">
      {!ready && (
        <div className="flex items-start gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-ink">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>
            Scheduled jobs require migration <code>0209_peebee_course_studio_jobs.sql</code> to be applied.
          </span>
        </div>
      )}

      {/* Create Scheduled Job */}
      <section className="admin-card space-y-4 p-5">
        <div className="space-y-1">
          <h2 className="flex items-center gap-2 text-base font-extrabold text-ink">
            <CalendarClock className="h-4 w-4 text-gold" />
            Create Recurring Generation Job
          </h2>
          <p className="text-xs text-ink-500">
            Scheduled runs always save <strong>private drafts</strong> (never auto-publish), respect daily AI limits, preserve the selected school destination, and stop cleanly when the topic list is exhausted.
          </p>
        </div>

        <form onSubmit={(e) => void handleCreateJob(e)} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-xs font-bold text-ink">Job name</span>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Daily Business School Drafts"
                className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs font-semibold text-ink"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-bold text-ink">Destination</span>
              <select
                value={schoolId}
                onChange={(e) => setSchoolId(e.target.value)}
                className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs font-semibold text-ink"
              >
                <option value="">Standalone (no school)</option>
                {activeSchools.map((s) => (
                  <option key={s.id} value={s.id}>
                    Peebee School: {s.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-bold text-ink">Topic list (one course topic per line)</span>
            <textarea
              rows={4}
              required
              value={topicsText}
              onChange={(e) => setTopicsText(e.target.value)}
              placeholder={"Pricing Your Products for Profit\nManaging Supplier Credit\nHiring Your First Shop Assistant"}
              className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] p-3 text-xs text-ink"
            />
          </label>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block space-y-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-ink-500">Schedule</span>
              <select
                value={scheduleKind}
                onChange={(e) => setScheduleKind(e.target.value as ScheduleKind)}
                className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs font-semibold text-ink"
              >
                <option value="daily">Daily</option>
                <option value="weekdays">Weekdays (Mon–Fri)</option>
                <option value="weekly">Weekly</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-ink-500">Time &amp; Time zone</span>
              <div className="flex gap-1.5">
                <input
                  type="time"
                  value={scheduleTime}
                  onChange={(e) => setScheduleTime(e.target.value)}
                  className="min-h-10 w-24 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-2 text-xs text-ink"
                />
                <input
                  type="text"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="min-h-10 flex-1 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-2.5 text-xs text-ink"
                />
              </div>
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-ink-500">Per run / Daily cap</span>
              <div className="flex gap-1.5">
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={coursesPerRun}
                  onChange={(e) => setCoursesPerRun(Math.max(1, Number(e.target.value) || 1))}
                  title="Courses per run"
                  className="min-h-10 w-1/2 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-2.5 text-xs text-ink"
                />
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={maxCoursesPerDay}
                  onChange={(e) => setMaxCoursesPerDay(Math.max(1, Number(e.target.value) || 1))}
                  title="Max courses per 24h"
                  className="min-h-10 w-1/2 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-2.5 text-xs text-ink"
                />
              </div>
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-ink-500">Language &amp; Depth</span>
              <div className="flex gap-1.5">
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="min-h-10 w-1/2 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-2 text-xs text-ink"
                >
                  {(languages.length > 0 ? languages : ["English", "Luganda", "Swahili"]).map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
                <select
                  value={depth}
                  onChange={(e) => setDepth(e.target.value as CourseDepth)}
                  className="min-h-10 w-1/2 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-2 text-xs text-ink"
                >
                  <option value="short">Quick</option>
                  <option value="standard">Standard</option>
                  <option value="deep">Deep</option>
                </select>
              </div>
            </label>
          </div>

          {scheduleKind === "weekly" && (
            <label className="block max-w-xs space-y-1">
              <span className="text-xs font-bold text-ink">Day of week</span>
              <select
                value={scheduleWeekday}
                onChange={(e) => setScheduleWeekday(Number(e.target.value))}
                className="min-h-10 w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 text-xs text-ink"
              >
                <option value={1}>Monday</option>
                <option value={2}>Tuesday</option>
                <option value={3}>Wednesday</option>
                <option value={4}>Thursday</option>
                <option value={5}>Friday</option>
                <option value={6}>Saturday</option>
                <option value={7}>Sunday</option>
              </select>
            </label>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={!ready || creating}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-gold px-5 text-xs font-extrabold text-ink-gold disabled:opacity-50"
            >
              {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              <span>Create Scheduled Job</span>
            </button>
          </div>
        </form>
      </section>

      {/* Scheduled Jobs List */}
      <section className="admin-card space-y-4 p-5">
        <h2 className="text-base font-extrabold text-ink">Scheduled Jobs ({jobs.length})</h2>
        {loading ? (
          <div className="flex items-center gap-2 py-4 text-xs text-ink-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading scheduled jobs…
          </div>
        ) : jobs.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--border-faint)] p-8 text-center text-xs text-ink-500">
            No scheduled jobs yet. Create one above to generate private drafts on a recurring schedule.
          </div>
        ) : (
          <div className="space-y-4">
            {jobs.map((job) => (
              <div
                key={job.id}
                className="space-y-3 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]/40 p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-black text-ink">{job.name}</span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                          job.status === "active"
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : job.status === "exhausted"
                              ? "bg-blue-500/15 text-blue-700 dark:text-blue-300"
                              : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                        }`}
                      >
                        {job.status}
                      </span>
                      <span className="rounded-full bg-gold/20 px-2.5 py-0.5 text-[10px] font-bold text-ink">
                        {job.schoolName ? `School: ${job.schoolName}` : "Standalone"}
                      </span>
                    </div>
                    <p className="text-[11px] text-ink-500">
                      {job.scheduleKind} at {job.scheduleTime} ({job.timezone}) · {job.coursesPerRun}/run (max {job.maxCoursesPerDay}/day) · Progress: {job.completedCount}/{job.totalTopics} completed, {job.pendingCount} pending, {job.failedCount} failed
                    </p>
                    {job.nextRunAt && (
                      <p className="text-[11px] font-semibold text-ink">
                        Next run: {new Date(job.nextRunAt).toLocaleString()}
                      </p>
                    )}
                    {job.statusReason && (
                      <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">{job.statusReason}</p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {job.status === "active" ? (
                      <button
                        type="button"
                        disabled={busyId === `${job.id}:pause`}
                        onClick={() => void runAction(job.id, "pause")}
                        className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 text-xs font-bold text-ink"
                      >
                        <Pause className="h-3.5 w-3.5" />
                        <span>Pause</span>
                      </button>
                    ) : (
                      job.pendingCount > 0 && (
                        <button
                          type="button"
                          disabled={busyId === `${job.id}:resume`}
                          onClick={() => void runAction(job.id, "resume")}
                          className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 text-xs font-bold text-ink"
                        >
                          <Play className="h-3.5 w-3.5" />
                          <span>Resume</span>
                        </button>
                      )
                    )}
                    {job.pendingCount > 0 && (
                      <button
                        type="button"
                        disabled={busyId === `${job.id}:run-now`}
                        onClick={() => void runAction(job.id, "run-now")}
                        className="inline-flex min-h-9 items-center gap-1 rounded-xl bg-gold px-3.5 text-xs font-extrabold text-ink-gold disabled:opacity-50"
                      >
                        {busyId === `${job.id}:run-now` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5 fill-current" />}
                        <span>Run now</span>
                      </button>
                    )}
                    {job.failedCount > 0 && (
                      <button
                        type="button"
                        disabled={busyId === `${job.id}:retry-failed`}
                        onClick={() => void runAction(job.id, "retry-failed")}
                        className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 text-xs font-bold text-ink disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Retry failed ({job.failedCount})</span>
                      </button>
                    )}
                  </div>
                </div>

                {job.runs.length > 0 && (
                  <div className="space-y-1 border-t border-[var(--border-faint)] pt-2.5 text-[11px] text-ink-500">
                    <p className="font-bold text-ink">Recent Run History</p>
                    {job.runs.slice(0, 5).map((r) => (
                      <div key={r.id} className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                          {new Date(r.startedAt).toLocaleString()} · {r.triggerKind} · <strong>{r.status}</strong> ({r.completedCount}/{r.plannedCount} completed{r.failedCount > 0 ? `, ${r.failedCount} failed` : ""})
                        </span>
                        {r.errorMessage && <span className="text-red-600 dark:text-red-400">{r.errorMessage}</span>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
