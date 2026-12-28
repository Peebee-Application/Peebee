/**
 * A profile photo for any signed-in account — customers primarily (the
 * point: a rider sees who they're delivering to, the same trust signal the
 * rider's own photo already gives customers), but usable by staff for
 * their own avatar too. Riders keep their existing, separate
 * riders.profile_photo_key — this doesn't touch that.
 */

import { Hono } from "hono";
import { z } from "zod";
import { db } from "../db/client.js";
import { requireAuth } from "../auth/middleware.js";
import { baseMimeType, extensionForMime } from "../lib/mime.js";
import { getR2Bucket, uploadResponseHeaders } from "../storage/r2.js";
import { inPractice } from "../db/practice-context.js";
import { hasColumn } from "../lib/schema.js";
import { getUsernamePolicy } from "./username-settings.js";
import { discoveryRoutes } from "./discovery.js";
import { consume } from "../lib/ratelimit.js";
import { normalizeUsername, USERNAME_PATTERN } from "@peebee/shared/account-username";

export const userRoutes = new Hono();
userRoutes.use("*", requireAuth);
userRoutes.route("/", discoveryRoutes);

userRoutes.get("/users/me/username", async (c) => {
  const { sub } = c.get("user");
  const { enabled, minLength, maxLength } = await getUsernamePolicy();
  const supported = !inPractice() && !sub.startsWith("prac_") && await hasColumn("users", "username");
  const row = supported ? (await db.execute({
    sql: "SELECT username FROM users WHERE id = ? AND status = 'active'",
    args: [sub],
  })).rows[0] : undefined;
  c.header("Cache-Control", "private, no-store");
  return c.json({ username: (row?.username as string | null | undefined) ?? null, canEdit: enabled && !!row, minLength, maxLength });
});

userRoutes.get("/users/me/username/available", async (c) => {
  const { sub } = c.get("user");
  const policy = await getUsernamePolicy();
  if (!policy.enabled || inPractice() || sub.startsWith("prac_") || !(await hasColumn("users", "username"))) {
    return c.json({ error: "username_unavailable", message: "Username checking is currently unavailable." }, 403);
  }
  const rate = await consume(`username-available:${sub}`, 30, 60);
  if (!rate.allowed) {
    c.header("Retry-After", String(rate.retryAfterSeconds));
    return c.json({ error: "rate_limited", message: "Too many username checks. Wait a moment." }, 429);
  }
  const username = normalizeUsername(c.req.query("u") ?? "");
  c.header("Cache-Control", "private, no-store");
  if (!USERNAME_PATTERN.test(username) || username.length < policy.minLength || username.length > policy.maxLength) {
    return c.json({ username, available: false, reason: "invalid" as const });
  }
  if (policy.reserved.includes(username)) {
    return c.json({ username, available: false, reason: "reserved" as const });
  }
  const existing = await db.execute({
    sql: "SELECT 1 FROM users WHERE username = ? AND id != ? LIMIT 1",
    args: [username, sub],
  });
  if (existing.rows.length > 0) {
    return c.json({ username, available: false, reason: "taken" as const });
  }
  return c.json({ username, available: true });
});

userRoutes.patch("/users/me/username", async (c) => {
  const { sub } = c.get("user");
  const policy = await getUsernamePolicy();
  if (!policy.enabled || inPractice() || sub.startsWith("prac_") || !(await hasColumn("users", "username"))) {
    return c.json({ error: "username_unavailable", message: "Username editing is currently unavailable." }, 403);
  }
  const body = z.object({ username: z.string() }).strict().safeParse(await c.req.json().catch(() => null));
  const username = body.success ? normalizeUsername(body.data.username) : "";
  if (!USERNAME_PATTERN.test(username) || username.length < policy.minLength || username.length > policy.maxLength) {
    return c.json({
      error: "invalid_username",
      message: `Use ${policy.minLength}–${policy.maxLength} letters, numbers or underscores.`,
    }, 400);
  }
  if (policy.reserved.includes(username)) {
    return c.json({ error: "username_unavailable", message: "That username is unavailable." }, 409);
  }
  // The unique index makes competing claims atomic, including simultaneous requests.
  const result = await db.execute({
    sql: "UPDATE OR IGNORE users SET username = ?, updated_at = datetime('now') WHERE id = ? AND status = 'active'",
    args: [username, sub],
  });
  if (!result.rowsAffected) {
    return c.json({ error: "username_unavailable", message: "That username is unavailable." }, 409);
  }
  return c.json({ username });
});

userRoutes.patch("/users/me/profile", async (c) => {
  const parsed = z.object({ name: z.string().trim().min(1).max(80) }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", message: "Enter a display name between 1 and 80 characters." }, 400);
  await db.execute({ sql: "UPDATE users SET name = ?, updated_at = datetime('now') WHERE id = ?", args: [parsed.data.name, c.get("user").sub] });
  return c.json({ name: parsed.data.name });
});

const MAX_PROFILE_PHOTO_BYTES = 4 * 1024 * 1024;
const ALLOWED_PHOTO_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);

userRoutes.post("/users/me/profile-photo", async (c) => {
  const user = c.get("user");
  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return c.json({ error: "missing_file" }, 400);
  if (!ALLOWED_PHOTO_MIME.has(baseMimeType(file.type))) return c.json({ error: "unsupported_file_type" }, 400);
  if (file.size > MAX_PROFILE_PHOTO_BYTES) return c.json({ error: "file_too_large" }, 400);

  const ext = extensionForMime(file.type, "jpg");
  const key = `users/${user.sub}/profile-photo.${ext}`;
  const bucket = getR2Bucket();
  await bucket.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type } });

  await db.execute({
    sql: "UPDATE users SET profile_photo_key = ?, updated_at = datetime('now') WHERE id = ?",
    args: [key, user.sub],
  });

  return c.json({ hasProfilePhoto: true });
});

userRoutes.delete("/users/me/profile-photo", async (c) => {
  const user = c.get("user");
  await db.execute({
    sql: "UPDATE users SET profile_photo_key = NULL, updated_at = datetime('now') WHERE id = ?",
    args: [user.sub],
  });
  return c.json({ hasProfilePhoto: false });
});

/**
 * Streams a user's photo. Visible to: the user themself, any staff
 * account, or a rider who has (or has had) an order matched to this
 * customer — the same relationship that already lets a customer see their
 * rider's photo, just in the other direction.
 */
userRoutes.get("/users/:userId/photo", async (c) => {
  const userId = c.req.param("userId") as string;
  const user = c.get("user");

  if (user.sub !== userId && user.role !== "admin") {
    const related = await db.execute({
      sql: "SELECT 1 FROM orders WHERE customer_id = ? AND rider_id = ? LIMIT 1",
      args: [userId, user.sub],
    });
    if (related.rows.length === 0) return c.json({ error: "forbidden" }, 403);
  }

  const res = await db.execute({ sql: "SELECT profile_photo_key FROM users WHERE id = ?", args: [userId] });
  const key = res.rows[0]?.profile_photo_key as string | null | undefined;
  if (!key) return c.json({ error: "not_found" }, 404);

  const bucket = getR2Bucket();
  const object = await bucket.get(key);
  if (!object) return c.json({ error: "not_found" }, 404);

  return new Response(object.body, {
    headers: { ...uploadResponseHeaders(object.httpMetadata?.contentType, "image/jpeg"), "Cache-Control": "private, max-age=3600" },
  });
});
