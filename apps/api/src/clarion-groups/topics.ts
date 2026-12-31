import type { Context, Handler, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import {
  GROUP_TOPIC_COLOURS, GROUP_TOPIC_ICONS, GROUP_TOPIC_MESSAGE_MAX, GROUP_TOPIC_PAGE_SIZE, GROUP_TOPIC_POSTING, GROUP_TOPIC_TITLE_MAX,
  GROUP_TOPIC_VOICE_BODY, GROUP_TOPIC_VOICE_MAX_BYTES, GROUP_TOPIC_VOICE_MAX_MS, GROUP_TOPIC_VOICE_MIME,
  groupGeneralTopicId, normaliseGroupTopicTitle,
  type GroupTopic, type GroupTopicColour, type GroupTopicIcon, type GroupTopicMessage, type GroupTopicPosting,
} from "@peebee/shared";
import { requireAuth } from "../auth/middleware.js";
import { ChannelsError } from "../channels/common.js";
import { db, executeBatch } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { consume, tooManyRequests } from "../lib/ratelimit.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { baseMimeType, extensionForMime } from "../lib/mime.js";
import { getR2Bucket, uploadResponseHeaders } from "../storage/r2.js";

/**
 * Telegram-style topics inside a Clarion Group chat.
 *
 * Membership, group visibility (environment, status) and the feature switch are enforced by the helpers passed in
 * from routes.ts, so topics follow exactly the same rules as the rest of a group. Leaders are the group's owner and
 * moderators (the officers). Responses carry display names only, never phone numbers.
 */
type Role = "owner" | "moderator" | "publisher" | "member";
type ActiveContext = { g: { id: string; owner_id: string }; m: { role: Role; user_id: string } };
export type GroupTopicDeps = {
  active: (groupId: string, userId: string) => Promise<ActiveContext>;
  guarded: (handler: (c: Context<any>) => Promise<Response>) => Handler<any>;
  audit: (groupId: string, actorId: string, action: string, targetId?: string | null) => Promise<void>;
  limits: () => Promise<{ chatPerMinute: number; maxTopics: number }>;
};

const LEADER_ROLES: ReadonlySet<Role> = new Set(["owner", "moderator"]);
export const isGroupLeader = (role: Role) => LEADER_ROLES.has(role);
const topicIdSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const titleSchema = z.string().transform(normaliseGroupTopicTitle).pipe(z.string().min(1).max(GROUP_TOPIC_TITLE_MAX));
const iconSchema = z.enum(GROUP_TOPIC_ICONS);
const colourSchema = z.enum(GROUP_TOPIC_COLOURS);
const postingSchema = z.enum(GROUP_TOPIC_POSTING);
const createSchema = z.object({ title: titleSchema, icon: iconSchema.optional(), colour: colourSchema.optional(), posting: postingSchema.optional() }).strict();
const updateSchema = z.object({ title: titleSchema.optional(), icon: iconSchema.optional(), colour: colourSchema.optional(), posting: postingSchema.optional(), isPinned: z.boolean().optional(), isClosed: z.boolean().optional() })
  .strict().refine(v => Object.keys(v).length > 0, "empty");
const reorderSchema = z.object({ topicIds: z.array(topicIdSchema).min(1).max(100) }).strict();
const messageSchema = z.object({ body: z.string().trim().min(1).max(GROUP_TOPIC_MESSAGE_MAX), requestId: z.string().regex(/^[a-zA-Z0-9_-]{12,64}$/).optional() }).strict();
const readSchema = z.object({ messageId: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/) }).strict();
const muteSchema = z.object({ muted: z.boolean() }).strict();

/**
 * Topic messages are stamped to the millisecond ("YYYY-MM-DD HH:MM:SS.SSS"). The older second-precision stamps still
 * sort correctly against them as text, and the thread no longer shuffles messages sent within the same second.
 */
export const NOW_MS = "strftime('%Y-%m-%d %H:%M:%f','now')";
const unavailable = () => new ChannelsError("topic_unavailable", "This topic is unavailable.", 404);
const leadersOnly = () => new ChannelsError("leaders_only", "Only group leaders can do this.", 403);

