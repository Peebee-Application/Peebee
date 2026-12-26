import { sandboxDuty, sandboxMayCall } from "../sacco-live/sandbox-scope.js";
import { protectAction } from "../identity/policy.js";
import { enforceAccountSecurity } from "../security/enforce.js";
import { observeSession } from "../account-tools/sessions.js";
import type { Context, Next } from "hono";
import { db } from "../db/client.js";
import { isAdminRole, type AdminRole } from "../admin/permissions.js";
import { verifyToken, type AuthTokenPayload } from "./jwt.js";
import { isAwaitingActivation } from "../onboarding/state.js";
import { hasPeebeeRole } from "./roles.js";

/** What every route handler actually gets from `c.get("user")` — the JWT's
 * own claims plus a few things that can change between logins and so are
 * read fresh from the users row on every request (the same lookup
 * requireAuth already does for session validity), never trusted from the
 * token itself. */
export type RequestUser = AuthTokenPayload & {
  name: string;
  /** Non-null only for role === "admin". */
  adminRole: AdminRole | null;
  /** True right after a staff account is invited or reset by another
   * admin; requireAuth blocks nearly everything else until it's cleared by
   * a successful password change. */
  forcePasswordChange: boolean;
};

declare module "hono" {
  interface ContextVariableMap {
    user: RequestUser;
    securityChecked: boolean;
  }
}

/** SQLite's `datetime('now')` yields "YYYY-MM-DD HH:MM:SS" — UTC, but with a
 * space instead of "T" and no trailing "Z", so `Date` won't parse it as-is. */
function sqliteSeconds(value: string): number {
  return Math.floor(new Date(`${value.replace(" ", "T")}Z`).getTime() / 1000);
}

/** Reachable by a staff account even while forcePasswordChange is set —
 * otherwise there'd be no way to actually clear it. Exact request paths,
 * matched against `c.req.path` (which already includes the /v1 prefix). */
const ALLOWED_WHILE_PASSWORD_CHANGE_REQUIRED = new Set([
  "/v1/auth/password/change",
  "/v1/auth/me",
  "/v1/auth/logout",
]);

/** A guest-checkout token is tied to one order and can do only what a guest needs on it: see it, pay
 * for it, talk about it, attach a voice note, and ask for notifications. Everything else is refused. */
function guestMayCall(method: string, path: string, orderId: string): boolean {
  const own = `/v1/orders/${orderId}`;
  if (path === own) return method === "GET";
  if (path === `${own}/checkout`) return method === "GET";
  if (path === `${own}/fund`) return method === "POST";
  if (path === `${own}/chat`) return method === "GET" || method === "POST";
  if (path === `${own}/chat/read`) return method === "POST";
  if (path === `${own}/voice-note`)
    return method === "POST" || method === "GET";
  if (path === `${own}/photos`) return method === "POST" || method === "GET";
  if (
    path.startsWith(`${own}/photos/`) &&
    /^[\w-]+$/.test(path.slice(own.length + 8))
  )
    return method === "GET";
  if (/^\/v1\/payments\/[\w-]+\/refresh$/.test(path)) return method === "GET";
  return false;
}

/**
 * Verifying the signature only tells us the token was minted by us at some
 * point — not that the account still exists, is still allowed in, or that the
 * session wasn't signed out. One indexed lookup per request buys all that,
 * plus the fresh per-request fields on RequestUser:
 *
 *  - deleted user            → the row is gone, reject
 *  - suspended user          → reject, so suspending someone actually kicks them out
 *  - password reset          → sessions_valid_from moves forward, older tokens die
 *  - explicit sign-out       → the token's jti lands in revoked_sessions
 *  - staff role changed      → adminRole is re-read every request, not cached in the token
 *  - temporary staff password → forcePasswordChange blocks everything but changing it
 */
/**
 * Resolves an optional Bearer token with the same revocation, suspension, role,
 * session cutoff, token-epoch, and MFA checks as `requireAuth`. Returns `null`
 * (never throws) when unauthenticated, guest-scoped, or invalid.
 */
