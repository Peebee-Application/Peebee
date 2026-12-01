import { STALE_HEADER, clientStaleScope, normalizePublicSearch, type StaleScope } from "@peebee/shared";

export const USER_STORAGE_KEY = "peebee_customer_user";
const MAX_ENTRIES = 40;
const MAX_BODY = 1_500_000;

export type StaleFlags = { public: boolean; personal: boolean };
export const EMPTY_STALE: StaleFlags = { public: false, personal: false };

type Entry = { body: string; storedAt: number; scope: StaleScope; userId: string | null };

export type StaleBackend = {
  get(key: string): Promise<Entry | null>;
  put(key: string, entry: Entry): Promise<void>;
  deleteUser(userId: string): Promise<void>;
};

const memory = new Map<string, Entry>();
let backend: StaleBackend | null = null;
let snapshot: StaleFlags = EMPTY_STALE;
const listeners = new Set<() => void>();

export function staleSnapshot(): StaleFlags {
  return snapshot;
}

export function serverStaleSnapshot(): StaleFlags {
  return EMPTY_STALE;
}

export function subscribeStale(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emit(next: StaleFlags) {
  if (next.public === snapshot.public && next.personal === snapshot.personal) return;
  snapshot = next.public || next.personal ? next : EMPTY_STALE;
  listeners.forEach((listener) => listener());
}

export function markStale(scope: StaleScope) {
  emit({ ...snapshot, [scope]: true });
}

export function markFresh(scope: StaleScope) {
  emit({ ...snapshot, [scope]: false });
}

export function resetStaleState() {
  memory.clear();
  snapshot = EMPTY_STALE;
  backend = null;
}

export function useMemoryStaleBackend() {
  backend = {
    async get(key) { return memory.get(key) ?? null; },
    async put(key, entry) { memory.set(key, entry); },
    async deleteUser(userId) {
      for (const key of [...memory.keys()]) if (key.startsWith(`personal:${userId}:`)) memory.delete(key);
    },
  };
}

function cacheKey(scope: StaleScope, userId: string | null, url: URL): string {
  return `${scope}:${userId ?? "-"}:${url.pathname}?${normalizePublicSearch(url.searchParams)}`;
}

export function currentUserId(): string | null {
  try {
    const raw = globalThis.localStorage?.getItem(USER_STORAGE_KEY);
    if (!raw) return null;
    const id = (JSON.parse(raw) as { id?: unknown }).id;
    return typeof id === "string" && id ? id : null;
  } catch {
    return null;
  }
}

function trimMemory() {
  if (memory.size <= MAX_ENTRIES) return;
  const oldest = [...memory.entries()].filter(([key]) => !key.includes(":/v1/settings?")).sort((a, b) => a[1].storedAt - b[1].storedAt);
  while (memory.size > MAX_ENTRIES && oldest.length) {
    const next = oldest.shift();
    if (next) memory.delete(next[0]);
  }
}

function openDb(): Promise<IDBDatabase> | null {
  if (typeof indexedDB === "undefined") return null;
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("peebee-stale", 1);
    open.onupgradeneeded = () => { if (!open.result.objectStoreNames.contains("entries")) open.result.createObjectStore("entries"); };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}

async function idbGet(key: string): Promise<Entry | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    const request = db.transaction("entries").objectStore("entries").get(key);
    request.onsuccess = () => resolve((request.result as Entry | undefined) ?? null);
    request.onerror = () => resolve(null);
  });
}

async function idbPut(key: string, entry: Entry): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const request = db.transaction("entries", "readwrite").objectStore("entries").put(entry, key);
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
  });
}

async function idbDeleteUser(userId: string): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const store = db.transaction("entries", "readwrite").objectStore("entries");
    const request = store.openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) { resolve(); return; }
      if (String(cursor.key).startsWith(`personal:${userId}:`)) cursor.delete();
      cursor.continue();
    };
    request.onerror = () => resolve();
  });
}

function localGet(key: string): Entry | null {
  try {
    const raw = globalThis.localStorage?.getItem(`peebee-stale:${key}`);
    return raw ? JSON.parse(raw) as Entry : null;
  } catch {
    return null;
  }
}

function localPut(key: string, entry: Entry) {
  try {
    if (entry.body.length > 100_000) return;
    globalThis.localStorage?.setItem(`peebee-stale:${key}`, JSON.stringify(entry));
  } catch { /* A full browser store still leaves the copy in memory for this visit. */ }
}

async function durableGet(key: string): Promise<Entry | null> {
  if (backend) return backend.get(key);
  const stored = await idbGet(key).catch(() => null);
  return stored ?? localGet(key);
}

async function durablePut(key: string, entry: Entry) {
  if (backend) { await backend.put(key, entry); return; }
  await idbPut(key, entry).catch(() => undefined);
  localPut(key, entry);
}

export async function rememberResponse(scope: StaleScope, userId: string | null, url: URL, response: Response) {
  try {
    const type = (response.headers.get("content-type") ?? "").toLowerCase();
    if (!type.includes("json")) return;
    const body = await response.text();
    if (!body || body.length > MAX_BODY) return;
    const key = cacheKey(scope, userId, url);
    const entry: Entry = { body, storedAt: Date.now(), scope, userId };
    memory.set(key, entry);
    trimMemory();
    await durablePut(key, entry);
  } catch { /* Saving a copy must not break the response already on screen. */ }
}

export async function recallResponse(scope: StaleScope, userId: string | null, url: URL): Promise<Response | null> {
  const key = cacheKey(scope, userId, url);
  const entry = memory.get(key) ?? await durableGet(key).catch(() => null);
  if (!entry?.body) return null;
  memory.set(key, entry);
  markStale(scope);
  return new Response(entry.body, {
    status: 200,
    headers: { "content-type": "application/json", [STALE_HEADER]: "1" },
  });
}

export async function clearPersonalStale(userId: string | null) {
  const id = userId ?? currentUserId();
  if (!id) return;
  for (const key of [...memory.keys()]) if (key.startsWith(`personal:${id}:`)) memory.delete(key);
  if (backend) await backend.deleteUser(id).catch(() => undefined);
  else await idbDeleteUser(id).catch(() => undefined);
  try {
    const storage = globalThis.localStorage;
    if (!storage) return;
    for (let i = storage.length - 1; i >= 0; i -= 1) {
      const key = storage.key(i);
      if (key?.startsWith(`peebee-stale:personal:${id}:`)) storage.removeItem(key);
    }
  } catch { /* The in-memory copy is already gone. */ }
  markFresh("personal");
}

export function scopeFor(method: string, url: URL, signedIn: boolean): StaleScope | null {
  return clientStaleScope(method, url.pathname, url.searchParams, signedIn);
}
