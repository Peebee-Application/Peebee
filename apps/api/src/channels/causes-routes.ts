import { patchSchema } from "../lib/patch-schema.js";
import { Hono } from "hono";
import { z } from "zod";
import { requireAuth } from "../auth/middleware.js";
import { db } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { clientIp, consume, hashKey } from "../lib/ratelimit.js";
import { hasTable } from "../lib/schema.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { addCauseUpdate, closeCause, createCause, donate, getCauseBySlug, liveCauses, myCauses, PUBLIC_CAUSE_STATUSES, recoverDonationRequest, refreshDonation, releaseCause, requireCauses, serializeCause, submitCause, updateCause } from "./causes.js";
import { ChannelsError, fail } from "./common.js";
import { optionalUser, originOf } from "./viewer.js";

/** Causes: the creator's tools, and the public pages anyone can open and give on without an account. */
export const causesRoutes = new Hono();

const causeSchema = z.object({
  title: z.string().max(140),
  story: z.string().max(8000),
  coverPath: z.string().max(400).nullable().optional(),
  beneficiary: z.string().max(160).optional(),
  goalUgx: z.number(),
  days: z.number(),
  fundingMode: z.string().max(20).optional(),
  milestones: z.object({ mode: z.enum(["percent", "amount", "both"]), percents: z.array(z.number()).max(12).optional(), amounts: z.array(z.number()).max(12).optional() }).nullable().optional(),
  commentPolicy: z.enum(["public", "supporters_only"]).optional(),
});

causesRoutes.get("/creator/causes", requireAuth, async (c) => {
  try {
    await requireCauses();
    const rows = await myCauses(c.get("user").sub);
    return c.json({ causes: await Promise.all(rows.map((r) => serializeCause(r, originOf(c), { owner: true }))) });
  } catch (err) {
    return fail(c, err);
  }
});

causesRoutes.post("/creator/causes", requireAuth, async (c) => {
  try {
    const body = causeSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) throw new ChannelsError("invalid_body", "Check the details and try again.", 400);
    const cause = await createCause(c.get("user").sub, body.data);
    return c.json({ cause: await serializeCause(cause, originOf(c), { owner: true }) }, 201);
  } catch (err) {
    return fail(c, err);
  }
});

causesRoutes.patch("/creator/causes/:id", requireAuth, async (c) => {
  try {
    const body = patchSchema(causeSchema).safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) throw new ChannelsError("invalid_body", "Check the details and try again.", 400);
    const cause = await updateCause(c.get("user").sub, c.req.param("id") as string, body.data);
    return c.json({ cause: await serializeCause(cause, originOf(c), { owner: true }) });
  } catch (err) {
    return fail(c, err);
  }
});

causesRoutes.post("/creator/causes/:id/submit", requireAuth, async (c) => {
  try {
    const cause = await submitCause(c.get("user").sub, c.req.param("id") as string);
    return c.json({ cause: await serializeCause(cause, originOf(c), { owner: true }) });
  } catch (err) {
    return fail(c, err);
  }
});

causesRoutes.post("/creator/causes/:id/close", requireAuth, async (c) => {
  try {
    await closeCause(c.get("user").sub, c.req.param("id") as string);
    return c.json({ ok: true });
  } catch (err) {
    return fail(c, err);
  }
});

causesRoutes.post("/creator/causes/:id/updates", requireAuth, async (c) => {
  try {
    const body = z.object({ body: z.string().max(2000) }).safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) throw new ChannelsError("invalid_body", "Write an update.", 400);
    await addCauseUpdate(c.get("user").sub, c.req.param("id") as string, body.data.body);
    return c.json({ ok: true }, 201);
  } catch (err) {
    return fail(c, err);
  }
});

/** Moves money raised into the creator's balance (they must be verified). */
causesRoutes.post("/creator/causes/:id/release", requireAuth, async (c) => {
  try {
    const body = z.object({ amountUgx: z.number().int().positive().optional() }).strict().safeParse(await c.req.json().catch(() => null));
    if (!body.success) throw new ChannelsError("invalid_body", "Enter a positive whole UGX amount or explicitly request the available balance.", 400);
    return c.json(await releaseCause(c.get("user").sub, c.req.param("id") as string, body.data.amountUgx));
  } catch (err) {
    return fail(c, err);
  }
});

// ----------------------------------------------------------------------- public

causesRoutes.get("/public/causes", async (c) => {
  try {
    await requireCauses();
    c.header("Cache-Control", "private, no-store");
    const rows = await liveCauses(30);
    return c.json({ causes: await Promise.all(rows.map((r) => serializeCause(r, originOf(c)))) });
  } catch (err) {
    return fail(c, err);
  }
});