/** Topics need migration 0381. Until it is applied every topic route answers 503 and the app keeps the single chat. */
export async function groupTopicsReady(): Promise<boolean> {
  return (await hasTable("clarion_group_topics")) && (await hasTable("clarion_group_topic_state")) && (await hasColumn("clarion_group_messages", "topic_id"));
}
/** Voice messages need the media columns from the same migration. */
async function voiceReady(): Promise<boolean> {
  return hasColumn("clarion_group_messages", "media_key");
}
const VOICE_MIME: ReadonlySet<string> = new Set(GROUP_TOPIC_VOICE_MIME);
async function requireTopics() {
  if (!(await groupTopicsReady())) throw new ChannelsError("topics_unavailable", "Topics are not available yet.", 503);
}

/** Creates the group's General topic if it is missing (groups created after the backfill). Idempotent. */
export async function ensureGeneralTopic(groupId: string, ownerId: string): Promise<string> {
  const id = groupGeneralTopicId(groupId);
  await db.execute({
    sql: "INSERT OR IGNORE INTO clarion_group_topics(id,group_id,title,icon,colour,is_general,is_pinned,posting,sort_order,created_by,last_message_at) VALUES(?,?,'General','chat','gold',1,1,'everyone',0,?,(SELECT MAX(created_at) FROM clarion_group_messages WHERE group_id=? AND status='visible'))",
    args: [id, groupId, ownerId, groupId],
  });
  return id;
}

// A message belongs to a topic by topic_id; messages posted by old clients before the backfill (topic_id NULL) count as General.
const IN_TOPIC = "x.group_id=t.group_id AND (x.topic_id=t.id OR (t.is_general=1 AND x.topic_id IS NULL)) AND x.status='visible'";
// Ordering is (created_at, id) everywhere, matching the thread.
const AFTER_READ = "(x.created_at>COALESCE(s.last_read_at,?) OR (x.created_at=COALESCE(s.last_read_at,?) AND x.id>COALESCE(s.last_read_message_id,'')))";

type TopicRow = Record<string, unknown>;
async function loadTopics(groupId: string, userId: string, joinedAt: string, leader: boolean, topicId?: string): Promise<GroupTopic[]> {
  const rows = (await db.execute({
    sql: `SELECT t.id,t.group_id,t.title,t.icon,t.colour,t.is_general,t.is_pinned,t.posting,t.is_closed,t.sort_order,t.created_at,t.updated_at,t.last_message_at,
      COALESCE(s.muted,0) AS muted,
      (SELECT COUNT(*) FROM (SELECT 1 FROM clarion_group_messages x WHERE ${IN_TOPIC} AND x.user_id<>? AND ${AFTER_READ} LIMIT 99)) AS unread,
      (SELECT x.id FROM clarion_group_messages x WHERE ${IN_TOPIC} ORDER BY x.created_at DESC,x.id DESC LIMIT 1) AS last_id
      FROM clarion_group_topics t LEFT JOIN clarion_group_topic_state s ON s.topic_id=t.id AND s.user_id=?
      WHERE t.group_id=? AND t.status='active' ${topicId ? "AND t.id=?" : ""}
      ORDER BY t.is_pinned DESC,t.sort_order ASC,COALESCE(t.last_message_at,t.created_at) DESC,t.id`,
    args: [userId, joinedAt, joinedAt, userId, groupId, ...(topicId ? [topicId] : [])],
  })).rows as TopicRow[];
  const lastIds = rows.map(r => r.last_id).filter((v): v is string => typeof v === "string");
  const last = new Map<string, GroupTopic["lastMessage"]>();
  if (lastIds.length) {
    const found = await db.execute({
      sql: `SELECT x.id,x.user_id,x.body,x.created_at,u.name AS author_name FROM clarion_group_messages x JOIN users u ON u.id=x.user_id WHERE x.group_id=? AND x.id IN (${lastIds.map(() => "?").join(",")})`,
      args: [groupId, ...lastIds],
    });
    for (const m of found.rows) last.set(String(m.id), { id: String(m.id), authorName: m.author_name == null ? null : String(m.author_name), body: String(m.body).slice(0, 120), createdAt: String(m.created_at), mine: m.user_id === userId });
  }
  return rows.map(r => {
    const closed = Number(r.is_closed) === 1, posting = String(r.posting) as GroupTopicPosting;
    return {
      id: String(r.id), groupId: String(r.group_id), title: String(r.title), icon: String(r.icon) as GroupTopicIcon, colour: String(r.colour) as GroupTopicColour,
      isGeneral: Number(r.is_general) === 1, isPinned: Number(r.is_pinned) === 1, posting, isClosed: closed, sortOrder: Number(r.sort_order ?? 0),
      createdAt: String(r.created_at), updatedAt: String(r.updated_at), lastMessageAt: r.last_message_at == null ? null : String(r.last_message_at),
      unread: Math.min(99, Number(r.unread ?? 0)), muted: Number(r.muted) === 1,
      canPost: leader || (!closed && posting === "everyone"),
      lastMessage: typeof r.last_id === "string" ? last.get(r.last_id) ?? null : null,
    };
  });
}

