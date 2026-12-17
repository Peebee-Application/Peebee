import { Hono } from "hono";
import { z } from "zod";
import { requireAuth } from "../auth/middleware.js";
import { consume } from "../lib/ratelimit.js";
import { clarionReactionSet, listClarionUpdates, postClarionUpdate, resolveClarionEntity, toggleClarionReaction } from "./clarion-updates.js";
import { ChannelsError, fail } from "./common.js";
import { optionalUser, originOf } from "./viewer.js";

/** Clarion updates: the timeline on a call, posting to it, and emoji reactions on updates and gallery photos. */
export const clarionUpdatesRoutes = new Hono();

clarionUpdatesRoutes.get("/public/clarion/:type/:id/updates", async (c) => {
  try {
    const user = await optionalUser(c);
    const entity = await resolveClarionEntity(c.req.param("type") as string, c.req.param("id") as string, user?.id ?? null);
    c.header("Cache-Control", "private, no-store");
    return c.json({ updates: await listClarionUpdates(entity, user?.id ?? null, originOf(c)), reactions: clarionReactionSet(entity), canPost: !!user && user.id === entity.ownerId });
  } catch (err) {
    return fail(c, err);
  }
});

const mediaItem = z.object({
  mediaType: z.enum(["image", "video"]),
  path: z.string().max(400),
  thumbnailPath: z.string().max(400).nullable().optional(),
  caption: z.string().max(600).nullable().optional(),
  durationSec: z.number().nullable().optional(),
});
const updateSchema = z.object({
  kind: z.enum(["text", "announcement", "meeting", "media", "gallery"]),
  title: z.string().max(200).nullable().optional(),
  body: z.string().max(2000).nullable().optional(),
  mediaPath: z.string().max(400).nullable().optional(),
  mediaType: z.enum(["image", "video"]).nullable().optional(),
  mediaDurationSec: z.number().nullable().optional(),
  media: z.array(mediaItem).max(40).optional(),
});

clarionUpdatesRoutes.post("/creator/clarion/:type/:id/updates", requireAuth, async (c) => {
  try {
    const userId = c.get("user").sub;
    const body = updateSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) throw new ChannelsError("invalid_body", "Check the update and try again.", 400);
    const entity = await resolveClarionEntity(c.req.param("type") as string, c.req.param("id") as string, userId);
    const id = await postClarionUpdate(userId, entity, body.data);
    return c.json({ id }, 201);
  } catch (err) {
    return fail(c, err);
  }
});

const reactionSchema = z.object({ targetType: z.enum(["update", "media"]), targetId: z.string().min(1).max(80), emoji: z.string().min(1).max(16) });

clarionUpdatesRoutes.post("/clarion/reactions", requireAuth, async (c) => {
  try {
    const userId = c.get("user").sub;
    const limit = await consume("clarion-react:" + userId, 120, 600);
    if (!limit.allowed) throw new ChannelsError("rate_limited", "Too many reactions. Please wait a moment.", 429);
    const body = reactionSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) throw new ChannelsError("invalid_body", "Pick a reaction.", 400);
    return c.json(await toggleClarionReaction(userId, body.data.targetType, body.data.targetId, body.data.emoji));
  } catch (err) {
    return fail(c, err);
  }
});
