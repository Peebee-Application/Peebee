import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { splitSqlStatements } from "../db/split-sql.js";
import { randomUUID } from "node:crypto";
import { setup } from "../channels/test-harness.js";
import { setSetting } from "../lib/settings.js";
import { socialUrl, streamImportsSchema } from "./settings.js";
import { describeTransferFailure, resetSocialPlatformsReadyCache, sweepImportQueue } from "./service.js";
import { nudgeImporter } from "./search.js";
import { recordView } from "../channels/rewards.js";
import { getPost } from "../channels/posts.js";
import { resetSchemaCache } from "../lib/schema.js";

test("imports: URL allowlist rejects credentials, redirects, alternate hosts and playlists as video jobs", () => {
  assert.equal(socialUrl("https://www.youtube.com/shorts/abcdefghijk")?.url, "https://www.youtube.com/watch?v=abcdefghijk");
  assert.equal(socialUrl("https://www.tiktok.com/@creator/video/12345")?.id, "12345");
  for (const url of ["http://youtube.com/watch?v=abcdefghijk", "https://youtube.com.evil.test/watch?v=abcdefghijk", "https://x@youtube.com/watch?v=abcdefghijk", "https://youtube.com:444/watch?v=abcdefghijk", "https://127.0.0.1/a", "https://vm.tiktok.com/redirect"]) assert.equal(socialUrl(url), null, url);
  assert.equal(socialUrl("https://www.youtube.com/playlist?list=test", true), null);
  assert.equal(streamImportsSchema.safeParse({ leaseMinutes: 2 }).success, false);
  assert.equal(streamImportsSchema.parse({}).enabled, false);
});

async function world() {
  const t = await setup();
  const admin = await t.mkUser("imports_admin", "admin");
  const user = await t.mkUser("imports_user");
  await t.configure(admin, { enabled: true, publishing: { publishers: ["channel"] }, moderation: { mode: "after", reviewFirstPosts: 0 }, rewards: { enabled: true, qualifiedViewSeconds: 1 } });
  await setSetting("video_config", JSON.stringify({ enabled: true, platformProviders: ["cloudinary"], maxDurationSeconds: 600 }));
  process.env.STREAM_IMPORT_RUNNER_TOKEN = "test-runner-secret";
  process.env.CLOUDINARY_CLOUD_NAME = "test-cloud";
  process.env.CLOUDINARY_API_KEY = "test-key";
  process.env.CLOUDINARY_API_SECRET = "test-secret";
  const runner = (path: string, body: unknown = {}) => t.call(`/internal/stream-imports/${path}`, { token: "test-runner-secret", body });
  const seeded = await t.call("/admin/stream-imports/bots", { token: admin, body: {} });
  assert.equal(seeded.status, 200, seeded.text);
  assert.equal(seeded.json.bots.length, 8);
  const bot = seeded.json.bots[0];
  const source = { id: "youtube-food", botId: bot.user_id, url: "https://www.youtube.com/@food/shorts", enabled: true };
  const config = streamImportsSchema.parse({ enabled: true, searchMode: "runner", sources: [source] });
  const save = (patch: object) => t.call("/admin/settings/stream-imports", { token: admin, method: "PUT", body: { ...config, ...patch } });
  assert.equal((await save({})).status, 200);
  async function discover() {
    const work = await runner("next");
    assert.equal(work.json.kind, "discover", work.text);
    return runner(`sources/${source.id}/result`, { leaseToken: work.json.leaseToken, videos: [{ url: "https://www.youtube.com/shorts/abcdefghijk", title: "Cooking in Uganda", creator: "Original chef" }] });
  }
  return { ...t, admin, user, bot, source, config, runner, save, discover };
}

