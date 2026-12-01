import { SAVED_COPY_MESSAGE, STALE_HEADER, isSavedCopyWrite } from "@peebee/shared";
import { isServerPractice } from "@peebee/shared";
import { currentUserId, markFresh, markStale, recallResponse, rememberResponse, scopeFor, staleSnapshot } from "./stale-cache";

function savedCopyResponse(): Response {
  return new Response(JSON.stringify({ error: "saved_copy", message: SAVED_COPY_MESSAGE }), {
    status: 503,
    headers: { "content-type": "application/json", [STALE_HEADER]: "1" },
  });
}

function pageUrl(input: RequestInfo | URL): URL | null {
  try {
    const raw = input instanceof Request ? input.url : String(input);
    return new URL(raw, typeof window !== "undefined" ? window.location.origin : "http://localhost");
  } catch {
    return null;
  }
}

/**
 * Keeps the last good customer reads and uses them when the API answers 500
 * or cannot be reached. Orders and wallet stay readable, and their changes
 * wait until a live request succeeds.
 */
export function createStaleFetch(base: typeof fetch): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    const url = pageUrl(input);
    if (!url) return base(input, init);
    const userId = currentUserId();
    if (isSavedCopyWrite(method, url.pathname)) {
      try {
        const res = await base(input, init);
        if (res.ok) markFresh("personal");
        if (res.status < 500 || !staleSnapshot().personal) return res;
        return savedCopyResponse();
      } catch (error) {
        if (staleSnapshot().personal) return savedCopyResponse();
        throw error;
      }
    }
    const scope = scopeFor(method, url, userId != null);
    if (!scope || (scope === "public" && isServerPractice()) || (scope === "personal" && !userId)) return base(input, init);
    const owner = scope === "personal" ? userId : null;
    try {
      const res = await base(input, init);
      if (res.ok) {
        const stale = res.headers.get(STALE_HEADER) === "1";
        void rememberResponse(scope, owner, url, res.clone());
        if (stale) markStale(scope);
        else markFresh(scope);
        return res;
      }
      if (res.status === 500 || res.status === 502 || res.status === 504) {
        const saved = await recallResponse(scope, owner, url);
        if (saved) return saved;
      }
      return res;
    } catch (error) {
      const saved = await recallResponse(scope, owner, url);
      if (saved) return saved;
      throw error;
    }
  }) as typeof fetch;
}
