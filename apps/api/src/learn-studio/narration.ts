import type {
  CourseNarrationStatus,
  LearnCourseNarrationReadiness,
  LearnLessonNarrationSummary,
  LearnNarrationPhase,
  LessonNarrationStatus,
} from "@peebee/shared";
import { db } from "../db/client.js";
import { getLearnSettings } from "../education/settings.js";
import { hasColumns } from "../lib/schema.js";
import { createLearnAiSuite } from "./ai/index.js";
import { extractMediaAssetId, verifyStoredMediaAsset } from "./ai/media-store.js";
import { normalizeNarrationLanguage } from "./ai/tts-service.js";
import { ensureLearnUser, oneRow } from "./service.js";

type Row = Record<string, unknown>;

export const NARRATION_SETUP_PENDING_MESSAGE =
  "Narration setup is pending database migration (0212). Complete lesson narration cannot be verified yet.";

const NARRATION_COLUMNS = {
  course: ["require_complete_narration", "narration_revision", "narration_status", "narration_total_lessons",
    "narration_ready_lessons", "narration_failed_lessons"],
  lesson: ["narration_required", "narration_status", "narration_error", "narration_revision", "narration_script_hash",
    "narration_asset_id", "narration_language", "narration_voice", "narration_size_bytes", "narration_updated_at"],
  job: ["require_complete_narration", "narration_revision", "narration_total_lessons", "narration_ready_lessons",
    "narration_failed_lessons", "running_lock_until", "job_payload_json"],
} as const;

export async function hasNarrationSchema(): Promise<{
  courseCols: boolean;
  lessonCols: boolean;
  jobCols: boolean;
}> {
  const [courseCols, lessonCols, jobCols] = await Promise.all([
    hasColumns("learn_courses", NARRATION_COLUMNS.course),
    hasColumns("learn_lessons", NARRATION_COLUMNS.lesson),
    hasColumns("learn_generation_jobs", NARRATION_COLUMNS.job),
  ]);
  return { courseCols, lessonCols, jobCols };
}

export function isNarrationSchemaReady(schema: {
  courseCols: boolean;
  lessonCols: boolean;
  jobCols: boolean;
}): boolean {
  return schema.courseCols && schema.lessonCols && schema.jobCols;
}

export function isBrowserVoiceProvider(provider: string | null | undefined): boolean {
  const p = (provider || "").trim().toLowerCase();
  return p === "web-speech" || p === "browser" || p === "browser_tts";
}

export function resolveCourseRequireCompleteNarration(courseRow: Row): boolean {
  // Legacy / already-published courses have NULL require_complete_narration and must never be locked.
  if (courseRow.require_complete_narration === null || courseRow.require_complete_narration === undefined) {
    return false;
  }
  return Number(courseRow.require_complete_narration) === 1;
}

