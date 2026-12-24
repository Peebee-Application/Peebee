import { Hono } from "hono";
import { z } from "zod";
import { requireAuth } from "../auth/middleware.js";
import { db } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { clientIp, consume, hashKey } from "../lib/ratelimit.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { getCauseById, getCauseBySlug, PUBLIC_CAUSE_STATUSES, requireCauses, type CauseRow } from "./causes.js";
import { ChannelsError, fail, type Row } from "./common.js";
import { optionalUser } from "./viewer.js";

/**
 * Clarion engagement: likes, shares and comments on a Clarion call.
 *
 * - Likes are open to anyone signed in to Peebee.
 * - Shares are counted for anyone, signed in or not.
 * - Comments are always readable. Posting follows the call's comment policy: "public" lets anyone signed in
 *   comment; "supporters_only" lets only people who took the call's action (donated, signed, joined,
 *   contributed) and its creator comment. Anyone else gets 403 comments_supporters_only.
 *
 * Campaigns and projects are causes today, so 'cause' is the only stored call type. The tables are keyed by
 * (entity_type, entity_id) so petitions, groups and circles can join when they are stored.
 */
export const clarionEngagementRoutes = new Hono();

export type CommentPolicy = "public" | "supporters_only" | "off";
export const COMMENT_POLICIES: readonly CommentPolicy[] = ["public", "supporters_only", "off"];
export const normalizeCommentPolicy = (value: unknown): CommentPolicy => {
  if (value === "supporters_only" || value === "signers") return "supporters_only";
  if (value === "off") return "off";
  return "public";
};

const ENTITY_TYPES = ["cause", "petition"] as const;
type EntityType = (typeof ENTITY_TYPES)[number];

type Call = { type: EntityType; id: string; ownerId: string; policy: CommentPolicy; supporterLabel: string };

async function engagementReady(): Promise<boolean> {
  return (await hasTable("clarion_likes")) && (await hasTable("clarion_comments")) && (await hasTable("clarion_shares"));
}

async function requireEngagement() {
  if (!(await engagementReady())) throw new ChannelsError("engagement_unavailable", "Likes and comments are not available yet.", 503);
}

const PUBLIC_PETITION_STATUSES = ["collecting", "target_reached", "closed", "submitted", "acknowledged", "outcome_recorded", "archived"];

/** The call a request is about, if the viewer may see it. Causes and petitions are found by id or by slug. */
async function findCall(type: string, ref: string, viewerId: string | null): Promise<Call> {
  if (!(ENTITY_TYPES as readonly string[]).includes(type)) throw new ChannelsError("not_found", "This call was not found.", 404);
  if (type === "petition") {
    if (!(await hasTable("clarion_petitions"))) throw new ChannelsError("not_found", "This petition was not found.", 404);
    const hasPolicy = await hasColumn("clarion_petitions", "comment_policy");
    const row = (await db.execute({
      sql: `SELECT id, owner_user_id, backup_organizer_user_id, status${hasPolicy ? ", comment_policy" : ""} FROM clarion_petitions WHERE id = ? OR slug = ? LIMIT 1`,
      args: [ref, ref],
    })).rows[0] as Row | undefined;
    const ownerId = row ? String(row.owner_user_id) : "";
    const backupId = row?.backup_organizer_user_id ? String(row.backup_organizer_user_id) : null;
    const mine = !!viewerId && !!row && (ownerId === viewerId || backupId === viewerId);
    if (!row || (!mine && !PUBLIC_PETITION_STATUSES.includes(String(row.status)))) {
      throw new ChannelsError("not_found", "This petition was not found.", 404);
    }
    const policy = hasPolicy ? normalizeCommentPolicy(row.comment_policy ?? "signers") : "supporters_only";
    return { type: "petition", id: String(row.id), ownerId, policy, supporterLabel: "Signed" };
  }
  await requireCauses();
  const cause: CauseRow | null = (await getCauseById(ref)) ?? (await getCauseBySlug(ref));
  const mine = !!viewerId && !!cause && cause.owner_id === viewerId;
  if (!cause || (!mine && (!PUBLIC_CAUSE_STATUSES.includes(cause.status) || cause.environment !== (await getPlatformEnvironment())))) {
    throw new ChannelsError("not_found", "This call was not found.", 404);
  }
  const policy = (await hasColumn("causes", "comment_policy")) ? normalizeCommentPolicy(cause.comment_policy) : "public";
  return { type: "cause", id: cause.id, ownerId: cause.owner_id, policy, supporterLabel: "Donated" };
}

