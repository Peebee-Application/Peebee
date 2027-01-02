import { db } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { hasColumns, tablesExist } from "../lib/schema.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { VIDEO_ADAPTERS } from "../video/adapters/index.js";
import { loadCredentials, PLATFORM } from "../video/credentials.js";
import { getVideoConfig } from "../video/settings.js";
import { isCourseStaff } from "./entitlements.js";
import { LearnStudioError, oneRow } from "./service.js";
import {
  getLearnMediaSettings,
  resolveUploadProvider,
  type LearnMediaProvider,
} from "./media-provider-settings.js";
import {
  loadTranscriptChunks,
  normalizeTranscriptInput,
  saveTranscriptChunks,
  sliceTranscript,
  type TranscriptChunk,
} from "./transcript-chunks.js";

export type LearnVideoAssetRow = {
  id: string;
  owner_id: string;
  course_id: string | null;
  provider: "cloudflare_stream" | "cloudinary" | "youtube_embed";
  provider_asset_id: string;
  access_mode: "public" | "signed_private";
  title: string | null;
  status: "uploading" | "processing" | "transcribing" | "ready" | "failed" | "deleted";
  duration_seconds: number | null;
  file_size_bytes: number;
  width: number | null;
  height: number | null;
  poster_url: string | null;
  hls_url: string | null;
  mp4_url: string | null;
  transcript_r2_key: string | null;
  transcript_status: "pending" | "processing" | "ready" | "failed";
  transcript_language: string | null;
  rights_confirmed: number;
  error_message: string | null;
  environment: "live" | "sandbox";
  created_at: string;
  updated_at: string;
};

export const VIDEO_TO_COURSE_TABLES = [
  "learn_video_assets",
  "learn_video_upload_sessions",
  "learn_video_jobs",
] as const;

export const VIDEO_LESSON_COLUMNS = [
  "source_asset_id",
  "start_seconds",
  "end_seconds",
  "transcript_slice_json",
] as const;

export async function videoToCourseReady(): Promise<boolean> {
  const [tablesOk, colsOk] = await Promise.all([
    tablesExist(VIDEO_TO_COURSE_TABLES),
    hasColumns("learn_lessons", VIDEO_LESSON_COLUMNS),
  ]);
  return tablesOk && colsOk;
}

export async function requireVideoToCourseReady(): Promise<void> {
  if (!(await videoToCourseReady())) {
    throw new LearnStudioError(
      503,
      "migration_pending",
      "Video-to-Course database migration (0386_learn_video_to_course.sql) has not been applied yet.",
    );
  }
}

const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/;