export async function evaluateLessonNarration(
  lessonRow: Row,
  courseRevision: number,
  verifyAsset: boolean,
  opts?: { schemaLessonCols?: boolean },
): Promise<LearnLessonNarrationSummary> {
  const lessonId = String(lessonRow.id);
  const title = String(lessonRow.title || "Lesson");
  const hasExplicitRequired =
    lessonRow.narration_required !== undefined && lessonRow.narration_required !== null;
  const inferFromScript = opts?.schemaLessonCols === false;
  const required = (hasExplicitRequired && Number(lessonRow.narration_required) === 1)
    || (inferFromScript && Boolean(String(lessonRow.audio_script || "").trim()));

  const rawStatus =
    typeof lessonRow.narration_status === "string" && lessonRow.narration_status
      ? (lessonRow.narration_status as LessonNarrationStatus)
      : null;

  const audioUrl = lessonRow.audio_url ? String(lessonRow.audio_url) : null;
  const provider = lessonRow.audio_provider ? String(lessonRow.audio_provider) : null;
  const language = lessonRow.narration_language ? String(lessonRow.narration_language) : null;
  const lessonRevision = Number(lessonRow.narration_revision ?? courseRevision);
  const revisionMatches = lessonRevision === courseRevision;
  const assetId = lessonRow.narration_asset_id
    ? String(lessonRow.narration_asset_id)
    : extractMediaAssetId(audioUrl);

  let assetVerified = Boolean(audioUrl && !isBrowserVoiceProvider(provider) && revisionMatches);
  if (assetVerified && verifyAsset) {
    if (assetId) {
      const check = await verifyStoredMediaAsset(assetId);
      assetVerified = check.exists && check.sizeBytes > 0;
    } else if (audioUrl && /^https?:\/\//i.test(audioUrl)) {
      // External verified URL (if any) is only accepted if non-empty
      assetVerified = true;
    } else {
      assetVerified = false;
    }
  }

  let status: LessonNarrationStatus;
  let error: string | null = lessonRow.narration_error ? String(lessonRow.narration_error) : null;

  if (!required) {
    status = assetVerified ? "ready" : "not_required";
    error = null;
  } else if (rawStatus === "ready") {
    if (assetVerified) {
      status = "ready";
      error = null;
    } else {
      // A missing file, browser voice, or stale revision must NEVER count as completed narration.
      status = "failed";
      error = !revisionMatches
        ? "Lesson narration is from an earlier revision and needs to be rendered again."
        : "Saved narration audio file is missing or unplayable.";
    }
  } else if (rawStatus === "rendering" || rawStatus === "pending" || rawStatus === "failed") {
    status = rawStatus;
  } else if (assetVerified) {
    status = "ready";
  } else {
    status = "pending";
  }

  const playable = status === "ready" && assetVerified && Boolean(audioUrl);

  return {
    lessonId,
    title,
    required,
    status,
    playable,
    audioUrl: playable ? audioUrl : null,
    provider: playable ? provider : null,
    language: playable ? language : null,
    error,
    revision: lessonRevision,
  };
}

export async function computeCourseNarrationReadiness(
  courseRow: Row,
  lessonRows: Row[],
  opts?: { verifyAssets?: boolean; includeLessons?: boolean },
): Promise<LearnCourseNarrationReadiness> {
  const schema = await hasNarrationSchema();
  const schemaReady = isNarrationSchemaReady(schema);
  const revision = Math.max(1, Number(courseRow.narration_revision ?? 1));
  const verifyAssets = opts?.verifyAssets ?? true;
  const courseStatus = String(courseRow.status || "draft");
  const hasSavedLessons = lessonRows.length > 0;

  if (!schemaReady) {
    const learnSettings = await getLearnSettings();
    const isPublished = courseStatus === "published";
    const requireCompleteNarration = isPublished ? false : learnSettings.requireCompleteNarration;

    const evaluated = await Promise.all(
      lessonRows.map((l) =>
        evaluateLessonNarration(l, revision, verifyAssets, { schemaLessonCols: schema.lessonCols }),
      ),
    );

    const requiredLessons = evaluated.filter((l) => l.required);
    const totalLessons = requiredLessons.length;
    const readyLessons = requiredLessons.filter((l) => l.status === "ready" && l.playable).length;
    const failedLessonIds = requiredLessons.filter((l) => l.status === "failed").map((l) => l.lessonId);
    const failedLessons = failedLessonIds.length;
    const pendingLessons = Math.max(0, totalLessons - readyLessons - failedLessons);

    if (!hasSavedLessons && courseStatus === "generating") {
      return {
        requireCompleteNarration,
        status: "pending",
        phase: "creating_course",
        totalLessons: 0,
        readyLessons: 0,
        pendingLessons: 0,
        failedLessons: 0,
        canOpenCourse: false,
        revision,
        failedLessonIds: [],
        setupPending: true,
        setupMessage: NARRATION_SETUP_PENDING_MESSAGE,
        ...(opts?.includeLessons ? { lessons: evaluated } : {}),
      };
    }

    if (totalLessons > 0 && readyLessons < totalLessons) {
      return {
        requireCompleteNarration,
        status: "setup_pending",
        phase: "setup_pending",
        totalLessons,
        readyLessons,
        pendingLessons,
        failedLessons,
        canOpenCourse:
          courseStatus === "failed"
            ? false
            : isPublished
              ? hasSavedLessons
              : !requireCompleteNarration && hasSavedLessons,
        revision,
        failedLessonIds,
        setupPending: true,
        setupMessage: NARRATION_SETUP_PENDING_MESSAGE,
        ...(opts?.includeLessons ? { lessons: evaluated } : {}),
      };
    }

    const status: CourseNarrationStatus = totalLessons === 0 ? "not_required" : "ready";
    const phase: LearnNarrationPhase = courseStatus === "failed" ? "needs_attention" : "ready_to_play";
    return {
      requireCompleteNarration,
      status,
      phase,
      totalLessons,
      readyLessons,
      pendingLessons: 0,
      failedLessons: 0,
      canOpenCourse: courseStatus !== "failed" && hasSavedLessons,
      revision,
      failedLessonIds: [],
      setupPending: true,
      setupMessage: null,
      ...(opts?.includeLessons ? { lessons: evaluated } : {}),
    };
  }

  const requireCompleteNarration = resolveCourseRequireCompleteNarration(courseRow);

  const evaluated = await Promise.all(
    lessonRows.map((l) => evaluateLessonNarration(l, revision, verifyAssets)),
  );

  const requiredLessons = evaluated.filter((l) => l.required);
  const totalLessons = requiredLessons.length;
  const readyLessons = requiredLessons.filter((l) => l.status === "ready" && l.playable).length;
  const failedLessonIds = requiredLessons.filter((l) => l.status === "failed").map((l) => l.lessonId);
  const failedLessons = failedLessonIds.length;
  const pendingLessons = requiredLessons.filter(
    (l) => l.status === "pending" || l.status === "rendering",
  ).length;

  let status: CourseNarrationStatus;
  let phase: LearnNarrationPhase;

  if (!hasSavedLessons && courseStatus === "generating") {
    status = "pending";
    phase = "creating_course";
  } else if (totalLessons === 0) {
    status = "not_required";
    phase = courseStatus === "failed" ? "needs_attention" : "ready_to_play";
  } else if (readyLessons === totalLessons) {
    status = "ready";
    phase = "ready_to_play";
  } else if (pendingLessons > 0) {
    status = "rendering";
    phase = "preparing_narration";
  } else if (failedLessons > 0) {
    status = "attention";
    phase = "needs_attention";
  } else {
    status = "pending";
    phase = "preparing_narration";
  }

  let canOpenCourse: boolean;
  if (!hasSavedLessons && courseStatus === "generating") {
    canOpenCourse = false;
  } else if (courseStatus === "failed") {
    canOpenCourse = false;
  } else if (requireCompleteNarration) {
    canOpenCourse = totalLessons === 0 || readyLessons === totalLessons;
  } else {
    // Switch OFF: viewer can open as soon as course content is saved, even while narration runs in background.
    canOpenCourse = hasSavedLessons;
  }

  return {
    requireCompleteNarration,
    status,
    phase,
    totalLessons,
    readyLessons,
    pendingLessons,
    failedLessons,
    canOpenCourse,
    revision,
    failedLessonIds,
    ...(opts?.includeLessons ? { lessons: evaluated } : {}),
  };
}

