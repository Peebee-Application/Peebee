import { Hono } from "hono";
import { z } from "zod";
import bcrypt from "bcryptjs";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { db } from "../db/client.js";
import { clientIp, consume, hashKey } from "../lib/ratelimit.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { requireAuth } from "../auth/middleware.js";
import { hasPeebeeRole } from "../auth/roles.js";
import { securityAccount } from "../security/state.js";
import { issueSessionToken } from "../security/tokens.js";
import { hasTable } from "../lib/schema.js";
import { policy, ready, event, now } from "./policy.js";
import { getIdentityPlatformPolicy } from "./routing.js";

export const passkeyRoutes = new Hono();
const site = () => new URL(process.env.PROVIDER_APP_URL || "https://provider.peebee.online");

const PEEBEE_APP_ORIGINS = [
  "https://peebee.online",
  "https://app.peebee.online",
  "https://customer.peebee.online",
  "https://rider.peebee.online",
  "https://provider.peebee.online",
  "https://merchant.peebee.online",
  "https://partner.peebee.online",
  "https://car.peebee.online",
  "https://restaurant.peebee.online",
  "https://pharmacy.peebee.online",
  "https://work.peebee.online",
  "https://learn.peebee.online",
  "https://gas.peebee.online",
  "https://admin.peebee.online",
];

