/**
 * Tab-scoped Clarion Practice session persistence & return-to-live scroll restoration.
 *
 * Uses `window.name` with a strict namespace prefix so Practice progress survives
 * navigation and browser refresh inside the same tab without touching `localStorage`,
 * `sessionStorage`, `cookies`, or `indexedDB`, and without contaminating any other
 * customer account or browser tab.
 */

const PREFIX = "__peebee_clarion_practice_v1:";

export type LiveReturnTarget = {
  path: string;
  scroll: number;
};

export type ClarionPracticeEnvelope = {
  returnTo?: LiveReturnTarget;
  pendingScrollRestore?: LiveReturnTarget;
  celebrations?: Record<string, unknown>;
  responses?: Record<string, Record<string, number>>;
  petitions?: Record<string, unknown>;
  projects?: Record<string, unknown>;
  groups?: Record<string, unknown>;
  circles?: Record<string, unknown>;
};

function readEnvelope(): ClarionPracticeEnvelope {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.name;
    if (!raw || !raw.startsWith(PREFIX)) return {};
    const parsed = JSON.parse(raw.slice(PREFIX.length)) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as ClarionPracticeEnvelope) : {};
  } catch {
    return {};
  }
}

function writeEnvelope(next: ClarionPracticeEnvelope) {
  if (typeof window === "undefined") return;
  try {
    const hasKeys = Object.keys(next).some((key) => next[key as keyof ClarionPracticeEnvelope] !== undefined);
    window.name = hasKeys ? PREFIX + JSON.stringify(next) : "";
  } catch {
    // Ignore storage quota or restricted window.name environments.
  }
}

export function saveLiveReturnTarget(path: string, scroll: number) {
  const safePath = path.startsWith("/") ? path : "/clarion";
  const safeScroll = Number.isFinite(scroll) && scroll >= 0 ? Math.round(scroll) : 0;
  const env = readEnvelope();
  writeEnvelope({ ...env, returnTo: { path: safePath, scroll: safeScroll } });
}

export function peekLiveReturnTarget(): LiveReturnTarget | null {
  const target = readEnvelope().returnTo;
  if (!target || typeof target.path !== "string" || !target.path.startsWith("/")) return null;
  return { path: target.path, scroll: Number.isFinite(target.scroll) ? target.scroll : 0 };
}

export function prepareExitToLive(): LiveReturnTarget | null {
  const env = readEnvelope();
  const target = env.returnTo ?? null;
  writeEnvelope(target ? { pendingScrollRestore: target } : {});
  return target;
}

export function consumeLiveScrollRestore(currentPath: string): number | null {
  const env = readEnvelope();
  const pending = env.pendingScrollRestore;
  if (!pending) return null;
  const next = { ...env };
  delete next.pendingScrollRestore;
  writeEnvelope(next);
  const currentBase = currentPath.split("?")[0];
  const targetBase = pending.path.split("?")[0];
  if (currentBase !== targetBase) return null;
  return pending.scroll;
}

function isReloadNavigation(): boolean {
  if (typeof performance === "undefined" || typeof performance.getEntriesByType !== "function") return false;
  const entry = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
  return entry?.type === "reload";
}

export function readClarionPracticeSlice<T>(
  key: keyof Omit<ClarionPracticeEnvelope, "returnTo" | "pendingScrollRestore">,
): T | undefined {
  if (!isReloadNavigation()) return undefined;
  return readEnvelope()[key] as T | undefined;
}

export function writeClarionPracticeSlice<T>(
  key: keyof Omit<ClarionPracticeEnvelope, "returnTo" | "pendingScrollRestore">,
  value: T,
) {
  const env = readEnvelope();
  writeEnvelope({ ...env, [key]: value });
}

export function resetClarionPracticeProgress() {
  const env = readEnvelope();
  writeEnvelope(env.returnTo ? { returnTo: env.returnTo } : {});
}

export function currentContentScrollTop(): number {
  if (typeof window === "undefined") return 0;
  const pane = document.querySelector<HTMLElement>(".customer-content-pane");
  if (pane && pane.scrollTop > 0) return pane.scrollTop;
  return window.scrollY || 0;
}

export function restoreContentScrollTop(top: number) {
  if (typeof window === "undefined" || !Number.isFinite(top) || top <= 0) return;
  const apply = () => {
    const pane = document.querySelector<HTMLElement>(".customer-content-pane");
    if (pane) pane.scrollTo({ top, behavior: "instant" as ScrollBehavior });
    else window.scrollTo({ top, behavior: "instant" as ScrollBehavior });
  };
  requestAnimationFrame(() => {
    apply();
    window.setTimeout(apply, 120);
  });
}
