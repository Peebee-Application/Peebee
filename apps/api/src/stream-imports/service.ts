import { randomUUID } from "node:crypto";
import { db, executeBatch, requireChangedRow } from "../db/client.js";
import { hasTable } from "../lib/schema.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { ChannelsError, requireChannels, type Row } from "../channels/common.js";
import { createPost, getPost } from "../channels/posts.js";
import { getChannelsConfig } from "../channels/settings.js";
import { getAsset, refreshAsset } from "../video/service.js";
import { getVideoConfig } from "../video/settings.js";
import { hasRequiredFields, loadCredentials, PLATFORM } from "../video/credentials.js";
import { cloudinarySignature } from "../video/adapters/cloudinary.js";
import { filterVideos, getStreamImportsConfig, socialUrl, type SearchVideo, type StreamImportsConfig } from "./settings.js";

export async function importsReady() {
  return (await hasTable("stream_bots")) && (await hasTable("stream_import_sources")) && (await hasTable("stream_import_jobs")) && (await hasTable("stream_import_searches")) && (await hasTable("posts")) && (await hasTable("video_assets"));
}
export async function requireImports() {
  if (!(await importsReady())) throw new ChannelsError("imports_unavailable", "Apply the Stream imports migration first.", 503);
}
let socialPlatformsReadyCache: { ready: boolean; checkedAt: number } | null = null;
/** Tests replace the jobs table in place. Production never rolls that migration back. */
export function resetSocialPlatformsReadyCache() {
  socialPlatformsReadyCache = null;
}
export async function socialPlatformsReady() {
  if (socialPlatformsReadyCache && (socialPlatformsReadyCache.ready || Date.now() - socialPlatformsReadyCache.checkedAt < 60_000)) {
    return socialPlatformsReadyCache.ready;
  }
  const row = (await db.execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'stream_import_jobs'")).rows[0];
  const ready = ["'x'", "'instagram'", "'facebook'"].every(p => String(row?.sql ?? "").includes(p));
  socialPlatformsReadyCache = { ready, checkedAt: Date.now() };
  return ready;
}
export async function requireImportPlatform(platform: string) {
  if (!["youtube", "tiktok"].includes(platform) && !(await socialPlatformsReady())) throw new ChannelsError("social_migration_required", "Apply migration 0181_stream_social_platforms.sql before importing this source.", 503);
}
async function runningConfig(scheduled = true) {
  await requireImports();
  const cfg = await getStreamImportsConfig();
  if (scheduled && !cfg.enabled) throw new ChannelsError("imports_paused", "Stream imports are paused.", 503);
  await requireChannels();
  const video = await getVideoConfig();
  if (!video.enabled || !video.platformProviders.includes("cloudinary")) throw new ChannelsError("cloudinary_disabled", "Enable platform Cloudinary video in Video & ads.", 503);
  return { ...cfg, maxDurationSeconds: Math.min(cfg.maxDurationSeconds, video.maxDurationSeconds) };
}
export const BOT_PERSONAS = [
  ["nakato-namusoke", "Nakato Namusoke", "woman", "Food and local markets"],
  ["achen-akello", "Achen Akello", "woman", "Fashion and creativity"],
  ["ainomugisha-atwine", "Ainomugisha Atwine", "woman", "Travel around Uganda"],
  ["namutebi-nambasa", "Namutebi Nambasa", "woman", "Learning and practical skills"],
  ["kato-ssemakula", "Kato Ssemakula", "man", "Football and sports"],
  ["okello-ocen", "Okello Ocen", "man", "Music and entertainment"],
  ["mugisha-tumusiime", "Mugisha Tumusiime", "man", "Technology and business"],
  ["waiswa-musoke", "Waiswa Musoke", "man", "Farming and everyday tips"],
] as const;

/** Explicit admin action, repeatable. No login identifier, password or fabricated engagement. */
export async function seedBots() {
  await requireImports();
  const env = await getPlatformEnvironment();
  for (const [handle, name, gender, category] of BOT_PERSONAS) {
    const id = `stream_bot_${env}_${handle}`;
    const channelId = `stream_channel_${env}_${handle}`;
    await executeBatch([
      { sql: "INSERT OR IGNORE INTO users (id, name, password_hash, role) VALUES (?, ?, '!automated-account-no-login', 'customer')", args: [id, name] },
      { sql: "INSERT OR IGNORE INTO channels (id, owner_id, handle, display_name, bio, category, environment) VALUES (?, ?, ?, ?, ?, ?, ?)", args: [channelId, id, `peebee-${handle}${env === "sandbox" ? "-sandbox" : ""}`, `${name} · Peebee bot`, `Peebee-managed automated curator. ${category}. Original creators credited on imported videos.`, category, env] },
      { sql: "INSERT OR IGNORE INTO stream_bots (user_id, channel_id, gender, category, environment) VALUES (?, ?, ?, ?, ?)", args: [id, channelId, gender, category, env] },
    ]);
  }
}
export async function botRows() {
  if (!(await importsReady())) return [];
  return (await db.execute({ sql: "SELECT b.*, u.name, c.handle, c.display_name FROM stream_bots b JOIN users u ON u.id = b.user_id JOIN channels c ON c.id = b.channel_id WHERE b.environment = ? ORDER BY u.name", args: [await getPlatformEnvironment()] })).rows;
}
export async function jobRows() {
  if (!(await importsReady())) return [];
  return (await db.execute({ sql: "SELECT id, original_url, title, creator, bot_id, asset_id, post_id, status, attempts, error, created_at FROM stream_import_jobs WHERE environment = ? ORDER BY created_at DESC LIMIT 100", args: [await getPlatformEnvironment()] })).rows;
}

async function activeBot(botId: string, env: string) {
  return (await db.execute({ sql: "SELECT b.* FROM stream_bots b JOIN users u ON u.id = b.user_id JOIN channels c ON c.id = b.channel_id WHERE b.user_id = ? AND b.environment = ? AND b.active = 1 AND u.status = 'active' AND c.status = 'active'", args: [botId, env] })).rows[0];
}
function sourceFor(cfg: StreamImportsConfig, job: Row) {
  if (job.source_id === "manual") return true;
  return cfg.enabled && cfg.sources.find(s => s.enabled && s.id === job.source_id && s.botId === job.bot_id && sourceReference(s) === job.source_url);
}
export const sourceReference = (s: StreamImportsConfig["sources"][number]) => s.query ? `search:${s.platform}:${s.query}:${JSON.stringify(s.filters)}` : s.url;

/** DB leases coordinate cron processes; only small JSON and upload signatures pass through Workers. */
export async function nextWork() {
  const cfg = await runningConfig(false);
  const env = await getPlatformEnvironment();
  // Interactive searches take priority; they work even when unattended rules are off.
  const searchToken = randomUUID();
  const search = (await db.execute({ sql: "UPDATE stream_import_searches SET status = 'running', lease_token = ?, lease_until = datetime('now', ?) WHERE id = (SELECT id FROM stream_import_searches WHERE environment = ? AND (status = 'queued' OR (status = 'running' AND lease_until < datetime('now'))) ORDER BY created_at LIMIT 1) RETURNING id, query, platform", args: [searchToken, `+${cfg.leaseMinutes} minutes`, env] })).rows[0];
  if (search) return { kind: "search", search, leaseToken: searchToken, config: cfg };
  const activeSources = cfg.sources.filter(s => cfg.enabled && s.enabled).map(s => ({ id: s.id, reference: sourceReference(s), botId: s.botId }));
  const jobs = (await db.execute({ sql: `SELECT j.* FROM stream_import_jobs j JOIN stream_bots b ON b.user_id = j.bot_id AND b.active = 1
    WHERE j.environment = ? AND ((j.status = 'queued' AND j.next_attempt_at <= datetime('now')) OR (j.status = 'running' AND j.lease_until < datetime('now')))
    AND (j.source_id = 'manual' OR EXISTS (SELECT 1 FROM json_each(?) s WHERE json_extract(s.value, '$.id') = j.source_id AND json_extract(s.value, '$.reference') = j.source_url AND json_extract(s.value, '$.botId') = j.bot_id))
    ORDER BY j.created_at LIMIT 100`, args: [env, JSON.stringify(activeSources)] })).rows;
  for (const job of jobs) {
    if (!sourceFor(cfg, job) || !(await activeBot(String(job.bot_id), env))) continue;
    if (Number(job.attempts) >= cfg.maxAttempts) {
      await db.execute({ sql: "UPDATE stream_import_jobs SET status = 'failed', error = 'Attempt limit reached', updated_at = datetime('now') WHERE id = ? AND (lease_until IS NULL OR lease_until < datetime('now'))", args: [job.id] });
      continue;
    }
    // Reserve a daily slot with the claim itself, preventing concurrent cron processes exceeding it.
    const token = randomUUID();
    const claimed = await db.execute({
      sql: `UPDATE stream_import_jobs SET status = 'running', attempts = attempts + 1, lease_token = ?, lease_until = datetime('now', ?), updated_at = datetime('now')
        WHERE id = ? AND ((status = 'queued' AND next_attempt_at <= datetime('now')) OR (status = 'running' AND lease_until < datetime('now')))
        AND (SELECT COUNT(*) FROM stream_import_jobs WHERE bot_id = ? AND environment = ? AND id != ? AND ((status = 'complete' AND updated_at >= datetime('now', '-1 day')) OR (status = 'running' AND lease_until >= datetime('now')))) < ?`,
      args: [token, `+${cfg.leaseMinutes} minutes`, job.id, job.bot_id, env, job.id, cfg.maxVideosPerBotPerDay],
    });
    if (!claimed.rowsAffected) continue;
    try {
      const upload = await prepareUpload(String(job.id), String(job.bot_id), String(job.title), env, Number(job.attempts) > 0);
      return { kind: "video", jobId: job.id, leaseToken: token, url: job.original_url, upload, config: cfg };
    } catch (error) {
      await failJob(String(job.id), token);
      throw error;
    }
  }
  for (const source of cfg.sources.filter(s => cfg.enabled && s.enabled)) {
    if (!(await activeBot(source.botId, env))) continue;
    await db.execute({ sql: "INSERT OR IGNORE INTO stream_import_sources (id, environment) VALUES (?, ?)", args: [source.id, env] });
    const token = randomUUID();
    const claimed = await db.execute({ sql: "UPDATE stream_import_sources SET lease_token = ?, lease_until = datetime('now', ?) WHERE id = ? AND environment = ? AND next_check_at <= datetime('now') AND (lease_until IS NULL OR lease_until < datetime('now'))", args: [token, `+${cfg.leaseMinutes} minutes`, source.id, env] });
    if (claimed.rowsAffected) return { kind: "discover", source, sourceReference: sourceReference(source), leaseToken: token, config: cfg };
  }
  return { kind: "idle", config: cfg };
}

async function prepareUpload(jobId: string, botId: string, title: string, environment: string, retry: boolean) {
  const creds = await loadCredentials(PLATFORM, "cloudinary");
  if (!hasRequiredFields("cloudinary", creds)) throw new ChannelsError("cloudinary_not_configured", "Set platform Cloudinary credentials in Video & ads.", 503);
  const assetId = `vid_${jobId}`;
  const publicId = `peebee/stream-imports/${environment}/${jobId}`;
  await executeBatch([
    { sql: "INSERT OR IGNORE INTO video_assets (id, owner_id, provider, source, external_id, title, status, environment) VALUES (?, ?, 'cloudinary', 'platform', ?, ?, 'uploading', ?)", args: [assetId, botId, publicId, title.slice(0, 120), environment] },
    { sql: "UPDATE stream_import_jobs SET asset_id = ? WHERE id = ?", args: [assetId, jobId] },
  ]);
  // A transfer may have succeeded even if its completion callback was lost.
  const existing = retry ? await getAsset(assetId) : null;
  const alreadyUploaded = existing ? (await refreshAsset(existing)).status === "ready" : false;
  const params = { public_id: publicId, timestamp: String(Math.floor(Date.now() / 1000)), overwrite: "false" };
  return { url: `https://api.cloudinary.com/v1_1/${encodeURIComponent(creds.cloudName!)}/video/upload`, publicId, alreadyUploaded, fields: { ...params, api_key: creds.apiKey!, signature: cloudinarySignature(params, creds.apiSecret!) } };
}

export type DiscoveredVideo = SearchVideo;
export async function discoveryResult(sourceId: string, token: string, videos: DiscoveredVideo[], failed: boolean, reference?: string) {
  const cfg = await runningConfig();
  const env = await getPlatformEnvironment();
  const source = cfg.sources.find(s => s.id === sourceId && s.enabled);
  if (!source || !(await activeBot(source.botId, env))) throw new ChannelsError("source_paused", "Source is no longer active.", 409);
  if ((source.query || reference) && reference !== sourceReference(source)) throw new ChannelsError("source_changed", "Search rule changed while discovery was running.", 409);
  const state = (await db.execute({ sql: "SELECT id FROM stream_import_sources WHERE id = ? AND environment = ? AND lease_token = ? AND lease_until >= datetime('now')", args: [sourceId, env, token] })).rows[0];
  if (!state) throw new ChannelsError("lease_expired", "Discovery lease expired.", 409);
  await requireImportPlatform(source.query ? source.platform : socialUrl(source.url)!.platform);
  // Check and consume the lease in the same transaction as inserting discovered videos.
  const statements = [
    { sql: "UPDATE stream_import_sources SET next_check_at = datetime('now', ?), lease_token = NULL, lease_until = NULL, last_error = ? WHERE id = ? AND environment = ? AND lease_token = ? AND lease_until >= datetime('now')", args: [`+${failed ? cfg.retryMinutes : source.query ? source.intervalMinutes : cfg.checkIntervalMinutes} minutes`, failed ? "Discovery failed; check downloader logs." : null, sourceId, env, token] },
    requireChangedRow,
  ];
  const prior = source.query ? (await db.execute({ sql: "SELECT platform, external_id FROM stream_import_jobs WHERE platform = ? AND external_id IN (SELECT value FROM json_each(?)) AND environment = ?", args: [source.platform, JSON.stringify(videos.map(v => socialUrl(v.url, true)?.id).filter(Boolean)), env] })).rows : [];
  const known = new Set(prior.map(r => `${r.platform}:${r.external_id}`));
  const candidates = source.query ? filterVideos(videos, source.filters).filter(v => { const parsed = socialUrl(v.url, true); return parsed && !known.has(`${parsed.platform}:${parsed.id}`); }).slice(0, source.selectCount) : videos;
  for (const video of failed ? [] : candidates.slice(0, cfg.discoveryLimit)) {
    const parsed = socialUrl(video.url, true);
    if (!parsed || parsed.platform !== (source.query ? source.platform : socialUrl(source.url)?.platform)) continue;
    statements.push({ sql: "INSERT OR IGNORE INTO stream_import_jobs (id, source_id, source_url, platform, external_id, original_url, title, creator, bot_id, environment) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", args: [`imp_${randomUUID()}`, source.id, sourceReference(source), parsed.platform, parsed.id, parsed.url, video.title.slice(0, 300), video.creator.slice(0, 160), source.botId, env] });
  }
  await executeBatch(statements);
}

const TRANSFER_ERRORS: Record<string, string> = {
  source_verification_required: "The video site asked for a browser check, so the download was blocked.",
  source_login_required: "The video site requires a sign-in, so the download was blocked.",
  source_certificate_error: "The download failed its certificate check.",
  format_unavailable: "No video format fit the size and resolution limits.",
  source_unavailable: "The video could not be downloaded from its source.",
  duration_limit: "The video is longer than the configured limit.",
  size_limit: "The video is larger than the configured limit.",
  resolution_limit: "The video is taller than the configured resolution limit.",
  invalid_media: "The downloaded file was not a valid video.",
  skipped: "The downloader skipped this video.",
  timeout: "The download or upload timed out.",
  upload_rejected: "Cloudinary rejected the upload.",
  media_tools: "The downloader could not find ffmpeg or curl.",
};
const MISSED_RUNNER_ERROR = "The downloader did not pick this import up before its retry limit. Use Retry import once the hosted runner is connected.";
const UNFINISHED_RETRY_ERROR = "The download failed, and the downloader did not finish its remaining retries.";
const PAUSED_BOT_ERROR = "This bot account is paused, so the import is waiting.";
const PAUSED_SOURCE_ERROR = "This import is waiting because its source assignment changed.";
const DAILY_LIMIT_ERROR = "Waiting for this bot's daily import limit to reset.";
const WAITING_ERRORS = new Set([PAUSED_BOT_ERROR, PAUSED_SOURCE_ERROR, DAILY_LIMIT_ERROR]);

/** Runner reason codes only. Unknown text stays a generic message so logs cannot land in Admin. */
export function describeTransferFailure(reason?: string) {
  const code = reason?.trim() ?? "";
  return TRANSFER_ERRORS[code] ?? "Transfer failed. The downloader could not save this video.";
}

function pastRetryBudget(nextAttemptAt: unknown, attempts: number, cfg: { maxAttempts: number; retryMinutes: number }) {
  const due = Date.parse(`${String(nextAttemptAt).replace(" ", "T")}Z`);
  if (!Number.isFinite(due)) return false;
  return Date.now() >= due + Math.max(0, cfg.maxAttempts - attempts) * cfg.retryMinutes * 60_000;
}

/**
 * The hosted runner is the only process that downloads and uploads. When it
 * never calls back, due jobs would stay queued at 0 attempts. This sweep marks
 * the ones that have used up their Admin retry window as failed, and explains
 * jobs the runner is correctly leaving alone.
 */
export async function sweepImportQueue() {
  if (!(await importsReady())) return { due: 0, failed: 0 };
  const cfg = await getStreamImportsConfig();
  const env = await getPlatformEnvironment();
  const sources = JSON.stringify(cfg.sources.filter(s => cfg.enabled && s.enabled).map(s => ({ id: s.id, reference: sourceReference(s), botId: s.botId })));
  const rows = (await db.execute({
    sql: `SELECT j.id, j.attempts, j.error, j.next_attempt_at,
      EXISTS (SELECT 1 FROM stream_bots b JOIN users u ON u.id = b.user_id JOIN channels c ON c.id = b.channel_id WHERE b.user_id = j.bot_id AND b.environment = j.environment AND b.active = 1 AND u.status = 'active' AND c.status = 'active') AS bot_active,
      (j.source_id = 'manual' OR EXISTS (SELECT 1 FROM json_each(?) s WHERE json_extract(s.value, '$.id') = j.source_id AND json_extract(s.value, '$.reference') = j.source_url AND json_extract(s.value, '$.botId') = j.bot_id)) AS source_active,
      (SELECT COUNT(*) FROM stream_import_jobs d WHERE d.bot_id = j.bot_id AND d.environment = j.environment AND d.id != j.id AND ((d.status = 'complete' AND d.updated_at >= datetime('now', '-1 day')) OR (d.status = 'running' AND d.lease_until >= datetime('now')))) AS busy
      FROM stream_import_jobs j
      WHERE j.environment = ? AND ((j.status = 'queued' AND j.next_attempt_at <= datetime('now')) OR (j.status = 'running' AND (j.lease_until IS NULL OR j.lease_until < datetime('now'))))
      ORDER BY j.created_at LIMIT 100`,
    args: [sources, env],
  })).rows;
  let due = 0;
  let failed = 0;
  for (const row of rows) {
    const attempts = Number(row.attempts);
    const botActive = Number(row.bot_active) === 1;
    const sourceActive = Number(row.source_active) === 1;
    const overCap = Number(row.busy) >= cfg.maxVideosPerBotPerDay;
    if (botActive && sourceActive && !overCap) {
      if (!pastRetryBudget(row.next_attempt_at, attempts, cfg)) {
        due += 1;
        continue;
      }
      const error = attempts > 0 && row.error && !WAITING_ERRORS.has(String(row.error)) && String(row.error) !== "Transfer failed; check downloader logs."
        ? String(row.error)
        : attempts > 0 ? UNFINISHED_RETRY_ERROR : MISSED_RUNNER_ERROR;
      const changed = await db.execute({
        sql: "UPDATE stream_import_jobs SET status = 'failed', error = ?, lease_until = NULL, updated_at = datetime('now') WHERE id = ? AND environment = ? AND ((status = 'queued' AND next_attempt_at <= datetime('now')) OR (status = 'running' AND (lease_until IS NULL OR lease_until < datetime('now'))))",
        args: [error, row.id, env],
      });
      failed += changed.rowsAffected ?? 0;
      continue;
    }
    const waiting = !botActive ? PAUSED_BOT_ERROR : !sourceActive ? PAUSED_SOURCE_ERROR : DAILY_LIMIT_ERROR;
    if (row.error === waiting || (row.error && !WAITING_ERRORS.has(String(row.error)))) continue;
    await db.execute({ sql: "UPDATE stream_import_jobs SET error = ?, updated_at = datetime('now') WHERE id = ? AND environment = ? AND status IN ('queued', 'running')", args: [waiting, row.id, env] });
  }
  return { due, failed };
}

export async function finishJob(jobId: string, token: string) {
  const cfg = await runningConfig(false);
  const env = await getPlatformEnvironment();
  const job = (await db.execute({ sql: "SELECT * FROM stream_import_jobs WHERE id = ? AND environment = ?", args: [jobId, env] })).rows[0];
  if (!job) throw new ChannelsError("not_found", "Import not found.", 404);
  if (job.status === "complete") return { postId: job.post_id };
  if (job.status !== "running" || job.lease_token !== token || String(job.lease_until) < new Date().toISOString().slice(0, 19).replace("T", " ")) throw new ChannelsError("lease_expired", "Import lease expired.", 409);
  const bot = await activeBot(String(job.bot_id), env);
  if (!bot || !sourceFor(cfg, job)) throw new ChannelsError("source_paused", "Bot or source is no longer active.", 409);
  let asset = await getAsset(String(job.asset_id));
  if (asset) asset = await refreshAsset(asset);
  if (!asset || asset.status !== "ready" || asset.provider !== "cloudinary" || asset.owner_id !== job.bot_id) throw new ChannelsError("video_not_ready", "Cloudinary upload is not ready yet.", 409);
  if (!asset.duration_seconds || asset.duration_seconds > cfg.maxDurationSeconds) throw new ChannelsError("video_too_long", "Imported video exceeds the configured duration.", 400);
  const postId = `pst_${jobId}`;
  const channelCfg = await getChannelsConfig();
  const credit = cfg.includeSourceCredit ? `\nVideo by ${job.creator || "original creator"}: ${job.original_url}` : "";
  const caption = `${String(job.title).slice(0, Math.max(0, channelCfg.publishing.maxCaptionChars - credit.length))}${credit}`.slice(0, channelCfg.publishing.maxCaptionChars);
  let post = await getPost(postId);
  if (!post) post = await createPost({ sub: String(job.bot_id), role: "customer" }, { publisherType: "channel", publisherId: String(bot.channel_id), type: "video", videoAssetId: asset.id, caption, toSpotlight: true, toChannel: true, publish: true }, { postId, forceReview: cfg.reviewRequired });
  await db.execute({ sql: "UPDATE stream_import_jobs SET status = 'complete', post_id = ?, error = NULL, lease_until = NULL, updated_at = datetime('now') WHERE id = ? AND lease_token = ? AND status = 'running'", args: [post.id, jobId, token] });
  return { postId: post.id, status: post.status };
}
export async function failJob(jobId: string, token: string, reason?: string) {
  const cfg = await getStreamImportsConfig();
  await db.execute({ sql: "UPDATE stream_import_jobs SET status = CASE WHEN attempts >= ? THEN 'failed' ELSE 'queued' END, next_attempt_at = datetime('now', ?), error = ?, lease_until = NULL, updated_at = datetime('now') WHERE id = ? AND environment = ? AND lease_token = ? AND status = 'running'", args: [cfg.maxAttempts, `+${cfg.retryMinutes} minutes`, describeTransferFailure(reason), jobId, await getPlatformEnvironment(), token] });
}
