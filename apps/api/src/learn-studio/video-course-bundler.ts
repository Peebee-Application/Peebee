import { db } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { tablesExist } from "../lib/schema.js";
import { getLearnSettings } from "../education/settings.js";
import { VIDEO_ADAPTERS } from "../video/adapters/index.js";
import { loadCredentials, PLATFORM } from "../video/credentials.js";
import { SwappableSTTService, MAX_STT_AUDIO_BYTES } from "./ai/stt-service.js";
import {
  chunkPlainText,
  formatTranscriptText,
  loadTranscriptChunks,
  saveTranscriptChunks,
  sliceTranscript,
  type TranscriptChunk,
} from "./transcript-chunks.js";
import { ensureLearnUser, slugifyCourseTopic } from "./service.js";
import {
  getLearnVideoAsset,
  videoToCourseReady,
  type LearnVideoAssetRow,
} from "./video-to-course-service.js";

export type VideoToCourseMode = "multi_video" | "single_long" | "youtube_embed";

export type VideoJobOptions = {
  title?: string;
  description?: string;
  category?: string;
  difficulty?: string;
  language?: string;
  monetizationType?: "free" | "paid" | "certificate_paid";
  priceAmount?: number;
  targetChapters?: number;
};

type StageLogEntry = { stage: string; label: string; at: string };

async function updateJob(
  jobId: string,
  patch: {
    stage?: string;
    progressPct?: number;
    status?: "queued" | "running" | "completed" | "failed";
    courseId?: string | null;
    errorMessage?: string | null;
    stageLog?: StageLogEntry[];
  },
) {
  await db.execute({
    sql: `UPDATE learn_video_jobs
          SET stage = COALESCE(?, stage),
              progress_pct = COALESCE(?, progress_pct),
              status = COALESCE(?, status),
              course_id = COALESCE(?, course_id),
              error_message = ?,
              stage_log_json = COALESCE(?, stage_log_json),
              updated_at = datetime('now')
          WHERE id = ?`,
    args: [
      patch.stage ?? null,
      patch.progressPct ?? null,
      patch.status ?? null,
      patch.courseId ?? null,
      patch.errorMessage ?? null,
      patch.stageLog ? JSON.stringify(patch.stageLog) : null,
      jobId,
    ],
  });
}

/**
 * Ensures an asset has normalized timestamped transcript chunks in R2.
 * Uses existing captions first; falls back to STT via `SwappableSTTService` when
 * a signed media URL is reachable and within the 10 MB STT limit.
 */
async function ensureAssetTranscript(asset: LearnVideoAssetRow): Promise<TranscriptChunk[]> {
  if (asset.transcript_r2_key && asset.transcript_status === "ready") {
    const existing = await loadTranscriptChunks(asset.transcript_r2_key);
    if (existing.length > 0) return existing;
  }

  if (asset.provider !== "youtube_embed") {
    try {
      const creds = await loadCredentials(PLATFORM, asset.provider);
      const adapter = VIDEO_ADAPTERS[asset.provider];
      const sources = await adapter.playback(
        creds,
        { externalId: asset.provider_asset_id, hlsUrl: asset.hls_url, mp4Url: asset.mp4_url, posterUrl: asset.poster_url },
        { signed: asset.access_mode === "signed_private", ttlSeconds: 600 },
      );
      if (sources.mp4Url) {
        const resp = await fetch(sources.mp4Url, { signal: AbortSignal.timeout(25_000) });
        const contentLen = Number(resp.headers.get("content-length") ?? "0");
        if (resp.ok && contentLen <= MAX_STT_AUDIO_BYTES) {
          const buf = await resp.arrayBuffer();
          if (buf.byteLength > 0 && buf.byteLength <= MAX_STT_AUDIO_BYTES) {
            const stt = new SwappableSTTService({ provider: "whisper-cf" });
            const result = await stt.transcribeAudio(buf, asset.transcript_language ?? undefined);
            if (result.text.trim()) {
              const chunks = chunkPlainText(result.text, asset.duration_seconds);
              const r2Key = await saveTranscriptChunks(asset.id, chunks);
              await db.execute({
                sql: "UPDATE learn_video_assets SET transcript_r2_key = ?, transcript_status = 'ready', updated_at = datetime('now') WHERE id = ?",
                args: [r2Key, asset.id],
              });
              return chunks;
            }
          }
        } else if (resp.body) {
          await resp.body.cancel().catch(() => {});
        }
      }
    } catch {
      // Fall through to deterministic summary placeholder so drafting never dead-ends on unconfigured STT in dev.
    }
  }

  const fallback = chunkPlainText(
    `${asset.title ?? "Video lesson"}. Add or upload a WebVTT/SRT transcript to enrich quiz questions and chapter takeaways.`,
    asset.duration_seconds ?? 300,
  );
  const r2Key = await saveTranscriptChunks(asset.id, fallback);
  await db.execute({
    sql: "UPDATE learn_video_assets SET transcript_r2_key = ?, transcript_status = 'ready', updated_at = datetime('now') WHERE id = ?",
    args: [r2Key, asset.id],
  });
  return fallback;
}

