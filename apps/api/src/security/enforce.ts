import { inPractice } from "../db/practice-context.js";
import type { Context } from "hono";
import type { RequestUser } from "../auth/middleware.js";
import { db } from "../db/client.js";
import { securityAccount, securityReady } from "./state.js";
import { getSecurityPolicy } from "./policy.js";
import {
  actionFingerprint,
  hasMfaProof,
  issueChallenge,
} from "./challenges.js";
import { securityHash } from "./crypto.js";
function paymentPath(path: string) {
  return (
    /^\/v1\/(merchants\/[^/]+\/(settlements|settlement-accounts)|travel-credit\/vouchers|travel-credit\/accounts\/[^/]+\/repay|gas\/manager\/(payout-accounts|withdrawals)|car\/wallet\/withdraw)$/.test(
      path,
    ) ||
    /^\/v1\/(clarion\/groups\/refunds\/[^/]+\/consent|admin\/channels\/group-refunds\/[^/]+)$/.test(path) ||
    /^\/v1\/(wallet\/(transfer|withdraw|shares|provider-transfers)|wallets\/transfer|wallet\/requests\/[^/]+\/pay|riders\/me\/wallet\/withdraw|creator\/withdrawals|creator\/payout-accounts|orders\/[^/]+\/fund|travel-credit\/orders\/[^/]+\/fund)$/.test(
      path,
    )
  );
}
export async function enforceAccountSecurity(c: Context, user: RequestUser) {
  if (user.practice)
    return inPractice() ? null : c.json({ error: "practice_scope" }, 401);
  const p = await getSecurityPolicy();
  const ready = await securityReady();
  if (!ready)
    return p.enabled
      ? c.json(
          {
            error: "security_unavailable",
            message: "Account security is temporarily unavailable.",
          },
          503,
        )
      : null;
  const state = await securityAccount(user.sub);
  if (state?.token_epoch && state.token_epoch !== user.authEpoch)
    return c.json(
      {
        error: "session_ended",
        message: "Sign in again. Your account sessions were reset.",
      },
      401,
    );
  // These endpoints prove a second factor; they still passed the primary-token,
  // account-status, role, password-change and revocation checks in requireAuth.
  if (user.guestOrderId) {
    if (
      c.req.method === "POST" &&
      c.req.path === `/v1/orders/${user.guestOrderId}/fund`
    ) {
      const body = await c.req.raw
        .clone()
        .json()
        .catch(() => null);
      if (
        body?.paymentMethod === "wallet" ||
        body?.useWallet ||
        body?.walletOwnerId ||
        body?.walletId ||
        body?.fromWalletId ||
        body?.corporateAccountId ||
        body?.voucherId
      )
        return c.json(
          {
            error: "full_account_required",
            message:
              "Sign in to your Peebee account to spend a wallet or account allowance.",
          },
          403,
        );
    }
    return null;
  }
  if (
    c.req.path.startsWith("/v1/security/") ||
    c.req.path === "/v1/auth/logout"
  )
    return null;
  if (state?.enabled_at && !(await hasMfaProof(user, state)))
    return issueChallenge(c, user, "session", null);
  if (
    p.enabled &&
    p.requireAdminMfa &&
    (user.role === "admin" || user.adminRole) &&
    !state?.enabled_at
  )
    return c.json(
      {
        error: "security_enrollment_required",
        message: "Your Peebee role requires an authenticator.",
      },
      428,
    );
  if (
    (p.enabled &&
      p.paymentStepUp &&
      c.req.method === "POST" &&
      paymentPath(c.req.path)) ||
    (c.req.method === "PUT" && c.req.path === "/v1/admin/security/policy")
  ) {
    const body = await c.req.raw
      .clone()
      .json()
      .catch(() => null);
    // Only an explicit transfer/withdrawal amount is authoritative here.
    // Server-priced orders, access grants and policy changes always require proof.
    const amount =
      /^\/v1\/(wallet\/(transfer|withdraw|provider-transfers)|wallets\/transfer|riders\/me\/wallet\/withdraw|creator\/withdrawals)$/.test(
        c.req.path,
      )
        ? Number(body?.amount ?? Infinity)
        : Infinity;
    if (Number.isFinite(amount) && amount < p.paymentMinAmount) return null;
    if (p.requireMfaForPayments && !state?.enabled_at)
      return c.json(
        {
          error: "security_enrollment_required",
          message: "Set up an authenticator before making this payment.",
        },
        428,
      );
    const action = await actionFingerprint(c),
      grant = c.req.header("x-security-grant");
    if (grant && /^[A-Za-z0-9_-]{43}$/.test(grant)) {
      const result = await db.execute({
        sql: "UPDATE security_challenges SET grant_used_at=? WHERE user_id=? AND jti=? AND purpose='payment' AND action_hash=? AND grant_hash=? AND grant_used_at IS NULL AND grant_expires_at>? AND COALESCE(factor_version,'')=? AND COALESCE((SELECT token_epoch FROM account_security WHERE user_id=?),'')=?",
        args: [
          Date.now(),
          user.sub,
          user.jti,
          action,
          securityHash(grant),
          Date.now(),
          state?.factor_version || "",
          user.sub,
          user.authEpoch || "",
        ],
      });
      if (result.rowsAffected === 1) return null;
    }
    return issueChallenge(c, user, "payment", action);
  }
  return null;
}
