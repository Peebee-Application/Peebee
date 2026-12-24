import {clearLearnFormativeState} from "@peebee/shared/learn-interactions";
import {purgeOfflineCourses} from "../components/learn-studio/OfflineCourseManager";
import {clearOfflineSession} from "./offline-session";
import { providerPath } from "@peebee/shared/provider-path";
import { configurePracticeSession, createApiClient, createPracticeFetch, friendlyErrorMessage } from "@peebee/shared";

export const TOKEN_KEY = "peebee_learn_token";

export function getStoredToken() {
  try {
    return typeof window === "undefined" ? null : window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export const api = createApiClient({
  baseUrl: process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000",
  fetchImpl: createPracticeFetch("learner"),
  getToken: getStoredToken,
  onUnauthorized() {
    if (typeof window === "undefined") return;
    purgeOfflineCourses();clearOfflineSession();clearLearnFormativeState();
    navigator.serviceWorker?.controller?.postMessage("clear-runtime-cache");
    try {
      window.localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* private mode */
    }
    if (window.location.pathname !== "/login") window.location.href = providerPath("/login");
  },
});

export const errorMessage = friendlyErrorMessage;

configurePracticeSession({ api, apply: (r) => ({ [TOKEN_KEY]: r.token }) });