/**
 * Fast summary readiness from denormalized columns on learn_courses (for list views).
 */
export function mapCourseRowNarrationSummary(courseRow: Row): LearnCourseNarrationReadiness {
  const lessonCount = Number(courseRow.lesson_count ?? 0);
  const courseStatus = String(courseRow.status || "draft");
  const hasCourseNarrationCols = NARRATION_COLUMNS.course.every((column) => column in courseRow);

  if (!hasCourseNarrationCols) {
    if (courseStatus === "published") {
      return {
        requireCompleteNarration: false,
        status: "not_required",
        phase: "ready_to_play",
        totalLessons: 0,
        readyLessons: 0,
        pendingLessons: 0,
        failedLessons: 0,
        canOpenCourse: lessonCount > 0,
        revision: 1,
        failedLessonIds: [],
        setupPending: true,
        setupMessage: null,
      };
    }
    if (courseStatus === "generating") {
      return {
        requireCompleteNarration: true,
        status: "setup_pending",
        phase: "setup_pending",
        totalLessons: lessonCount,
        readyLessons: 0,
        pendingLessons: lessonCount,
        failedLessons: 0,
        canOpenCourse: false,
        revision: 1,
        failedLessonIds: [],
        setupPending: true,
        setupMessage: NARRATION_SETUP_PENDING_MESSAGE,
      };
    }
    return {
      requireCompleteNarration: false,
      status: lessonCount > 0 ? "setup_pending" : "not_required",
      phase: courseStatus === "failed" ? "needs_attention" : lessonCount > 0 ? "setup_pending" : "ready_to_play",
      totalLessons: lessonCount,
      readyLessons: 0,
      pendingLessons: lessonCount,
      failedLessons: 0,
      canOpenCourse: courseStatus !== "failed" && lessonCount > 0,
      revision: 1,
      failedLessonIds: [],
      setupPending: true,
      setupMessage: lessonCount > 0 ? NARRATION_SETUP_PENDING_MESSAGE : null,
    };
  }

  const requireCompleteNarration = resolveCourseRequireCompleteNarration(courseRow);
  const revision = Math.max(1, Number(courseRow.narration_revision ?? 1));
  const totalLessons = Number(courseRow.narration_total_lessons ?? 0);
  const readyLessons = Number(courseRow.narration_ready_lessons ?? 0);
  const failedLessons = Number(courseRow.narration_failed_lessons ?? 0);
  const pendingLessons = Math.max(0, totalLessons - readyLessons - failedLessons);
  const rawStatus = (courseRow.narration_status as CourseNarrationStatus | undefined) || "not_required";

  if (rawStatus === "setup_pending") {
    return {
      requireCompleteNarration, status: rawStatus, phase: "setup_pending", totalLessons, readyLessons,
      pendingLessons, failedLessons, canOpenCourse: lessonCount > 0 && courseStatus !== "failed"
        && (courseStatus === "published" || !requireCompleteNarration),
      revision, failedLessonIds: [], setupPending: true, setupMessage: NARRATION_SETUP_PENDING_MESSAGE,
    };
  }
  let status: CourseNarrationStatus = rawStatus;
  let phase: LearnNarrationPhase;

  if (lessonCount === 0 && courseStatus === "generating") {
    status = "pending";
    phase = "creating_course";
  } else if (totalLessons === 0) {
    status = rawStatus === "not_required" ? "not_required" : "ready";
    phase = courseStatus === "failed" ? "needs_attention" : "ready_to_play";
  } else if (readyLessons >= totalLessons) {
    status = "ready";
    phase = "ready_to_play";
  } else if (pendingLessons > 0) {
    status = "rendering";
    phase = "preparing_narration";
  } else if (failedLessons > 0) {
    status = "attention";
    phase = "needs_attention";
  } else {
    status = "pending";
    phase = "preparing_narration";
  }

  const canOpenCourse =
    courseStatus === "failed"
      ? false
      : lessonCount === 0 && courseStatus === "generating"
        ? false
        : requireCompleteNarration
          ? totalLessons === 0 || readyLessons >= totalLessons
          : lessonCount > 0;

  return {
    requireCompleteNarration,
    status,
    phase,
    totalLessons,
    readyLessons,
    pendingLessons,
    failedLessons,
    canOpenCourse,
    revision,
    failedLessonIds: [],
  };
}