/** Strictly extracts an 11-character YouTube video ID from common URL forms. */
export function parseYouTubeVideoId(rawUrl: string): string | null {
  const input = rawUrl.trim();
  if (!input) return null;
  if (YT_ID_RE.test(input)) return input;
  let parsed: URL;
  try {
    parsed = new URL(input);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  if (host === "youtu.be") {
    const id = parsed.pathname.split("/").filter(Boolean)[0] ?? "";
    return YT_ID_RE.test(id) ? id : null;
  }
  if (host === "youtube.com" || host === "m.youtube.com" || host === "youtube-nocookie.com") {
    const v = parsed.searchParams.get("v");
    if (v && YT_ID_RE.test(v)) return v;
    const segments = parsed.pathname.split("/").filter(Boolean);
    if ((segments[0] === "embed" || segments[0] === "shorts" || segments[0] === "live") && segments[1] && YT_ID_RE.test(segments[1])) {
      return segments[1];
    }
  }
  return null;
}

export async function getLearnVideoAsset(id: string): Promise<LearnVideoAssetRow | null> {
  if (!(await tablesExist(["learn_video_assets"]))) return null;
  const res = await db.execute({
    sql: "SELECT * FROM learn_video_assets WHERE id = ? AND status != 'deleted'",
    args: [id],
  });
  return (res.rows[0] as unknown as LearnVideoAssetRow | undefined) ?? null;
}

/**
 * Starts a direct upload session, permanently locking the chosen provider at time T.
 * Switching `active_media_provider` in Admin afterwards will not abort or corrupt this upload.
 */
export async function createVideoUploadSession(
  userId: string,
  input: {
    title?: string;
    courseId?: string;
    isPaidCourse?: boolean;
    protectedPlayback?: boolean;
    fileSizeBytes?: number;
    maxDurationSeconds?: number;
    rightsConfirmed?: boolean;
  },
) {
  await requireVideoToCourseReady();
  if (input.courseId) {
    const course = await oneRow("SELECT * FROM learn_courses WHERE id = ?", [input.courseId]);
    if (!course || !(await isCourseStaff(course, userId, false))) {
      throw new LearnStudioError(403, "forbidden", "You do not have permission to upload videos to this course.");
    }
  }
  const settings = await getLearnMediaSettings();
  const capSeconds = settings.maxVideoMinutesPerJob * 60;
  const maxDurationSeconds = Math.min(input.maxDurationSeconds ?? capSeconds, capSeconds);

  const resolved = await resolveUploadProvider({
    isPaidCourse: Boolean(input.isPaidCourse),
    protectedPlayback: Boolean(input.protectedPlayback),
  });

  const adapter = VIDEO_ADAPTERS[resolved.provider];
  const upload = await adapter.createUpload(resolved.creds, {
    maxDurationSeconds,
    title: input.title,
    protectedPlayback: resolved.accessMode === "signed_private",
  });

  const assetId = newId("lva");
  const sessionId = newId("lvs");
  const env = await getPlatformEnvironment();

  await db.execute({
    sql: `INSERT INTO learn_video_assets
          (id, owner_id, course_id, provider, provider_asset_id, access_mode, title, status, file_size_bytes, rights_confirmed, environment)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'uploading', ?, ?, ?)`,
    args: [
      assetId,
      userId,
      input.courseId ?? null,
      resolved.provider,
      upload.externalId,
      resolved.accessMode,
      input.title?.slice(0, 120) ?? null,
      Math.max(0, Math.round(input.fileSizeBytes ?? 0)),
      input.rightsConfirmed ? 1 : 0,
      env,
    ],
  });

  await db.execute({
    sql: `INSERT INTO learn_video_upload_sessions (id, asset_id, owner_id, provider, access_mode, status, expires_at)
          VALUES (?, ?, ?, ?, ?, 'active', ?)`,
    args: [sessionId, assetId, userId, resolved.provider, resolved.accessMode, upload.expiresAt],
  });

  return {
    sessionId,
    assetId,
    provider: resolved.provider,
    accessMode: resolved.accessMode,
    usedFallback: resolved.usedFallback,
    upload,
  };
}

/** Syncs provider metadata once the client upload finishes and marks the session completed. */
export async function finalizeVideoAsset(userId: string, assetId: string): Promise<LearnVideoAssetRow> {
  await requireVideoToCourseReady();
  const asset = await getLearnVideoAsset(assetId);
  if (!asset || asset.owner_id !== userId) {
    throw new LearnStudioError(404, "asset_not_found", "Video asset not found.");
  }
  if (asset.provider === "youtube_embed") return asset;

  const creds = await loadCredentials(PLATFORM, asset.provider);
  const adapter = VIDEO_ADAPTERS[asset.provider];
  const info = await adapter.getAsset(creds, asset.provider_asset_id);
  const settings = await getLearnMediaSettings();
  const maxDurationSeconds = settings.maxVideoMinutesPerJob * 60;

  let nextStatus = info.status;
  let nextError = info.error ?? null;
  if (nextStatus === "ready" && info.durationSeconds && info.durationSeconds > maxDurationSeconds) {
    nextStatus = "failed";
    nextError = `Video exceeds the maximum length of ${settings.maxVideoMinutesPerJob} minutes.`;
    await adapter.deleteAsset(creds, asset.provider_asset_id).catch(() => {});
  }

  await db.execute({
    sql: `UPDATE learn_video_assets
          SET status = ?,
              duration_seconds = COALESCE(?, duration_seconds),
              width = COALESCE(?, width),
              height = COALESCE(?, height),
              poster_url = COALESCE(?, poster_url),
              hls_url = COALESCE(?, hls_url),
              mp4_url = COALESCE(?, mp4_url),
              error_message = ?,
              updated_at = datetime('now')
          WHERE id = ?`,
    args: [
      nextStatus,
      info.durationSeconds ?? null,
      info.width ?? null,
      info.height ?? null,
      info.posterUrl ?? null,
      info.hlsUrl ?? null,
      info.mp4Url ?? null,
      nextError,
      assetId,
    ],
  });

  if (nextStatus === "ready" || nextStatus === "processing") {
    await db.execute({
      sql: "UPDATE learn_video_upload_sessions SET status = 'completed' WHERE asset_id = ? AND status = 'active'",
      args: [assetId],
    });
  } else if (nextStatus === "failed") {
    await db.execute({
      sql: "UPDATE learn_video_upload_sessions SET status = 'aborted' WHERE asset_id = ? AND status = 'active'",
      args: [assetId],
    });
  }

  return (await getLearnVideoAsset(assetId))!;
}

/** Registers a YouTube embed-only asset (default-off behind `allow_youtube_curation`). */
export async function registerYouTubeEmbedAsset(
  userId: string,
  input: {
    url: string;
    title?: string;
    durationSeconds?: number;
    transcript?: string;
    transcriptFormat?: "auto" | "vtt" | "srt" | "text";
    language?: string;
    rightsConfirmed?: boolean;
  },
): Promise<{ asset: LearnVideoAssetRow; chunkCount: number }> {
  await requireVideoToCourseReady();
  const settings = await getLearnMediaSettings();
  if (!settings.allowYoutubeCuration) {
    throw new LearnStudioError(403, "youtube_disabled", "YouTube curation is currently disabled by Admin.");
  }

  const videoId = parseYouTubeVideoId(input.url);
  if (!videoId) {
    throw new LearnStudioError(400, "invalid_youtube_url", "Enter a valid YouTube video URL or 11-character video ID.");
  }

  const assetId = newId("lva");
  const env = await getPlatformEnvironment();
  let transcriptR2Key: string | null = null;
  let transcriptStatus: "pending" | "ready" = "pending";
  let chunks: TranscriptChunk[] = [];

  if (input.transcript?.trim()) {
    chunks = normalizeTranscriptInput(input.transcript, input.transcriptFormat ?? "auto", input.durationSeconds);
    if (chunks.length > 0) {
      transcriptR2Key = await saveTranscriptChunks(assetId, chunks);
      transcriptStatus = "ready";
    }
  }

  await db.execute({
    sql: `INSERT INTO learn_video_assets
          (id, owner_id, provider, provider_asset_id, access_mode, title, status, duration_seconds, poster_url,
           transcript_r2_key, transcript_status, transcript_language, rights_confirmed, environment)
          VALUES (?, ?, 'youtube_embed', ?, 'public', ?, 'ready', ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      assetId,
      userId,
      videoId,
      input.title?.slice(0, 120) ?? "YouTube video",
      input.durationSeconds ?? null,
      `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      transcriptR2Key,
      transcriptStatus,
      input.language ?? "en",
      input.rightsConfirmed ? 1 : 0,
      env,
    ],
  });

  return { asset: (await getLearnVideoAsset(assetId))!, chunkCount: chunks.length };
}

