import { randomUUID } from "node:crypto";
import { db, executeBatch } from "../db/client.js";
import { ChannelsError } from "../channels/common.js";
import { getPlatformEnvironment, getRawSetting, setRawSetting } from "../lib/settings.js";
import { parsePublicHttpsUrl } from "../video/url-guard.js";
import { filterVideos, getStreamImportsConfig, socialUrl, type ImportPlatform, type SearchFilters, type SearchVideo } from "./settings.js";
import { requireImports, requireImportPlatform } from "./service.js";
import { interactiveSearch } from "./interactive.js";

const RUNNER_WAKE_KEY = "stream_imports_runner_wake_at";
const RUNNER_WAKE_COOLDOWN_MS = 4 * 60 * 1000;

/** Wake the hosted worker. Without a dispatch token, the scheduled runner picks up queued work. */
export async function wakeRunner() {
  const token = process.env.STREAM_IMPORT_GITHUB_TOKEN?.trim();
  const repo = process.env.STREAM_IMPORT_GITHUB_REPOSITORY ?? "Peebee-Application/Peebee";
  if (!token || !/^[\w.-]+\/[\w.-]+$/.test(repo)) return false;
  try {
    const response = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/stream-importer.yml/dispatches`, { method: "POST", redirect: "manual", signal: AbortSignal.timeout(10000), headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "Peebee-Stream-Importer", "Content-Type": "application/json" }, body: JSON.stringify({ ref: "main" }) });
    return response.ok;
  } catch { return false; }
}

/** Cron nudge. Explicit publish and retry call wakeRunner directly so a click is never cooled down. */
export async function nudgeImporter() {
  if (!process.env.STREAM_IMPORT_GITHUB_TOKEN?.trim()) return false;
  const last = await getRawSetting(RUNNER_WAKE_KEY);
  const lastMs = last ? Date.parse(last) : Number.NaN;
  if (Number.isFinite(lastMs) && Date.now() - lastMs < RUNNER_WAKE_COOLDOWN_MS) return false;
  const dispatched = await wakeRunner();
  if (dispatched) await setRawSetting(RUNNER_WAKE_KEY, new Date().toISOString());
  return dispatched;
}
export async function queueSearch(query: string, platform: ImportPlatform, actorId: string) {
  await requireImports();
  await requireImportPlatform(platform);
  const env = await getPlatformEnvironment();
  const config = await getStreamImportsConfig();
  if (config.searchMode === "interactive") {
    const id = `search_${randomUUID()}`;
    const token = randomUUID();
    await executeBatch([
      { sql: "UPDATE stream_import_searches SET status = 'failed', error = 'Replaced by a new search.', lease_token = NULL, lease_until = NULL WHERE created_by = ? AND environment = ? AND status IN ('queued', 'running')", args: [actorId, env] },
      { sql: "INSERT INTO stream_import_searches (id, query, platform, created_by, environment, status, lease_token, lease_until) VALUES (?, ?, ?, ?, ?, 'running', ?, datetime('now', ?))", args: [id, query, platform, actorId, env, token, `+${config.searchTimeoutSeconds + 5} seconds`] },
    ]);
    try {
      const results = await interactiveSearch(query, platform, config);
      await searchResult(id, token, results, null);
      return { searchId: id, query, platform, dispatched: true, status: "complete", results };
    } catch (error) {
      const message = error instanceof ChannelsError ? error.clientMessage : "Search failed. Please try again.";
      await db.execute({ sql: "UPDATE stream_import_searches SET status = 'failed', error = ?, lease_until = NULL WHERE id = ? AND environment = ? AND lease_token = ?", args: [message, id, env, token] });
      throw error;
    }
  }
  const pending = (await db.execute({ sql: "SELECT id, query, platform FROM stream_import_searches WHERE created_by = ? AND environment = ? AND (status = 'queued' OR (status = 'running' AND lease_until > datetime('now'))) LIMIT 1", args: [actorId, env] })).rows[0];
  if (pending) return { searchId: String(pending.id), query: String(pending.query), platform: String(pending.platform), dispatched: false };
  const id = `search_${randomUUID()}`;
  await db.execute({ sql: "INSERT INTO stream_import_searches (id, query, platform, created_by, environment) VALUES (?, ?, ?, ?, ?)", args: [id, query, platform, actorId, env] });
  return { searchId: id, query, platform, dispatched: await wakeRunner() };
}
export async function searchResult(id: string, token: string, videos: SearchVideo[], error: string | null) {
  const valid = videos.filter(v => socialUrl(v.url, true)).map(v => ({
    ...v,
    url: socialUrl(v.url, true)!.url,
    thumbnail: v.thumbnail ? parsePublicHttpsUrl(v.thumbnail)?.toString() ?? null : null,
  }));
  const updated = await db.execute({ sql: "UPDATE stream_import_searches SET status = ?, results_json = ?, error = ?, lease_until = NULL WHERE id = ? AND environment = ? AND status = 'running' AND lease_token = ? AND lease_until >= datetime('now')", args: [error ? "failed" : "complete", JSON.stringify(valid), error, id, await getPlatformEnvironment(), token] });
  if (!updated.rowsAffected) throw new ChannelsError("lease_expired", "Search lease expired.", 409);
}
export async function enqueueSelection(searchId: string, urls: string[], botId: string, filters: SearchFilters) {
  await requireImports();
  const env = await getPlatformEnvironment();
  const bot = (await db.execute({ sql: "SELECT b.user_id FROM stream_bots b JOIN users u ON u.id = b.user_id JOIN channels c ON c.id = b.channel_id WHERE b.user_id = ? AND b.environment = ? AND b.active = 1 AND u.status = 'active' AND c.status = 'active'", args: [botId, env] })).rows[0];
  if (!bot) throw new ChannelsError("bot_unavailable", "Choose an active bot account.", 400);
  const search = (await db.execute({ sql: "SELECT results_json FROM stream_import_searches WHERE id = ? AND environment = ? AND status = 'complete'", args: [searchId, env] })).rows[0];
  if (!search) throw new ChannelsError("search_not_ready", "Search results are not ready.", 409);
  const results = filterVideos(JSON.parse(String(search.results_json)) as SearchVideo[], filters).filter(v => urls.includes(v.url));
  if (!results.length) throw new ChannelsError("no_selection", "Select videos matching the current filters.", 400);
  for (const platform of new Set(results.map(v => socialUrl(v.url, true)!.platform))) await requireImportPlatform(platform);
  const counts = await executeBatch(results.map(video => {
    const parsed = socialUrl(video.url, true)!;
    return { sql: "INSERT OR IGNORE INTO stream_import_jobs (id, source_id, source_url, platform, external_id, original_url, title, creator, bot_id, environment) VALUES (?, 'manual', ?, ?, ?, ?, ?, ?, ?, ?)", args: [`imp_${randomUUID()}`, searchId, parsed.platform, parsed.id, parsed.url, video.title, video.creator, botId, env] };
  }));
  return { queued: counts.reduce((a, b) => a + b, 0), duplicates: results.length - counts.reduce((a, b) => a + b, 0), dispatched: await wakeRunner() };
}
