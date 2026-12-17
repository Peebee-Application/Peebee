import {
  CLARION_CELEBRATE_REACTION, CLARION_ENTITY_TYPES, clarionMilestoneCards, clarionReactionsFor, isClarionReaction, parseClarionMilestones,
  type ClarionUpdateEntityType, type ClarionReactionCount, type ClarionUpdateInput, type ClarionUpdateMediaView, type ClarionUpdateView,
} from "@peebee/shared";
import { db, executeBatch, type DbStatement } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { getCauseById, getCauseBySlug, PUBLIC_CAUSE_STATUSES, requireCauses, type CauseRow } from "./causes.js";
import { absUrl, ChannelsError, type Row } from "./common.js";
import { ownMediaPath } from "./media.js";

/**
 * Clarion updates: the creator's timeline on a Clarion call. Photo and video updates, galleries (each photo or
 * video keeps its own caption), announcements, meeting notes, and achievement cards for the milestones the
 * creator set at creation, added the moment a call reaches them. Anyone signed in can react with an emoji to an
 * update or to one photo or video in a gallery. Only causes (campaigns) live on the server today; the other call
 * types answer "not found" until they have tables of their own.
 */

const TABLES = ["clarion_updates", "clarion_update_media", "clarion_update_reactions"] as const;

export async function clarionUpdatesReady(): Promise<boolean> {
  for (const t of TABLES) if (!(await hasTable(t))) return false;
  return true;
}

async function requireReady() {
  if (!(await clarionUpdatesReady())) throw new ChannelsError("migration_pending", "Updates are not available yet.", 503);
}

export type ClarionEntity = { type: ClarionUpdateEntityType; id: string; ownerId: string; title: string; hints: string[]; cause: CauseRow };

const isEntityType = (v: string): v is ClarionUpdateEntityType => (CLARION_ENTITY_TYPES as readonly string[]).includes(v);

/** Finds a call people may see (or its owner may manage). Causes are found by id or by slug. */
export async function resolveClarionEntity(type: string, idOrSlug: string, viewerId: string | null): Promise<ClarionEntity> {
  const missing = new ChannelsError("not_found", "This Clarion call was not found.", 404);
  if (!isEntityType(type)) throw missing;
  if (type !== "cause") throw missing;
  await requireCauses();
  const cause = (await getCauseById(idOrSlug)) ?? (await getCauseBySlug(idOrSlug));
  if (!cause) throw missing;
  const mine = !!viewerId && cause.owner_id === viewerId;
  if (!mine && (!PUBLIC_CAUSE_STATUSES.includes(cause.status) || cause.environment !== (await getPlatformEnvironment()))) throw missing;
  return { type, id: cause.id, ownerId: cause.owner_id, title: cause.title, hints: [cause.title, String(cause.story ?? "").slice(0, 400)], cause };
}

// ----------------------------------------------------------------- milestones

/** Records an achievement card for each milestone a cause has reached. Safe to call again: each is kept once. */
export async function syncCauseMilestones(causeOrId: CauseRow | string): Promise<number> {
  if (!(await clarionUpdatesReady()) || !(await hasColumn("causes", "milestones_json"))) return 0;
  const cause = typeof causeOrId === "string" ? await getCauseById(causeOrId) : causeOrId;
  if (!cause) return 0;
  const goal = Number(cause.goal_ugx);
  const cards = clarionMilestoneCards(parseClarionMilestones(cause.milestones_json, goal), Number(cause.raised_ugx), goal).filter((m) => m.reached);
  if (!cards.length) return 0;
  const statements: DbStatement[] = cards.map((m) => ({
    sql: "INSERT OR IGNORE INTO clarion_updates (id, entity_type, entity_id, creator_user_id, kind, milestone_key, milestone_label, milestone_detail, milestone_percent) VALUES (?, 'cause', ?, ?, 'milestone', ?, ?, ?, ?)",
    args: [newId("cmu"), cause.id, cause.owner_id, m.key, m.label, m.detail, m.percent],
  }));
  await executeBatch(statements);
  return cards.length;
}

// -------------------------------------------------------------------- reading