test("imports: restricted admin settings, idempotent bot creation, missing migration, disabled switch and runner authentication", async () => {
  const w = await world();
  assert.equal((await w.call("/admin/stream-imports", { token: w.user })).status, 403);
  assert.equal((await w.call("/admin/settings/stream-imports", { token: w.user, method: "PUT", body: {} })).status, 403);
  assert.equal((await w.call("/internal/stream-imports/next", { token: "wrong", body: {} })).status, 401);
  const again = await w.call("/admin/stream-imports/bots", { token: w.admin, body: {} });
  assert.equal(again.json.bots.length, 8);
  assert.equal(again.json.bots.filter((b: { gender: string }) => b.gender === "woman").length, 4);
  const identities = (await w.client.execute("SELECT phone, email, password_hash FROM users WHERE id LIKE 'stream_bot_%'")).rows;
  assert.ok(identities.every(u => u.phone === null && u.email === null && u.password_hash === "!automated-account-no-login"));
  assert.equal((await w.save({ maxVideosPerBotPerDay: 0 })).status, 400);
  await w.save({ enabled: false });
  assert.equal((await w.runner("next")).json.kind, "idle");
  await w.client.execute("DROP TABLE stream_import_jobs");
  resetSchemaCache();
  const missing = await w.call("/admin/stream-imports", { token: w.admin });
  assert.equal(missing.status, 200);
  assert.equal(missing.json.migrationApplied, false);
});

test("imports: interactive search, immediate filters, multiple selection and saved-search auto-selection", async () => {
  const w = await world();
  await w.save({ enabled: false });
  const query = await w.call("/admin/stream-imports/search", { token: w.admin, body: { query: "Ugandan food", platform: "youtube" } });
  assert.equal(query.status, 200, query.text);
  const resumed = await w.call("/admin/stream-imports/search", { token: w.admin, body: { query: "a different query", platform: "youtube" } });
  assert.equal(resumed.json.searchId, query.json.searchId, "reloading can reconnect to an already queued search");
  assert.equal(resumed.json.query, "Ugandan food");
  const task = await w.runner("next");
  assert.equal(task.json.kind, "search");
  const videos = ["abcdefghijk", "bcdefghijkl", "cdefghijklm"].map((id, i) => ({ url: `https://www.youtube.com/watch?v=${id}`, title: `Food ${i}`, creator: "Chef", duration: 30, views: (i + 1) * 100, width: 405, height: 720, timestamp: Date.now() / 1000, thumbnail: null }));
  assert.equal((await w.runner(`searches/${query.json.searchId}/result`, { leaseToken: task.json.leaseToken, videos })).status, 200);
  const found = await w.call(`/admin/stream-imports/search/${query.json.searchId}`, { token: w.admin });
  assert.equal(found.json.results.length, 3);
  const filters = { maxDurationSeconds: 60, minViews: 150, maxAgeDays: 7, verticalOnly: true, excludeKeywords: "", sort: "views" };
  const selection = await w.call("/admin/stream-imports/publish", { token: w.admin, body: { searchId: query.json.searchId, urls: videos.map(v => v.url).concat("https://www.youtube.com/watch?v=zzzzzzzzzzz"), botId: w.bot.user_id, filters } });
  assert.equal(selection.status, 200, selection.text);
  assert.equal(selection.json.queued, 2);
  assert.equal((await w.runner("next")).json.kind, "video", "manual work runs while unattended imports are off");
  await w.client.execute("UPDATE stream_import_jobs SET status = 'complete'");
  const rule = { ...w.source, id: "food-search", url: "", query: "Ugandan food", platform: "youtube", filters, selectCount: 1, intervalMinutes: 60 };
  await w.save({ sources: [rule] });
  const discovery = await w.runner("next");
  assert.equal(discovery.json.kind, "discover");
  const fresh = { ...videos[0]!, url: "https://www.youtube.com/watch?v=defghijklmn", views: 500 };
  await w.runner(`sources/${rule.id}/result`, { leaseToken: discovery.json.leaseToken, sourceReference: discovery.json.sourceReference, videos: [...videos, fresh] });
  const newJobs = (await w.client.execute("SELECT original_url FROM stream_import_jobs WHERE source_id = 'food-search'")).rows;
  assert.equal(newJobs.length, 1);
  assert.equal(newJobs[0]!.original_url, fresh.url);
});

