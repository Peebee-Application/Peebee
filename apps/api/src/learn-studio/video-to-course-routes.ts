import { Hono } from "hono";
import { z } from "zod";
import { db } from "../db/client.js";
import { consume, tooManyRequests } from "../lib/ratelimit.js";
import { canDeferGeneration } from "./durable-generation.js";
import { isCourseStaff } from "./entitlements.js";
import { getLearnMediaSettings } from "./media-provider-settings.js";
import { LearnStudioError, getCourseDetail, oneRow } from "./service.js";
import {
  attachAssetTranscript,
  createVideoUploadSession,
  finalizeVideoAsset,
  getLearnVideoAsset,
  registerYouTubeEmbedAsset,
  requireVideoToCourseReady,
  resolveLessonVideoPlayback,
  videoToCourseReady,
} from "./video-to-course-service.js";
import {
  createVideoToCourseJob,
  runVideoToCourseJob,
} from "./video-course-bundler.js";

/** Authenticated Video-to-Course routes mounted inside `learnStudioRoutes`. */
export const videoToCourseRoutes = new Hono();

videoToCourseRoutes.onError((err, c) => {
  if (err instanceof LearnStudioError) {
    return c.json({ error: err.code, message: err.message, ...(err.details ?? {}) }, err.status);
  }
  console.error("video-to-course route error:", err);
  return c.json({ error: "video_studio_error", message: "Video studio request failed." }, 500);
});

videoToCourseRoutes.get("/video-studio/config", async (c) => {
  const [ready, settings] = await Promise.all([
    videoToCourseReady(),
    getLearnMediaSettings(),
  ]);
  return c.json({
    ready,
    activeMediaProvider: settings.activeMediaProvider,
    paidCourseProviderOverride: settings.paidCourseProviderOverride,
    allowYoutubeCuration: settings.allowYoutubeCuration,
    maxVideoMinutesPerJob: settings.maxVideoMinutesPerJob,
  });
});

const uploadSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  courseId: z.string().min(1).max(120).optional(),
  isPaidCourse: z.boolean().optional(),
  protectedPlayback: z.boolean().optional(),
  fileSizeBytes: z.number().int().min(0).max(5 * 1024 * 1024 * 1024).optional(),
  maxDurationSeconds: z.number().min(10).max(14_400).optional(),
  rightsConfirmed: z.literal(true),
});

videoToCourseRoutes.post("/video-studio/uploads", async (c) => {
  const user = c.get("user");
  const quota = await consume(`learn-v2c-upload:${user.sub}`, 20, 86_400);
  if (!quota.allowed) return tooManyRequests(c, quota, "Daily video upload limit reached. Try again tomorrow.");
  const parsed = uploadSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "invalid_body", message: parsed.error.issues[0]?.message ?? "Confirm rights and submit a valid upload request." }, 400);
  }
  const session = await createVideoUploadSession(user.sub, parsed.data);
  return c.json(session, 201);
});

videoToCourseRoutes.post("/video-studio/uploads/:assetId/finalize", async (c) => {
  const user = c.get("user");
  const asset = await finalizeVideoAsset(user.sub, c.req.param("assetId"));
  return c.json({ asset });
});

const captionsSchema = z.object({
  transcript: z.string().min(1).max(500_000),
  format: z.enum(["auto", "vtt", "srt", "text"]).optional(),
  language: z.string().trim().min(1).max(20).optional(),
});

videoToCourseRoutes.post("/video-studio/uploads/:assetId/captions", async (c) => {
  const user = c.get("user");
  const parsed = captionsSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "invalid_body", message: "Submit a valid transcript or caption file." }, 400);
  }
  const res = await attachAssetTranscript(user.sub, c.req.param("assetId"), parsed.data);
  return c.json(res);
});