export async function syncCourseNarrationSummary(
  courseId: string,
  opts?: { jobId?: string; verifyAssets?: boolean },
): Promise<LearnCourseNarrationReadiness> {
  const [schema, courseRow, lessonsRes] = await Promise.all([
    hasNarrationSchema(),
    oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]),
    db.execute({
      sql: "SELECT * FROM learn_lessons WHERE course_id = ? ORDER BY order_index ASC",
      args: [courseId],
    }),
  ]);
  if (!courseRow) {
    return {
      requireCompleteNarration: false,
      status: "not_required",
      phase: "needs_attention",
      totalLessons: 0,
      readyLessons: 0,
      pendingLessons: 0,
      failedLessons: 0,
      canOpenCourse: false,
      revision: 1,
      failedLessonIds: [],
    };
  }

  const readiness = await computeCourseNarrationReadiness(
    courseRow,
    lessonsRes.rows as Row[],
    { verifyAssets: opts?.verifyAssets ?? true, includeLessons: true },
  );

  const currentCourseStatus = String(courseRow.status || "draft");
  let nextCourseStatus = currentCourseStatus;
  if (currentCourseStatus !== "published" && currentCourseStatus !== "draft" && currentCourseStatus !== "failed") {
    if (readiness.canOpenCourse) {
      nextCourseStatus = "ready";
    } else if (readiness.requireCompleteNarration && readiness.totalLessons > 0 && readiness.readyLessons < readiness.totalLessons) {
      nextCourseStatus = "generating";
    }
  }

  if (schema.courseCols) {
    await db.execute({
      sql: `UPDATE learn_courses
            SET status = ?,
                narration_status = ?,
                narration_total_lessons = ?,
                narration_ready_lessons = ?,
                narration_failed_lessons = ?,
                updated_at = datetime('now')
            WHERE id = ?`,
      args: [
        nextCourseStatus,
        readiness.status,
        readiness.totalLessons,
        readiness.readyLessons,
        readiness.failedLessons,
        courseId,
      ],
    });
  } else if (nextCourseStatus !== currentCourseStatus) {
    await db.execute({
      sql: "UPDATE learn_courses SET status = ?, updated_at = datetime('now') WHERE id = ?",
      args: [nextCourseStatus, courseId],
    });
  }

  if (opts?.jobId && schema.jobCols) {
    const progressPct =
      readiness.totalLessons > 0
        ? Math.min(99, 60 + Math.round((readiness.readyLessons / readiness.totalLessons) * 38))
        : 98;
    const isComplete =
      readiness.totalLessons === 0 || readiness.readyLessons === readiness.totalLessons;
    const hasOnlyFailures = !isComplete && readiness.pendingLessons === 0 && readiness.failedLessons > 0;
    const nextJobStatus = isComplete ? "completed" : hasOnlyFailures ? "failed" : "running";
    const nextJobStage = isComplete ? "ready" : "audio";
    const errorMessage = hasOnlyFailures
      ? `${readiness.failedLessons} of ${readiness.totalLessons} narrated lessons need attention. Retry missing audio.`
      : null;

    await db.execute({
      sql: `UPDATE learn_generation_jobs
            SET stage = ?,
                progress_pct = ?,
                status = ?,
                narration_total_lessons = ?,
                narration_ready_lessons = ?,
                narration_failed_lessons = ?,
                error_message = ?,
                updated_at = datetime('now')
            WHERE id = ?`,
      args: [
        nextJobStage,
        isComplete ? 100 : progressPct,
        nextJobStatus,
        readiness.totalLessons,
        readiness.readyLessons,
        readiness.failedLessons,
        errorMessage,
        opts.jobId,
      ],
    });
  }

  return readiness;
}