type Counts = Map<string, ClarionReactionCount[]>;
const keyOf = (type: "update" | "media", id: string) => type + ":" + id;
const placeholders = (n: number) => Array.from({ length: n }, () => "?").join(", ");

async function reactionsFor(targets: Array<{ type: "update" | "media"; id: string }>, viewerId: string | null): Promise<{ counts: Counts; mine: Map<string, string[]> }> {
  const counts: Counts = new Map();
  const mine = new Map<string, string[]>();
  for (const type of ["update", "media"] as const) {
    const ids = targets.filter((t) => t.type === type).map((t) => t.id);
    for (let i = 0; i < ids.length; i += 80) {
      const chunk = ids.slice(i, i + 80);
      const rows = (await db.execute({
        sql: "SELECT target_id, emoji, COUNT(*) AS n, MIN(created_at) AS first FROM clarion_update_reactions WHERE target_type = ? AND target_id IN (" + placeholders(chunk.length) + ") GROUP BY target_id, emoji ORDER BY n DESC, first ASC",
        args: [type, ...chunk],
      })).rows as Row[];
      for (const r of rows) {
        const k = keyOf(type, String(r.target_id));
        counts.set(k, [...(counts.get(k) ?? []), { emoji: String(r.emoji), count: Number(r.n) }]);
      }
      if (viewerId) {
        const own = (await db.execute({ sql: "SELECT target_id, emoji FROM clarion_update_reactions WHERE target_type = ? AND user_id = ? AND target_id IN (" + placeholders(chunk.length) + ")", args: [type, viewerId, ...chunk] })).rows as Row[];
        for (const r of own) {
          const k = keyOf(type, String(r.target_id));
          mine.set(k, [...(mine.get(k) ?? []), String(r.emoji)]);
        }
      }
    }
  }
  return { counts, mine };
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const str = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));

export async function listClarionUpdates(entity: ClarionEntity, viewerId: string | null, origin: string): Promise<ClarionUpdateView[]> {
  await requireReady();
  if (entity.type === "cause") await syncCauseMilestones(entity.cause).catch(() => 0);
  const rows = (await db.execute({ sql: "SELECT * FROM clarion_updates WHERE entity_type = ? AND entity_id = ? ORDER BY created_at DESC, id DESC LIMIT 60", args: [entity.type, entity.id] })).rows as Row[];
  // Older plain-text updates written before the timeline existed.
  const legacy = entity.type === "cause" && (await hasTable("cause_updates"))
    ? ((await db.execute({ sql: "SELECT id, body, created_at FROM cause_updates WHERE cause_id = ? ORDER BY created_at DESC LIMIT 20", args: [entity.id] })).rows as Row[])
    : [];
  const galleryIds = rows.filter((r) => r.kind === "gallery").map((r) => String(r.id));
  const media = galleryIds.length
    ? ((await db.execute({ sql: "SELECT * FROM clarion_update_media WHERE update_id IN (" + placeholders(galleryIds.length) + ") ORDER BY update_id, position", args: galleryIds })).rows as Row[])
    : [];
  const targets = [
    ...rows.map((r) => ({ type: "update" as const, id: String(r.id) })),
    ...legacy.map((r) => ({ type: "update" as const, id: String(r.id) })),
    ...media.map((m) => ({ type: "media" as const, id: String(m.id) })),
  ];
  const { counts, mine } = await reactionsFor(targets, viewerId);
  const mediaView = (m: Row): ClarionUpdateMediaView => ({
    id: String(m.id), position: Number(m.position), mediaType: m.media_type === "video" ? "video" : "image", url: absUrl(origin, m.url) ?? "",
    thumbnailUrl: absUrl(origin, m.thumbnail_url), caption: str(m.caption), durationSec: num(m.duration_sec),
    reactions: counts.get(keyOf("media", String(m.id))) ?? [], mine: mine.get(keyOf("media", String(m.id))) ?? [],
  });
  const views: ClarionUpdateView[] = [
    ...rows.map((r): ClarionUpdateView => ({
      id: String(r.id), kind: r.kind as ClarionUpdateView["kind"], title: str(r.title), body: str(r.body),
      mediaUrl: absUrl(origin, r.media_url), mediaType: r.media_type === "video" ? "video" : r.media_type === "image" ? "image" : null, mediaDurationSec: num(r.media_duration_sec),
      milestoneLabel: str(r.milestone_label), milestoneDetail: str(r.milestone_detail), milestonePercent: num(r.milestone_percent), createdAt: String(r.created_at),
      media: media.filter((m) => String(m.update_id) === String(r.id)).map(mediaView),
      reactions: counts.get(keyOf("update", String(r.id))) ?? [], mine: mine.get(keyOf("update", String(r.id))) ?? [],
    })),
    ...legacy.map((r): ClarionUpdateView => ({
      id: String(r.id), kind: "text", title: null, body: String(r.body), mediaUrl: null, mediaType: null, mediaDurationSec: null,
      milestoneLabel: null, milestoneDetail: null, milestonePercent: null, createdAt: String(r.created_at), media: [],
      reactions: counts.get(keyOf("update", String(r.id))) ?? [], mine: mine.get(keyOf("update", String(r.id))) ?? [],
    })),
  ];
  // Milestones lead the timeline (newest first), then everything else, newest first.
  return views.sort((a, b) => Number(b.kind === "milestone") - Number(a.kind === "milestone") || b.createdAt.localeCompare(a.createdAt));
}