const youtubeSchema = z.object({
  url: z.string().trim().min(5).max(500),
  title: z.string().trim().min(1).max(120).optional(),
  durationSeconds: z.number().min(1).max(14_400).optional(),
  transcript: z.string().max(500_000).optional(),
  transcriptFormat: z.enum(["auto", "vtt", "srt", "text"]).optional(),
  language: z.string().trim().min(1).max(20).optional(),
  rightsConfirmed: z.boolean().optional(),
});

videoToCourseRoutes.post("/video-studio/youtube", async (c) => {
  const user = c.get("user");
  const parsed = youtubeSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "invalid_body", message: parsed.error.issues[0]?.message ?? "Invalid YouTube input." }, 400);
  }
  const res = await registerYouTubeEmbedAsset(user.sub, parsed.data);
  return c.json(res, 201);
});

videoToCourseRoutes.get("/video-studio/assets", async (c) => {
  await requireVideoToCourseReady();
  const user = c.get("user");
  const res = await db.execute({
    sql: `SELECT id, course_id, provider, access_mode, title, status, duration_seconds, file_size_bytes,
                 poster_url, transcript_status, transcript_language, rights_confirmed, created_at, updated_at
          FROM learn_video_assets
          WHERE owner_id = ? AND status != 'deleted'
          ORDER BY created_at DESC
          LIMIT 50`,
    args: [user.sub],
  });
  return c.json({ assets: res.rows });
});

const jobSchema = z.object({
  mode: z.enum(["multi_video", "single_long", "youtube_embed"]),
  assetIds: z.array(z.string().min(1).max(120)).min(1).max(30),
  wait: z.boolean().optional(),
  options: z
    .object({
      title: z.string().trim().min(1).max(140).optional(),
      description: z.string().trim().max(1000).optional(),
      category: z.string().trim().max(80).optional(),
      difficulty: z.string().trim().max(40).optional(),
      language: z.string().trim().max(60).optional(),
      monetizationType: z.enum(["free", "paid", "certificate_paid"]).optional(),
      priceAmount: z.number().min(0).max(50_000_000).optional(),
      targetChapters: z.number().int().min(1).max(12).optional(),
    })
    .optional(),
});

videoToCourseRoutes.post("/video-studio/jobs", async (c) => {
  await requireVideoToCourseReady();
  const user = c.get("user");
  const quota = await consume(`learn-v2c-job:${user.sub}`, 15, 86_400);
  if (!quota.allowed) return tooManyRequests(c, quota, "Daily Video-to-Course generation limit reached. Try again tomorrow.");
  const parsed = jobSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "invalid_body", message: parsed.error.issues[0]?.message ?? "Invalid job payload." }, 400);
  }

  const settings = await getLearnMediaSettings();
  const uniqueAssetIds = [...new Set(parsed.data.assetIds)];
  let totalDurationSeconds = 0;
  for (const id of uniqueAssetIds) {
    const asset = await getLearnVideoAsset(id);
    if (!asset || asset.owner_id !== user.sub) {
      return c.json({ error: "asset_not_found", message: `Video asset ${id} was not found.` }, 404);
    }
    if (asset.status === "failed") {
      return c.json({ error: "asset_failed", message: `Video asset ${id} failed processing.` }, 400);
    }
    if (asset.duration_seconds && asset.duration_seconds > 0) {
      totalDurationSeconds += asset.duration_seconds;
    }
  }
  if (totalDurationSeconds > settings.maxVideoMinutesPerJob * 60) {
    return c.json(
      { error: "duration_limit_exceeded", message: `Total video length exceeds the ${settings.maxVideoMinutesPerJob}-minute job cap.` },
      400,
    );
  }

  const jobId = await createVideoToCourseJob(user.sub, {
    mode: parsed.data.mode,
    assetIds: uniqueAssetIds,
    options: parsed.data.options,
  });

  if (parsed.data.wait || !canDeferGeneration(c)) {
    const outcome = await runVideoToCourseJob(jobId);
    return c.json({ jobId, ...outcome }, outcome.ok ? 201 : 500);
  }

  // Defer cleanly to the rotating Worker cron sweep when running on Cloudflare Workers.
  return c.json({ jobId, status: "queued" }, 202);
});

