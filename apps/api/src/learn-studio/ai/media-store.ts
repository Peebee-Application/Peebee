import { db } from "../../db/client.js";
import { newId } from "../../lib/ids.js";
import { hasTable } from "../../lib/schema.js";
import { getR2Bucket, r2IsReady } from "../../storage/r2.js";

export type MediaAssetKind = "audio" | "image" | "video" | "voice_sample";

export type StoredMediaAsset = {
  id: string;
  cacheKey: string;
  mimeType: string;
  providerUsed: string;
  url: string;
  sizeBytes: number;
};

type MemoryEntry = {
  bytes: Uint8Array;
  mimeType: string;
  providerUsed: string;
  r2Key: string;
};

const MAX_MEM_ASSETS = 200;
const memoryStore = new Map<string, MemoryEntry>();

function putMemory(id: string, entry: MemoryEntry): void {
  if (memoryStore.size >= MAX_MEM_ASSETS) {
    const oldest = memoryStore.keys().next().value;
    if (oldest) memoryStore.delete(oldest);
  }
  memoryStore.set(id, entry);
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function findCachedMedia(cacheKey: string): Promise<StoredMediaAsset | null> {
  if (!(await hasTable("learn_media_assets"))) return null;
  const res = await db.execute({
    sql: "SELECT id, cache_key, mime_type, provider_used, size_bytes, r2_key FROM learn_media_assets WHERE cache_key = ? LIMIT 1",
    args: [cacheKey],
  });
  const row = res.rows[0] as Record<string, unknown> | undefined;
  if (!row) return null;
  const id = String(row.id);
  // Ensure the underlying bytes still exist in R2 or memory before declaring a cache hit.
  if (r2IsReady()) {
    const head = await getR2Bucket().head?.(String(row.r2_key));
    if (head === null) return null;
  } else if (!memoryStore.has(id)) {
    return null;
  }
  return {
    id,
    cacheKey: String(row.cache_key),
    mimeType: String(row.mime_type),
    providerUsed: String(row.provider_used),
    sizeBytes: Number(row.size_bytes ?? 0),
    url: `/v1/learn/media/${encodeURIComponent(id)}`,
  };
}

export async function saveMediaAsset(input: {
  cacheKey: string;
  kind: MediaAssetKind;
  mimeType: string;
  bytes: Uint8Array;
  providerUsed: string;
  courseId?: string | null;
  ownerId?: string | null;
}): Promise<StoredMediaAsset> {
  const existing = await findCachedMedia(input.cacheKey);
  if (existing) return existing;

  const id = newId("lma");
  const ext = input.mimeType.includes("svg")
    ? "svg"
    : input.mimeType.includes("webp")
      ? "webp"
      : input.mimeType.includes("png")
        ? "png"
        : input.mimeType.includes("mpeg") || input.mimeType.includes("mp3")
          ? "mp3"
          : input.mimeType.includes("wav")
            ? "wav"
            : input.mimeType.includes("webm")
              ? "webm"
              : "bin";
  const r2Key = `learn-studio/${input.kind}/${input.cacheKey}.${ext}`;

  if (r2IsReady()) {
    await getR2Bucket().put(r2Key, input.bytes, {
      httpMetadata: { contentType: input.mimeType },
    });
  } else {
    putMemory(id, {
      bytes: input.bytes,
      mimeType: input.mimeType,
      providerUsed: input.providerUsed,
      r2Key,
    });
  }

  if (await hasTable("learn_media_assets")) {
    await db.execute({
      sql: `INSERT OR IGNORE INTO learn_media_assets
            (id, cache_key, course_id, owner_id, kind, mime_type, r2_key, provider_used, size_bytes)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        id,
        input.cacheKey,
        input.courseId ?? null,
        input.ownerId ?? null,
        input.kind,
        input.mimeType,
        r2Key,
        input.providerUsed,
        input.bytes.byteLength,
      ],
    });
    const inserted = await db.execute({
      sql: "SELECT id, cache_key, mime_type, provider_used, size_bytes FROM learn_media_assets WHERE cache_key = ? LIMIT 1",
      args: [input.cacheKey],
    });
    const row = inserted.rows[0] as Record<string, unknown> | undefined;
    if (row) {
      const actualId = String(row.id);
      if (actualId !== id && !r2IsReady()) {
        putMemory(actualId, {
          bytes: input.bytes,
          mimeType: input.mimeType,
          providerUsed: input.providerUsed,
          r2Key,
        });
      }
      return {
        id: actualId,
        cacheKey: String(row.cache_key),
        mimeType: String(row.mime_type),
        providerUsed: String(row.provider_used),
        sizeBytes: Number(row.size_bytes ?? input.bytes.byteLength),
        url: `/v1/learn/media/${encodeURIComponent(actualId)}`,
      };
    }
  }

  return {
    id,
    cacheKey: input.cacheKey,
    mimeType: input.mimeType,
    providerUsed: input.providerUsed,
    sizeBytes: input.bytes.byteLength,
    url: `/v1/learn/media/${encodeURIComponent(id)}`,
  };
}

export function extractMediaAssetId(urlOrId: string | null | undefined): string | null {
  if (!urlOrId) return null;
  const trimmed = urlOrId.trim();
  if (!trimmed) return null;
  const match = /\/(?:v1|api)\/learn\/media\/([^/?#]+)/i.exec(trimmed);
  if (match?.[1]) {
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return match[1];
    }
  }
  if (/^lma_[a-zA-Z0-9_-]+$/.test(trimmed)) return trimmed;
  return null;
}

export async function verifyStoredMediaAsset(urlOrId: string | null | undefined): Promise<{
  exists: boolean;
  assetId: string | null;
  sizeBytes: number;
  mimeType: string | null;
}> {
  const assetId = extractMediaAssetId(urlOrId);
  if (!assetId) {
    return { exists: false, assetId: null, sizeBytes: 0, mimeType: null };
  }
  if (!(await hasTable("learn_media_assets"))) {
    const mem = memoryStore.get(assetId);
    return mem && mem.bytes.byteLength > 0
      ? { exists: true, assetId, sizeBytes: mem.bytes.byteLength, mimeType: mem.mimeType }
      : { exists: false, assetId, sizeBytes: 0, mimeType: null };
  }
  const hasRemovedAt = await db
    .execute({ sql: "PRAGMA table_info(learn_media_assets)", args: [] })
    .then((r) => (r.rows as Array<{ name?: string }>).some((c) => c.name === "removed_at"))
    .catch(() => false);
  const res = await db.execute({
    sql: hasRemovedAt
      ? "SELECT id, r2_key, mime_type, size_bytes, removed_at FROM learn_media_assets WHERE id = ? LIMIT 1"
      : "SELECT id, r2_key, mime_type, size_bytes FROM learn_media_assets WHERE id = ? LIMIT 1",
    args: [assetId],
  });
  const row = res.rows[0] as Record<string, unknown> | undefined;
  if (!row || row.removed_at) {
    return { exists: false, assetId, sizeBytes: 0, mimeType: null };
  }
  const sizeBytes = Number(row.size_bytes ?? 0);
  const mimeType = String(row.mime_type || "application/octet-stream");
  if (sizeBytes <= 0) {
    return { exists: false, assetId, sizeBytes: 0, mimeType };
  }
  if (r2IsReady()) {
    const head = await getR2Bucket().head?.(String(row.r2_key));
    if (head === null) {
      return { exists: false, assetId, sizeBytes: 0, mimeType };
    }
    return { exists: true, assetId, sizeBytes, mimeType };
  }
  const mem = memoryStore.get(assetId);
  if (!mem || mem.bytes.byteLength === 0) {
    return { exists: false, assetId, sizeBytes: 0, mimeType };
  }
  return { exists: true, assetId, sizeBytes: mem.bytes.byteLength, mimeType: mem.mimeType };
}

export async function readMediaAsset(id: string, range?: { offset:number;length:number }): Promise<{
  body: ReadableStream | Uint8Array;
  mimeType: string;
  sizeBytes?: number;
} | null> {
  const mem = memoryStore.get(id);
  const memoryBody=()=>range ? mem!.bytes.subarray(range.offset,range.offset+range.length) : mem!.bytes;
  if (mem && !r2IsReady()) {
    return { body: memoryBody(), mimeType: mem.mimeType, sizeBytes: mem.bytes.byteLength };
  }
  if (!(await hasTable("learn_media_assets"))) {
    return mem ? { body: memoryBody(), mimeType: mem.mimeType, sizeBytes: mem.bytes.byteLength } : null;
  }
  const res = await db.execute({
    sql: "SELECT r2_key, mime_type, size_bytes FROM learn_media_assets WHERE id = ? LIMIT 1",
    args: [id],
  });
  const row = res.rows[0] as Record<string, unknown> | undefined;
  if (!row) return mem ? { body: memoryBody(), mimeType: mem.mimeType, sizeBytes: mem.bytes.byteLength } : null;
  const mimeType = String(row.mime_type || "application/octet-stream");
  const sizeBytes = Number(row.size_bytes ?? 0) || undefined;
  if (r2IsReady()) {
    const obj = await getR2Bucket().get(String(row.r2_key),range?{range}:undefined);
    if (!obj || (range && (!obj.range || obj.range.offset!==range.offset || obj.range.length!==range.length))) return null;
    return { body: obj.body, mimeType: obj.httpMetadata?.contentType ?? mimeType, sizeBytes };
  }
  return mem ? { body: memoryBody(), mimeType: mem.mimeType, sizeBytes: mem.bytes.byteLength } : null;
}

export function clearMemoryMediaForTests(): void {
  memoryStore.clear();
}