/** Attaches `.vtt`, `.srt`, or plain-text transcript to an existing video asset. */
export async function attachAssetTranscript(
  userId: string,
  assetId: string,
  input: { transcript: string; format?: "auto" | "vtt" | "srt" | "text"; language?: string },
): Promise<{ asset: LearnVideoAssetRow; chunkCount: number }> {
  await requireVideoToCourseReady();
  const asset = await getLearnVideoAsset(assetId);
  if (!asset || asset.owner_id !== userId) {
    throw new LearnStudioError(404, "asset_not_found", "Video asset not found.");
  }
  const chunks = normalizeTranscriptInput(input.transcript, input.format ?? "auto", asset.duration_seconds);
  if (!chunks.length) {
    throw new LearnStudioError(400, "empty_transcript", "Could not extract any transcript cues from the submitted text.");
  }
  const r2Key = await saveTranscriptChunks(assetId, chunks);
  await db.execute({
    sql: `UPDATE learn_video_assets
          SET transcript_r2_key = ?, transcript_status = 'ready', transcript_language = COALESCE(?, transcript_language),
              updated_at = datetime('now')
          WHERE id = ?`,
    args: [r2Key, input.language ?? null, assetId],
  });
  return { asset: (await getLearnVideoAsset(assetId))!, chunkCount: chunks.length };
}

export type ResolvedVideoPlayback =
  | {
      kind: "youtube_embed";
      provider: "youtube_embed";
      assetId: string;
      videoId: string;
      posterUrl: string | null;
      startSeconds: number | null;
      endSeconds: number | null;
      transcriptSlice: TranscriptChunk[];
    }
  | {
      kind: "stream";
      provider: LearnMediaProvider;
      assetId: string;
      accessMode: "public" | "signed_private";
      hlsUrl?: string;
      mp4Url?: string;
      posterUrl?: string;
      expiresAt?: string;
      startSeconds: number | null;
      endSeconds: number | null;
      transcriptSlice: TranscriptChunk[];
    };