videoToCourseRoutes.get("/video-studio/jobs/:jobId", async (c) => {
  await requireVideoToCourseReady();
  const user = c.get("user");
  const row = await oneRow(
    "SELECT id, course_id, mode, stage, progress_pct, status, error_message, stage_log_json, created_at, updated_at FROM learn_video_jobs WHERE id = ? AND user_id = ?",
    [c.req.param("jobId"), user.sub],
  );
  if (!row) return c.json({ error: "job_not_found", message: "Video course job not found." }, 404);
  return c.json({
    job: {
      id: String(row.id),
      courseId: row.course_id ? String(row.course_id) : null,
      mode: String(row.mode),
      stage: String(row.stage),
      progressPct: Number(row.progress_pct ?? 0),
      status: String(row.status),
      errorMessage: row.error_message ? String(row.error_message) : null,
      stageLog: JSON.parse(String(row.stage_log_json ?? "[]")),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    },
  });
});

videoToCourseRoutes.get("/lessons/:lessonId/video-playback", async (c) => {
  await requireVideoToCourseReady();
  const user = c.get("user");
  const lessonId = c.req.param("lessonId");
  const lesson = await oneRow(
    "SELECT id, course_id, source_asset_id, start_seconds, end_seconds FROM learn_lessons WHERE id = ?",
    [lessonId],
  );
  if (!lesson || !lesson.source_asset_id) {
    return c.json({ error: "no_video_asset", message: "This lesson has no linked video asset." }, 404);
  }
  const courseId = String(lesson.course_id);
  const detail = await getCourseDetail(courseId, user.sub, false, user.role);
  const foundLesson = detail.modules.flatMap((m) => m.lessons).find((l) => l.id === lessonId);
  if (!foundLesson || foundLesson.isLocked) {
    return c.json({ error: "video_locked", message: "Enroll or purchase this course to watch this lesson." }, 403);
  }

  const playback = await resolveLessonVideoPlayback(String(lesson.source_asset_id), {
    cleared: true,
    startSeconds: lesson.start_seconds === null || lesson.start_seconds === undefined ? null : Number(lesson.start_seconds),
    endSeconds: lesson.end_seconds === null || lesson.end_seconds === undefined ? null : Number(lesson.end_seconds),
  });
  return c.json({ playback });
});

const chapterPatchSchema = z.object({
  startSeconds: z.number().min(0),
  endSeconds: z.number().min(1),
});

videoToCourseRoutes.patch("/courses/:courseId/lessons/:lessonId/chapter", async (c) => {
  await requireVideoToCourseReady();
  const user = c.get("user");
  const courseId = c.req.param("courseId");
  const lessonId = c.req.param("lessonId");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ?", [courseId]);
  if (!course || !(await isCourseStaff(course, user.sub, user.role === "admin"))) {
    return c.json({ error: "forbidden", message: "You do not have permission to edit this course." }, 403);
  }
  const parsed = chapterPatchSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success || parsed.data.endSeconds <= parsed.data.startSeconds) {
    return c.json({ error: "invalid_range", message: "End time must be greater than start time." }, 400);
  }
  const res = await db.execute({
    sql: "UPDATE learn_lessons SET start_seconds = ?, end_seconds = ? WHERE id = ? AND course_id = ?",
    args: [parsed.data.startSeconds, parsed.data.endSeconds, lessonId, courseId],
  });
  if ((res.rowsAffected ?? 0) !== 1) {
    return c.json({ error: "lesson_not_found", message: "Lesson not found." }, 404);
  }
  return c.json({ ok: true, startSeconds: parsed.data.startSeconds, endSeconds: parsed.data.endSeconds });
});
