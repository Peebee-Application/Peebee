import { requireCauses, liveCauses } from "../channels/causes.js";
import { z } from "zod";
import { getPlatformEnvironment } from "../lib/settings.js";
import { getR2Bucket, uploadResponseHeaders } from "../storage/r2.js";
import { Hono } from "hono";
import { normalizeUsername, USERNAME_PATTERN, type DiscoverableProfile } from "@peebee/shared/account-username";
import { db } from "../db/client.js";
import { inPractice } from "../db/practice-context.js";
import { consume } from "../lib/ratelimit.js";
import { hasColumn } from "../lib/schema.js";
import { isDemoUserId, realPeopleOnly } from "../practice/people.js";
import { getUsernamePolicy } from "./username-settings.js";

export const discoveryRoutes = new Hono();

// The account name sometimes defaults to the local part of an email.
// Suppress that fallback, along with names containing contact-like characters.
const publicColumns = `id, username, (discovery_visibility=2 AND profile_photo_key IS NOT NULL) AS photo, CASE
  WHEN email IS NOT NULL AND lower(trim(name)) = lower(substr(email, 1, instr(email, '@') - 1)) THEN NULL
  ELSE name END AS display_name`;

function toPublicProfile(row: Record<string, unknown>): DiscoverableProfile {
  const name = typeof row.display_name === "string" ? row.display_name.trim() : "";
  return {
    id: String(row.id),
    hasPhoto: !!row.photo,
    username: String(row.username),
    displayName: /^[\p{L}\p{M}\p{Zs}.'’\-]+$/u.test(name) ? name : null,
  };
}

async function discoveryPolicy(userId: string) {
  const { discovery } = await getUsernamePolicy();
  if (
    !discovery.enabled ||
    inPractice() ||
    isDemoUserId(userId) ||
    !(await hasColumn("users", "username")) ||
    !(await hasColumn("users", "discovery_visibility"))
  )
    return null;
  return discovery;
}

async function eligibleAccounts() {
  const demoCheck = (await hasColumn("users", "is_demo")) ? "AND COALESCE(is_demo, 0) = 0" : "";
  return `discovery_visibility > 0 AND status = 'active' AND username IS NOT NULL AND ${realPeopleOnly("id")} ${demoCheck}
    AND (phone IS NULL OR username != ltrim(phone, '+'))`;
}

discoveryRoutes.use("/users/discovery/*", async (c, next) => {
  c.header("Cache-Control", "private, no-store");
  await next();
});

discoveryRoutes.get("/users/discovery/search", async (c) => {
  const { sub } = c.get("user");
  const policy = await discoveryPolicy(sub);
  if (!policy) return c.json({ error: "discovery_unavailable", message: "People search is unavailable." }, 403);
  const query = normalizeUsername(c.req.query("q") ?? "");
  if (!USERNAME_PATTERN.test(query) || query.length > 64) {
    return c.json(
      { error: "invalid_username", message: "Enter a username using letters, numbers or underscores." },
      400,
    );
  }
  const rate = await consume(`username-discovery:${sub}`, policy.requestsPerMinute, 60);
  if (!rate.allowed) {
    c.header("Retry-After", String(rate.retryAfterSeconds));
    return c.json({ error: "rate_limited", message: "Wait a moment before searching again." }, 429);
  }

  const prefix = query.length >= policy.minPrefixLength;
  // All stored handle characters sort before "{". Range bounds keep the
  // lookup on the username index and treat underscores as literal text.
  const result = await db.execute({
    sql: `SELECT ${publicColumns} FROM users WHERE ${await eligibleAccounts()}
      AND ${prefix ? "username >= ? AND username < ?" : "username = ?"}
      ORDER BY username LIMIT ?`,
    args: prefix ? [query, query + "{", policy.resultLimit] : [query, 1],
  });
  return c.json({ profiles: result.rows.map(toPublicProfile), minPrefixLength: policy.minPrefixLength });
});

discoveryRoutes.get("/users/discovery/profiles/:username", async (c) => {
  const { sub } = c.get("user");
  const policy = await discoveryPolicy(sub);
  const username = normalizeUsername(c.req.param("username"));
  const notFound = { error: "not_found", message: "This profile is unavailable." };
  if (!policy || !USERNAME_PATTERN.test(username) || username.length > 64) return c.json(notFound, 404);
  const rate = await consume(`username-discovery:${sub}`, policy.requestsPerMinute, 60);
  if (!rate.allowed) {
    c.header("Retry-After", String(rate.retryAfterSeconds));
    return c.json({ error: "rate_limited", message: "Wait a moment before opening another profile." }, 429);
  }

  const result = await db.execute({
    sql: `SELECT ${publicColumns} FROM users WHERE username = ? AND ${await eligibleAccounts()}`,
    args: [username],
  });
  return result.rows[0] ? c.json({ profile: toPublicProfile(result.rows[0]) }) : c.json(notFound, 404);
});

discoveryRoutes.get("/users/discovery/settings", async (c) => {
  const { sub } = c.get("user");
  if (!(await discoveryPolicy(sub))) return c.json({ error: "unavailable" }, 403);
  const result = await db.execute({ sql: "SELECT discovery_visibility FROM users WHERE id=?", args: [sub] });
  const level = Number(result.rows[0]?.discovery_visibility);
  return c.json({ discoverable: level > 0, showPhoto: level === 2 });
});

discoveryRoutes.put("/users/discovery/settings", async (c) => {
  const { sub } = c.get("user");
  const input = z
    .object({ discoverable: z.boolean(), showPhoto: z.boolean() })
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!input.success) return c.json({ error: "invalid_settings" }, 400);
  const { discoverable, showPhoto } = input.data;
  if (
    inPractice() ||
    isDemoUserId(sub) ||
    !(await hasColumn("users", "discovery_visibility")) ||
    (discoverable && !(await discoveryPolicy(sub)))
  )
    return c.json({ error: "unavailable" }, 403);
  const result = await db.execute({
    sql: "UPDATE users SET discovery_visibility=? WHERE id=? AND status='active' AND (?=0 OR username IS NOT NULL)",
    args: [discoverable ? (showPhoto ? 2 : 1) : 0, sub, Number(discoverable)],
  });
  if (!result.rowsAffected) return c.json({ error: "username_required", message: "Set a username first." }, 400);
  return c.json({ discoverable, showPhoto: discoverable && showPhoto });
});

