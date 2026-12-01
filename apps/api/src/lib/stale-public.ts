import type { MiddlewareHandler } from "hono";
import { STALE_AT_HEADER, STALE_HEADER, publicStaleRule, publicStaleStorageKey, type PublicStaleRule } from "@peebee/shared";
import { verifyToken } from "../auth/jwt.js";
import { getR2Bucket, r2IsReady } from "../storage/r2.js";

/** How long a successful response waits before it is written again. The live response is still served immediately. */
export const PUBLIC_STALE_REFRESH_MS = 5 * 60 * 1000;
const MAX_BODY = 1_500_000;
const R2_PREFIX = "public-stale/v1/";

export type StaleRecord = { body: string; storedAt: number };

export type StaleStore = {
  get(key: string): Promise<StaleRecord | null>;
  put(key: string, record: StaleRecord): Promise<void>;
};

type CacheLike = {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
};

function cacheApi(): CacheLike | null {
  const caches = (globalThis as { caches?: { default?: CacheLike } }).caches;
  return caches?.default ?? null;
}

function cacheRequest(key: string): Request {
  return new Request(`https://stale.peebee.internal/${key}`);
}

async function readResponseRecord(response: Response | undefined): Promise<StaleRecord | null> {
  if (!response) return null;
  const storedAt = Number(response.headers.get("x-peebee-cached-at"));
  const body = await response.text();
  if (!body || !Number.isFinite(storedAt)) return null;
  return { body, storedAt };
}

/** Cache API first (free, this colo), then the existing R2 bucket. No new namespace. */
export function createWorkerStaleStore(): StaleStore {
  return {
    async get(key) {
      try {
        const cached = await readResponseRecord(await cacheApi()?.match(cacheRequest(key)));
        if (cached) return cached;
      } catch { /* The durable copy can still answer. */ }
      if (!r2IsReady()) return null;
      try {
        const object = await getR2Bucket().get(R2_PREFIX + key);
        if (!object) return null;
        const parsed = JSON.parse(await new Response(object.body).text()) as Partial<StaleRecord>;
        if (typeof parsed.body !== "string" || typeof parsed.storedAt !== "number") return null;
        return { body: parsed.body, storedAt: parsed.storedAt };
      } catch {
        return null;
      }
    },
    async put(key, record) {
      const response = new Response(record.body, {
        headers: { "content-type": "application/json", "x-peebee-cached-at": String(record.storedAt) },
      });
      try { await cacheApi()?.put(cacheRequest(key), response); } catch { /* R2 still keeps the copy. */ }
      if (!r2IsReady()) return;
      try {
        await getR2Bucket().put(R2_PREFIX + key, JSON.stringify(record), { httpMetadata: { contentType: "application/json" } });
      } catch { /* A missed refresh must not fail the request that already succeeded. */ }
    },
  };
}

export function createMemoryStaleStore(): StaleStore & { puts: number } {
  const records = new Map<string, StaleRecord>();
  return {
    puts: 0,
    async get(key) { return records.get(key) ?? null; },
    async put(key, record) { records.set(key, record); this.puts += 1; },
  };
}

async function defaultIsPractice(authorization: string | undefined): Promise<boolean> {
  if (!authorization?.toLowerCase().startsWith("bearer ")) return false;
  try {
    return (await verifyToken(authorization.replace(/^Bearer\s+/i, ""))).practice === true;
  } catch {
    // An unreadable token must not be allowed to publish a shared copy.
    return true;
  }
}

function failedStatus(status: number): boolean {
  return status === 500 || status === 502 || status === 504;
}

function staleResponse(record: StaleRecord): Response {
  return new Response(record.body, {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      [STALE_HEADER]: "1",
      [STALE_AT_HEADER]: new Date(record.storedAt).toISOString(),
      "cache-control": "private, no-store",
    },
  });
}