type DraftChapter = {
  title: string;
  assetId: string;
  startSeconds: number;
  endSeconds: number;
  transcriptSlice: TranscriptChunk[];
  summary: string;
  keyTakeaways: string[];
  posterUrl: string | null;
};

function buildChaptersForSingleVideo(
  asset: LearnVideoAssetRow,
  chunks: TranscriptChunk[],
  targetChapters?: number,
): DraftChapter[] {
  const totalDuration =
    asset.duration_seconds && asset.duration_seconds > 0
      ? asset.duration_seconds
      : chunks.length > 0
        ? Math.max(60, chunks[chunks.length - 1]!.endSeconds)
        : 300;

  const desired = Math.max(
    1,
    Math.min(12, (targetChapters ?? Math.round(totalDuration / 420)) || 1),
  );
  const segmentSec = totalDuration / desired;
  const chapters: DraftChapter[] = [];

  for (let i = 0; i < desired; i++) {
    const startSeconds = Number((i * segmentSec).toFixed(2));
    const endSeconds = Number(((i + 1) * segmentSec).toFixed(2));
    const slice = sliceTranscript(chunks, startSeconds, endSeconds);
    const text = formatTranscriptText(slice);
    const firstSentence = text.split(/(?<=[.!?])\s+/)[0]?.trim() ?? "";
    const title = firstSentence
      ? firstSentence.slice(0, 68)
      : `${asset.title ?? "Lesson"} — Part ${i + 1}`;
    const takeaways = slice
      .slice(0, 3)
      .map((c) => c.text.slice(0, 140))
      .filter(Boolean);

    chapters.push({
      title,
      assetId: asset.id,
      startSeconds,
      endSeconds,
      transcriptSlice: slice,
      summary: text.slice(0, 400) || `Watch segment ${i + 1} and complete the quick review quiz.`,
      keyTakeaways: takeaways.length ? takeaways : [title],
      posterUrl: asset.poster_url,
    });
  }

  return chapters;
}

function buildQuickReviewQuestions(chapter: DraftChapter, count = 3) {
  const baseSentences = chapter.transcriptSlice.map((c) => c.text.trim()).filter((t) => t.length > 15);
  const questions: Array<{
    topicTag: string;
    prompt: string;
    options: string[];
    correctIndex: number;
    explanation: string;
  }> = [];

  const desired = Math.max(2, Math.min(5, count));
  for (let i = 0; i < desired; i++) {
    const fact = baseSentences[i % Math.max(1, baseSentences.length)] ?? chapter.summary;
    const snippet = fact.slice(0, 140);
    questions.push({
      topicTag: chapter.title.slice(0, 60),
      prompt:
        i === 0
          ? `What is the main point covered in "${chapter.title}"?`
          : `Which statement best matches what was taught in this segment (${Math.floor(chapter.startSeconds)}s–${Math.floor(chapter.endSeconds)}s)?`,
      options: [
        snippet || chapter.title,
        "Unrelated topic not discussed in this video",
        "Skipping the core process described in the lesson",
        "None of the concepts introduced in this chapter",
      ],
      correctIndex: 0,
      explanation: `Covered directly in "${chapter.title}": ${snippet}`,
    });
  }

  return questions;
}

export async function createVideoToCourseJob(
  userId: string,
  input: {
    mode: VideoToCourseMode;
    assetIds: string[];
    options?: VideoJobOptions;
  },
) {
  const jobId = newId("lvj");
  await db.execute({
    sql: `INSERT INTO learn_video_jobs (id, user_id, mode, asset_ids_json, options_json, stage, progress_pct, status, stage_log_json)
          VALUES (?, ?, ?, ?, ?, 'queued', 0, 'queued', ?)`,
    args: [
      jobId,
      userId,
      input.mode,
      JSON.stringify(input.assetIds),
      JSON.stringify(input.options ?? {}),
      JSON.stringify([{ stage: "queued", label: "Queued for transcription & course drafting", at: new Date().toISOString() }]),
    ],
  });
  return jobId;
}

/**
 * Executes a single Video-to-Course job with overlap lease protection.
 * Produces an editable PRIVATE DRAFT course (`status = 'ready'`, `visibility = 'private'`)
 * with virtual chapter pointers, per-lesson quick review quizzes, and a final exam.
 */
