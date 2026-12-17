import type { LearnStudioOfflineBundle } from "@peebee/shared";

const STORAGE_PREFIX = "peebee_learn_offline_v1:";
const INDEX_KEY = "peebee_learn_offline_index_v1";
const OFFLINE_MEDIA_CACHE = "peebee-learn-offline-courses-v1";

export function listOfflineCourseIds(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(INDEX_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function isCourseOffline(courseId: string): boolean {
  return listOfflineCourseIds().includes(courseId);
}

export function getOfflineCourse(courseId: string): LearnStudioOfflineBundle | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${courseId}`);
    return raw ? (JSON.parse(raw) as LearnStudioOfflineBundle) : null;
  } catch {
    return null;
  }
}

export async function saveCourseOffline(
  bundle: LearnStudioOfflineBundle,
  resolveMediaUrl: (pathOrUrl: string) => string | null,
): Promise<void> {
  if (typeof window === "undefined") return;
  const courseId = bundle.course.id;
  window.localStorage.setItem(`${STORAGE_PREFIX}${courseId}`, JSON.stringify(bundle));
  const ids = [...new Set([courseId, ...listOfflineCourseIds()])];
  window.localStorage.setItem(INDEX_KEY, JSON.stringify(ids));

  if ("caches" in window) {
    try {
      const cache = await window.caches.open(OFFLINE_MEDIA_CACHE);
      await Promise.all(
        bundle.mediaUrls.map(async (rawUrl) => {
          const full = resolveMediaUrl(rawUrl);
          if (!full) return;
          try {
            const res = await fetch(full);
            if (res.ok) await cache.put(full, res);
          } catch {
            /* skip individual network failures */
          }
        }),
      );
    } catch {
      /* ignore cache storage restrictions */
    }
  }
}

export function removeOfflineCourse(courseId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(`${STORAGE_PREFIX}${courseId}`);
    const next = listOfflineCourseIds().filter((id) => id !== courseId);
    window.localStorage.setItem(INDEX_KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
}