async function joinedAt(groupId: string, userId: string): Promise<string> {
  const row = (await db.execute({ sql: "SELECT joined_at FROM clarion_group_members WHERE group_id=? AND user_id=?", args: [groupId, userId] })).rows[0];
  return String(row?.joined_at ?? "1970-01-01 00:00:00");
}

async function topicRow(groupId: string, topicId: string) {
  if (!topicIdSchema.safeParse(topicId).success) throw unavailable();
  const row = (await db.execute({ sql: "SELECT id,group_id,title,is_general,is_closed,posting FROM clarion_group_topics WHERE id=? AND group_id=? AND status='active'", args: [topicId, groupId] })).rows[0];
  if (!row) throw unavailable();
  return { id: String(row.id), title: String(row.title), isGeneral: Number(row.is_general) === 1, isClosed: Number(row.is_closed) === 1, posting: String(row.posting) as GroupTopicPosting };
}

async function sameTitle(groupId: string, title: string, exceptId?: string) {
  const row = (await db.execute({ sql: `SELECT 1 FROM clarion_group_topics WHERE group_id=? AND status='active' AND lower(title)=lower(?) ${exceptId ? "AND id<>?" : ""} LIMIT 1`, args: exceptId ? [groupId, title, exceptId] : [groupId, title] })).rows[0];
  return !!row;
}

const body = async (c: Context<any>) => c.req.json().catch(() => null);