export function clarionReactionSet(entity: ClarionEntity): string[] {
  return [...clarionReactionsFor(...entity.hints), CLARION_CELEBRATE_REACTION];
}

// -------------------------------------------------------------------- posting

const clip = (v: string | null | undefined, max: number) => (v ?? "").trim().slice(0, max) || null;

export async function postClarionUpdate(userId: string, entity: ClarionEntity, input: ClarionUpdateInput): Promise<string> {
  await requireReady();
  if (entity.ownerId !== userId) throw new ChannelsError("not_found", "This Clarion call was not found.", 404);
  if (entity.type === "cause") {
    const cfg = await requireCauses();
    if (!cfg.causes.updatesEnabled) throw new ChannelsError("updates_off", "Updates are not available.", 400);
  }
  const recent = Number(((await db.execute({ sql: "SELECT COUNT(*) AS n FROM clarion_updates WHERE creator_user_id = ? AND kind <> 'milestone' AND created_at > datetime('now', '-1 hour')", args: [userId] })).rows[0] as Row).n);
  if (recent >= 20) throw new ChannelsError("rate_limited", "You have posted a lot of updates. Please wait a little.", 429);

  const title = clip(input.title, 100);
  const body = clip(input.body, 1000);
  const id = newId("clu");
  const statements: DbStatement[] = [];
  const insert = (media: { url: string | null; type: string | null; duration: number | null }) => ({
    sql: "INSERT INTO clarion_updates (id, entity_type, entity_id, creator_user_id, kind, title, body, media_url, media_type, media_duration_sec) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    args: [id, entity.type, entity.id, userId, input.kind, title, body, media.url, media.type, media.duration],
  });
  const duration = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.min(Math.round(v), 6 * 3600) : null);

  switch (input.kind) {
    case "text": case "announcement": case "meeting": {
      if ((title ?? "").length + (body ?? "").length < 3) throw new ChannelsError("invalid_update", "Write a title or a few words.", 400);
      statements.push(insert({ url: null, type: null, duration: null }));
      break;
    }
    case "media": {
      const url = ownMediaPath(input.mediaPath);
      const type = input.mediaType === "video" ? "video" : input.mediaType === "image" ? "image" : null;
      if (!url || !type) throw new ChannelsError("invalid_media", "Add a photo or a video.", 400);
      if (!title) throw new ChannelsError("invalid_title", "Give the update a title.", 400);
      statements.push(insert({ url, type, duration: type === "video" ? duration(input.mediaDurationSec) : null }));
      break;
    }
    case "gallery": {
      const items = (input.media ?? []).slice(0, 30);
      if (!title) throw new ChannelsError("invalid_title", "Give the gallery a title.", 400);
      if (items.length < 2) throw new ChannelsError("invalid_media", "A gallery needs at least two photos or videos.", 400);
      if ((input.media ?? []).length > 30) throw new ChannelsError("invalid_media", "A gallery holds up to 30 photos and videos.", 400);
      statements.push(insert({ url: null, type: null, duration: null }));
      items.forEach((m, position) => {
        const url = ownMediaPath(m.path);
        if (!url || (m.mediaType !== "image" && m.mediaType !== "video")) throw new ChannelsError("invalid_media", "One of the photos or videos could not be used.", 400);
        statements.push({
          sql: "INSERT INTO clarion_update_media (id, update_id, position, media_type, url, thumbnail_url, caption, duration_sec) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
          args: [newId("clm"), id, position, m.mediaType, url, ownMediaPath(m.thumbnailPath), clip(m.caption, 300), m.mediaType === "video" ? duration(m.durationSec) : null],
        });
      });
      break;
    }
    default:
      throw new ChannelsError("invalid_kind", "Choose what kind of update this is.", 400);
  }
  await executeBatch(statements);
  return id;
}