/** Has this person taken the call's action? For a cause, a successful donation; for a petition, a counted signature. */
async function isSupporter(call: Call, userId: string): Promise<boolean> {
  if (call.type === "petition") {
    const r = await db.execute({ sql: "SELECT 1 FROM clarion_petition_signatures WHERE petition_id = ? AND signer_user_id = ? AND counted = 1 LIMIT 1", args: [call.id, userId] });
    return r.rows.length > 0;
  }
  const r = await db.execute({ sql: "SELECT 1 FROM donations WHERE cause_id = ? AND donor_id = ? AND status = 'successful' LIMIT 1", args: [call.id, userId] });
  return r.rows.length > 0;
}

async function counts(call: Call) {
  const [likes, comments, shares] = await Promise.all([
    db.execute({ sql: "SELECT COUNT(*) AS n FROM clarion_likes WHERE entity_type = ? AND entity_id = ?", args: [call.type, call.id] }),
    db.execute({ sql: "SELECT COUNT(*) AS n FROM clarion_comments WHERE entity_type = ? AND entity_id = ?", args: [call.type, call.id] }),
    db.execute({ sql: "SELECT COUNT(*) AS n FROM clarion_shares WHERE entity_type = ? AND entity_id = ?", args: [call.type, call.id] }),
  ]);
  const n = (r: { rows: unknown[] }) => Number((r.rows[0] as Row | undefined)?.n ?? 0);
  return { likes: n(likes), comments: n(comments), shares: n(shares) };
}

