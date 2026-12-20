import type { LearnStudioOfflineBundle } from "@peebee/shared";

const STORAGE_PREFIX = "peebee_learn_offline_v1:";
const INDEX_KEY = "peebee_learn_offline_index_v1";
const OFFLINE_MEDIA_CACHE = "peebee-learn-offline-courses-v1";

export type OfflineSaveResult = {
  ok: boolean;
  readyOffline: boolean;
  savedAudioCount: number;
  requiredAudioCount: number;
  failedAudioUrls: string[];
  savedImageCount: number;
  totalImageCount: number;
  message: string;
};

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

export function collectRequiredAudioUrls(bundle: LearnStudioOfflineBundle): string[] {
  if (Array.isArray(bundle.requiredAudioUrls) && bundle.requiredAudioUrls.length > 0) {
    return [...new Set(bundle.requiredAudioUrls)];
  }
  const set = new Set<string>();
  for (const mod of bundle.course.modules) {
    for (const les of mod.lessons) {
      if (les.audioUrl && les.narrationRequired !== false) {
        set.add(les.audioUrl);
      }
    }
  }
  return [...set];
}

/**
 * Downloads and verifies all required lesson audio before marking a course "Ready offline".
 * Never calls AI synthesis — only fetches saved server audio URLs.
 * If any required lesson audio fails (e.g. connection drop), the course is NOT marked Ready offline
 * and the caller can offer a Retry download button.
 */
export async function saveCourseOffline(
  bundle: LearnStudioOfflineBundle,
  resolveMediaUrl: (pathOrUrl: string) => string | null,
  deps?: {
    fetchImpl?: typeof fetch;
    cachesImpl?: CacheStorage;
    storageImpl?: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  },
): Promise<OfflineSaveResult> {
  const fetchFn = deps?.fetchImpl ?? (typeof fetch !== "undefined" ? fetch.bind(globalThis) : null);
  const cachesObj =
    deps?.cachesImpl ?? (typeof window !== "undefined" && "caches" in window ? window.caches : null);
  const storage = deps?.storageImpl ?? (typeof window !== "undefined" ? window.localStorage : null);

  const courseId = bundle.course.id;
  const requiredAudio = collectRequiredAudioUrls(bundle);
  const requiredAudioSet = new Set(requiredAudio);
  const otherMedia = bundle.mediaUrls.filter((u) => !requiredAudioSet.has(u));

  // Verify no required narrated lesson is still missing audio on the server
  const missingServerAudio = bundle.course.modules
    .flatMap((m) => m.lessons)
    .filter((l) => l.narrationRequired && (!l.audioUrl || l.narrationPlayable === false));

  if (missingServerAudio.length > 0) {
    return {
      ok: false,
      readyOffline: false,
      savedAudioCount: 0,
      requiredAudioCount: requiredAudio.length + missingServerAudio.length,
      failedAudioUrls: missingServerAudio.map((l) => l.id),
      savedImageCount: 0,
      totalImageCount: otherMedia.length,
      message: `Cannot save offline yet: ${missingServerAudio.length} lesson recording(s) are not ready on the server.`,
    };
  }

  if (!fetchFn || !cachesObj) {
    return {
      ok: false,
      readyOffline: false,
      savedAudioCount: 0,
      requiredAudioCount: requiredAudio.length,
      failedAudioUrls: requiredAudio,
      savedImageCount: 0,
      totalImageCount: otherMedia.length,
      message: "Offline audio storage is unavailable in this browser. Retry when supported.",
    };
  }

  const cache = await cachesObj.open(OFFLINE_MEDIA_CACHE);
  let savedAudioCount = 0;
  const failedAudioUrls: string[] = [];

  for (const rawUrl of requiredAudio) {
    const full = resolveMediaUrl(rawUrl);
    if (!full) {
      failedAudioUrls.push(rawUrl);
      continue;
    }
    try {
      // Reuse already-verified cached audio on retry so we don't re-download completed lessons
      const existing = await cache.match(full);
      if (existing && existing.ok) {
        const existingBuf = await existing.clone().arrayBuffer();
        if (existingBuf.byteLength > 0) {
          savedAudioCount += 1;
          continue;
        }
      }
      const res = await fetchFn(full);
      if (!res.ok) {
        failedAudioUrls.push(rawUrl);
        continue;
      }
      const buf = await res.clone().arrayBuffer();
      if (buf.byteLength === 0) {
        failedAudioUrls.push(rawUrl);
        continue;
      }
      await cache.put(full, res);
      const verified = await cache.match(full);
      if (!verified) {
        failedAudioUrls.push(rawUrl);
        continue;
      }
      savedAudioCount += 1;
    } catch {
      failedAudioUrls.push(rawUrl);
    }
  }

  // Fetch non-audio media (images) independently so large images never block audio verification
  let savedImageCount = 0;
  await Promise.all(
    otherMedia.map(async (rawUrl) => {
      const full = resolveMediaUrl(rawUrl);
      if (!full) return;
      try {
        const existing = await cache.match(full);
        if (existing && existing.ok) {
          savedImageCount += 1;
          return;
        }
        const res = await fetchFn(full);
        if (res.ok) {
          await cache.put(full, res);
          savedImageCount += 1;
        }
      } catch {
        /* non-audio image failure does not block audio readiness */
      }
    }),
  );

  if (failedAudioUrls.length > 0) {
    // Never mark Ready offline while any required lesson audio failed to download!
    if (storage) {
      try {
        const rawIdx = storage.getItem(INDEX_KEY);
        const existingIds = rawIdx ? (JSON.parse(rawIdx) as string[]) : [];
        storage.setItem(
          INDEX_KEY,
          JSON.stringify(existingIds.filter((id) => id !== courseId)),
        );
      } catch {
        /* ignore */
      }
    }
    return {
      ok: false,
      readyOffline: false,
      savedAudioCount,
      requiredAudioCount: requiredAudio.length,
      failedAudioUrls,
      savedImageCount,
      totalImageCount: otherMedia.length,
      message: `Offline download incomplete (${savedAudioCount} of ${requiredAudio.length} lesson recordings saved). Tap Retry download to finish.`,
    };
  }

  if (storage) {
    storage.setItem(`${STORAGE_PREFIX}${courseId}`, JSON.stringify(bundle));
    const rawIdx = storage.getItem(INDEX_KEY);
    const existingIds = rawIdx ? (JSON.parse(rawIdx) as string[]) : [];
    const nextIds = [...new Set([courseId, ...(Array.isArray(existingIds) ? existingIds : [])])];
    storage.setItem(INDEX_KEY, JSON.stringify(nextIds));
  }

  return {
    ok: true,
    readyOffline: true,
    savedAudioCount,
    requiredAudioCount: requiredAudio.length,
    failedAudioUrls: [],
    savedImageCount,
    totalImageCount: otherMedia.length,
    message:
      requiredAudio.length > 0
        ? `Ready offline: all ${savedAudioCount} lesson recordings saved and playable.`
        : `Ready offline: "${bundle.course.title}" saved for offline study.`,
  };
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
