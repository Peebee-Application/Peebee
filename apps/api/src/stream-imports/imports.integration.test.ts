import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { splitSqlStatements } from "../db/split-sql.js";
import { randomUUID } from "node:crypto";
import { setup } from "../channels/test-harness.js";
import { setSetting } from "../lib/settings.js";
import { socialUrl, streamImportsSchema } from "./settings.js";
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
  const config = streamImportsSchema.parse({ enabled: true, sources: [source] });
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
  assert.equal((await w.call("/admin/stream-imports", { token: w.admin })).json.socialPlatformsReady, false);
  const search = await w.call("/admin/stream-imports/search", { token: w.admin, body: { query: "Food", platform: "instagram" } });
  assert.equal(search.status, 503, search.text);
  assert.equal(search.json.error, "social_migration_required");
  for (const sql of splitSqlStatements(readFileSync("src/db/migrations/0181_stream_social_platforms.sql", "utf8"))) await w.client.execute(sql);
  assert.deepEqual((await w.client.execute("SELECT * FROM stream_import_jobs")).rows, before);
  assert.equal((await w.call("/admin/stream-imports", { token: w.admin })).json.socialPlatformsReady, true);
  const after = await w.call("/admin/stream-imports/search", { token: w.admin, body: { query: "Food", platform: "instagram" } });
  assert.equal(after.status, 200, after.text);
});
