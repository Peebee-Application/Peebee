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
const publicColumns = `username, CASE
  WHEN email IS NOT NULL AND lower(trim(name)) = lower(substr(email, 1, instr(email, '@') - 1)) THEN NULL
  ELSE name END AS display_name`;

function toPublicProfile(row: Record<string, unknown>): DiscoverableProfile {
  const name = typeof row.display_name === "string" ? row.display_name.trim() : "";
  return {
    username: String(row.username),
    displayName: /^[\p{L}\p{M}\p{Zs}.'’\-]+$/u.test(name) ? name : null,
  };
}

async function discoveryPolicy(userId: string) {
  const { discovery } = await getUsernamePolicy();
  if (!discovery.enabled || inPractice() || isDemoUserId(userId) || !await hasColumn("users", "username")) return null;
  return discovery;
}

async function eligibleAccounts() {
  const demoCheck = await hasColumn("users", "is_demo") ? "AND COALESCE(is_demo, 0) = 0" : "";
  return `status = 'active' AND username IS NOT NULL AND ${realPeopleOnly("id")} ${demoCheck}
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
    return c.json({ error: "invalid_username", message: "Enter a username using letters, numbers or underscores." }, 400);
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
