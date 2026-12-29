import bcrypt from "bcryptjs";
import type { Context } from "hono";
import type { RequestUser } from "../auth/middleware.js";
import { db, executeBatch, requireChangedRow } from "../db/client.js";
import { issueSessionToken } from "./tokens.js";
import { toAuthUser } from "../auth/serialize.js";
import { decryptSecret } from "../lib/crypto.js";
import {
  consume,
  clientIp,
  hashKey,
  checkLockout,
  recordFailure,
  clearFailures,
} from "../lib/ratelimit.js";
import { getSecurityPolicy } from "./policy.js";
import {
  securityAccount,
  securityAudit,
  type SecurityAccount,
} from "./state.js";
import {
  matchedTotpStep,
  randomSecurityToken,
  recoveryHash,
  securityHash,
  securityActionHash,
} from "./crypto.js";
import {
  createStepUpPasskeyOptions,
  userHasPasskey,
  verifyStepUpPasskeyAssertion,
} from "../identity/passkeys.js";
import { getIdentityPlatformPolicy } from "../identity/routing.js";
export async function passwordProof(userId: string, password: string) {
  const key = "security-password:" + userId;
  if (!(await checkLockout(key)).allowed) return false;
  const row = (
    await db.execute({
      sql: "SELECT password_hash,password_set_at FROM users WHERE id=?",
      args: [userId],
    })
  ).rows[0];
  const ok =
    typeof password === "string" &&
    password.length > 0 &&
    password.length <= 100 &&
    !!row?.password_set_at &&
    (await bcrypt.compare(password, String(row.password_hash)));
  if (ok) await clearFailures(key);
  else await recordFailure(key);
  return ok;
}
export async function factorProof(
  state: SecurityAccount,
  code: string,
  method: string,
  allowRecovery = true,
) {
  const lock = "security-factor:" + state.user_id;
  if (!(await checkLockout(lock)).allowed) return false;
  let ok = false;
  if (
    method === "recovery" &&
    allowRecovery &&
    /^[a-fA-F0-9-]{32,40}$/.test(code)
  ) {
    ok =
      (
        await db.execute({
          sql: "UPDATE security_recovery_codes SET consumed_at=? WHERE code_hash=? AND user_id=? AND factor_version=? AND consumed_at IS NULL",
          args: [
            Date.now(),
            recoveryHash(code),
            state.user_id,
            state.factor_version,
          ],
        })
      ).rowsAffected === 1;
  } else if (method === "totp" && state.secret_cipher) {
    const step = matchedTotpStep(
      await decryptSecret(state.secret_cipher),
      code,
      Date.now(),
      (await getSecurityPolicy()).totpWindow,
    );
    if (step !== null)
      ok =
        (
          await db.execute({
            sql: "UPDATE account_security SET last_totp_step=? WHERE user_id=? AND factor_version=? AND last_totp_step<?",
            args: [step, state.user_id, state.factor_version, step],
          })
        ).rowsAffected === 1;
  }
  if (ok) await clearFailures(lock);
  else await recordFailure(lock);
  return ok;
}
export async function hasMfaProof(user: RequestUser, state: SecurityAccount) {
  const p = await getSecurityPolicy();
  return (
    user.mfaVersion === state.factor_version &&
    typeof user.mfaAt === "number" &&
    user.mfaAt <= Date.now() / 1000 + 5 &&
    user.mfaAt + p.proofHours * 3600 > Date.now() / 1000
  );
}
export async function mfaSession(user: RequestUser, state: SecurityAccount) {
  const token = await issueSessionToken(
    {
      sub: user.sub,
      role: user.role,
      phone: user.phone,
      guestOrderId: user.guestOrderId,
      sessionExpiresAt: user.exp,
    },
    {
      mfaVersion: state.factor_version || undefined,
      mfaAt: Math.floor(Date.now() / 1000),
    },
    state.token_epoch,
  );
  const row = (
    await db.execute({
      sql: "SELECT * FROM users WHERE id=?",
      args: [user.sub],
    })
  ).rows[0];
  return { token, user: toAuthUser(row, user.role) };
}
export async function actionFingerprint(c: Context) {
  // Include the current order quote state in funding approvals, not only the submitted body.
  let quote: unknown = null;
  const order = /^\/v1\/(?:orders|travel-credit\/orders)\/([^/]+)\/fund$/.exec(
    c.req.path,
  );
  if (order)
    quote =
      (
        await db.execute({
          sql: "SELECT id,customer_id,stage,estimated_total,final_total,updated_at FROM orders WHERE id=?",
          args: [order[1]],
        })
      ).rows[0] || null;
  return securityActionHash(
    JSON.stringify([
      c.req.method,
      c.req.path,
      c.req.query(),
      await c.req.raw.clone().text(),
      c.req.header("idempotency-key") || "",
      quote,
    ]),
  );
}
async function actionSummary(c: Context, user: RequestUser) {
  const path = c.req.path,
    data = await c.req.raw
      .clone()
      .json()
      .catch(() => null);
  const description = path.includes("/orders/")
    ? "Order payment"
    : path.includes("/withdraw")
      ? "Withdrawal"
      : path.endsWith("/shares")
        ? "Grant wallet access"
        : path.includes("/payout-accounts")
          ? "Change payout account"
          : path.endsWith("/security/policy")
            ? "Change account security policy"
            : "Wallet transfer";
  let amount = Number(data?.amount ?? data?.acceptedAmount);
  const order = /\/orders\/([^/]+)\/fund$/.exec(path);
  if (order) {
    const row = (
      await db.execute({
        sql: "SELECT customer_id,final_total,estimated_total FROM orders WHERE id=?",
        args: [order[1]],
      })
    ).rows[0];
    if (row?.customer_id === user.sub)
      amount = Number(row.final_total ?? row.estimated_total);
  }
  return {
    description,
    ...(Number.isFinite(amount) && amount > 0 ? { amount } : {}),
    ...(typeof data?.recipient === "string"
      ? { recipient: data.recipient }
      : typeof data?.recipientId === "string"
        ? { recipient: data.recipientId }
        : {}),
  };
}
export async function issueChallenge(
  c: Context,
  user: RequestUser,
  purpose: "session" | "payment",
  actionHash: string | null,
) {
  const p = await getSecurityPolicy();
  const account = await securityAccount(user.sub);
  const rate = await consume(
    "security-challenge:" + user.sub,
    p.challengesPerMinute,
    60,
  );
  if (!rate.allowed)
    return c.json(
      {
        error: "security_rate_limit",
        message: "Wait before requesting another security check.",
      },
      429,
    );
  const id = randomSecurityToken(),
    expires = Date.now() + p.challengeMinutes * 60000;
  await db.execute({
    sql: "INSERT INTO security_challenges(id,user_id,jti,purpose,action_hash,factor_version,expires_at) VALUES(?,?,?,?,?,?,?)",
    args: [
      id,
      user.sub,
      user.jti,
      purpose,
      actionHash,
      account?.factor_version || null,
      expires,
    ],
  });
  // Indexed housekeeping; no raw credentials or financial request bodies are logged.
  await db.execute({
    sql: "DELETE FROM security_challenges WHERE expires_at<?",
    args: [Date.now() - 86400000],
  });
  const baseMethods = account?.enabled_at
    ? purpose === "session"
      ? ["totp", "recovery"]
      : ["totp"]
    : ["password"];
  const platform = await getIdentityPlatformPolicy();
  const canUsePasskey =
    platform.passkeyWalletStepUp && (await userHasPasskey(user.sub));
  const passkeyOptions = canUsePasskey
    ? await createStepUpPasskeyOptions(id, user.sub, expires)
    : null;
  const methods = passkeyOptions ? ["passkey", ...baseMethods] : baseMethods;
  return c.json(
    {
      error: "security_verification_required",
      message:
        purpose === "session"
          ? "Confirm your identity to continue."
          : "Confirm this payment request.",
      challenge: {
        id,
        purpose,
        methods,
        ...(passkeyOptions ? { passkeyOptions } : {}),
        action: purpose === "payment" ? await actionSummary(c, user) : null,
        expiresAt: expires,
      },
    },
    428,
  );
}
export async function verifyChallenge(c: Context) {
  const user = c.get("user"),
    id = c.req.param("id") || "",
    data = await c.req.json().catch(() => null),
    p = await getSecurityPolicy(),
    now = Date.now();
  const isPasskey = data?.method === "passkey" && data?.assertion && typeof data.assertion === "object";
  const isStandard =
    data &&
    ["password", "totp", "recovery"].includes(data.method) &&
    typeof data.value === "string" &&
    data.value.length <= 100;
  if (!isPasskey && !isStandard)
    return c.json(
      {
        error: "invalid_security_proof",
        message: "Enter a valid security proof.",
      },
      400,
    );
  if (
    !(
      await consume(
        "security-verify-ip:" + (await hashKey(clientIp(c))),
        p.challengesPerMinute * 2,
        60,
      )
    ).allowed
  )
    return c.json({ message: "Too many attempts. Wait and try again." }, 429);
  const updated = await db.execute({
    sql: "UPDATE security_challenges SET attempts=attempts+1 WHERE id=? AND user_id=? AND jti=? AND consumed_at IS NULL AND expires_at>? AND attempts<?",
    args: [id, user.sub, user.jti, now, p.maxAttempts],
  });
  if (updated.rowsAffected !== 1)
    return c.json(
      {
        error: "security_challenge_expired",
        message: "This security check expired. Start again.",
      },
      409,
    );
  const row = (
    await db.execute({
      sql: "SELECT * FROM security_challenges WHERE id=?",
      args: [id],
    })
  ).rows[0];
  const state = await securityAccount(user.sub);
  if ((state?.factor_version || null) !== row.factor_version)
    return c.json({ message: "Account security changed. Start again." }, 409);
  const ok = isPasskey
    ? await verifyStepUpPasskeyAssertion(id, user.sub, data.assertion)
    : state?.enabled_at
      ? await factorProof(
          state,
          data.value,
          data.method,
          row.purpose === "session",
        )
      : row.purpose === "payment" &&
        data.method === "password" &&
        (await passwordProof(user.sub, data.value));
  if (!ok) {
    await securityAudit(user.sub, "verification.failed", {
      purpose: row.purpose,
    });
    return c.json(
      {
        error: "invalid_security_proof",
        message:
          "Incorrect or already-used proof. Use a fresh code; password-only accounts must have a Peebee password.",
      },
      400,
    );
  }
  const session =
    row.purpose === "session" && state ? await mfaSession(user, state) : null;
  const grant = row.purpose === "payment" ? randomSecurityToken() : null;
  try {
    await executeBatch([
      {
        sql: "UPDATE security_challenges SET consumed_at=?,grant_hash=?,grant_expires_at=? WHERE id=? AND consumed_at IS NULL AND expires_at>? AND COALESCE((SELECT token_epoch FROM account_security WHERE user_id=?),'')=?",
        args: [
          Date.now(),
          grant ? securityHash(grant) : null,
          grant ? Date.now() + p.grantSeconds * 1000 : null,
          id,
          Date.now(),
          user.sub,
          user.authEpoch || "",
        ],
      },
      requireChangedRow,
      ...(session
        ? [
            {
              sql: "INSERT OR IGNORE INTO revoked_sessions(jti,user_id,expires_at) VALUES(?,?,?)",
              args: [
                user.jti,
                user.sub,
                new Date(
                  (user.exp || Date.now() / 1000 + 604800) * 1000,
                ).toISOString(),
              ],
            },
          ]
        : []),
    ]);
  } catch {
    return c.json(
      { message: "This security check has already been used." },
      409,
    );
  }
  await securityAudit(user.sub, "verification.succeeded", {
    purpose: row.purpose,
    method: data.method,
  });
  return c.json({ ok: true, ...(session || {}), ...(grant ? { grant } : {}) });
}