async function copyForStore(pathname: string, response: Response, rule: PublicStaleRule): Promise<string | null> {
  if (rule.respectPrivate && (response.headers.get("cache-control") ?? "").toLowerCase().includes("private")) return null;
  const type = (response.headers.get("content-type") ?? "").toLowerCase();
  if (!type.includes("json") || response.headers.has("set-cookie")) return null;
  const text = await response.text();
  if (!text || text.length > MAX_BODY) return null;
  if (pathname !== "/v1/settings") return text;
  try {
    const parsed = JSON.parse(text) as { settings?: Record<string, unknown> };
    if (parsed.settings && typeof parsed.settings === "object") delete parsed.settings.routingServerUrl;
    const next = JSON.stringify(parsed);
    return next.includes("routingServerUrl") ? null : next;
  } catch {
    return null;
  }
}

function defer(waitUntil: ((promise: Promise<unknown>) => void) | undefined, work: Promise<unknown>) {
  const safe = work.catch(() => undefined);
  try {
    if (waitUntil) { waitUntil(safe); return; }
  } catch { /* Local Node has no waitUntil. */ }
  void safe;
}

/**
 * Serves the last good public JSON when a shared GET throws or returns 500.
 * Writes are throttled and never include a signed-in or practice payload.
 */
export function publicStaleMiddleware(options: {
  store?: StaleStore;
  now?: () => number;
  refreshMs?: number;
  isPractice?: (authorization: string | undefined) => Promise<boolean>;
} = {}): MiddlewareHandler {
  const store = options.store ?? createWorkerStaleStore();
  const now = options.now ?? Date.now;
  const refreshMs = options.refreshMs ?? PUBLIC_STALE_REFRESH_MS;
  const isPractice = options.isPractice ?? defaultIsPractice;
  const recent = new Map<string, number>();

  return async (c, next) => {
    if (c.req.method !== "GET") return next();
    const url = new URL(c.req.url);
    const rule = publicStaleRule(url.pathname, url.searchParams);
    if (!rule) return next();
    const key = await publicStaleStorageKey(url.pathname, url.searchParams);
    const authorization = c.req.header("Authorization");

    try {
      await next();
    } catch (error) {
      const saved = await store.get(key).catch(() => null);
      if (saved?.body) {
        c.res = staleResponse(saved);
        return;
      }
      throw error;
    }

    const status = c.res?.status ?? 500;
    if (status >= 200 && status < 300) {
      const seen = recent.get(key);
      if (seen != null && now() - seen < refreshMs) return;
      recent.set(key, now());
      const copy = c.res.clone();
      let waitUntil: ((promise: Promise<unknown>) => void) | undefined;
      try {
        waitUntil = (c.executionCtx as { waitUntil?: (promise: Promise<unknown>) => void } | undefined)?.waitUntil?.bind(c.executionCtx);
      } catch { /* Local Node has no execution context. */ }
      defer(waitUntil, (async () => {
        let consumed = false;
        try {
          if (await isPractice(authorization) || (rule.viewerSpecific && authorization)) {
            recent.delete(key);
            return;
          }
          const existing = await store.get(key);
          if (existing && now() - existing.storedAt < refreshMs) {
            recent.set(key, existing.storedAt);
            return;
          }
          consumed = true;
          const body = await copyForStore(url.pathname, copy, rule);
          if (!body) {
            recent.delete(key);
            return;
          }
          const record = { body, storedAt: now() };
          await store.put(key, record);
          recent.set(key, record.storedAt);
          if (recent.size > 500) {
            const oldest = [...recent.entries()].sort((a, b) => a[1] - b[1])[0];
            if (oldest) recent.delete(oldest[0]);
          }
        } finally {
          if (!consumed) void copy.body?.cancel().catch(() => undefined);
        }
      })());
      return;
    }

    if (failedStatus(status)) {
      const saved = await store.get(key).catch(() => null);
      if (saved?.body) c.res = staleResponse(saved);
    }
  };
}