async function passkeyRpConfig() {
  const providerSite = site();
  const platform = await getIdentityPlatformPolicy();
  const customRpId = process.env.WEBAUTHN_RP_ID?.trim();
  const crossApp = platform.crossAppPasskeys || Boolean(customRpId);
  const rpID = customRpId || (crossApp ? "peebee.online" : providerSite.hostname);
  const extraOrigins = (process.env.WEBAUTHN_ALLOWED_ORIGINS || "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  const origins = crossApp
    ? Array.from(new Set([providerSite.origin, ...PEEBEE_APP_ORIGINS, ...extraOrigins]))
    : [providerSite.origin, ...extraOrigins];
  const expectedRPID = crossApp ? Array.from(new Set([rpID, providerSite.hostname])) : rpID;
  return {
    rpName: crossApp ? "Peebee" : "Peebee Provider",
    rpID,
    expectedRPID,
    expectedOrigin: origins.length === 1 ? origins[0] : origins,
    requireUserVerification: true as const,
  };
}

export async function userHasPasskey(userId: string): Promise<boolean> {
  if (!(await hasTable("provider_passkeys"))) return false;
  const row = (
    await db.execute({ sql: "SELECT 1 FROM provider_passkeys WHERE user_id = ? LIMIT 1", args: [userId] })
  ).rows[0];
  return Boolean(row);
}

export async function createStepUpPasskeyOptions(challengeId: string, userId: string, expiresAtMs: number) {
  if (!(await hasTable("provider_passkeys")) || !(await hasTable("security_passkey_challenges"))) return null;
  const rows = (
    await db.execute({ sql: "SELECT id FROM provider_passkeys WHERE user_id = ?", args: [userId] })
  ).rows;
  if (!rows.length) return null;
  const cfg = await passkeyRpConfig();
  const options = await generateAuthenticationOptions({
    rpID: cfg.rpID,
    userVerification: "required",
    allowCredentials: rows.map((r) => ({ id: String(r.id) })),
  });
  await db.execute({
    sql: `INSERT OR REPLACE INTO security_passkey_challenges(challenge_id, user_id, webauthn_challenge, expires_at)
          VALUES(?, ?, ?, ?)`,
    args: [challengeId, userId, options.challenge, Math.floor(expiresAtMs / 1000)],
  });
  return options;
}

export async function verifyStepUpPasskeyAssertion(
  challengeId: string,
  userId: string,
  assertion: unknown,
): Promise<boolean> {
  if (!(await hasTable("provider_passkeys")) || !(await hasTable("security_passkey_challenges"))) return false;
  const parsed = z.object({ id: z.string().min(1) }).passthrough().safeParse(assertion);
  if (!parsed.success) return false;
  const response = parsed.data;

  const chRow = (
    await db.execute({
      sql: "DELETE FROM security_passkey_challenges WHERE challenge_id = ? AND user_id = ? AND expires_at > ? RETURNING webauthn_challenge",
      args: [challengeId, userId, now()],
    })
  ).rows[0];
  if (!chRow?.webauthn_challenge) return false;

  const key = (
    await db.execute({
      sql: "SELECT id, public_key, counter FROM provider_passkeys WHERE id = ? AND user_id = ?",
      args: [response.id, userId],
    })
  ).rows[0];
  if (!key) return false;

  const cfg = await passkeyRpConfig();
  const result = await verifyAuthenticationResponse({
    expectedOrigin: cfg.expectedOrigin,
    expectedRPID: cfg.expectedRPID,
    requireUserVerification: cfg.requireUserVerification,
    expectedChallenge: String(chRow.webauthn_challenge),
    response: response as unknown as Parameters<typeof verifyAuthenticationResponse>[0]["response"],
    credential: {
      id: String(key.id),
      publicKey: new Uint8Array(Buffer.from(String(key.public_key), "base64url")),
      counter: Number(key.counter),
    },
  }).catch(() => null);
  if (!result?.verified) return false;

  const updated = await db.execute({
    sql: "UPDATE provider_passkeys SET counter = ?, last_used = ? WHERE id = ? AND user_id = ? AND counter = ?",
    args: [result.authenticationInfo.newCounter, now(), String(key.id), userId, Number(key.counter)],
  });
  return updated.rowsAffected === 1;
}

const enabled = async () => (await policy()).passkeys && (await ready()) && (await getPlatformEnvironment()) === "live";
passkeyRoutes.get("/options", async (c) => {
  const cfg = await passkeyRpConfig();
  return c.json({ enabled: await enabled(), rpID: cfg.rpID });
});
passkeyRoutes.use("*", async (c, next) => {
  if (!(await enabled())) return c.json({ error: "disabled" }, 403);
  if (!(await consume("identity:key:" + (await hashKey(clientIp(c))), (await policy()).keyAttempts, 60)).allowed)
    return c.json({ error: "rate_limited" }, 429);
  await next();
});
passkeyRoutes.get("/list", requireAuth, async (c) => {
  const user = c.get("user").sub;
  const rows = (
    await db.execute({
      sql: "SELECT id, created_at, last_used FROM provider_passkeys WHERE user_id = ? ORDER BY created_at DESC",
      args: [user],
    })
  ).rows;
  return c.json({ keys: rows });
});
async function challenge(options: { challenge: string }, user: string | null) {
  const id = crypto.randomUUID();
  await db.execute({
    sql: "INSERT INTO provider_key_challenges VALUES(?,?,?,?)",
    args: [id, user, options.challenge, now() + (await policy()).challengeMinutes * 60],
  });
  return { id, options };
}
async function take(id: string, user: string | null) {
  const row = (
    await db.execute({
      sql: "DELETE FROM provider_key_challenges WHERE id=? AND user_id IS ? AND expires_at>? RETURNING challenge",
      args: [id, user, now()],
    })
  ).rows[0];
  return row ? String(row.challenge) : null;
}
const answer = z.object({ id: z.string().uuid(), response: z.object({ id: z.string().min(1) }).passthrough() });
passkeyRoutes.post("/login", async (c) => {
  const cfg = await passkeyRpConfig();
  return c.json(await challenge(await generateAuthenticationOptions({ rpID: cfg.rpID, userVerification: "required" }), null));
});
passkeyRoutes.post("/authenticate", async (c) => {
  const input = answer.safeParse(await c.req.json().catch(() => null));
  if (!input.success) return c.json({ error: "invalid" }, 400);
  const { id, response } = input.data;
  const expectedChallenge = await take(id, null);
  const key = (
    await db.execute({
      sql: "SELECT k.*,u.phone,u.status,u.password_set_at,u.role,u.admin_role FROM provider_passkeys k JOIN users u ON u.id=k.user_id WHERE k.id=?",
      args: [response.id],
    })
  ).rows[0];
  if (
    !expectedChallenge ||
    !key ||
    key.status !== "active" ||
    key.role === "admin" ||
    key.admin_role ||
    key.password_set_at !== key.password_version
  )
    return c.json({ error: "invalid" }, 401);
  const user = String(key.user_id),
    epoch = key.epoch ? String(key.epoch) : null;
  if (((await securityAccount(user))?.token_epoch || null) !== epoch) return c.json({ error: "invalid" }, 401);
  const role = (await hasPeebeeRole(user, "customer")) ? "customer" : (await hasPeebeeRole(user, "rider")) ? "rider" : null;
  if (!role) return c.json({ error: "invalid" }, 401);
  const cfg = await passkeyRpConfig();
  const result = await verifyAuthenticationResponse({
    expectedOrigin: cfg.expectedOrigin,
    expectedRPID: cfg.expectedRPID,
    requireUserVerification: cfg.requireUserVerification,
    expectedChallenge,
    response: response as unknown as Parameters<typeof verifyAuthenticationResponse>[0]["response"],
    credential: {
      id: response.id,
      publicKey: new Uint8Array(Buffer.from(String(key.public_key), "base64url")),
      counter: Number(key.counter),
    },
  }).catch(() => null);
  if (!result?.verified) return c.json({ error: "invalid" }, 401);
  const updated = await db.execute({
    sql: "UPDATE provider_passkeys SET counter=?,last_used=? WHERE id=? AND counter=?",
    args: [result.authenticationInfo.newCounter, now(), response.id, Number(key.counter)],
  });
  if (!updated.rowsAffected) return c.json({ error: "invalid" }, 401);
  await db.execute({ sql: "UPDATE users SET last_login_at=datetime('now') WHERE id=?", args: [user] });
  await event(user, "live", "passkey.login");
  return c.json({ token: await issueSessionToken({ sub: user, phone: String(key.phone), role }, undefined, epoch) });
});
passkeyRoutes.post("/register", requireAuth, async (c) => {
  const user = c.get("user").sub;
  const cfg = await passkeyRpConfig();
  const opts = await generateRegistrationOptions({
    rpName: cfg.rpName,
    rpID: cfg.rpID,
    userID: new TextEncoder().encode(user),
    userName: user,
    attestationType: "none",
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
  });
  return c.json(await challenge(opts, user));
});
passkeyRoutes.post("/save", requireAuth, async (c) => {
  const user = c.get("user").sub;
  const input = answer.extend({ password: z.string().min(1).max(256) }).safeParse(await c.req.json().catch(() => null));
  if (!input.success) return c.json({ error: "invalid" }, 400);
  const { id, response, password } = input.data,
    expectedChallenge = await take(id, user);
  if (!expectedChallenge) return c.json({ error: "expired" }, 409);
  const row = (
    await db.execute({
      sql: "SELECT password_hash,password_set_at FROM users WHERE id=? AND role!='admin' AND admin_role IS NULL AND status='active'",
      args: [user],
    })
  ).rows[0];
  if (
    !row ||
    !(await consume("identity:register:" + user, (await policy()).keyAttempts, 60)).allowed ||
    !(await bcrypt.compare(password, String(row.password_hash)))
  )
    return c.json({ error: "invalid", message: "Check your password or sign in again." }, 403);
  const cfg = await passkeyRpConfig();
  const result = await verifyRegistrationResponse({
    expectedOrigin: cfg.expectedOrigin,
    expectedRPID: cfg.expectedRPID,
    requireUserVerification: cfg.requireUserVerification,
    expectedChallenge,
    response: response as unknown as Parameters<typeof verifyRegistrationResponse>[0]["response"],
  }).catch(() => null);
  if (!result?.verified) return c.json({ error: "invalid" }, 400);
  const key = result.registrationInfo.credential;
  const saved = await db.execute({
    sql: "INSERT OR IGNORE INTO provider_passkeys(id,user_id,public_key,counter,created_at,epoch,password_version) SELECT ?,?,?,?,?,?,? WHERE (SELECT count(*) FROM provider_passkeys WHERE user_id=?)<?",
    args: [
      key.id,
      user,
      Buffer.from(key.publicKey).toString("base64url"),
      key.counter,
      now(),
      (await securityAccount(user))?.token_epoch ?? null,
      row.password_set_at as string | null,
      user,
      (await policy()).keyLimit,
    ],
  });
  if (!saved.rowsAffected) return c.json({ error: "limit", message: "Remove an existing passkey before adding another." }, 409);
  await event(user, "live", "passkey.add");
  return c.json({ ok: true });
});
passkeyRoutes.post("/remove", requireAuth, async (c) => {
  const user = c.get("user").sub,
    id = (await c.req.json())?.id;
  if (typeof id !== "string") return c.json({ error: "invalid" }, 400);
  await db.execute({ sql: "DELETE FROM provider_passkeys WHERE id=? AND user_id=?", args: [id, user] });
  await event(user, "live", "passkey.remove");
  return c.json({ ok: true });
});