export function registerGroupTopicRoutes(app: Hono, deps: GroupTopicDeps) {
  const { active, guarded, audit, limits } = deps;
  const leader = async (groupId: string, userId: string) => {
    const ctx = await active(groupId, userId);
    if (!isGroupLeader(ctx.m.role)) throw leadersOnly();
    return ctx;
  };

  // List topics with unread counts and a last-message preview.
  app.get("/clarion/groups/:groupId/topics", requireAuth, guarded(async c => {
    const actor = c.get("user").sub, groupId = c.req.param("groupId")!;
    const { g, m } = await active(groupId, actor);
    await requireTopics();
    await ensureGeneralTopic(g.id, g.owner_id);
    const lead = isGroupLeader(m.role);
    const topics = await loadTopics(g.id, actor, await joinedAt(g.id, actor), lead);
    return c.json({ topics, canManage: lead, maxTopics: (await limits()).maxTopics });
  }));

  // Create a topic (leaders only).
  app.post("/clarion/groups/:groupId/topics", requireAuth, guarded(async c => {
    const actor = c.get("user").sub, groupId = c.req.param("groupId")!;
    const { g } = await leader(groupId, actor);
    await requireTopics();
    const parsed = createSchema.safeParse(await body(c));
    if (!parsed.success) return c.json({ error: "invalid_topic", message: "Give the topic a short name." }, 400);
    await ensureGeneralTopic(g.id, g.owner_id);
    const count = Number((await db.execute({ sql: "SELECT COUNT(*) AS n FROM clarion_group_topics WHERE group_id=? AND status='active'", args: [g.id] })).rows[0]?.n ?? 0);
    if (count >= (await limits()).maxTopics) return c.json({ error: "topic_limit", message: "This group has the most topics allowed." }, 409);
    if (await sameTitle(g.id, parsed.data.title)) return c.json({ error: "topic_exists", message: "A topic with that name already exists." }, 409);
    const id = newId("gtopic");
    await db.execute({
      sql: "INSERT INTO clarion_group_topics(id,group_id,title,icon,colour,posting,sort_order,created_by) VALUES(?,?,?,?,?,?,(SELECT COALESCE(MAX(sort_order),0)+1 FROM clarion_group_topics WHERE group_id=?),?)",
      args: [id, g.id, parsed.data.title, parsed.data.icon ?? "chat", parsed.data.colour ?? "gold", parsed.data.posting ?? "everyone", g.id, actor],
    });
    await audit(g.id, actor, "topic_create", id);
    return c.json({ id }, 201);
  }));

  // Reorder (leaders only). Registered before /topics/:topicId so "reorder" is never read as a topic id.
  app.post("/clarion/groups/:groupId/topics/reorder", requireAuth, guarded(async c => {
    const actor = c.get("user").sub, groupId = c.req.param("groupId")!;
    const { g } = await leader(groupId, actor);
    await requireTopics();
    const parsed = reorderSchema.safeParse(await body(c));
    if (!parsed.success || new Set(parsed.data.topicIds).size !== parsed.data.topicIds.length) return c.json({ error: "invalid_order" }, 400);
    const ids = parsed.data.topicIds;
    const found = (await db.execute({ sql: `SELECT id FROM clarion_group_topics WHERE group_id=? AND status='active' AND id IN (${ids.map(() => "?").join(",")})`, args: [g.id, ...ids] })).rows;
    if (found.length !== ids.length) throw unavailable();
    await executeBatch(ids.map((id, i) => ({ sql: "UPDATE clarion_group_topics SET sort_order=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND group_id=?", args: [i + 1, id, g.id] })));
    await audit(g.id, actor, "topic_reorder");
    return c.json({ ok: true });
  }));

  // Rename, restyle, pin, close or change who may post (leaders only). General can be renamed but never closed.
  app.post("/clarion/groups/:groupId/topics/:topicId", requireAuth, guarded(async c => {
    const actor = c.get("user").sub, groupId = c.req.param("groupId")!, topicId = c.req.param("topicId")!;
    const { g } = await leader(groupId, actor);
    await requireTopics();
    const t = await topicRow(g.id, topicId);
    const parsed = updateSchema.safeParse(await body(c));
    if (!parsed.success) return c.json({ error: "invalid_topic", message: "Check the topic details." }, 400);
    const p = parsed.data;
    if (t.isGeneral && p.isClosed) return c.json({ error: "general_locked", message: "General cannot be closed." }, 400);
    if (p.title && await sameTitle(g.id, p.title, t.id)) return c.json({ error: "topic_exists", message: "A topic with that name already exists." }, 409);
    const sets: string[] = [], args: (string | number)[] = [];
    if (p.title !== undefined) { sets.push("title=?"); args.push(p.title); }
    if (p.icon !== undefined) { sets.push("icon=?"); args.push(p.icon); }
    if (p.colour !== undefined) { sets.push("colour=?"); args.push(p.colour); }
    if (p.posting !== undefined) { sets.push("posting=?"); args.push(p.posting); }
    if (p.isPinned !== undefined) { sets.push("is_pinned=?"); args.push(p.isPinned ? 1 : 0); }
    if (p.isClosed !== undefined) { sets.push("is_closed=?"); args.push(p.isClosed ? 1 : 0); }
    await db.execute({ sql: `UPDATE clarion_group_topics SET ${sets.join(",")},updated_at=CURRENT_TIMESTAMP WHERE id=? AND group_id=? AND status='active'`, args: [...args, t.id, g.id] });
    await audit(g.id, actor, p.isClosed === true ? "topic_close" : p.isClosed === false ? "topic_reopen" : "topic_update", t.id);
    return c.json({ ok: true });
  }));

  // Delete a topic (leaders only). Soft delete: messages stay stored for reports and audit but leave the chat.
  app.post("/clarion/groups/:groupId/topics/:topicId/delete", requireAuth, guarded(async c => {
    const actor = c.get("user").sub, groupId = c.req.param("groupId")!, topicId = c.req.param("topicId")!;
    const { g } = await leader(groupId, actor);
    await requireTopics();
    const t = await topicRow(g.id, topicId);
    if (t.isGeneral) return c.json({ error: "general_locked", message: "General cannot be deleted." }, 400);
    await db.execute({ sql: "UPDATE clarion_group_topics SET status='deleted',is_pinned=0,updated_at=CURRENT_TIMESTAMP WHERE id=? AND group_id=?", args: [t.id, g.id] });
    await audit(g.id, actor, "topic_delete", t.id);
    return c.json({ ok: true });
  }));

  // Messages in a topic, newest page first by cursor; returned oldest-first for rendering.
  app.get("/clarion/groups/:groupId/topics/:topicId/messages", requireAuth, guarded(async c => {
    const actor = c.get("user").sub, groupId = c.req.param("groupId")!, topicId = c.req.param("topicId")!;
    const { g, m } = await active(groupId, actor);
    await requireTopics();
    const t = await topicRow(g.id, topicId);
    const before = c.req.query("before");
    if (before !== undefined && !/^[a-zA-Z0-9_-]{1,100}$/.test(before)) return c.json({ error: "invalid_cursor" }, 400);
    const limit = Math.min(GROUP_TOPIC_PAGE_SIZE, Math.max(1, Number(c.req.query("limit") ?? GROUP_TOPIC_PAGE_SIZE) || GROUP_TOPIC_PAGE_SIZE));
    const cursor = before ? (await db.execute({ sql: "SELECT created_at,id FROM clarion_group_messages WHERE id=? AND group_id=?", args: [before, g.id] })).rows[0] : undefined;
    if (before && !cursor) return c.json({ error: "invalid_cursor" }, 400);
    const voice = await voiceReady();
    const rows = (await db.execute({
      sql: `SELECT x.id,x.user_id,x.body,x.created_at,u.name AS author_name${voice ? ",x.kind,x.media_duration_ms" : ""} FROM clarion_group_messages x JOIN users u ON u.id=x.user_id
        JOIN clarion_group_topics t ON t.id=? WHERE ${IN_TOPIC} ${cursor ? "AND (x.created_at<? OR (x.created_at=? AND x.id<?))" : ""}
        ORDER BY x.created_at DESC,x.id DESC LIMIT ?`,
      args: [t.id, ...(cursor ? [String(cursor.created_at), String(cursor.created_at), String(cursor.id)] : []), limit + 1],
    })).rows;
    const page = rows.slice(0, limit).reverse();
    const messages: GroupTopicMessage[] = page.map(r => ({ id: String(r.id), topicId: t.id, userId: String(r.user_id), authorName: r.author_name == null ? null : String(r.author_name), body: String(r.body), createdAt: String(r.created_at),
      kind: voice && r.kind === "voice" ? "voice" as const : "text" as const, durationMs: voice && r.media_duration_ms != null ? Number(r.media_duration_ms) : null }));
    const lead = isGroupLeader(m.role);
    const [topic] = await loadTopics(g.id, actor, await joinedAt(g.id, actor), lead, t.id);
    if (!topic) throw unavailable();
    return c.json({ topic, messages, hasMore: rows.length > limit, canManage: lead });
  }));

  // Post in a topic. Closed and leaders-only topics accept leaders only. Idempotent with requestId.
  app.post("/clarion/groups/:groupId/topics/:topicId/messages", requireAuth, guarded(async c => {
    const actor = c.get("user").sub, groupId = c.req.param("groupId")!, topicId = c.req.param("topicId")!;
    const { g, m } = await active(groupId, actor);
    await requireTopics();
    const t = await topicRow(g.id, topicId);
    const lead = isGroupLeader(m.role);
    if (!lead && t.isClosed) return c.json({ error: "topic_closed", message: "This topic is closed." }, 403);
    if (!lead && t.posting === "leaders") return c.json({ error: "leaders_only", message: "Only leaders post here." }, 403);
    const parsed = messageSchema.safeParse(await body(c));
    if (!parsed.success) return c.json({ error: "invalid_message" }, 400);
    const allowed = await consume(`clarion-group-chat:${actor}`, (await limits()).chatPerMinute, 60);
    if (!allowed.allowed) return tooManyRequests(c, allowed, "Too many chat messages. Try again shortly.");
    const digest = parsed.data.requestId ? Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`group:${g.id}:topic:${t.id}:actor:${actor}:request:${parsed.data.requestId}`)))).map(x => x.toString(16).padStart(2, "0")).join("") : null;
    const messageId = digest ? `gmsg_${digest}` : newId("gmsg");
    const r = await db.execute({
      sql: `INSERT INTO clarion_group_messages(id,group_id,user_id,body,topic_id,created_at) SELECT ?,g.id,m.user_id,?,t.id,${NOW_MS} FROM clarion_group_topics t JOIN clarion_groups g ON g.id=t.group_id JOIN clarion_group_members m ON m.group_id=g.id WHERE t.id=? AND t.group_id=? AND t.status='active' AND g.status='active' AND m.user_id=? AND m.status='active' ON CONFLICT(id) DO NOTHING`,
      args: [messageId, parsed.data.body, t.id, g.id, actor],
    });
    if (!r.rowsAffected) {
      const old = (await db.execute({ sql: "SELECT body,topic_id,created_at FROM clarion_group_messages WHERE id=? AND group_id=? AND user_id=?", args: [messageId, g.id, actor] })).rows[0];
      if (old?.body === parsed.data.body && old?.topic_id === t.id) return c.json({ id: messageId, createdAt: String(old.created_at), replay: true });
      throw unavailable();
    }
    await executeBatch([
      { sql: "UPDATE clarion_group_topics SET last_message_at=(SELECT created_at FROM clarion_group_messages WHERE id=?) WHERE id=?", args: [messageId, t.id] },
      // Your own message moves your read position forward.
      { sql: "INSERT INTO clarion_group_topic_state(topic_id,user_id,group_id,last_read_message_id,last_read_at) SELECT ?,?,?,id,created_at FROM clarion_group_messages WHERE id=? ON CONFLICT(topic_id,user_id) DO UPDATE SET last_read_message_id=excluded.last_read_message_id,last_read_at=excluded.last_read_at,updated_at=CURRENT_TIMESTAMP", args: [t.id, actor, g.id, messageId] },
    ]);
    const created = (await db.execute({ sql: "SELECT created_at FROM clarion_group_messages WHERE id=?", args: [messageId] })).rows[0];
    return c.json({ id: messageId, createdAt: String(created?.created_at ?? "") }, 201);
  }));

  // Post a voice message (multipart: audio, durationMs, requestId). Same posting rules and rate limit as text.
  const matchesVoiceSignature = (bytes: Uint8Array, mime: string): boolean => {
    if (bytes.length < 12) return false;
    const isWebm = bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
    const isOgg = bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53;
    const isWav = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x41 && bytes[10] === 0x56 && bytes[11] === 0x45;
    const isMp4 = bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
    const isId3 = bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33;
    const isMp3Frame = bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0;
    if (mime === "audio/webm") return isWebm;
    if (mime === "audio/ogg") return isOgg;
    if (mime === "audio/wav" || mime === "audio/x-wav") return isWav;
    if (mime === "audio/mp4" || mime === "audio/m4a" || mime === "audio/x-m4a") return isMp4;
    if (mime === "audio/mpeg") return isId3 || isMp3Frame;
    if (mime === "audio/aac") return isMp4 || isMp3Frame;
    return isWebm || isOgg || isWav || isMp4 || isId3 || isMp3Frame;
  };
  app.post(
    "/clarion/groups/:groupId/topics/:topicId/voice",
    requireAuth,
    bodyLimit({ maxSize: GROUP_TOPIC_VOICE_MAX_BYTES + 256 * 1024, onError: c => c.json({ error: "file_too_large", message: "That voice message is too large." }, 413) }),
    guarded(async c => {
    const actor = c.get("user").sub, groupId = c.req.param("groupId")!, topicId = c.req.param("topicId")!;
    const { g, m } = await active(groupId, actor);
    await requireTopics();
    if (!(await voiceReady())) return c.json({ error: "voice_unavailable", message: "Voice messages are not available yet." }, 503);
    const t = await topicRow(g.id, topicId);
    const lead = isGroupLeader(m.role);
    if (!lead && t.isClosed) return c.json({ error: "topic_closed", message: "This topic is closed." }, 403);
    if (!lead && t.posting === "leaders") return c.json({ error: "leaders_only", message: "Only leaders post here." }, 403);
    const form = await c.req.formData().catch(() => null);
    const file = form?.get("audio");
    if (!file || typeof file === "string") return c.json({ error: "missing_audio", message: "Record a voice message first." }, 400);
    const audio = file as File;
    const mime = baseMimeType(audio.type || "");
    if (!VOICE_MIME.has(mime)) return c.json({ error: "unsupported_file_type", message: "That audio format isn't supported." }, 400);
    if (!audio.size || audio.size > GROUP_TOPIC_VOICE_MAX_BYTES) return c.json({ error: "file_too_large", message: "That voice message is too long." }, 400);
    const durationMs = Math.round(Number(form?.get("durationMs") ?? 0));
    if (!Number.isFinite(durationMs) || durationMs < 0 || durationMs > GROUP_TOPIC_VOICE_MAX_MS + 2000) return c.json({ error: "invalid_duration" }, 400);
    const requestId = form?.get("requestId");
    if (requestId != null && (typeof requestId !== "string" || !/^[a-zA-Z0-9_-]{12,64}$/.test(requestId))) return c.json({ error: "invalid_request" }, 400);
    const buf = await audio.arrayBuffer();
    if (!matchesVoiceSignature(new Uint8Array(buf), mime)) return c.json({ error: "unsupported_file_type", message: "That audio file couldn't be verified." }, 400);
    const allowed = await consume(`clarion-group-chat:${actor}`, (await limits()).chatPerMinute, 60);
    if (!allowed.allowed) return tooManyRequests(c, allowed, "Too many chat messages. Try again shortly.");
    const digest = typeof requestId === "string" ? Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`group:${g.id}:topic:${t.id}:actor:${actor}:voice:${requestId}`)))).map(x => x.toString(16).padStart(2, "0")).join("") : null;
    const messageId = digest ? `gmsg_${digest}` : newId("gmsg");
    const replay = (await db.execute({ sql: "SELECT created_at,topic_id,kind FROM clarion_group_messages WHERE id=? AND group_id=? AND user_id=?", args: [messageId, g.id, actor] })).rows[0];
    if (replay) {
      if (replay.topic_id === t.id && replay.kind === "voice") return c.json({ id: messageId, createdAt: String(replay.created_at), replay: true });
      throw unavailable();
    }
    const key = `clarion-groups/${g.id}/voice/${messageId}.${extensionForMime(mime, "webm")}`;
    try {
      await getR2Bucket().put(key, buf, { httpMetadata: { contentType: mime } });
    } catch (err) {
      console.error("Group voice upload failed:", err);
      return c.json({ error: "upload_failed", message: "Couldn't send that voice message. Please try again." }, 502);
    }
    const r = await db.execute({
      sql: `INSERT INTO clarion_group_messages(id,group_id,user_id,body,topic_id,created_at,kind,media_key,media_mime,media_duration_ms) SELECT ?,g.id,m.user_id,?,t.id,${NOW_MS},'voice',?,?,? FROM clarion_group_topics t JOIN clarion_groups g ON g.id=t.group_id JOIN clarion_group_members m ON m.group_id=g.id WHERE t.id=? AND t.group_id=? AND t.status='active' AND g.status='active' AND m.user_id=? AND m.status='active' ON CONFLICT(id) DO NOTHING`,
      args: [messageId, GROUP_TOPIC_VOICE_BODY, key, mime, durationMs, t.id, g.id, actor],
    });
    if (!r.rowsAffected) { await getR2Bucket().delete(key).catch(() => undefined); throw unavailable(); }
    await executeBatch([
      { sql: "UPDATE clarion_group_topics SET last_message_at=(SELECT created_at FROM clarion_group_messages WHERE id=?) WHERE id=?", args: [messageId, t.id] },
      { sql: "INSERT INTO clarion_group_topic_state(topic_id,user_id,group_id,last_read_message_id,last_read_at) SELECT ?,?,?,id,created_at FROM clarion_group_messages WHERE id=? ON CONFLICT(topic_id,user_id) DO UPDATE SET last_read_message_id=excluded.last_read_message_id,last_read_at=excluded.last_read_at,updated_at=CURRENT_TIMESTAMP", args: [t.id, actor, g.id, messageId] },
    ]);
    const created = (await db.execute({ sql: "SELECT created_at FROM clarion_group_messages WHERE id=?", args: [messageId] })).rows[0];
    return c.json({ id: messageId, createdAt: String(created?.created_at ?? "") }, 201);
  }));

  // Play a voice message: active members of the group only, and only while the message is visible.
  app.get("/clarion/groups/:groupId/topics/:topicId/messages/:messageId/voice", requireAuth, guarded(async c => {
    const actor = c.get("user").sub, groupId = c.req.param("groupId")!, topicId = c.req.param("topicId")!, messageId = c.req.param("messageId")!;
    const { g } = await active(groupId, actor);
    await requireTopics();
    if (!(await voiceReady())) return c.json({ error: "voice_unavailable" }, 503);
    const t = await topicRow(g.id, topicId);
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(messageId)) return c.json({ error: "not_found" }, 404);
    const row = (await db.execute({ sql: "SELECT media_key,media_mime FROM clarion_group_messages WHERE id=? AND group_id=? AND topic_id=? AND kind='voice' AND status='visible'", args: [messageId, g.id, t.id] })).rows[0];
    if (!row?.media_key) return c.json({ error: "not_found" }, 404);
    const object = await getR2Bucket().get(String(row.media_key));
    if (!object) return c.json({ error: "not_found" }, 404);
    return new Response(object.body, { headers: { ...uploadResponseHeaders(object.httpMetadata?.contentType ?? (row.media_mime ? String(row.media_mime) : undefined), "audio/webm"), "Cache-Control": "private, no-store" } });
  }));

  // Mark a topic read up to a message. Never moves the read position backwards.
  app.post("/clarion/groups/:groupId/topics/:topicId/read", requireAuth, guarded(async c => {
    const actor = c.get("user").sub, groupId = c.req.param("groupId")!, topicId = c.req.param("topicId")!;
    const { g } = await active(groupId, actor);
    await requireTopics();
    const t = await topicRow(g.id, topicId);
    const parsed = readSchema.safeParse(await body(c));
    if (!parsed.success) return c.json({ error: "invalid_read" }, 400);
    const msg = (await db.execute({ sql: "SELECT id,created_at FROM clarion_group_messages WHERE id=? AND group_id=? AND (topic_id=? OR (?=1 AND topic_id IS NULL))", args: [parsed.data.messageId, g.id, t.id, t.isGeneral ? 1 : 0] })).rows[0];
    if (!msg) return c.json({ error: "message_unavailable" }, 404);
    await db.execute({
      sql: `INSERT INTO clarion_group_topic_state(topic_id,user_id,group_id,last_read_message_id,last_read_at) VALUES(?,?,?,?,?)
        ON CONFLICT(topic_id,user_id) DO UPDATE SET last_read_message_id=excluded.last_read_message_id,last_read_at=excluded.last_read_at,updated_at=CURRENT_TIMESTAMP
        WHERE clarion_group_topic_state.last_read_at IS NULL OR excluded.last_read_at>clarion_group_topic_state.last_read_at
          OR (excluded.last_read_at=clarion_group_topic_state.last_read_at AND excluded.last_read_message_id>COALESCE(clarion_group_topic_state.last_read_message_id,''))`,
      args: [t.id, actor, g.id, String(msg.id), String(msg.created_at)],
    });
    return c.json({ ok: true });
  }));

  // Mute or unmute a topic for yourself.
  app.post("/clarion/groups/:groupId/topics/:topicId/mute", requireAuth, guarded(async c => {
    const actor = c.get("user").sub, groupId = c.req.param("groupId")!, topicId = c.req.param("topicId")!;
    const { g } = await active(groupId, actor);
    await requireTopics();
    const t = await topicRow(g.id, topicId);
    const parsed = muteSchema.safeParse(await body(c));
    if (!parsed.success) return c.json({ error: "invalid_mute" }, 400);
    await db.execute({
      sql: "INSERT INTO clarion_group_topic_state(topic_id,user_id,group_id,muted) VALUES(?,?,?,?) ON CONFLICT(topic_id,user_id) DO UPDATE SET muted=excluded.muted,updated_at=CURRENT_TIMESTAMP",
      args: [t.id, actor, g.id, parsed.data.muted ? 1 : 0],
    });
    return c.json({ ok: true, muted: parsed.data.muted });
  }));
}