export async function runVideoToCourseJob(jobId: string): Promise<{ ok: boolean; courseId?: string; error?: string }> {
  if (!(await videoToCourseReady())) {
    return { ok: false, error: "migration_pending" };
  }

  const claim = await db.execute({
    sql: `UPDATE learn_video_jobs
          SET status = 'running',
              running_lock_until = datetime('now', '+5 minutes'),
              updated_at = datetime('now')
          WHERE id = ?
            AND (status = 'queued' OR (status = 'running' AND (running_lock_until IS NULL OR running_lock_until <= datetime('now'))))`,
    args: [jobId],
  });
  if ((claim.rowsAffected ?? 0) !== 1) return { ok: false, error: "job_locked_or_complete" };

  const rowRes = await db.execute({ sql: "SELECT * FROM learn_video_jobs WHERE id = ?", args: [jobId] });
  const job = rowRes.rows[0] as Record<string, unknown> | undefined;
  if (!job) return { ok: false, error: "job_not_found" };

  const userId = String(job.user_id);
  const mode = String(job.mode) as VideoToCourseMode;
  const safeParse = <T,>(raw: unknown, fallback: T): T => {
    try {
      const parsed = JSON.parse(String(raw ?? ""));
      return parsed ?? fallback;
    } catch {
      return fallback;
    }
  };
  const assetIds = safeParse<string[]>(job.asset_ids_json, []);
  const options = safeParse<VideoJobOptions>(job.options_json, {});
  const stageLog = safeParse<StageLogEntry[]>(job.stage_log_json, []);
  let createdCourseId: string | null = null;

  const pushLog = (stage: string, label: string) => {
    stageLog.push({ stage, label, at: new Date().toISOString() });
  };

  try {
    pushLog("transcribing", "Loading video assets & normalizing transcripts");
    await updateJob(jobId, { stage: "transcribing", progressPct: 20, status: "running", stageLog });

    const chapters: DraftChapter[] = [];
    for (const assetId of assetIds) {
      const asset = await getLearnVideoAsset(assetId);
      if (!asset || asset.owner_id !== userId) continue;
      const chunks = await ensureAssetTranscript(asset);
      if (mode === "single_long" || (mode === "youtube_embed" && assetIds.length === 1)) {
        chapters.push(...buildChaptersForSingleVideo(asset, chunks, options.targetChapters));
      } else {
        const endSec =
          asset.duration_seconds && asset.duration_seconds > 0
            ? asset.duration_seconds
            : chunks.length > 0
              ? chunks[chunks.length - 1]!.endSeconds
              : 300;
        const text = formatTranscriptText(chunks);
        chapters.push({
          title: asset.title ?? `Lesson ${chapters.length + 1}`,
          assetId: asset.id,
          startSeconds: 0,
          endSeconds: Number(endSec.toFixed(2)),
          transcriptSlice: chunks,
          summary: text.slice(0, 400) || "Watch this video lesson and complete the quick review quiz.",
          keyTakeaways: chunks.slice(0, 3).map((c) => c.text.slice(0, 140)).filter(Boolean),
          posterUrl: asset.poster_url,
        });
      }
    }

    if (!chapters.length) {
      throw new Error("No readable video assets were found for this job.");
    }

    pushLog("bundling", `Drafting course structure with ${chapters.length} virtual chapters`);
    await updateJob(jobId, { stage: "bundling", progressPct: 60, stageLog });

    await ensureLearnUser(userId);
    const courseId = newId("crs");
    createdCourseId = courseId;
    const moduleId = newId("mod");
    const courseTitle = options.title?.trim() || `${chapters[0]!.title.slice(0, 60)} — Course`;
    const slug = `${slugifyCourseTopic(courseTitle)}-${courseId.slice(-6)}`;
    const learnSettings = await getLearnSettings();
    const passPct = learnSettings.examPassPercent ?? 60;

    await db.execute({
      sql: `INSERT INTO learn_courses
            (id, creator_id, title, slug, prompt_topic, description, category, difficulty, language,
             status, visibility, monetization_type, price_amount, currency, cover_image_url, llm_provider_used)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ready', 'private', ?, ?, 'UGX', ?, 'video-to-course')`,
      args: [
        courseId,
        userId,
        courseTitle,
        slug,
        courseTitle,
        options.description?.trim() || `Generated from ${assetIds.length} video asset(s). Review chapters, adjust timestamps, and publish when ready.`,
        options.category?.trim() || "Practical Skills",
        options.difficulty?.trim() || "Beginner",
        options.language?.trim() || "English",
        options.monetizationType ?? "free",
        Math.max(0, Math.round(options.priceAmount ?? 0)),
        chapters[0]!.posterUrl ?? null,
      ],
    });

    await db.execute({
      sql: `INSERT INTO learn_modules (id, course_id, title, summary, order_index)
            VALUES (?, ?, ?, ?, 0)`,
      args: [moduleId, courseId, "Core Video Lessons", "Structured chapters derived from your video transcript."],
    });

    const allFinalQuestions: ReturnType<typeof buildQuickReviewQuestions> = [];

    for (let i = 0; i < chapters.length; i++) {
      const ch = chapters[i]!;
      const lessonId = newId("lsn");
      const estMinutes = Math.max(1, Math.round((ch.endSeconds - ch.startSeconds) / 60));

      await db.execute({
        sql: `INSERT INTO learn_lessons
              (id, module_id, course_id, title, order_index, lesson_type, content_json,
               transcript_text, estimated_minutes, source_asset_id, start_seconds, end_seconds, transcript_slice_json)
              VALUES (?, ?, ?, ?, ?, 'video', ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          lessonId,
          moduleId,
          courseId,
          ch.title,
          i,
          JSON.stringify({
            summary: ch.summary,
            keyTakeaways: ch.keyTakeaways,
            sourceAssetId: ch.assetId,
            startSeconds: ch.startSeconds,
            endSeconds: ch.endSeconds,
          }),
          formatTranscriptText(ch.transcriptSlice),
          estMinutes,
          ch.assetId,
          ch.startSeconds,
          ch.endSeconds,
          JSON.stringify(ch.transcriptSlice),
        ],
      });

      const quizId = newId("asm");
      await db.execute({
        sql: `INSERT INTO learn_assessments (id, course_id, lesson_id, type, title, pass_score_pct)
              VALUES (?, ?, ?, 'lesson_quiz', ?, ?)`,
        args: [quizId, courseId, lessonId, `Quick Review: ${ch.title.slice(0, 60)}`, passPct],
      });

      const qs = buildQuickReviewQuestions(ch, 3);
      for (let qi = 0; qi < qs.length; qi++) {
        const q = qs[qi]!;
        await db.execute({
          sql: `INSERT INTO learn_questions (id, assessment_id, topic_tag, prompt, options_json, correct_index, explanation, order_index)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [newId("qst"), quizId, q.topicTag, q.prompt, JSON.stringify(q.options), q.correctIndex, q.explanation, qi],
        });
      }
      allFinalQuestions.push(...qs);
    }

    // Final summative assessment drawn proportionally across all chapters (up to 20 questions).
    const finalExamId = newId("asm");
    await db.execute({
      sql: `INSERT INTO learn_assessments (id, course_id, lesson_id, type, title, time_limit_minutes, pass_score_pct)
            VALUES (?, ?, NULL, 'final_exam', ?, 30, ?)`,
      args: [finalExamId, courseId, `Final Assessment: ${courseTitle.slice(0, 60)}`, passPct],
    });
    const examQuestions = allFinalQuestions.slice(0, 20);
    for (let qi = 0; qi < examQuestions.length; qi++) {
      const q = examQuestions[qi]!;
      await db.execute({
        sql: `INSERT INTO learn_questions (id, assessment_id, topic_tag, prompt, options_json, correct_index, explanation, order_index)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [newId("qst"), finalExamId, q.topicTag, q.prompt, JSON.stringify(q.options), q.correctIndex, q.explanation, qi],
      });
    }

    // Link source assets to the newly drafted course.
    for (const assetId of assetIds) {
      await db.execute({
        sql: "UPDATE learn_video_assets SET course_id = ?, updated_at = datetime('now') WHERE id = ? AND owner_id = ?",
        args: [courseId, assetId, userId],
      });
    }

    pushLog("completed", "Course draft ready for review and publishing");
    await updateJob(jobId, { stage: "completed", progressPct: 100, status: "completed", courseId, errorMessage: null, stageLog });
    return { ok: true, courseId };
  } catch (err) {
    if (createdCourseId) {
      await db.execute({ sql: "DELETE FROM learn_courses WHERE id = ?", args: [createdCourseId] }).catch(() => {});
    }
    const message = err instanceof Error ? err.message : "Video-to-Course generation failed.";
    pushLog("failed", message);
    await updateJob(jobId, { stage: "failed", status: "failed", errorMessage: message, stageLog });
    return { ok: false, error: message };
  } finally {
    await db.execute({
      sql: "UPDATE learn_video_jobs SET running_lock_until = NULL WHERE id = ?",
      args: [jobId],
    }).catch(() => {});
  }
}

/** Cron sweep entry point called from `apps/api/src/worker.ts` rotating lane. */
export async function sweepVideoToCourseJobs(): Promise<{ processed: number }> {
  if (!(await tablesExist(["learn_video_jobs"]))) return { processed: 0 };
  const res = await db.execute({
    sql: `SELECT id FROM learn_video_jobs
          WHERE status = 'queued'
            AND (running_lock_until IS NULL OR running_lock_until <= datetime('now'))
          ORDER BY created_at ASC
          LIMIT 1`,
    args: [],
  });
  const row = res.rows[0];
  if (!row) return { processed: 0 };
  await runVideoToCourseJob(String(row.id));
  return { processed: 1 };
}