/**
 * Acquires a durable lease on the course's latest generation job so refreshes, reconnects,
 * cron ticks, and retry clicks never duplicate narration synthesis.
 */
export async function acquireNarrationJobLease(jobId: string,runNonce?:string,queuedOnly=false): Promise<boolean> {
  const schema = await hasNarrationSchema();
  if (!schema.jobCols) return true;
  const res = await db.execute({
    sql: `UPDATE learn_generation_jobs
          SET running_lock_until = datetime('now', '+5 minutes'),
              updated_at = datetime('now')
          WHERE id = ?
            AND (running_lock_until IS NULL OR running_lock_until <= datetime('now'))
            ${runNonce?"AND json_extract(job_payload_json, '$.runNonce') = ?":""}
            ${queuedOnly?"AND status='queued' AND COALESCE(error_message,'')=''":""}`,
    args: runNonce?[jobId,runNonce]:[jobId],
  });
  return (res.rowsAffected ?? 0) > 0;
}

export async function releaseNarrationJobLease(jobId: string,runNonce?:string): Promise<void> {
  const schema = await hasNarrationSchema();
  if (!schema.jobCols) return;
  await db
    .execute({
      sql: `UPDATE learn_generation_jobs SET running_lock_until = NULL, updated_at = datetime('now') WHERE id = ? ${runNonce?"AND json_extract(job_payload_json, '$.runNonce') = ?":""}`,
      args: runNonce?[jobId,runNonce]:[jobId],
    })
    .catch(() => undefined);
}

/**
 * Renders canonical full-lesson narration for all unfinished/failed lessons (or a specific lesson subset)
 * of a course, preserving already-completed recordings and never mixing revisions.
 */