// ------------------------------------------------------------------ reactions

/** Finds the call an update or a gallery photo belongs to, so the reaction can be checked against it. */
async function entityForTarget(targetType: "update" | "media", targetId: string): Promise<{ type: string; id: string } | null> {
  if (targetType === "media") {
    const r = (await db.execute({ sql: "SELECT u.entity_type, u.entity_id FROM clarion_update_media m JOIN clarion_updates u ON u.id = m.update_id WHERE m.id = ?", args: [targetId] })).rows[0] as Row | undefined;
    return r ? { type: String(r.entity_type), id: String(r.entity_id) } : null;
  }
  const r = (await db.execute({ sql: "SELECT entity_type, entity_id FROM clarion_updates WHERE id = ?", args: [targetId] })).rows[0] as Row | undefined;
  if (r) return { type: String(r.entity_type), id: String(r.entity_id) };
  if (await hasTable("cause_updates")) {
    const l = (await db.execute({ sql: "SELECT cause_id FROM cause_updates WHERE id = ?", args: [targetId] })).rows[0] as Row | undefined;
    if (l) return { type: "cause", id: String(l.cause_id) };
  }
  return null;
}

export async function toggleClarionReaction(userId: string, targetType: "update" | "media", targetId: string, emoji: string) {
  await requireReady();
  if (!isClarionReaction(emoji)) throw new ChannelsError("invalid_reaction", "Pick one of the reactions.", 400);
  const owner = await entityForTarget(targetType, targetId);
  if (!owner) throw new ChannelsError("not_found", "This update was not found.", 404);
  const entity = await resolveClarionEntity(owner.type, owner.id, userId);
  if (!clarionReactionSet(entity).includes(emoji)) throw new ChannelsError("invalid_reaction", "Pick one of the reactions.", 400);
  const removed = await db.execute({ sql: "DELETE FROM clarion_update_reactions WHERE target_type = ? AND target_id = ? AND user_id = ? AND emoji = ?", args: [targetType, targetId, userId, emoji] });
  if (removed.rowsAffected === 0) {
    const own = Number(((await db.execute({ sql: "SELECT COUNT(*) AS n FROM clarion_update_reactions WHERE target_type = ? AND target_id = ? AND user_id = ?", args: [targetType, targetId, userId] })).rows[0] as Row).n);
    if (own >= 5) throw new ChannelsError("too_many_reactions", "You can add up to five reactions here.", 400);
    await db.execute({ sql: "INSERT OR IGNORE INTO clarion_update_reactions (id, target_type, target_id, user_id, emoji) VALUES (?, ?, ?, ?, ?)", args: [newId("clr"), targetType, targetId, userId, emoji] });
  }
  const { counts, mine } = await reactionsFor([{ type: targetType, id: targetId }], userId);
  return { reacted: removed.rowsAffected === 0, reactions: counts.get(keyOf(targetType, targetId)) ?? [], mine: mine.get(keyOf(targetType, targetId)) ?? [] };
}