discoveryRoutes.get("/users/discovery/photo/:id", async (c) => {
  const { sub } = c.get("user");
  const policy = await discoveryPolicy(sub);
  if (!policy) return c.notFound();
  if (!(await consume("discovery-photo:" + sub, policy.requestsPerMinute * policy.resultLimit, 60)).allowed)
    return c.json({ error: "rate_limited" }, 429);
  const row = await db.execute({
    sql: `SELECT profile_photo_key FROM users WHERE id=? AND discovery_visibility=2 AND ${await eligibleAccounts()}`,
    args: [c.req.param("id")],
  });
  const key = row.rows[0]?.profile_photo_key;
  const object = typeof key === "string" && key ? await getR2Bucket().get(key) : null;
  if (!object) return c.notFound();
  return new Response(object.body, {
    headers: {
      ...uploadResponseHeaders(object.httpMetadata?.contentType, "image/jpeg"),
      "Cache-Control": "private, no-store",
    },
  });
});

// Both participants must opt in. Resolve handles at read time so opting out
// also removes the account from inboxes and previously opened threads.
discoveryRoutes.get("/users/discovery/messages", async (c) => {
  const { sub } = c.get("user");
  const policy = await discoveryPolicy(sub);
  if (!policy) return c.json({ error: "unavailable" }, 403);
  const peer = c.req.query("peer") || null;
  const eligible = await eligibleAccounts();
  const result = await db.execute({
    sql: `WITH visible AS (SELECT id, username FROM users WHERE ${eligible})
      SELECT m.id, v.username, m.sender=? AS mine, m.body, m.campaign, m.created_at
      FROM people_messages m JOIN visible v ON v.id=CASE WHEN m.sender=? THEN m.recipient ELSE m.sender END
      WHERE m.environment=? AND (m.sender=? OR m.recipient=?) AND EXISTS(SELECT 1 FROM visible WHERE id=?)
      AND (? IS NULL OR v.id=?) ORDER BY m.id DESC LIMIT ?`,
    args: [sub, sub, await getPlatformEnvironment(), sub, sub, sub, peer, peer, policy.resultLimit],
  });
  return c.json({ messages: result.rows.map((row) => ({ ...row, mine: !!row.mine })) });
});

discoveryRoutes.post("/users/discovery/messages", async (c) => {
  const { sub } = c.get("user");
  const policy = await discoveryPolicy(sub);
  if (!policy) return c.json({ error: "unavailable" }, 403);
  const input = z
    .object({
      peer: z.string(),
      body: z.string().trim().min(1).max(2000),
      campaign: z
        .string()
        .regex(/^[a-zA-Z0-9_-]+$/)
        .max(200)
        .optional(),
    })
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!input.success || input.data.peer === sub) return c.json({ error: "invalid_message" }, 400);
  if (!(await consume("people-message:" + sub, policy.requestsPerMinute, 60)).allowed)
    return c.json({ error: "rate_limited" }, 429);
  const { peer, body, campaign } = input.data;
  if (campaign) {
    try {
      await requireCauses();
      if (!(await liveCauses(30)).some((item) => item.slug === campaign))
        return c.json({ error: "campaign_unavailable" }, 404);
    } catch {
      return c.json({ error: "campaign_unavailable" }, 403);
    }
  }
  const result = await db.execute({
    sql: `INSERT INTO people_messages(environment,sender,recipient,body,campaign)
      SELECT ?,?,?,?,? WHERE (SELECT count(*) FROM users WHERE id IN (?,?) AND ${await eligibleAccounts()})=2`,
    args: [await getPlatformEnvironment(), sub, peer, body, campaign ?? null, sub, peer],
  });
  if (!result.rowsAffected)
    return c.json({ error: "unavailable", message: "Both people must be discoverable to chat." }, 403);
  return c.json({ ok: true });
});
