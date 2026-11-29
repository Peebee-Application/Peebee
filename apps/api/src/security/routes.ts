import { hasTable } from "../lib/schema.js";
import { Hono } from "hono";
import { db, executeBatch, requireChangedRow } from "../db/client.js";
import { requireAuth } from "../auth/middleware.js";
import {
  encryptSecret,
  isCredentialsEncryptionConfigured,
} from "../lib/crypto.js";
import { consume } from "../lib/ratelimit.js";
import { getSecurityPolicy } from "./policy.js";
import { securityAccount, securityReady, securityAudit } from "./state.js";
import {
  newTotpSecret,
  matchedTotpStep,
  newRecoveryCodes,
  recoveryHash,
  randomSecurityToken,
} from "./crypto.js";
import {
  factorProof,
  passwordProof,
  mfaSession,
  verifyChallenge,
} from "./challenges.js";
export const securityRoutes = new Hono();
securityRoutes.use("*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  c.header("Referrer-Policy", "no-referrer");
  await next();
});
securityRoutes.use("*", requireAuth);
securityRoutes.use("*", async (c, next) => {
  if (c.get("user").practice)
    return c.json(
      { message: "Manage your authenticator from your live account." },
      403,
    );
  await next();
});
securityRoutes.get("/status", async (c) => {
  const ready = await securityReady(),
    state = ready ? await securityAccount(c.get("user").sub) : null,
    p = await getSecurityPolicy();
  const count = state?.enabled_at
    ? (
        await db.execute({
          sql: "SELECT COUNT(*) AS n FROM security_recovery_codes WHERE user_id=? AND factor_version=? AND consumed_at IS NULL",
          args: [state.user_id, state.factor_version],
        })
      ).rows[0]?.n
    : 0;
  return c.json({
    ready: ready && isCredentialsEncryptionConfigured(),
    policyEnabled: p.enabled,
    enabled: !!state?.enabled_at,
    recoveryCodesRemaining: Number(count),
    adminMfaRequired: p.requireAdminMfa,
    paymentStepUp: p.paymentStepUp,
    requireMfaForPayments: p.requireMfaForPayments,
  });
});
securityRoutes.use("*", async (c, next) => {
  if (!(await securityReady()) || !isCredentialsEncryptionConfigured())
    return c.json(
      {
        error: "security_unavailable",
        message: "Account security is temporarily unavailable.",
      },
      503,
    );
  if (
    !(
      await consume(
        "security-manage:" + c.get("user").sub,
        (await getSecurityPolicy()).challengesPerMinute * 2,
        60,
      )
    ).allowed
  )
    return c.json(
      { message: "Too many security attempts. Wait and try again." },
      429,
    );
  await next();
});
securityRoutes.post("/challenges/:id/verify", verifyChallenge);
securityRoutes.post("/mfa/enroll", async (c) => {
  const user = c.get("user"),
    p = await getSecurityPolicy(),
    state = await securityAccount(user.sub),
    data = await c.req.json().catch(() => null);
  if (!p.enabled)
    return c.json(
      { message: "Authenticator enrollment has not been enabled by Peebee." },
      403,
    );
  if (!data || !(await passwordProof(user.sub, data.password)))
    return c.json(
      {
        message:
          "Your current Peebee password is required. Google-only accounts can set one using account recovery.",
      },
      400,
    );
  if (
    state?.enabled_at &&
    !(await factorProof(
      state,
      String(data.code || ""),
      String(data.method || "totp"),
    ))
  )
    return c.json(
      {
        message:
          "Replacing an authenticator requires a fresh authenticator or unused recovery code.",
      },
      400,
    );
  const secret = newTotpSecret(),
    expiresAt = Date.now() + p.enrollmentMinutes * 60000,
    cipher = await encryptSecret(secret);
  const pending = await db.execute({
    sql: "INSERT INTO account_security(user_id,pending_cipher,pending_jti,pending_expires_at) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET pending_cipher=excluded.pending_cipher,pending_jti=excluded.pending_jti,pending_expires_at=excluded.pending_expires_at,pending_attempts=0,updated_at=datetime('now') WHERE COALESCE(account_security.token_epoch,'')=?",
    args: [user.sub, cipher, user.jti, expiresAt, user.authEpoch || ""],
  });
  if (pending.rowsAffected !== 1)
    return c.json({ message: "Account security changed. Sign in again." }, 409);
  await securityAudit(user.sub, "mfa.enrollment.started", {
    replacement: !!state?.enabled_at,
  });
  return c.json({
    secret,
    uri: `otpauth://totp/${encodeURIComponent("Peebee:" + user.sub)}?secret=${secret}&issuer=Peebee&algorithm=SHA1&digits=6&period=30`,
    expiresAt,
  });
});
securityRoutes.post("/mfa/confirm", async (c) => {
  const user = c.get("user"),
    state = await securityAccount(user.sub),
    p = await getSecurityPolicy(),
    data = await c.req.json().catch(() => null),
    now = Date.now();
  if (
    !state?.pending_cipher ||
    state.pending_jti !== user.jti ||
    Number(state.pending_expires_at) <= now
  )
    return c.json({ message: "Start a new authenticator enrollment." }, 409);
  const attempt = await db.execute({
    sql: "UPDATE account_security SET pending_attempts=pending_attempts+1 WHERE user_id=? AND pending_jti=? AND pending_cipher=? AND pending_attempts<? AND pending_expires_at>?",
    args: [user.sub, user.jti, state.pending_cipher, p.maxAttempts, now],
  });
  if (attempt.rowsAffected !== 1)
    return c.json({ message: "Start a new authenticator enrollment." }, 409);
  const { decryptSecret } = await import("../lib/crypto.js");
  const secret = await decryptSecret(state.pending_cipher);
  const step = matchedTotpStep(
    secret,
    String(data?.code || ""),
    now,
    p.totpWindow,
  );
  if (step === null)
    return c.json({ message: "Incorrect authenticator code." }, 400);
  const version = randomSecurityToken(),
    epoch = randomSecurityToken(),
    codes = newRecoveryCodes(p.recoveryCodeCount);
  // Conditional activation + dependent recovery inserts share a D1 transaction.
  // A concurrent confirm cannot return a second usable recovery-code set.
  const result = await executeBatch([
    {
      sql: "UPDATE account_security SET secret_cipher=pending_cipher,factor_version=?,enabled_at=datetime('now'),last_totp_step=?,token_epoch=?,pending_cipher=NULL,pending_jti=NULL,pending_expires_at=NULL WHERE user_id=? AND pending_jti=? AND pending_cipher=? AND pending_expires_at>? AND COALESCE(token_epoch,'')=?",
      args: [
        version,
        step,
        epoch,
        user.sub,
        user.jti,
        state.pending_cipher,
        now,
        user.authEpoch || "",
      ],
    },
    ...codes.map((code) => ({
      sql: "INSERT INTO security_recovery_codes(code_hash,user_id,factor_version) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM account_security WHERE user_id=? AND factor_version=?)",
      args: [recoveryHash(code), user.sub, version, user.sub, version],
    })),
    ...((await hasTable("push_subscriptions"))
      ? [
          {
            sql: "DELETE FROM push_subscriptions WHERE user_id=? AND EXISTS(SELECT 1 FROM account_security WHERE user_id=? AND factor_version=?)",
            args: [user.sub, user.sub, version],
          },
        ]
      : []),
  ]);
  if (result[0] !== 1)
    return c.json(
      { message: "This enrollment has already been completed." },
      409,
    );
  const current = (await securityAccount(user.sub))!;
  if (current.token_epoch !== epoch)
    return c.json({ message: "Account security changed. Sign in again." }, 409);
  await securityAudit(user.sub, "mfa.enabled");
  return c.json({
    ...(await mfaSession(user, current)),
    enabled: true,
    recoveryCodes: codes,
  });
});
securityRoutes.post("/mfa/recovery-codes", async (c) => {
  const user = c.get("user"),
    state = await securityAccount(user.sub),
    data = await c.req.json().catch(() => null);
  if (
    !state?.enabled_at ||
    !data ||
    !(await passwordProof(user.sub, data.password)) ||
    !(await factorProof(
      state,
      String(data.code || ""),
      String(data.method || "totp"),
    ))
  )
    return c.json(
      {
        message:
          "Current password and a fresh authenticator or recovery code are required.",
      },
      400,
    );
  const codes = newRecoveryCodes((await getSecurityPolicy()).recoveryCodeCount);
  await executeBatch([
    {
      sql: "UPDATE account_security SET updated_at=updated_at WHERE user_id=? AND factor_version=? AND COALESCE(token_epoch,'')=?",
      args: [user.sub, state.factor_version, user.authEpoch || ""],
    },
    requireChangedRow,
    {
      sql: "DELETE FROM security_recovery_codes WHERE user_id=? AND factor_version=?",
      args: [user.sub, state.factor_version],
    },
    ...codes.map((code) => ({
      sql: "INSERT INTO security_recovery_codes(code_hash,user_id,factor_version) VALUES(?,?,?)",
      args: [recoveryHash(code), user.sub, state.factor_version],
    })),
  ]);
  await securityAudit(user.sub, "mfa.recovery.regenerated");
  return c.json({ recoveryCodes: codes });
});
securityRoutes.post("/mfa/disable", async (c) => {
  const user = c.get("user"),
    p = await getSecurityPolicy(),
    state = await securityAccount(user.sub),
    data = await c.req.json().catch(() => null);
  if (p.requireAdminMfa && (user.role === "admin" || user.adminRole))
    return c.json(
      {
        message: "Your role requires MFA. Replace your authenticator instead.",
      },
      403,
    );
  if (
    !state?.enabled_at ||
    !data ||
    !(await passwordProof(user.sub, data.password)) ||
    !(await factorProof(
      state,
      String(data.code || ""),
      String(data.method || "totp"),
    ))
  )
    return c.json(
      {
        message:
          "Current password and a fresh authenticator or recovery code are required.",
      },
      400,
    );
  try {
    await executeBatch([
      {
        sql: "UPDATE account_security SET token_epoch=?,secret_cipher=NULL,factor_version=NULL,enabled_at=NULL,pending_cipher=NULL,pending_jti=NULL,pending_expires_at=NULL WHERE user_id=? AND factor_version=? AND COALESCE(token_epoch,'')=?",
        args: [
          randomSecurityToken(),
          user.sub,
          state.factor_version,
          user.authEpoch || "",
        ],
      },
      requireChangedRow,
      ...((await hasTable("push_subscriptions"))
        ? [
            {
              sql: "DELETE FROM push_subscriptions WHERE user_id=?",
              args: [user.sub],
            },
          ]
        : []),
    ]);
  } catch {
    return c.json({ message: "Account security changed. Start again." }, 409);
  }
  await securityAudit(user.sub, "mfa.disabled");
  return c.json({ ok: true, signInAgain: true });
});