/** "Amina Nakato" becomes "Amina N.": enough to recognise a neighbour, without a full name on a public page. */
export function publicName(name: unknown): string {
  const parts = String(name ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "Peebee member";
  const first = parts[0]!.slice(0, 24);
  return parts.length > 1 ? `${first} ${parts[parts.length - 1]!.slice(0, 1).toUpperCase()}.` : first;
}

async function viewerState(call: Call, userId: string | null) {
  if (!userId) return { liked: false, supporter: false, canComment: false, signedIn: false };
  const [liked, supporter] = await Promise.all([
    db.execute({ sql: "SELECT 1 FROM clarion_likes WHERE entity_type = ? AND entity_id = ? AND user_id = ? LIMIT 1", args: [call.type, call.id, userId] }).then((r) => r.rows.length > 0),
    isSupporter(call, userId),
  ]);
  const creator = call.ownerId === userId;
  return { liked, supporter, canComment: call.policy === "public" || supporter || creator, signedIn: true };
}

async function engagementView(call: Call, userId: string | null) {
  const [c, viewer] = await Promise.all([counts(call), viewerState(call, userId)]);
  return { ...c, ...viewer, commentPolicy: call.policy, available: true };
}

const params = (c: { req: { param: (k: string) => string | undefined } }) => ({ type: c.req.param("type") ?? "", ref: c.req.param("id") ?? "" });

clarionEngagementRoutes.get("/clarion/engagement/:type/:id", async (c) => {
  try {
    const user = await optionalUser(c);
    const { type, ref } = params(c);
    const call = await findCall(type, ref, user?.id ?? null);
    c.header("Cache-Control", "private, no-store");
    if (!(await engagementReady())) {
      return c.json({ engagement: { likes: 0, comments: 0, shares: 0, liked: false, supporter: false, canComment: false, signedIn: !!user, commentPolicy: call.policy, available: false } });
    }
    return c.json({ engagement: await engagementView(call, user?.id ?? null) });
  } catch (err) {
    return fail(c, err);
  }
});

clarionEngagementRoutes.post("/clarion/engagement/:type/:id/like", requireAuth, async (c) => {
  try {
    await requireEngagement();
    const userId = c.get("user").sub;
    const { type, ref } = params(c);
    const call = await findCall(type, ref, userId);
    const limit = await consume(`clarion-like:${userId}`, 60, 600);
    if (!limit.allowed) throw new ChannelsError("rate_limited", "Too many taps. Please wait a moment.", 429);
    const removed = await db.execute({ sql: "DELETE FROM clarion_likes WHERE entity_type = ? AND entity_id = ? AND user_id = ?", args: [call.type, call.id, userId] });
    const liked = !removed.rowsAffected;
    if (liked) await db.execute({ sql: "INSERT OR IGNORE INTO clarion_likes (entity_type, entity_id, user_id) VALUES (?, ?, ?)", args: [call.type, call.id, userId] });
    const { likes } = await counts(call);
    return c.json({ liked, likes });
  } catch (err) {
    return fail(c, err);
  }
});

clarionEngagementRoutes.post("/clarion/engagement/:type/:id/share", async (c) => {
  try {
    await requireEngagement();
    const user = await optionalUser(c);
    const { type, ref } = params(c);
    const call = await findCall(type, ref, user?.id ?? null);
    const limit = await consume(`clarion-share:${user?.id ?? await hashKey(clientIp(c))}`, 20, 600);
    if (limit.allowed) {
      await db.execute({ sql: "INSERT INTO clarion_shares (id, entity_type, entity_id, user_id) VALUES (?, ?, ?, ?)", args: [newId("csh"), call.type, call.id, user?.id ?? null] });
    }
    const { shares } = await counts(call);
    return c.json({ shares });
  } catch (err) {
    return fail(c, err);
  }
});

function serializeComment(r: Row, viewerId: string | null) {
  return {
    id: String(r.id),
    authorName: String(r.author_name),
    body: String(r.body),
    badge: (r.took_action_label as string | null) ?? null,
    creator: Number(r.is_creator ?? 0) === 1,
    createdAt: String(r.created_at),
    mine: !!viewerId && r.user_id === viewerId,
  };
}

/** Comments are readable by everyone, whatever the policy. */
clarionEngagementRoutes.get("/clarion/engagement/:type/:id/comments", async (c) => {
  try {
    const user = await optionalUser(c);
    const { type, ref } = params(c);
    const call = await findCall(type, ref, user?.id ?? null);
    c.header("Cache-Control", "private, no-store");
    if (!(await engagementReady())) return c.json({ comments: [], commentPolicy: call.policy });
    const hasHidden = await hasColumn("clarion_comments", "hidden_at");
    const rows = (await db.execute({
      sql: `SELECT id, user_id, author_name, body, took_action_label, created_at, CASE WHEN user_id = ? THEN 1 ELSE 0 END AS is_creator
            FROM clarion_comments WHERE entity_type = ? AND entity_id = ?${hasHidden ? " AND hidden_at IS NULL" : ""} ORDER BY created_at DESC, id DESC LIMIT 100`,
      args: [call.ownerId, call.type, call.id],
    })).rows as Row[];
    return c.json({ comments: rows.map((r) => serializeComment(r, user?.id ?? null)), commentPolicy: call.policy });
  } catch (err) {
    return fail(c, err);
  }
});

const commentSchema = z.object({ body: z.string().max(4000) });

clarionEngagementRoutes.post("/clarion/engagement/:type/:id/comments", requireAuth, async (c) => {
  try {
    await requireEngagement();
    const userId = c.get("user").sub;
    const { type, ref } = params(c);
    const call = await findCall(type, ref, userId);
    if (call.policy === "off") {
      throw new ChannelsError("comments_off", "Comments are turned off for this call.", 403, { commentPolicy: call.policy });
    }
    const parsed = commentSchema.safeParse(await c.req.json().catch(() => ({})));
    const body = parsed.success ? parsed.data.body.trim() : "";
    if (!body) throw new ChannelsError("invalid_body", "Write a comment.", 400);
    if (body.length > 1000) throw new ChannelsError("comment_too_long", "Keep comments under 1,000 characters.", 400);
    const supporter = await isSupporter(call, userId);
    const creator = call.ownerId === userId;
    if (call.policy === "supporters_only" && !supporter && !creator) {
      throw new ChannelsError("comments_supporters_only", "Only supporters can comment on this call.", 403, { commentPolicy: call.policy });
    }
    const limit = await consume(`clarion-comment:${userId}`, 10, 600);
    if (!limit.allowed) throw new ChannelsError("rate_limited", "You are commenting too fast. Please wait a few minutes.", 429);
    const who = (await db.execute({ sql: "SELECT name FROM users WHERE id = ?", args: [userId] })).rows[0] as Row | undefined;
    const id = newId("ccm");
    const label = supporter ? call.supporterLabel : null;
    await db.execute({
      sql: "INSERT INTO clarion_comments (id, entity_type, entity_id, user_id, author_name, body, took_action_label) VALUES (?, ?, ?, ?, ?, ?, ?)",
      args: [id, call.type, call.id, userId, publicName(who?.name), body, label],
    });
    const row = (await db.execute({ sql: "SELECT id, user_id, author_name, body, took_action_label, created_at FROM clarion_comments WHERE id = ?", args: [id] })).rows[0] as Row;
    return c.json({ comment: serializeComment({ ...row, is_creator: creator ? 1 : 0 }, userId), comments: (await counts(call)).comments }, 201);
  } catch (err) {
    return fail(c, err);
  }
});

clarionEngagementRoutes.post("/clarion/engagement/:type/:id/comments/:commentId/report", requireAuth, async (c) => {
  try {
    await requireEngagement();
    const userId = c.get("user").sub;
    const { type, ref } = params(c);
    const call = await findCall(type, ref, userId);
    const commentId = c.req.param("commentId")!;
    if (await hasColumn("clarion_comments", "report_count")) {
      await db.execute({
        sql: "UPDATE clarion_comments SET report_count = COALESCE(report_count, 0) + 1, last_reported_at = datetime('now') WHERE id = ? AND entity_type = ? AND entity_id = ?",
        args: [commentId, call.type, call.id],
      });
    }
    return c.json({ reported: true });
  } catch (err) {
    return fail(c, err);
  }
});

clarionEngagementRoutes.get("/clarion/engagement/:type/:id/comments/moderation", requireAuth, async (c) => {
  try {
    await requireEngagement();
    const user = c.get("user");
    const { type, ref } = params(c);
    const call = await findCall(type, ref, user.sub);
    if (call.ownerId !== user.sub && user.role !== "admin") {
      throw new ChannelsError("forbidden", "Only the organizer can moderate comments.", 403);
    }
    const hasMod = await hasColumn("clarion_comments", "hidden_at");
    if (!hasMod) return c.json({ comments: [] });
    const rows = (await db.execute({
      sql: `SELECT id, user_id, author_name, body, took_action_label, created_at, report_count, last_reported_at, hidden_at
            FROM clarion_comments WHERE entity_type = ? AND entity_id = ? AND (COALESCE(report_count, 0) > 0 OR hidden_at IS NOT NULL)
            ORDER BY COALESCE(report_count, 0) DESC, created_at DESC LIMIT 100`,
      args: [call.type, call.id],
    })).rows as Row[];
    return c.json({
      comments: rows.map((r) => ({
        ...serializeComment(r, user.sub),
        reportCount: Number(r.report_count ?? 0),
        lastReportedAt: r.last_reported_at ? String(r.last_reported_at) : null,
        hiddenAt: r.hidden_at ? String(r.hidden_at) : null,
      })),
    });
  } catch (err) {
    return fail(c, err);
  }
});

clarionEngagementRoutes.post("/clarion/engagement/:type/:id/comments/:commentId/hide", requireAuth, async (c) => {
  try {
    await requireEngagement();
    const user = c.get("user");
    const { type, ref } = params(c);
    const call = await findCall(type, ref, user.sub);
    if (call.ownerId !== user.sub && user.role !== "admin") {
      throw new ChannelsError("forbidden", "Only the organizer can hide comments.", 403);
    }
    const commentId = c.req.param("commentId")!;
    const body = (await c.req.json().catch(() => ({}))) as { hidden?: boolean };
    const hide = body.hidden !== false;
    if (await hasColumn("clarion_comments", "hidden_at")) {
      await db.execute({
        sql: hide
          ? "UPDATE clarion_comments SET hidden_at = datetime('now'), hidden_by_user_id = ? WHERE id = ? AND entity_type = ? AND entity_id = ?"
          : "UPDATE clarion_comments SET hidden_at = NULL, hidden_by_user_id = NULL WHERE id = ? AND entity_type = ? AND entity_id = ?",
        args: hide ? [user.sub, commentId, call.type, call.id] : [commentId, call.type, call.id],
      });
    }
    return c.json({ hidden: hide });
  } catch (err) {
    return fail(c, err);
  }
});