export async function resolveOptionalAuth(c: Context): Promise<RequestUser | null> {
  const existing = c.get("user");
  if (existing && c.get("securityChecked")) {
    return existing.guestOrderId || !sandboxMayCall(existing.sub,existing.role,c.req.method,c.req.path) ? null : existing;
  }
  const header = c.req.header("Authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return null;

  let payload: AuthTokenPayload;
  try {
    payload = await verifyToken(token);
  } catch {
    return null;
  }
  if (payload.guestOrderId || !sandboxMayCall(payload.sub,payload.role,c.req.method,c.req.path)) return null;

  try {
    const res = await db.execute({
      sql: `SELECT u.name, u.status, u.sessions_valid_from, u.admin_role, u.force_password_change,
                   (SELECT 1 FROM revoked_sessions r WHERE r.jti = ?) AS revoked
            FROM users u WHERE u.id = ?`,
      args: [payload.jti, payload.sub],
    });
    const row = res.rows[0] as
      | {
          name?: string;
          status?: string;
          sessions_valid_from?: string | null;
          admin_role?: string | null;
          force_password_change?: number | null;
          revoked?: number | null;
        }
      | undefined;

    if (!row || row.revoked || row.status === "suspended") return null;
    if (!(await hasPeebeeRole(payload.sub, payload.role))) return null;
    if (payload.role === "admin" && !isAdminRole(row.admin_role) && !sandboxDuty(payload.sub)) return null;
    if (await isAwaitingActivation(payload.sub)) return null;
    if (row.sessions_valid_from && payload.iat < sqliteSeconds(row.sessions_valid_from)) return null;

    const user: RequestUser = {
      ...payload,
      name: row.name ?? "",
      adminRole: !sandboxDuty(payload.sub) && isAdminRole(row.admin_role) ? row.admin_role : null,
      forcePasswordChange: !!row.force_password_change,
    };
    const denied = await enforceAccountSecurity(c, user);
    if (denied) return null;
    return user;
  } catch {
    return null;
  }
}

export async function requireAuth(c: Context, next: Next) {
  if (c.get("user") && c.get("securityChecked")) {
    const existing=c.get("user");
    if(!sandboxMayCall(existing.sub,existing.role,c.req.method,c.req.path))return c.json({error:"sandbox_scope"},403);
    await next();
    return;
  }
  const header = c.req.header("Authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) {
    return c.json(
      { error: "unauthorized", message: "Missing bearer token" },
      401,
    );
  }

  let payload: AuthTokenPayload;
  try {
    payload = await verifyToken(token);
  } catch {
    return c.json(
      { error: "unauthorized", message: "Invalid or expired token" },
      401,
    );
  }

  if (!sandboxMayCall(payload.sub,payload.role,c.req.method,c.req.path)) return c.json({error:"sandbox_scope",message:"This account is restricted to the SACCO test desk."},403);

  if (
    payload.guestOrderId &&
    !guestMayCall(c.req.method, c.req.path, payload.guestOrderId)
  ) {
    return c.json(
      { error: "guest_scope", message: "Sign in to do that." },
      403,
    );
  }

  // A guest capability must never expand from one order to every payment
  // belonging to the same phone/account, including an MFA-enrolled identity.
  if (payload.guestOrderId && c.req.method === "GET") {
    const payment = /^\/v1\/payments\/([\w-]+)\/refresh$/.exec(c.req.path);
    if (payment) {
      const row = (
        await db.execute({
          sql: "SELECT order_id FROM payments WHERE id=?",
          args: [payment[1]],
        })
      ).rows[0];
      if (row?.order_id !== payload.guestOrderId)
        return c.json(
          { error: "guest_scope", message: "Sign in to see that payment." },
          403,
        );
    }
  }

  const res = await db.execute({
    sql: `SELECT u.name, u.status, u.sessions_valid_from, u.admin_role, u.force_password_change,
                 (SELECT 1 FROM revoked_sessions r WHERE r.jti = ?) AS revoked
          FROM users u WHERE u.id = ?`,
    args: [payload.jti, payload.sub],
  });
  const row = res.rows[0] as
    | {
        name?: string;
        status?: string;
        sessions_valid_from?: string | null;
        admin_role?: string | null;
        force_password_change?: number | null;
        revoked?: number | null;
      }
    | undefined;

  if (!row) {
    return c.json(
      { error: "unauthorized", message: "Invalid or expired token" },
      401,
    );
  }
  if (row.revoked) {
    return c.json(
      {
        error: "session_ended",
        message: "You've been signed out. Please log in again.",
      },
      401,
    );
  }
  if (row.status === "suspended") {
    return c.json(
      {
        error: "account_suspended",
        message: "This account has been suspended",
      },
      403,
    );
  }
  if (!(await hasPeebeeRole(payload.sub, payload.role))) {
    return c.json(
      {
        error: "profile_required",
        message: "This Peebee app profile is no longer active.",
      },
      403,
    );
  }
  if (payload.role === "admin" && !isAdminRole(row.admin_role) && !sandboxDuty(payload.sub)) {
    return c.json(
      {
        error: "admin_access_required",
        message: "Admin access must be granted by Peebee staff.",
      },
      403,
    );
  }
  if (await isAwaitingActivation(payload.sub)) {
    return c.json(
      {
        error: "activation_required",
        message:
          "Activate your account using the link sent by your sales agent.",
      },
      403,
    );
  }
  if (row.sessions_valid_from) {
    // Both sides are whole seconds, and a token issued by the same request
    // that moved the cutoff shares its second — so equal has to pass.
    if (payload.iat < sqliteSeconds(row.sessions_valid_from)) {
      return c.json(
        { error: "session_ended", message: "Please log in again." },
        401,
      );
    }
  }

  const forcePasswordChange = !!row.force_password_change;
  if (
    forcePasswordChange &&
    !ALLOWED_WHILE_PASSWORD_CHANGE_REQUIRED.has(c.req.path) &&
    !c.req.path.startsWith("/v1/security/")
  ) {
    return c.json(
      {
        error: "password_change_required",
        message: "Set a password before continuing.",
      },
      403,
    );
  }

  c.set("user", {
    ...payload,
    name: row.name ?? "",
    adminRole: !sandboxDuty(payload.sub) && isAdminRole(row.admin_role) ? row.admin_role : null,
    forcePasswordChange,
  });
  if (!c.get("securityChecked")) {
    const denied = await enforceAccountSecurity(c, c.get("user"));
    if (denied) return denied;
    c.set("securityChecked", true);
  }
  const deniedAction = await protectAction(c);
  if (deniedAction) return deniedAction;
  await observeSession(c, payload);
  await next();
}

export function requireRole(...roles: AuthTokenPayload["role"][]) {
  return async (c: Context, next: Next) => {
    const user = c.get("user");
    if (!user || !roles.includes(user.role)) {
      return c.json(
        { error: "forbidden", message: `Requires role: ${roles.join(" or ")}` },
        403,
      );
    }
    await next();
  };
}
