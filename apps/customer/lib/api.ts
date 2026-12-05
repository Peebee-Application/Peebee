import { customerDocumentUrl, isCustomerUiPractice } from "./practice/mode";
import { clientReadTimeoutSeconds, configurePracticeSession, createApiClient, friendlyErrorMessage, isPracticeMode } from "@peebee/shared";
import { createCustomerFetch, leavePracticeForLiveSession } from "./live-session";
import { createStaleFetch } from "./stale-fetch";
import { createSettingsResource } from "./settings-resource";
import { createReadTimeoutFetch } from "./read-timeout";

export const TOKEN_KEY = "peebee_customer_token";
export const USER_KEY = "peebee_customer_user";

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

/** The session ended server-side (expired, reset, suspended, or signed out
 * elsewhere). Drop the cached copy and start again at the login screen —
 * otherwise the app keeps showing a signed-in shell where nothing loads.
 * A full page load rather than a router push, so no stale state survives. */
function onUnauthorized() {
  if (typeof window === "undefined") return;
  // The session is already dead. Drop practice too, so the login screen is live
  // and a saved practice persona cannot be written back over the next sign-in.
  leavePracticeForLiveSession(TOKEN_KEY, null);
  window.localStorage.removeItem(TOKEN_KEY);
  window.localStorage.removeItem(USER_KEY);
  if (!window.location.pathname.startsWith("/login")) window.location.href = customerDocumentUrl("/login");
}

export const api = createApiClient({
  baseUrl: process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000",
  fetchImpl: createCustomerFetch(getStoredToken, createStaleFetch(createReadTimeoutFetch(fetch,
    () => clientReadTimeoutSeconds(customerSettings.getSnapshot()?.settings.clientReadTimeoutSeconds) * 1000))),
  getToken: getStoredToken,
  onUnauthorized,
});

export const getCustomerSettingsScope = () => `${getStoredToken() ?? "guest"}:${isPracticeMode() ? "practice" : "live"}`;
const customerSettings = createSettingsResource(api.getSettings, getCustomerSettingsScope);
api.getSettings = customerSettings.load;
export const getCustomerSettingsSnapshot = customerSettings.getSnapshot;
export const subscribeCustomerSettings = customerSettings.subscribe;

/** Practice signs in as a demo persona on the shared practice world; the real session is put back on exit. */
configurePracticeSession({ api, apply: (r) => ({ [TOKEN_KEY]: r.token, [USER_KEY]: JSON.stringify(r.user) }) });

const realLearnArtUrl = api.learnArtUrl.bind(api);
api.learnArtUrl = (kind, id) => {
  if (typeof window !== "undefined" && (isCustomerUiPractice() || isPracticeMode())) {
    const palette: Record<string, [string, string, string]> = {
      course_fintech_101: ["#1C1A16", "#3B2E0D", "#F2B705"],
      course_greenwood_math4: ["#14241E", "#1F4234", "#4ADE80"],
      course_st_jude_physics: ["#1A1D29", "#283048", "#F2B705"],
      course_crown_barber: ["#241A16", "#4A2E22", "#F59E0B"],
    };
    const [bg1, bg2, accent] = palette[id] ?? ["#1B1A17", "#322A18", "#F2B705"];
    const tag = kind.toUpperCase();
    const label = id.replace(/^(course|les|sch)_/, "").replace(/_/g, " ").slice(0, 20).toUpperCase();
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${bg1}"/><stop offset="100%" stop-color="${bg2}"/></linearGradient></defs><rect width="320" height="200" fill="url(#g)"/><circle cx="268" cy="44" r="64" fill="${accent}" fill-opacity="0.16"/><circle cx="48" cy="176" r="54" fill="${accent}" fill-opacity="0.12"/><rect x="24" y="24" width="66" height="22" rx="11" fill="${accent}" fill-opacity="0.22"/><text x="57" y="39" text-anchor="middle" fill="${accent}" font-family="system-ui,sans-serif" font-size="10" font-weight="800">${tag}</text><text x="24" y="156" fill="#FFFFFF" font-family="system-ui,sans-serif" font-size="15" font-weight="800">${label}</text><rect x="24" y="168" width="52" height="4" rx="2" fill="${accent}"/></svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }
  return realLearnArtUrl(kind, id);
};

/** Extracts a human-readable message from an ApiClient error — never a
 * raw "API 400: xxx" string. */
export function errorMessage(err: unknown): string {
  if (err instanceof Error && err.name === "TimeoutError") return "This is taking too long. Please try again.";
  return friendlyErrorMessage(err);
}