/** A cause page. Works with no sign-in and no app. Drafts and unapproved causes are visible only to their owner. */
causesRoutes.get("/public/causes/:slug", async (c) => {
  try {
    await requireCauses();
    const user = await optionalUser(c);
    const cause = await getCauseBySlug(c.req.param("slug") as string);
    const mine = !!user && !!cause && cause.owner_id === user.id;
    if (!cause || (!PUBLIC_CAUSE_STATUSES.includes(cause.status) && !mine) || (cause.environment !== (await getPlatformEnvironment()))) throw new ChannelsError("not_found", "This cause was not found.", 404);
    c.header("Cache-Control", "private, no-store");
    return c.json({ cause: await serializeCause(cause, originOf(c), { owner: mine }) });
  } catch (err) {
    return fail(c, err);
  }
});

const donateSchema = z.object({
  requestKey: z.string().regex(/^[a-zA-Z0-9_-]{32,128}$/),
  amountUgx: z.number(),
  tipUgx: z.number().optional(),
  name: z.string().max(80).optional(),
  anonymous: z.boolean().optional(),
  message: z.string().max(400).optional(),
  method: z.enum(["wallet", "momo", "card"]),
  msisdn: z.string().max(20).optional(),
});

causesRoutes.post("/public/causes/:slug/donate", async (c) => {
  try {
    const user = await optionalUser(c);
    const limit = await consume(`donate:${await hashKey(clientIp(c))}`, 10, 600);
    if (!limit.allowed) throw new ChannelsError("rate_limited", "Too many attempts. Please wait a few minutes.", 429);
    const body = donateSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) throw new ChannelsError("invalid_body", "Check the details and try again.", 400);
    const slug = c.req.param("slug") as string;
    const reqOrigin = c.req.header("origin");
    const trustedOrigins = new Set(["https://app.peebee.online", "https://peebee.online", "https://www.peebee.online", process.env.CUSTOMER_APP_URL, process.env.WEB_APP_URL].filter(Boolean));
    const webOrigin = reqOrigin && trustedOrigins.has(reqOrigin) ? reqOrigin : (process.env.CUSTOMER_APP_URL ?? "https://app.peebee.online");
    const returnUrl = `${webOrigin}/give/${encodeURIComponent(slug)}`;
    const r = await donate({ slug, donorId: user?.id ?? null, returnUrl, ...body.data });
    return c.json(r, 201);
  } catch (err) {
    return fail(c, err);
  }
});

// Lookup a payment after a transport interruption without initiating or retrying it.
causesRoutes.post("/public/causes/:slug/donation-lookup", async (c) => {
  try {
    const limit = await consume(`donation-lookup:${await hashKey(clientIp(c))}`, 120, 600);
    if (!limit.allowed) throw new ChannelsError("rate_limited", "Too many checks. Please wait.", 429);
    const body = z.object({ requestKey: z.string().regex(/^[a-zA-Z0-9_-]{32,128}$/) }).safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) throw new ChannelsError("invalid_body", "Invalid payment lookup.", 400);
    const user = await optionalUser(c);
    c.header("Cache-Control", "no-store");
    return c.json(await recoverDonationRequest(c.req.param("slug") as string, user?.id ?? null, body.data.requestKey));
  } catch (err) { return fail(c, err); }
});

const reportCauseSchema = z.object({
  reason: z.string().trim().min(2).max(80),
  details: z.string().trim().max(500).optional(),
});

causesRoutes.post("/public/causes/:slug/report", async (c) => {
  try {
    const ip = clientIp(c);
    const limit = await consume(`cause-report:${await hashKey(ip)}`, 5, 3600);
    if (!limit.allowed) throw new ChannelsError("rate_limited", "Too many reports. Please try again later.", 429);
    const body = reportCauseSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) throw new ChannelsError("invalid_body", "Choose a reason for your report.", 400);
    const slug = c.req.param("slug") as string;
    const cause = await getCauseBySlug(slug);
    if (!cause || !PUBLIC_CAUSE_STATUSES.includes(cause.status) || cause.environment !== await getPlatformEnvironment()) {
      throw new ChannelsError("not_found", "This cause was not found.", 404);
    }
    if (!(await hasTable("cause_reports"))) {
      throw new ChannelsError("reports_unavailable", "Reporting is temporarily unavailable. Please try again later.", 503);
    }
    const user = await optionalUser(c);
    await db.execute({
      sql: "INSERT INTO cause_reports (id, cause_id, reporter_id, reason, details) VALUES (?, ?, ?, ?, ?)",
      args: [newId("crp"), cause.id, user?.id ?? null, body.data.reason, body.data.details || null],
    });
    return c.json({ ok: true });
  } catch (err) {
    return fail(c, err);
  }
});

/** A donor's receipt. The code is the only credential, so guests can come back to it. */
causesRoutes.get("/public/donations/:code", async (c) => {
  try {
    const limit = await consume(`donation-status:${await hashKey(clientIp(c))}`, 120, 600);
    if (!limit.allowed) throw new ChannelsError("rate_limited", "Too many checks. Please wait.", 429);
    c.header("Cache-Control", "no-store");
    return c.json(await refreshDonation(c.req.param("code") as string));
  } catch (err) {
    return fail(c, err);
  }
});