/**
 * Per-asset playback resolver (Read Path):
 * Always reads `asset.provider` from D1 and delegates to the matching adapter in `apps/api/src/video/`.
 * Never reads `active_media_provider` so switching providers at time T cannot break existing courses.
 */
export async function resolveLessonVideoPlayback(
  assetId: string,
  opts: { cleared: boolean; startSeconds?: number | null; endSeconds?: number | null; ttlSeconds?: number },
): Promise<ResolvedVideoPlayback> {
  const asset = await getLearnVideoAsset(assetId);
  if (!asset) throw new LearnStudioError(404, "asset_not_found", "Video asset not found.");
  if (asset.status !== "ready" && asset.provider !== "youtube_embed") {
    throw new LearnStudioError(409, "video_not_ready", "This video is still being prepared.");
  }

  const startSeconds = typeof opts.startSeconds === "number" && Number.isFinite(opts.startSeconds) ? Math.max(0, opts.startSeconds) : null;
  const endSeconds =
    typeof opts.endSeconds === "number" && Number.isFinite(opts.endSeconds)
      ? Math.max(startSeconds ?? 0, opts.endSeconds)
      : null;

  let transcriptSlice: TranscriptChunk[] = [];
  if (asset.transcript_r2_key) {
    const allChunks = await loadTranscriptChunks(asset.transcript_r2_key);
    transcriptSlice =
      startSeconds !== null && endSeconds !== null
        ? sliceTranscript(allChunks, startSeconds, endSeconds)
        : allChunks;
  }

  if (asset.provider === "youtube_embed") {
    return {
      kind: "youtube_embed",
      provider: "youtube_embed",
      assetId: asset.id,
      videoId: asset.provider_asset_id,
      posterUrl: asset.poster_url,
      startSeconds,
      endSeconds,
      transcriptSlice,
    };
  }

  const signed = asset.access_mode === "signed_private";
  if (signed && !opts.cleared) {
    throw new LearnStudioError(403, "video_locked", "Enroll or purchase this course to watch this lesson.");
  }

  const creds = await loadCredentials(PLATFORM, asset.provider);
  const videoCfg = await getVideoConfig();
  const adapter = VIDEO_ADAPTERS[asset.provider];
  const sources = await adapter.playback(
    creds,
    { externalId: asset.provider_asset_id, hlsUrl: asset.hls_url, mp4Url: asset.mp4_url, posterUrl: asset.poster_url },
    { signed, ttlSeconds: opts.ttlSeconds ?? videoCfg.signedPlaybackTtlSeconds },
  );

  const chapterPoster =
    startSeconds !== null && adapter.thumbnailAt
      ? adapter.thumbnailAt(creds, { externalId: asset.provider_asset_id, posterUrl: asset.poster_url }, startSeconds, { signed })
      : undefined;

  return {
    kind: "stream",
    provider: asset.provider,
    assetId: asset.id,
    accessMode: asset.access_mode,
    hlsUrl: sources.hlsUrl,
    mp4Url: sources.mp4Url,
    posterUrl: chapterPoster ?? sources.posterUrl ?? asset.poster_url ?? undefined,
    expiresAt: sources.expiresAt,
    startSeconds,
    endSeconds,
    transcriptSlice,
  };
}

/** Storage & duration breakdown by provider for Admin cost visibility. */
export async function getLearnVideoStorageStats() {
  if (!(await tablesExist(["learn_video_assets"]))) {
    return { migrationApplied: false, byProvider: [] };
  }
  const res = await db.execute({
    sql: `SELECT provider,
                 COUNT(*) AS asset_count,
                 SUM(CASE WHEN status = 'ready' THEN 1 ELSE 0 END) AS ready_count,
                 COALESCE(SUM(file_size_bytes), 0) AS total_bytes,
                 COALESCE(SUM(duration_seconds), 0) AS total_duration_seconds
          FROM learn_video_assets
          WHERE status != 'deleted'
          GROUP BY provider
          ORDER BY provider ASC`,
    args: [],
  });
  return {
    migrationApplied: true,
    byProvider: res.rows.map((r) => ({
      provider: String(r.provider),
      assetCount: Number(r.asset_count ?? 0),
      readyCount: Number(r.ready_count ?? 0),
      totalBytes: Number(r.total_bytes ?? 0),
      totalDurationSeconds: Number(r.total_duration_seconds ?? 0),
    })),
  };
}
