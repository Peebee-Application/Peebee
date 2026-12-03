import { customerDocumentUrl } from "./practice/mode";
import { configurePracticeSession, createApiClient, friendlyErrorMessage } from "@peebee/shared";
import { createCustomerFetch, leavePracticeForLiveSession } from "./live-session";
import { rememberReturnTo } from "./return-to";
import { createStaleFetch } from "./stale-fetch";

export const TOKEN_KEY = "peebee_customer_token";
export const USER_KEY = "peebee_customer_user";
/** Dispatched when a signed-out user attempts a payment, subscription, or other protected write. */
export const AUTH_REQUIRED_EVENT = "peebee:auth-required";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

/** The session ended server-side (expired, reset, suspended, or signed out
 * elsewhere). Drop the cached copy, preserve the current page + form draft,
 * and start again at the login screen. */
function onUnauthorized() {
  if (typeof window === "undefined") return;
  // The session is already dead. Drop practice too, so the login screen is live
  // and a saved practice persona cannot be written back over the next sign-in.
  leavePracticeForLiveSession(TOKEN_KEY, null);
  window.localStorage.removeItem(TOKEN_KEY);
  window.localStorage.removeItem(USER_KEY);
  if (!window.location.pathname.startsWith("/login")) {
    rememberReturnTo(`${window.location.pathname}${window.location.search}`);
    window.location.href = customerDocumentUrl("/login");
  }
}

/**
 * Intercepts 401 responses on mutating requests (payments, subscriptions,
 * bookings, orders) when the visitor is signed out so they are prompted to
 * sign in with their current page and form fields preserved.
 */
function createAuthPromptFetch(baseFetch: typeof fetch): typeof fetch {
  return async (input, init) => {
    const res = await baseFetch(input, init);
    if (typeof window !== "undefined" && res.status === 401 && !getStoredToken()) {
      const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (MUTATING_METHODS.has(method) && !url.includes("/v1/auth/") && !url.includes("/v1/guest/")) {
        rememberReturnTo(`${window.location.pathname}${window.location.search}`);
        window.dispatchEvent(new CustomEvent(AUTH_REQUIRED_EVENT));
      }
    }
    return res;
  };
}

export const api = createApiClient({
  baseUrl: process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000",
  fetchImpl: createAuthPromptFetch(createCustomerFetch(getStoredToken, createStaleFetch(fetch))),
  getToken: getStoredToken,
  onUnauthorized,
});

/** Practice signs in as a demo persona on the shared practice world; the real session is put back on exit. */
configurePracticeSession({ api, apply: (r) => ({ [TOKEN_KEY]: r.token, [USER_KEY]: JSON.stringify(r.user) }) });

/** Extracts a human-readable message from an ApiClient error — never a
 * raw "API 400: xxx" string. */
export function errorMessage(err: unknown): string {
  return friendlyErrorMessage(err);
}
