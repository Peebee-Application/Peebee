import type { CourseDepth } from "@peebee/shared";
import { db } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { tablesExist } from "../lib/schema.js";
import { generatePeebeeDraftCourse, validatePeebeeDestinationSchool } from "./peebee-studio-routes.js";
import { oneRow } from "./service.js";

type Row = Record<string, unknown>;

export type ScheduleKind = "daily" | "weekdays" | "weekly";

export const SCHEDULED_JOB_TABLES = [
  "learn_studio_scheduled_jobs",
  "learn_studio_scheduled_topics",
  "learn_studio_scheduled_runs",
] as const;

export async function scheduledJobsReady(): Promise<boolean> {
  return tablesExist(SCHEDULED_JOB_TABLES);
}

const WEEKDAY_MAP: Record<string, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
};

function getZonedParts(date: Date, timeZone: string): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekday: number;
} {
  let safeTz = timeZone || "Africa/Kampala";
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: safeTz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      weekday: "short",
      hourCycle: "h23",
    });
  } catch {
    safeTz = "Africa/Kampala";
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: safeTz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      weekday: "short",
      hourCycle: "h23",
    });
  }
  const parts = fmt.formatToParts(date);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return {
    year: Number(pick("year")),
    month: Number(pick("month")),
    day: Number(pick("day")),
    hour: Number(pick("hour")) % 24,
    minute: Number(pick("minute")),
    weekday: WEEKDAY_MAP[pick("weekday")] ?? 1,
  };
}

/**
 * Computes the next UTC ISO timestamp matching `scheduleKind` + `scheduleTime` ("HH:MM") + `scheduleWeekday` (1=Mon..7=Sun)
 * in the configured IANA timezone (default Africa/Kampala).
 */
export function computeNextRunAt(input: {
  scheduleKind: ScheduleKind;
  scheduleTime: string;
  scheduleWeekday?: number;
  timezone?: string;
  after?: Date;
}): string {
  const tz = input.timezone?.trim() || "Africa/Kampala";
  const [rawH, rawM] = (input.scheduleTime || "08:00").split(":");
  const targetHour = Math.max(0, Math.min(23, Number(rawH) || 0));
  const targetMinute = Math.max(0, Math.min(59, Number(rawM) || 0));
  const targetWeekday = Math.max(1, Math.min(7, Number(input.scheduleWeekday ?? 1) || 1));

  // Start at least 1 minute after `after`
  const start = new Date((input.after ?? new Date()).getTime() + 60_000);
  start.setUTCSeconds(0, 0);

  // Step day-by-day up to 14 days to find the next matching local date/time
  for (let dayOffset = 0; dayOffset <= 14; dayOffset += 1) {
    const probe = new Date(start.getTime() + dayOffset * 86_400_000);
    const local = getZonedParts(probe, tz);

    const matchesDay =
      input.scheduleKind === "daily" ||
      (input.scheduleKind === "weekdays" && local.weekday >= 1 && local.weekday <= 5) ||
      (input.scheduleKind === "weekly" && local.weekday === targetWeekday);

    if (!matchesDay) continue;

    // Approximate UTC for local targetHour:targetMinute on that local date, then refine once for timezone offset
    const guessUtc = new Date(
      Date.UTC(local.year, local.month - 1, local.day, targetHour, targetMinute, 0, 0),
    );
    const guessLocal = getZonedParts(guessUtc, tz);
    const diffMinutes =
      (guessLocal.hour - targetHour) * 60 +
      (guessLocal.minute - targetMinute) +
      (guessLocal.day !== local.day ? (guessLocal.day > local.day ? 1440 : -1440) : 0);
    const candidate = new Date(guessUtc.getTime() - diffMinutes * 60_000);

    if (candidate.getTime() >= start.getTime()) {
      return candidate.toISOString();
    }
  }

  return new Date(start.getTime() + 86_400_000).toISOString();
}

export type ExecuteScheduledJobResult = {
  ok: boolean;
  runId: string | null;
  status: "completed" | "partial" | "failed" | "skipped";
  plannedCount: number;
  completedCount: number;
  failedCount: number;
  exhausted: boolean;
  errorMessage?: string | null;
};

/**
 * Runs a single Peebee Course Studio scheduled job safely:
 * - Acquires a durable overlap lease (`running_lock_until`) so concurrent cron ticks/clicks never duplicate courses.
 * - Enforces `max_courses_per_day` run limit so one job cannot exhaust AI capacity.
 * - Validates destination `school_id`; if unavailable, pauses the job with a clear reason (never silently creates standalone).
 * - Saves all generated courses as PRIVATE DRAFTS (never auto-publishes).
 * - Marks the job `exhausted` when no pending/failed topics remain rather than recycling topics silently.
 */