export async function renderCourseNarration(input: {
  courseId: string;
  jobId?: string;
  userId: string;
  onlyLessonIds?: string[];
  useVoiceClone?: boolean;
  voiceId?: string;
  skipLease?: boolean;
}): Promise<{ alreadyRunning: boolean; readiness: LearnCourseNarrationReadiness }> {
  const schema = await hasNarrationSchema();
  let acquiredLease = false;

  if (input.jobId && !input.skipLease) {
    acquiredLease = await acquireNarrationJobLease(input.jobId);
    if (!acquiredLease) {
      const courseRow = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [input.courseId]);
      const lessonsRes = await db.execute({
        sql: "SELECT * FROM learn_lessons WHERE course_id = ? ORDER BY order_index ASC",
        args: [input.courseId],
      });
      const readiness = courseRow
        ? await computeCourseNarrationReadiness(courseRow, lessonsRes.rows as Row[], {
            verifyAssets: true,
            includeLessons: true,
          })
        : await syncCourseNarrationSummary(input.courseId);
      return { alreadyRunning: true, readiness };
    }
  }

  try {
    const courseRow = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [input.courseId]);
    if (!courseRow) {
      return {
        alreadyRunning: false,
        readiness: await syncCourseNarrationSummary(input.courseId, { jobId: input.jobId }),
      };
    }

    const courseRevision = Math.max(1, Number(courseRow.narration_revision ?? 1));
    const courseLanguage = String(courseRow.language || "English");
    const ai = await createLearnAiSuite(input.courseId);
    const learnUser = await ensureLearnUser(input.userId).catch(() => null);
    const voiceId =
      input.useVoiceClone && learnUser?.voiceSampleUrl
        ? learnUser.voiceSampleUrl
        : input.voiceId?.trim() || undefined;

    const lessonsRes = await db.execute({
      sql: "SELECT * FROM learn_lessons WHERE course_id = ? ORDER BY order_index ASC",
      args: [input.courseId],
    });
    const lessons = lessonsRes.rows as Row[];
    const filterSet = input.onlyLessonIds ? new Set(input.onlyLessonIds) : null;

    for (const les of lessons) {
      const lessonId = String(les.id);
      if (filterSet && !filterSet.has(lessonId)) continue;

      const required =
        les.narration_required !== undefined && les.narration_required !== null
          ? Number(les.narration_required) === 1
          : Boolean(String(les.audio_script || "").trim());
      if (!required && !filterSet) continue;

      // Preserve already-verified recordings for the current revision unless explicitly regenerating a single lesson
      const existingEval = await evaluateLessonNarration(les, courseRevision, true);
      if (existingEval.playable && existingEval.status === "ready" && !filterSet) {
        continue;
      }
      // Even when retrying a course or lesson, if it's already verified playable and wasn't failed, don't duplicate synthesis
      if (existingEval.playable && existingEval.status === "ready" && filterSet && les.narration_status === "ready") {
        continue;
      }

      const fullScript = String(les.audio_script || "").trim();
      if (!fullScript) {
        if (schema.lessonCols) {
          await db.execute({
            sql: `UPDATE learn_lessons
                  SET narration_required = 0, narration_status = 'not_required', narration_error = NULL, narration_updated_at = datetime('now')
                  WHERE id = ?`,
            args: [lessonId],
          });
        }
        continue;
      }

      if (schema.lessonCols) {
        await db.execute({
          sql: `UPDATE learn_lessons
                SET narration_required = 1,
                    narration_status = 'rendering',
                    narration_error = NULL,
                    narration_revision = ?,
                    narration_updated_at = datetime('now')
                WHERE id = ?`,
          args: [courseRevision, lessonId],
        });
      }

      // Refresh lease periodically during multi-lesson rendering
      if (input.jobId && schema.jobCols) {
        await db
          .execute({
            sql: "UPDATE learn_generation_jobs SET running_lock_until = datetime('now', '+5 minutes'), updated_at = datetime('now') WHERE id = ?",
            args: [input.jobId],
          })
          .catch(() => undefined);
      }

      const result = await ai.tts.synthesizeCanonicalNarration({
        text: fullScript,
        lang: courseLanguage,
        voiceId,
      });

      // Verify course revision did not advance while this lesson was rendering (prevents mixing revisions!)
      const currentCourseCheck = await oneRow(
        schema.courseCols
          ? "SELECT narration_revision FROM learn_courses WHERE id = ? LIMIT 1"
          : "SELECT id FROM learn_courses WHERE id = ? LIMIT 1",
        [input.courseId],
      );
      const latestRevision = schema.courseCols
        ? Math.max(1, Number(currentCourseCheck?.narration_revision ?? courseRevision))
        : courseRevision;
      if (latestRevision !== courseRevision) {
        // Course revision changed mid-render; abort without writing stale audio.
        break;
      }

      if (result.ok) {
        if (schema.lessonCols) {
          await db.execute({
            sql: `UPDATE learn_lessons
                  SET audio_url = ?,
                      audio_provider = ?,
                      narration_required = 1,
                      narration_status = 'ready',
                      narration_error = NULL,
                      narration_revision = ?,
                      narration_script_hash = ?,
                      narration_asset_id = ?,
                      narration_language = ?,
                      narration_voice = ?,
                      narration_size_bytes = ?,
                      narration_updated_at = datetime('now')
                  WHERE id = ?`,
            args: [
              result.audioUrl,
              result.providerUsed,
              courseRevision,
              result.scriptHash,
              result.assetId,
              normalizeNarrationLanguage(courseLanguage),
              result.providerUsed,
              result.sizeBytes,
              lessonId,
            ],
          });
        } else {
          await db.execute({
            sql: "UPDATE learn_lessons SET audio_url = ?, audio_provider = ? WHERE id = ?",
            args: [result.audioUrl, result.providerUsed, lessonId],
          });
        }
      } else {
        if (schema.lessonCols) {
          await db.execute({
            sql: `UPDATE learn_lessons
                  SET audio_url = NULL,
                      audio_provider = NULL,
                      narration_required = 1,
                      narration_status = 'failed',
                      narration_error = ?,
                      narration_revision = ?,
                      narration_script_hash = ?,
                      narration_asset_id = NULL,
                      narration_size_bytes = 0,
                      narration_updated_at = datetime('now')
                  WHERE id = ?`,
            args: [result.error, courseRevision, result.scriptHash, lessonId],
          });
        } else {
          await db.execute({
            sql: "UPDATE learn_lessons SET audio_url = NULL, audio_provider = NULL WHERE id = ?",
            args: [lessonId],
          });
        }
      }

      // Persist incremental progress after every lesson so refreshes/polls see (X of Y lessons) live!
      await syncCourseNarrationSummary(input.courseId, { jobId: input.jobId, verifyAssets: false });
    }

    const finalReadiness = await syncCourseNarrationSummary(input.courseId, {
      jobId: input.jobId,
      verifyAssets: true,
    });
    return { alreadyRunning: false, readiness: finalReadiness };
  } finally {
    if (input.jobId && acquiredLease) {
      await releaseNarrationJobLease(input.jobId);
    }
  }
}