test("imports: discover, lease once, verify Cloudinary, publish once under bot, keep review and reward exclusion", async () => {
  const w = await world();
  assert.equal((await w.discover()).status, 200);
  const work = await w.runner("next");
  assert.equal(work.json.kind, "video", work.text);
  assert.match(work.json.upload.url, /^https:\/\/api.cloudinary.com\/v1_1\/test-cloud\/video\/upload$/);
  assert.equal(work.json.upload.fields.overwrite, "false");
  assert.ok(!JSON.stringify(work.json).includes("test-secret"));
  assert.equal((await w.runner("next")).json.kind, "idle");
  const jobId = work.json.jobId;
  const done = `jobs/${jobId}/complete`;
  const body = { leaseToken: work.json.leaseToken };
  assert.equal((await w.runner(done, { leaseToken: randomUUID() })).status, 409);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    assert.match(String(input), /^https:\/\/api.cloudinary.com\//);
    return Response.json({ public_id: work.json.upload.publicId, duration: 25, width: 405, height: 720 });
  };
  try {
    const complete = await w.runner(done, body);
    assert.equal(complete.status, 200, complete.text);
    assert.equal(complete.json.status, "review");
    const repeat = await w.runner(done, body);
    assert.equal(repeat.json.postId, complete.json.postId);
    const post = await getPost(complete.json.postId);
    assert.equal(post!.author_id, w.bot.user_id);
    assert.match(post!.caption!, /Original chef/);
    const asset = (await w.client.execute({ sql: "SELECT * FROM video_assets WHERE id = ?", args: [post!.video_asset_id] })).rows[0]!;
    assert.equal(asset.provider, "cloudinary");
    assert.equal(asset.source, "platform");
    assert.match(String(asset.mp4_url), /^https:\/\/res.cloudinary.com\/test-cloud\//);
    await w.client.execute({ sql: "UPDATE posts SET status = 'published' WHERE id = ?", args: [post!.id] });
    const result = await recordView((await getPost(post!.id))!, { key: "viewer", userId: "imports_user" }, 60);
    assert.equal(result.counted, true);
    assert.equal(result.qualified, false);
    assert.equal(Number((await w.client.execute("SELECT COUNT(*) AS n FROM creator_points")).rows[0]!.n), 0);
    assert.equal(Number((await w.client.execute("SELECT COUNT(*) AS n FROM posts")).rows[0]!.n), 1);
  } finally { globalThis.fetch = originalFetch; }
});

test("imports: retry reuses Cloudinary ID, expired lease is rejected, paused source cannot publish, and source duplicates stay single", async () => {
  const w = await world();
  await w.discover();
  const first = await w.runner("next");
  const jobId = first.json.jobId;
  await w.runner(`jobs/${jobId}/failed`, { leaseToken: first.json.leaseToken });
  await w.client.execute("UPDATE video_assets SET status = 'ready', duration_seconds = 25");
  await w.client.execute("UPDATE stream_import_jobs SET next_attempt_at = datetime('now', '-1 minute')");
  const retry = await w.runner("next");
  assert.equal(retry.json.jobId, jobId);
  assert.equal(retry.json.upload.publicId, first.json.upload.publicId);
  assert.equal(retry.json.upload.alreadyUploaded, true);
  await w.client.execute("UPDATE stream_import_jobs SET lease_until = datetime('now', '-1 minute')");
  assert.equal((await w.runner(`jobs/${jobId}/complete`, { leaseToken: retry.json.leaseToken })).status, 409);
  await w.save({ sources: [{ ...w.source, enabled: false }] });
  assert.equal((await w.runner("next")).json.kind, "idle");
  await w.save({});
  await w.client.execute("UPDATE stream_import_jobs SET status = 'complete'");
  await w.client.execute("UPDATE stream_import_sources SET next_check_at = datetime('now', '-1 minute')");
  await w.discover();
  assert.equal(Number((await w.client.execute("SELECT COUNT(*) AS n FROM stream_import_jobs")).rows[0]!.n), 1);
});


test("imports: social providers canonicalize URLs, queue owned jobs and skip duplicates", async () => {
  const w = await world();
  await w.save({ enabled: false });
  const sources = [
    { platform: "x", url: "https://twitter.com/chef/status/12345/video/1", canonical: "https://x.com/i/web/status/12345" },
    { platform: "instagram", url: "https://www.instagram.com/p/Ab_cd-1/?igsh=track", canonical: "https://www.instagram.com/reel/Ab_cd-1/" },
    { platform: "facebook", url: "https://m.facebook.com/watch/?v=12345", canonical: "https://www.facebook.com/reel/12345/" },
  ];
  for (const source of sources) {
    assert.equal(socialUrl(source.url, true)?.url, source.canonical);
    const search = await w.call("/admin/stream-imports/search", { token: w.admin, body: { query: "Uganda", platform: source.platform } });
    assert.equal(search.status, 200, search.text);
    const work = await w.runner("next");
    assert.equal(work.json.search.platform, source.platform);
    assert.equal((await w.runner(`searches/${search.json.searchId}/result`, { leaseToken: work.json.leaseToken, videos: [{ url: source.url, title: "Food", creator: "Chef", duration: 21 }] })).status, 200);
    const body = { searchId: search.json.searchId, urls: [source.canonical], botId: w.bot.user_id, filters: w.config.sources[0]!.filters };
    const publish = await w.call("/admin/stream-imports/publish", { token: w.admin, body });
    assert.equal(publish.json.queued, 1, publish.text);
    const duplicate = await w.call("/admin/stream-imports/publish", { token: w.admin, body });
    assert.equal(duplicate.json.duplicates, 1, duplicate.text);
  }
  const jobs = (await w.client.execute("SELECT platform, bot_id, status FROM stream_import_jobs")).rows;
  assert.equal(jobs.length, 3);
  assert.ok(jobs.every(j => j.bot_id === w.bot.user_id && j.status === "queued"));
  for (const url of ["https://x.com.evil.test/chef/status/12345", "https://facebook.com/share/r/code/", "https://instagram.com/chef/", "https://x.com/chef", "https://instagram.com:444/reel/abc/"]) assert.equal(socialUrl(url, true), null);
});

test("imports: social migration preserves old jobs and guards providers until applied", async () => {
  const w = await world();
  await w.discover();
  const before = (await w.client.execute("SELECT * FROM stream_import_jobs")).rows;
  const schema = String((await w.client.execute("SELECT sql FROM sqlite_master WHERE name = 'stream_import_jobs'")).rows[0]!.sql);
  await w.client.execute(schema.replace('"stream_import_jobs"', 'legacy_import_jobs').replace('stream_import_jobs (', 'legacy_import_jobs (').replace("'youtube', 'tiktok', 'x', 'instagram', 'facebook'", "'youtube', 'tiktok'"));
  await w.client.execute("INSERT INTO legacy_import_jobs SELECT * FROM stream_import_jobs");
  await w.client.execute("DROP TABLE stream_import_jobs");
  await w.client.execute("ALTER TABLE legacy_import_jobs RENAME TO stream_import_jobs");
  resetSocialPlatformsReadyCache();
  assert.equal((await w.call("/admin/stream-imports", { token: w.admin })).json.socialPlatformsReady, false);
  const search = await w.call("/admin/stream-imports/search", { token: w.admin, body: { query: "Food", platform: "instagram" } });
  assert.equal(search.status, 503, search.text);
  assert.equal(search.json.error, "social_migration_required");
  for (const sql of splitSqlStatements(readFileSync("src/db/migrations/0181_stream_social_platforms.sql", "utf8"))) await w.client.execute(sql);
  resetSocialPlatformsReadyCache();
  assert.deepEqual((await w.client.execute("SELECT * FROM stream_import_jobs")).rows, before);
  assert.equal((await w.call("/admin/stream-imports", { token: w.admin })).json.socialPlatformsReady, true);
  const after = await w.call("/admin/stream-imports/search", { token: w.admin, body: { query: "Food", platform: "instagram" } });
  assert.equal(after.status, 200, after.text);
});


test("imports: interactive search returns results without dispatching or leasing runner work", async () => {
  const w = await world();
  await w.save({ enabled: false, searchMode: "interactive" });
  const originalFetch = globalThis.fetch;
  process.env.STREAM_IMPORT_APIFY_TOKEN = "apify_api_test_fixture";
  const requests: { url: string; input: Record<string, unknown> }[] = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    assert.match(url, /^https:\/\/api\.apify\.com\/v2\/acts\/streamers~youtube-scraper\//);
    assert.equal(init?.redirect, "manual");
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer apify_api_test_fixture");
    assert.ok(!url.includes("test_fixture"));
    requests.push({ url, input: JSON.parse(String(init?.body)) });
    return new Response(JSON.stringify([{ url: "https://www.youtube.com/shorts/abcdefghijk", title: "Food", channelName: "Chef", duration: "00:00:31", viewCount: 1234, thumbnailUrl: "https://i.ytimg.com/vi/abcdefghijk/default.jpg" }, { url: "https://evil.test/clip", duration: 30 }]));
  };
  try {
    const result = await w.call("/admin/stream-imports/search", { token: w.admin, body: { query: "Ugandan Food", platform: "youtube" } });
    assert.equal(result.status, 200, result.text);
    assert.equal(result.json.status, "complete");
    assert.equal(result.json.results.length, 1);
    assert.equal(result.json.results[0].duration, 31);
    assert.equal(result.json.results[0].url, "https://www.youtube.com/watch?v=abcdefghijk");
    assert.equal(requests[0]!.input.maxResultsShorts, w.config.searchResultLimit);
    assert.equal(requests[0]!.input.maxResults, 0);
    assert.equal((await w.runner("next")).json.kind, "idle");
    const stored = await w.call(`/admin/stream-imports/search/${result.json.searchId}`, { token: w.admin });
    assert.equal(stored.json.status, "complete");
    const preview = await w.runner("search-preview", { query: "Food", platform: "youtube" });
    assert.equal(preview.json.videos.length, 1);
    assert.equal((await w.client.execute("SELECT COUNT(*) AS n FROM stream_import_searches")).rows[0]!.n, 1, "diagnostic preview never creates search records");
    const publish = await w.call("/admin/stream-imports/publish", { token: w.admin, body: { searchId: result.json.searchId, urls: [result.json.results[0].url], botId: w.bot.user_id, filters: w.config.sources[0]!.filters } });
    assert.equal(publish.json.queued, 1, publish.text);
  } finally { globalThis.fetch = originalFetch; delete process.env.STREAM_IMPORT_APIFY_TOKEN; }
});

test("imports: interactive provider failures finish the search and expired jobs stop polling", async () => {
  const w = await world();
  await w.save({ enabled: false, searchMode: "interactive" });
  const originalFetch = globalThis.fetch;
  process.env.STREAM_IMPORT_APIFY_TOKEN = "apify_api_test_fixture";
  try {
    for (const status of [401, 408, 402]) {
      globalThis.fetch = async () => new Response("private provider details", { status });
      const result = await w.call("/admin/stream-imports/search", { token: w.admin, body: { query: "Food", platform: "tiktok" } });
      assert.equal(result.status, 503, result.text);
      assert.ok(!result.text.includes("private provider details"));
      const searches = (await w.client.execute("SELECT status FROM stream_import_searches")).rows;
      assert.ok(searches.every(row => row.status === "failed"));
    }
    globalThis.fetch = async () => { throw new DOMException("request timed out", "TimeoutError"); };
    const timeout = await w.call("/admin/stream-imports/search", { token: w.admin, body: { query: "Food", platform: "youtube" } });
    assert.equal(timeout.json.error, "search_timeout");
    await w.client.execute({ sql: "INSERT INTO stream_import_searches(id,query,platform,created_by,environment,status,lease_until) VALUES ('expired_search','Food','youtube',?,'sandbox','running',datetime('now','-1 minute'))", args: [String((await w.client.execute("SELECT id FROM users WHERE role = 'admin' LIMIT 1")).rows[0]!.id)] });
    const expired = await w.call("/admin/stream-imports/search/expired_search", { token: w.admin });
    assert.equal(expired.json.status, "failed", expired.text);
  } finally { globalThis.fetch = originalFetch; delete process.env.STREAM_IMPORT_APIFY_TOKEN; }
});

test("imports: a blocked download is explained, retries wake the runner, and an unclaimed job fails after its retry window", async () => {
  assert.equal(describeTransferFailure("source_login_required"), "The video site requires a sign-in, so the download was blocked.");
  assert.equal(describeTransferFailure("https://evil.example/secret"), "Transfer failed. The downloader could not save this video.");
  const w = await world();
  await w.discover();
  const claimed = await w.runner("next");
  assert.equal(claimed.json.kind, "video", claimed.text);
  const reported = await w.runner(`jobs/${claimed.json.jobId}/failed`, { leaseToken: claimed.json.leaseToken, reason: "source_login_required" });
  assert.equal(reported.status, 200, reported.text);
  const waiting = (await w.client.execute("SELECT status, attempts, error FROM stream_import_jobs")).rows[0]!;
  assert.equal(waiting.status, "queued");
  assert.equal(Number(waiting.attempts), 1);
  assert.match(String(waiting.error), /sign-in/);
  await w.save({ maxAttempts: 1 });
  await w.client.execute("UPDATE stream_import_jobs SET status = 'queued', attempts = 0, error = NULL, next_attempt_at = datetime('now'), lease_until = NULL, lease_token = NULL");
  const again = await w.runner("next");
  assert.equal((await w.runner(`jobs/${again.json.jobId}/failed`, { leaseToken: again.json.leaseToken, reason: "format_unavailable" })).status, 200);
  const exhausted = (await w.client.execute("SELECT status, error FROM stream_import_jobs")).rows[0]!;
  assert.equal(exhausted.status, "failed");
  assert.match(String(exhausted.error), /format/);
  const retry = await w.call(`/admin/stream-imports/jobs/${again.json.jobId}/retry`, { token: w.admin, body: {} });
  assert.equal(retry.status, 200, retry.text);
  assert.equal(retry.json.dispatched, false);
  const retried = (await w.client.execute("SELECT status, attempts, error FROM stream_import_jobs")).rows[0]!;
  assert.equal(retried.status, "queued");
  assert.equal(Number(retried.attempts), 0);
  assert.equal(retried.error, null);

  await w.client.execute("UPDATE stream_import_jobs SET next_attempt_at = datetime('now', '-1 minute')");
  assert.equal((await sweepImportQueue()).failed, 0);
  await w.client.execute("UPDATE stream_import_jobs SET attempts = 0, error = NULL, next_attempt_at = datetime('now', '-4 hours')");
  assert.equal((await sweepImportQueue()).failed, 1);
  const missed = (await w.client.execute("SELECT status, error FROM stream_import_jobs")).rows[0]!;
  assert.equal(missed.status, "failed");
  assert.match(String(missed.error), /did not pick this import up/);

  await w.save({ maxVideosPerBotPerDay: 1 });
  await w.client.execute({ sql: "INSERT INTO stream_import_jobs (id, source_id, source_url, platform, external_id, original_url, title, creator, bot_id, environment, status, attempts, next_attempt_at) VALUES ('imp_daily_cap', 'manual', 'manual', 'youtube', 'zzzzzzzzzzz', 'https://www.youtube.com/watch?v=zzzzzzzzzzz', 'Later', 'Chef', ?, 'sandbox', 'queued', 0, datetime('now', '-4 hours'))", args: [w.bot.user_id] });
  await w.client.execute("UPDATE stream_import_jobs SET status = 'complete', updated_at = datetime('now') WHERE id != 'imp_daily_cap'");
  assert.equal((await sweepImportQueue()).failed, 0);
  const held = (await w.client.execute("SELECT status, error FROM stream_import_jobs WHERE id = 'imp_daily_cap'")).rows[0]!;
  assert.equal(held.status, "queued");
  assert.match(String(held.error), /daily import limit/);

  delete process.env.STREAM_IMPORT_GITHUB_TOKEN;
  assert.equal(await nudgeImporter(), false);
  process.env.STREAM_IMPORT_GITHUB_TOKEN = "github-test-token";
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (input) => {
    calls += 1;
    assert.match(String(input), /stream-importer\.yml\/dispatches$/);
    return new Response(null, { status: 204 });
  };
  try {
    assert.equal(await nudgeImporter(), true);
    assert.equal(calls, 1);
    assert.equal(await nudgeImporter(), false);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.STREAM_IMPORT_GITHUB_TOKEN;
  }
});
