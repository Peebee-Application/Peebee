import type { Context } from "hono";
import { resolveOptionalAuth } from "../auth/middleware.js";
import { clientIp, hashKey } from "../lib/ratelimit.js";

/**
 * Public pages are read by people who are not signed in. When a valid sign-in token is sent we use it
 * to personalise the page (am I following, am I a member); otherwise the visitor is anonymous and
 * told apart only by a hash of their network address and browser, for rate limits and view counting.
 */
export async function optionalUser(c: Context): Promise<{ id: string; role: string } | null> {
  const user = await resolveOptionalAuth(c);
  return user ? { id: user.sub, role: user.role } : null;
}

export async function viewerKey(c: Context, user: { id: string } | null): Promise<string> {
  return user ? user.id : `anon_${await hashKey(`${clientIp(c)}|${c.req.header("user-agent") ?? ""}`)}`;
}

export const originOf = (c: Context) => new URL(c.req.url).origin;