/**
 * Server-side background recovery sweep (called by Cloudflare Cron Trigger in worker.ts):
 * Resumes interrupted narration rendering jobs whose lease expired without duplicating completed lessons.
 */
export async function sweepLearnNarrationJobs(): Promise<{ checked: number; resumed: number }> {
  const schema = await hasNarrationSchema();
  if (!schema.jobCols || !schema.courseCols || !schema.lessonCols) {
    return { checked: 0, resumed: 0 };
  }
  const staleRes = await db.execute({
    sql: `SELECT j.id AS job_id, j.course_id, j.user_id, j.job_payload_json
          FROM learn_generation_jobs j
          JOIN learn_courses c ON c.id = j.course_id
          WHERE j.status IN ('queued', 'running')
            AND j.stage = 'audio'
            AND (j.running_lock_until IS NULL OR j.running_lock_until <= datetime('now'))
            AND EXISTS (
              SELECT 1 FROM learn_lessons l
              WHERE l.course_id = j.course_id
                AND l.narration_required = 1
                AND l.narration_status IN ('pending', 'rendering')
            )
          ORDER BY j.updated_at ASC
          LIMIT 3`,
    args: [],
  });

  const rows = staleRes.rows as Row[];
  let resumed = 0;
  for (const r of rows) {
    let useVoiceClone = false;
    if (typeof r.job_payload_json === "string" && r.job_payload_json) {
      try {
        const parsed = JSON.parse(r.job_payload_json) as { useVoiceClone?: boolean };
        useVoiceClone = Boolean(parsed.useVoiceClone);
      } catch {
        /* ignore */
      }
    }
    const res = await renderCourseNarration({
      courseId: String(r.course_id),
      jobId: String(r.job_id),
      userId: String(r.user_id),
      useVoiceClone,
    });
    if (!res.alreadyRunning) resumed += 1;
  }
  return { checked: rows.length, resumed };
}
