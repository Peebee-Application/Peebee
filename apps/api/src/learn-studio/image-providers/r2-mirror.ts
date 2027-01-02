import { findCachedMedia, saveMediaAsset, sha256Hex } from "../ai/media-store.js";
import { isSafeHttpsUrl, type ImageProviderPayload } from "./types.js";

const MAX_MIRROR_BYTES = 12 * 1024 * 1024; // 12 MB safety cap

/**
 * Immediately mirrors a generated AI payload, cacheable stock photo, or Public Domain/CC
 * archival image into Cloudflare R2 (via media-store.ts).
 *
 * Hotlink-only providers (e.g. Unsplash) bypass R2 mirroring and return the original URL
 * after firing their compliance download trigger endpoint if present.
 */
export async function mirrorImageToR2(
  payload: ImageProviderPayload,
  opts: {
    cacheKeySeed: string;
    courseId?: string;
    ownerId?: string;
  },
): Promise<{ url: string; providerUsed: string; mirrored: boolean }> {
  if (payload.hotlinkOnly && payload.remoteUrl && isSafeHttpsUrl(payload.remoteUrl)) {
    if (payload.downloadTriggerUrl && isSafeHttpsUrl(payload.downloadTriggerUrl)) {
      fetch(payload.downloadTriggerUrl, {
        headers: { "User-Agent": "PeebeeLearnStudio/1.0 (https://peebee.online)" },
        signal: AbortSignal.timeout(4_000),
      }).catch(() => undefined);
    }
    return {
      url: payload.remoteUrl,
      providerUsed: payload.providerUsed,
      mirrored: false,
    };
  }

  const cacheKey = await sha256Hex(`img:v3:${opts.cacheKeySeed}`);
  const cached = await findCachedMedia(cacheKey);
  if (cached) {
    return {
      url: cached.url,
      providerUsed: cached.providerUsed,
      mirrored: true,
    };
  }

  let bytes = payload.bytes ?? null;
  let mimeType = payload.mimeType || "image/jpeg";

  if (!bytes && payload.remoteUrl && isSafeHttpsUrl(payload.remoteUrl)) {
    const res = await fetch(payload.remoteUrl, {
      headers: {
        "User-Agent": "PeebeeLearnStudio/1.0 (https://peebee.online)",
        Accept: "image/webp,image/png,image/jpeg,image/*;q=0.8",
      },
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) {
      throw new Error(`Failed to mirror remote image (HTTP ${res.status})`);
    }
    const ct = res.headers.get("content-type")?.split(";")[0]?.trim();
    if (ct && ct.startsWith("image/")) {
      mimeType = ct;
    }
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength === 0 || buf.byteLength > MAX_MIRROR_BYTES) {
      throw new Error(`Invalid mirrored image size (${buf.byteLength} bytes)`);
    }
    bytes = buf;
  }

  if (!bytes || bytes.byteLength === 0) {
    throw new Error("Image provider returned no bytes or mirrorable URL.");
  }

  const saved = await saveMediaAsset({
    cacheKey,
    kind: "image",
    mimeType,
    bytes,
    providerUsed: payload.providerUsed,
    courseId: opts.courseId ?? null,
    ownerId: opts.ownerId ?? null,
  });

  return {
    url: saved.url,
    providerUsed: payload.providerUsed,
    mirrored: true,
  };
}