export async function executeScheduledJob(input: {
  jobId: string;
  triggerKind: "scheduled" | "manual" | "retry";
  adminUserId?: string | null;
  maxItemsThisTick?: number;
}): Promise<ExecuteScheduledJobResult> {
  if (!(await scheduledJobsReady())) {
    return { ok: false, runId: null, status: "skipped", plannedCount: 0, completedCount: 0, failedCount: 0, exhausted: false, errorMessage: "Scheduled jobs migration 0209 pending." };
  }

  // Acquire overlap lock atomically
  const lockRes = await db.execute({
    sql: `UPDATE learn_studio_scheduled_jobs
          SET running_lock_until = datetime('now', '+15 minutes'), updated_at = datetime('now')
          WHERE id = ?
            AND (running_lock_until IS NULL OR running_lock_until <= datetime('now'))`,
    args: [input.jobId],
  });
  if ((lockRes.rowsAffected ?? 0) === 0) {
    return {
      ok: true,
      runId: null,
      status: "skipped",
      plannedCount: 0,
      completedCount: 0,
      failedCount: 0,
      exhausted: false,
      errorMessage: "A run for this job is already in progress.",
    };
  }

  const runId = newId("lsrun");
  try {
    const job = await oneRow("SELECT * FROM learn_studio_scheduled_jobs WHERE id = ? LIMIT 1", [input.jobId]);
    if (!job) {
      return { ok: false, runId: null, status: "failed", plannedCount: 0, completedCount: 0, failedCount: 0, exhausted: false, errorMessage: "Scheduled job not found." };
    }

    const actorId = input.adminUserId || String(job.created_by_admin_id);
    const schoolId = job.school_id ? String(job.school_id) : null;

    // 1) Validate destination school — if unavailable, pause job with clear error; NEVER fall back to standalone.
    try {
      await validatePeebeeDestinationSchool(schoolId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Destination Peebee school is unavailable.";
      await db.execute({
        sql: `INSERT INTO learn_studio_scheduled_runs
              (id, job_id, trigger_kind, triggered_by_admin_id, status, planned_count, completed_count, failed_count, error_message, finished_at)
              VALUES (?, ?, ?, ?, 'failed', 0, 0, 0, ?, datetime('now'))`,
        args: [runId, input.jobId, input.triggerKind, actorId, msg],
      });
      await db.execute({
        sql: `UPDATE learn_studio_scheduled_jobs
              SET status = 'paused', status_reason = ?, last_run_at = datetime('now'), updated_at = datetime('now')
              WHERE id = ?`,
        args: [`Paused: ${msg}`, input.jobId],
      });
      return { ok: false, runId, status: "failed", plannedCount: 0, completedCount: 0, failedCount: 0, exhausted: false, errorMessage: msg };
    }

    // 2) Enforce configurable daily run limit so one job cannot consume all AI capacity
    const maxPerDay = Math.max(1, Number(job.max_courses_per_day ?? 5));
    const usedTodayRow = await oneRow(
      `SELECT COALESCE(SUM(completed_count), 0) AS used
       FROM learn_studio_scheduled_runs
       WHERE job_id = ? AND started_at >= datetime('now', '-24 hours')`,
      [input.jobId],
    );
    const usedToday = Number(usedTodayRow?.used ?? 0);
    const remainingToday = Math.max(0, maxPerDay - usedToday);

    if (remainingToday <= 0) {
      const msg = `Daily limit reached (${usedToday}/${maxPerDay} courses in the last 24h). Will resume on the next window.`;
      await db.execute({
        sql: `INSERT INTO learn_studio_scheduled_runs
              (id, job_id, trigger_kind, triggered_by_admin_id, status, planned_count, completed_count, failed_count, error_message, finished_at)
              VALUES (?, ?, ?, ?, 'skipped', 0, 0, 0, ?, datetime('now'))`,
        args: [runId, input.jobId, input.triggerKind, actorId, msg],
      });
      const nextRunAt = computeNextRunAt({
        scheduleKind: (job.schedule_kind as ScheduleKind) || "daily",
        scheduleTime: String(job.schedule_time || "08:00"),
        scheduleWeekday: Number(job.schedule_weekday ?? 1),
        timezone: String(job.timezone || "Africa/Kampala"),
      });
      await db.execute({
        sql: `UPDATE learn_studio_scheduled_jobs SET next_run_at = ?, updated_at = datetime('now') WHERE id = ?`,
        args: [nextRunAt, input.jobId],
      });
      return { ok: true, runId, status: "skipped", plannedCount: 0, completedCount: 0, failedCount: 0, exhausted: false, errorMessage: msg };
    }

    const coursesPerRun = Math.max(1, Number(job.courses_per_run ?? 1));
    const cap = Math.min(coursesPerRun, remainingToday, input.maxItemsThisTick ?? coursesPerRun);

    // 3) Select topics: for 'retry', pick ONLY failed topics; otherwise pick pending topics
    const targetStatus = input.triggerKind === "retry" ? "failed" : "pending";
    const topicsRes = await db.execute({
      sql: `SELECT * FROM learn_studio_scheduled_topics
            WHERE job_id = ? AND status = ?
            ORDER BY position ASC
            LIMIT ?`,
      args: [input.jobId, targetStatus, cap],
    });
    const topics = topicsRes.rows as Row[];

    if (topics.length === 0) {
      // Check whether the entire topic list is exhausted
      const remainingRow = await oneRow(
        `SELECT COUNT(*) AS cnt FROM learn_studio_scheduled_topics WHERE job_id = ? AND status IN ('pending', 'failed')`,
        [input.jobId],
      );
      const exhausted = Number(remainingRow?.cnt ?? 0) === 0;
      if (exhausted) {
        await db.execute({
          sql: `UPDATE learn_studio_scheduled_jobs
                SET status = 'exhausted',
                    status_reason = 'Topic list exhausted — all topics have been generated. Add more topics to continue.',
                    next_run_at = NULL,
                    updated_at = datetime('now')
                WHERE id = ?`,
          args: [input.jobId],
        });
      }
      return {
        ok: true,
        runId: null,
        status: "skipped",
        plannedCount: 0,
        completedCount: 0,
        failedCount: 0,
        exhausted,
        errorMessage: exhausted ? "Topic list exhausted." : "No matching topics to run.",
      };
    }

    await db.execute({
      sql: `INSERT INTO learn_studio_scheduled_runs
            (id, job_id, trigger_kind, triggered_by_admin_id, status, planned_count, completed_count, failed_count)
            VALUES (?, ?, ?, ?, 'running', ?, 0, 0)`,
      args: [runId, input.jobId, input.triggerKind, actorId, topics.length],
    });

    let completedCount = 0;
    let failedCount = 0;
    let lastError: string | null = null;
    let pausedForSchool = false;

    for (const t of topics) {
      // Double-check safety: never re-run a topic that already completed
      if (String(t.status) === "completed") continue;
      const topicId = String(t.id);

      await db.execute({
        sql: `UPDATE learn_studio_scheduled_topics
              SET status = 'running', attempts = attempts + 1, last_run_id = ?, error_message = NULL, updated_at = datetime('now')
              WHERE id = ?`,
        args: [runId, topicId],
      });

      const genRes = await generatePeebeeDraftCourse({
        adminUserId: actorId,
        topic: String(t.topic),
        schoolId,
        audience: String(job.audience || "Curious adult reading for themselves"),
        learningGoal: String(job.learning_goal || ""),
        misconceptions: String(job.misconceptions || ""),
        language: String(job.language || "English"),
        depth: (job.depth as CourseDepth) || "standard",
        category: String(job.category || "General"),
        difficulty: String(job.difficulty || "Beginner"),
        includeImages: Number(job.include_images ?? 1) === 1,
        includeAudio: Number(job.include_audio ?? 0) === 1,
        existingCourseId: t.course_id ? String(t.course_id) : null,
      });

      if (genRes.ok) {
        completedCount += 1;
        await db.execute({
          sql: `UPDATE learn_studio_scheduled_topics
                SET status = 'completed', course_id = ?, error_message = NULL, updated_at = datetime('now')
                WHERE id = ?`,
          args: [genRes.courseId, topicId],
        });
      } else {
        failedCount += 1;
        lastError = genRes.errorMessage;
        await db.execute({
          sql: `UPDATE learn_studio_scheduled_topics
                SET status = 'failed', course_id = COALESCE(?, course_id), error_message = ?, updated_at = datetime('now')
                WHERE id = ?`,
          args: [genRes.courseId, genRes.errorMessage, topicId],
        });
        if (genRes.schoolUnavailable) {
          pausedForSchool = true;
          break;
        }
      }
    }

    const runStatus: "completed" | "partial" | "failed" =
      failedCount === 0 ? "completed" : completedCount > 0 ? "partial" : "failed";

    await db.execute({
      sql: `UPDATE learn_studio_scheduled_runs
            SET status = ?, completed_count = ?, failed_count = ?, error_message = ?, finished_at = datetime('now')
            WHERE id = ?`,
      args: [runStatus, completedCount, failedCount, lastError, runId],
    });

    const remainingPendingRow = await oneRow(
      `SELECT
         SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
         SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed
       FROM learn_studio_scheduled_topics
       WHERE job_id = ?`,
      [input.jobId],
    );
    const pendingLeft = Number(remainingPendingRow?.pending ?? 0);
    const failedLeft = Number(remainingPendingRow?.failed ?? 0);
    const exhausted = pendingLeft === 0 && failedLeft === 0;

    if (pausedForSchool) {
      await db.execute({
        sql: `UPDATE learn_studio_scheduled_jobs
              SET status = 'paused', status_reason = ?, last_run_at = datetime('now'), updated_at = datetime('now')
              WHERE id = ?`,
        args: [`Paused: ${lastError || "Destination school unavailable."}`, input.jobId],
      });
    } else if (exhausted) {
      await db.execute({
        sql: `UPDATE learn_studio_scheduled_jobs
              SET status = 'exhausted',
                  status_reason = 'Topic list exhausted — all topics have been generated. Add more topics to continue.',
                  next_run_at = NULL,
                  last_run_at = datetime('now'),
                  updated_at = datetime('now')
              WHERE id = ?`,
        args: [input.jobId],
      });
    } else if (pendingLeft === 0 && failedLeft > 0) {
      await db.execute({
        sql: `UPDATE learn_studio_scheduled_jobs
              SET status = 'paused',
                  status_reason = ?,
                  next_run_at = NULL,
                  last_run_at = datetime('now'),
                  updated_at = datetime('now')
              WHERE id = ?`,
        args: [`No pending topics left; ${failedLeft} failed ${failedLeft === 1 ? "topic needs" : "topics need"} retry.`, input.jobId],
      });
    } else {
      const nextRunAt = computeNextRunAt({
        scheduleKind: (job.schedule_kind as ScheduleKind) || "daily",
        scheduleTime: String(job.schedule_time || "08:00"),
        scheduleWeekday: Number(job.schedule_weekday ?? 1),
        timezone: String(job.timezone || "Africa/Kampala"),
      });
      await db.execute({
        sql: `UPDATE learn_studio_scheduled_jobs
              SET next_run_at = CASE WHEN status = 'active' THEN ? ELSE next_run_at END,
                  last_run_at = datetime('now'),
                  status_reason = NULL,
                  updated_at = datetime('now')
              WHERE id = ?`,
        args: [nextRunAt, input.jobId],
      });
    }

    return {
      ok: runStatus !== "failed",
      runId,
      status: runStatus,
      plannedCount: topics.length,
      completedCount,
      failedCount,
      exhausted,
      errorMessage: lastError,
    };
  } finally {
    await db
      .execute({
        sql: `UPDATE learn_studio_scheduled_jobs SET running_lock_until = NULL, updated_at = datetime('now') WHERE id = ?`,
        args: [input.jobId],
      })
      .catch(() => undefined);
  }
}

/**
 * Called by Cloudflare Cron Trigger heartbeat in `apps/api/src/worker.ts`.
 * Finds due active scheduled jobs and processes up to 2 jobs per tick (bounded so AI capacity stays healthy).
 */
export async function sweepPeebeeCourseStudioJobs(): Promise<{ checked: number; ran: number; completed: number; failed: number }> {
  if (!(await scheduledJobsReady())) {
    return { checked: 0, ran: 0, completed: 0, failed: 0 };
  }
  const nowIso = new Date().toISOString();
  const dueRes = await db.execute({
    sql: `SELECT id FROM learn_studio_scheduled_jobs
          WHERE status = 'active'
            AND next_run_at IS NOT NULL
            AND next_run_at <= ?
            AND (running_lock_until IS NULL OR running_lock_until <= datetime('now'))
          ORDER BY next_run_at ASC
          LIMIT 2`,
    args: [nowIso],
  });

  const rows = dueRes.rows as Row[];
  let ran = 0;
  let completed = 0;
  let failed = 0;

  for (const r of rows) {
    const res = await executeScheduledJob({
      jobId: String(r.id),
      triggerKind: "scheduled",
      maxItemsThisTick: 3,
    });
    if (res.status !== "skipped") {
      ran += 1;
      completed += res.completedCount;
      failed += res.failedCount;
    }
  }

  return { checked: rows.length, ran, completed, failed };
}
