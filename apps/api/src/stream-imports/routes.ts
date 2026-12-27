import { createHash, timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import { z } from "zod";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { requirePermission } from "../admin/permissions.js";
import { logActivity } from "../admin/activity.js";
import { fail } from "../channels/common.js";
import { db } from "../db/client.js";
import { clientIp } from "../lib/ratelimit.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { botRows, discoveryResult, failJob, finishJob, importsReady, jobRows, nextWork, requireImportPlatform, requireImports, seedBots, socialPlatformsReady } from "./service.js";
import { getStreamImportsConfig, importPlatformSchema, searchFiltersSchema, searchVideoSchema } from "./settings.js";
import { interactiveSearch } from "./interactive.js";
import { enqueueSelection, queueSearch, searchResult, wakeRunner } from "./search.js";

export const streamImportsRoutes = new Hono();
const admin = [requireAuth, requireRole("admin"), requirePermission("settings.manage")] as const;
streamImportsRoutes.post("/admin/stream-imports/search", ...admin, async c => {
  const body = z.object({ query: z.string().trim().min(1).max(200), platform: importPlatformSchema }).strict().safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid_search" }, 400);
  try {
    const res = await queueSearch(body.data.query, body.data.platform, c.get("user").sub);
    await logActivity({ actor: c.get("user"), action: "stream_imports.search.create", entityType: "stream_import", summary: `Searched ${body.data.platform} for "${body.data.query.slice(0, 80)}"`, ip: clientIp(c) });
    return c.json(res);
  } catch (e) { return fail(c, e); }
});
streamImportsRoutes.get("/admin/stream-imports/search/:id", ...admin, async c => {
  try {
    await requireImports();
    const cfg = await getStreamImportsConfig();
    await db.execute({ sql: "UPDATE stream_import_searches SET status = 'failed', error = 'The search timed out. Please try again.', lease_until = NULL WHERE id = ? AND environment = ? AND ((status = 'running' AND lease_until < datetime('now')) OR (status = 'queued' AND created_at < datetime('now', ?)))", args: [c.req.param("id") ?? "", await getPlatformEnvironment(), `-${cfg.leaseMinutes} minutes`] });
    const search = (await db.execute({ sql: "SELECT id, status, results_json, error FROM stream_import_searches WHERE id = ? AND environment = ?", args: [c.req.param("id") ?? "", await getPlatformEnvironment()] })).rows[0];
    if (!search) return c.json({ error: "not_found" }, 404);
    return c.json({ id: search.id, status: search.status, results: JSON.parse(String(search.results_json ?? "[]")), error: search.error });
  } catch (e) { return fail(c, e); }
});
streamImportsRoutes.post("/admin/stream-imports/publish", ...admin, async c => {
  const body = z.object({ searchId: z.string().max(100), urls: z.array(z.string().max(500)).min(1).max(50), botId: z.string().max(100), filters: searchFiltersSchema }).strict().safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid_selection" }, 400);
  try {
    const result = await enqueueSelection(body.data.searchId, body.data.urls, body.data.botId, body.data.filters);
    await logActivity({ actor: c.get("user"), action: "stream_imports.selection.publish", entityType: "stream_bot", entityId: body.data.botId, summary: `Queued ${result.queued} selected videos for bot publication`, after: result, ip: clientIp(c) });
    return c.json(result);
  } catch (e) { return fail(c, e); }
});
streamImportsRoutes.get("/admin/stream-imports", ...admin, async c => {
  const ready = await importsReady();
  const sources = ready ? (await db.execute({ sql: "SELECT id, next_check_at, last_error FROM stream_import_sources WHERE environment = ?", args: [await getPlatformEnvironment()] })).rows : [];
  return c.json({ migrationApplied: ready, socialPlatformsReady: ready && await socialPlatformsReady(), searchConfigured: !!process.env.STREAM_IMPORT_APIFY_TOKEN, runnerConfigured: !!process.env.STREAM_IMPORT_RUNNER_TOKEN, runnerWakeConfigured: !!process.env.STREAM_IMPORT_GITHUB_TOKEN, bots: await botRows(), jobs: await jobRows(), sources });
});
streamImportsRoutes.post("/admin/stream-imports/bots", ...admin, async c => {
  try {
    await seedBots();
    await logActivity({ actor: c.get("user"), action: "stream_imports.bots.create", entityType: "stream_bot", summary: "Created Peebee automated curator accounts", ip: clientIp(c) });
    return c.json({ bots: await botRows() });
  } catch (e) { return fail(c, e); }
});
streamImportsRoutes.put("/admin/stream-imports/bots/:id", ...admin, async c => {
  const body = z.object({ active: z.boolean() }).strict().safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid_body" }, 400);
  try {
    await requireImports();
    const id = c.req.param("id") ?? "";
    const changed = await db.execute({ sql: "UPDATE stream_bots SET active = ? WHERE user_id = ? AND environment = ?", args: [body.data.active ? 1 : 0, id, await getPlatformEnvironment()] });
    if (!changed.rowsAffected) return c.json({ error: "not_found" }, 404);
    await logActivity({ actor: c.get("user"), action: "stream_imports.bot.status", entityType: "stream_bot", entityId: id, summary: body.data.active ? "Resumed automated curator" : "Paused automated curator", after: body.data, ip: clientIp(c) });
    return c.json({ ok: true });
  } catch (e) { return fail(c, e); }
});
streamImportsRoutes.post("/admin/stream-imports/jobs/:id/retry", ...admin, async c => {
  try {
    await requireImports();
    const changed = await db.execute({ sql: "UPDATE stream_import_jobs SET status = 'queued', attempts = 0, error = NULL, next_attempt_at = datetime('now'), lease_token = NULL, lease_until = NULL WHERE id = ? AND environment = ? AND (status = 'failed' OR (status = 'queued' AND error IS NOT NULL AND attempts > 0))", args: [c.req.param("id") ?? "", await getPlatformEnvironment()] });
    if (!changed.rowsAffected) return c.json({ error: "not_retryable" }, 409);
    const dispatched = await wakeRunner();
    await logActivity({ actor: c.get("user"), action: "stream_imports.job.retry", entityType: "stream_import", entityId: c.req.param("id"), summary: "Retried a failed video import", after: { dispatched }, ip: clientIp(c) });
    return c.json({ ok: true, dispatched });
  } catch (e) { return fail(c, e); }
});

// Dedicated machine credential never grants a user session or general Admin access.
streamImportsRoutes.use("/internal/stream-imports/*", async (c, next) => {
  const expected = process.env.STREAM_IMPORT_RUNNER_TOKEN;
  if (!expected) return c.json({ error: "runner_not_configured" }, 503);
  const received = c.req.header("Authorization") ?? "";
  const hash = (s: string) => createHash("sha256").update(s).digest();
  if (!timingSafeEqual(hash(received), hash(`Bearer ${expected}`))) return c.json({ error: "unauthorized" }, 401);
  await next();
});
streamImportsRoutes.post("/internal/stream-imports/next", async c => {
  try { return c.json(await nextWork()); } catch (e) { return fail(c, e); }
});
streamImportsRoutes.post("/internal/stream-imports/search-preview", async c => {
  const body = z.object({ query: z.string().trim().min(1).max(200), platform: importPlatformSchema }).strict().safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid_search" }, 400);
  try {
    await requireImports();
    await requireImportPlatform(body.data.platform);
    return c.json({ videos: await interactiveSearch(body.data.query, body.data.platform, await getStreamImportsConfig()) });
  } catch (error) { return fail(c, error); }
});
const lease = z.object({ leaseToken: z.string().uuid() });
streamImportsRoutes.post("/internal/stream-imports/sources/:id/result", async c => {
  const body = lease.extend({ failed: z.boolean().default(false), sourceReference: z.string().max(2000).optional(), videos: z.array(searchVideoSchema).max(100).default([]) }).strict().safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid_body" }, 400);
  try {
    await discoveryResult(c.req.param("id"), body.data.leaseToken, body.data.videos, body.data.failed, body.data.sourceReference);
    return c.json({ ok: true });
  } catch (e) { return fail(c, e); }
});
streamImportsRoutes.post("/internal/stream-imports/searches/:id/result", async c => {
  const body = lease.extend({ failed: z.boolean().default(false), videos: z.array(searchVideoSchema).max(50).default([]) }).strict().safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid_body" }, 400);
  try {
    await requireImports();
    await searchResult(c.req.param("id"), body.data.leaseToken, body.data.videos, body.data.failed ? "Search failed. Check the hosted runner and search provider configuration." : null);
    return c.json({ ok: true });
  } catch (e) { return fail(c, e); }
});
streamImportsRoutes.post("/internal/stream-imports/jobs/:id/:action", async c => {
  const body = lease.extend({ reason: z.string().trim().max(80).optional() }).strict().safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid_body" }, 400);
  try {
    await requireImports();
    if (c.req.param("action") === "complete") return c.json(await finishJob(c.req.param("id"), body.data.leaseToken));
    if (c.req.param("action") !== "failed") return c.json({ error: "not_found" }, 404);
    await failJob(c.req.param("id"), body.data.leaseToken, body.data.reason);
    return c.json({ ok: true });
  } catch (e) { return fail(c, e); }
});
