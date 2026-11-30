import { discardPracticeSession, endServerPractice, isPracticeMode } from "@peebee/shared";

/** Called only by the live app, never by the standalone practice page.
 * Restore accounts left in the retired shared-world practice implementation.
 */
export function retireLegacyCustomerPractice() {
  if (!isPracticeMode()) return;
  endServerPractice();
  discardPracticeSession();
}

/** Customer practice has its own UI, so the normal app always uses live fetch. */
export function createCustomerFetch(_getToken: () => string | null | undefined, realFetch: typeof fetch = fetch): typeof fetch {
  return realFetch;
}
/** Ends the one token. A failure is ignored: the local session is already going. */
export function revokeToken(token: string | null | undefined) {
  if (!token || typeof fetch === "undefined") return;
  const base = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000").replace(/\/$/, "");
  void fetch(`${base}/v1/auth/logout`, { method: "POST", headers: { Authorization: `Bearer ${token}` } }).catch(() => undefined);
}

/**
 * Leaves practice without restoring a saved session. Revokes a server-practice
 * backup token when it is not the token being kept. Returns the backup so
 * callers can still read it.
 */
export function leavePracticeForLiveSession(tokenKey: string, keepToken?: string | null): Record<string, string | null> | null {
  const backup = discardPracticeSession();
  const backed = backup?.[tokenKey];
  if (backed && backed !== keepToken) revokeToken(backed);
  return backup;
}
