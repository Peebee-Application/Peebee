import { createHash, randomUUID } from "node:crypto";
import { db } from "../db/client.js";
import { decryptSecret, encryptSecret, isCredentialsEncryptionConfigured } from "../lib/crypto.js";

export type StoredObject = {
  body: ReadableStream;
  httpMetadata?: { contentType?: string };
  size?: number;
  range?: { offset: number; length: number };
};

export type MediaStorage = {
  put(key: string, value: ArrayBuffer | ArrayBufferView | ReadableStream | string, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  get(key: string, options?: { range?: { offset: number; length?: number } }): Promise<StoredObject | null>;
  head?(key: string): Promise<{ size: number } | null>;
  delete(key: string): Promise<void>;
};

type Account = { id: string; label: string; cloud_name: string; api_key: string; api_secret: string; enabled: number; created_at: string };
type CredentialInput = { cloudName: string; apiKey: string; apiSecret: string };
type MediaRow = { account_id: string; public_id: string; resource_type: "image" | "video" | "raw"; delivery_type: "authenticated" | "private"; format: string; content_type: string; size_bytes: number };
type UploadReply = { public_id?: string; resource_type?: "image" | "video" | "raw"; format?: string; bytes?: number; error?: { message?: string } };
const STORAGE_TABLE = "cloudinary_accounts";
const CHUNK_SIZE = 20 * 1024 * 1024;

let testStorage: MediaStorage | null = null;

export function setMediaStorageForTest(storage: MediaStorage | null): void { testStorage = storage; }

export async function mediaStorageIsReady(): Promise<boolean> {
  if (testStorage) return true;
  try {
    const row = (await db.execute({ sql: `SELECT id FROM ${STORAGE_TABLE} WHERE enabled=1 LIMIT 1`, args: [] })).rows[0];
    await db.execute({ sql: "SELECT storage_key FROM cloudinary_media LIMIT 0", args: [] });
    await db.execute({ sql: "SELECT id FROM cloudinary_rotation_state LIMIT 0", args: [] });
    if (!isCredentialsEncryptionConfigured()) return false;
    return !!row;
  } catch { return false; }
}

function accountSelectSql(): string { return "SELECT id,label,cloud_name,api_key,api_secret,enabled,created_at FROM cloudinary_accounts"; }

async function accountCredentials(row: Account): Promise<Account & { api_key: string; api_secret: string }> {
  return { ...row, api_key: await decryptSecret(row.api_key), api_secret: await decryptSecret(row.api_secret) };
}

export async function listCloudinaryAccounts() {
  const rows = (await db.execute({ sql: `${accountSelectSql()} ORDER BY created_at,id`, args: [] })).rows as unknown as Account[];
  return rows.map((r) => ({ id: r.id, label: r.label, cloudName: r.cloud_name, enabled: !!r.enabled, createdAt: r.created_at }));
}

export async function validateCloudinaryAccount(input: CredentialInput): Promise<void> {
  const cloudName = input.cloudName.trim();
  if (!/^[A-Za-z0-9_-]{2,100}$/.test(cloudName) || !/^\d{4,30}$/.test(input.apiKey.trim()) || input.apiSecret.trim().length < 8 || input.apiSecret.length > 300) {
    throw new Error("Enter a valid Cloud name, API key, and API secret.");
  }
  const auth = btoa(`${input.apiKey.trim()}:${input.apiSecret.trim()}`);
  const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/resources/image?max_results=1`, {
    headers: { Authorization: `Basic ${auth}` }, signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => null) as { error?: { message?: string } } | null;
    throw new Error(response.status === 401 ? "Cloudinary rejected these credentials." : detail?.error?.message ?? "Cloudinary account could not be verified.");
  }
}

export async function addCloudinaryAccount(label: string, input: CredentialInput): Promise<string> {
  if (!isCredentialsEncryptionConfigured()) throw new Error("CREDENTIALS_ENCRYPTION_KEY must be configured before linking accounts.");
  const duplicate = (await db.execute({ sql: "SELECT id FROM cloudinary_accounts WHERE cloud_name=? LIMIT 1", args: [input.cloudName.trim()] })).rows[0];
  if (duplicate) throw new Error("That Cloudinary cloud is already linked. Update its credentials or use a different Cloud name.");
  await validateCloudinaryAccount(input);
  const id = randomUUID();
  await db.execute({
    sql: "INSERT INTO cloudinary_accounts(id,label,cloud_name,api_key,api_secret) VALUES(?,?,?,?,?)",
    args: [id, label.trim(), input.cloudName.trim(), await encryptSecret(input.apiKey.trim()), await encryptSecret(input.apiSecret.trim())],
  });
  return id;
}

export async function setCloudinaryAccountEnabled(id: string, enabled: boolean): Promise<void> {
  await db.execute({ sql: "UPDATE cloudinary_accounts SET enabled=?,updated_at=datetime('now') WHERE id=?", args: [enabled ? 1 : 0, id] });
}

export async function removeCloudinaryAccount(id: string): Promise<boolean> {
  const used = (await db.execute({ sql: "SELECT 1 FROM cloudinary_media WHERE account_id=? LIMIT 1", args: [id] })).rows[0];
  if (used) return false;
  await db.execute({ sql: "DELETE FROM cloudinary_rotation_state WHERE account_id=?", args: [id] });
  await db.execute({ sql: "DELETE FROM cloudinary_accounts WHERE id=?", args: [id] });
  return true;
}

function localDateKey(timeZone: string, date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}`;
}

async function rotationTimezone(): Promise<string> {
  try {
    const row = (await db.execute({ sql: "SELECT value FROM settings WHERE key='cloudinary_rotation_timezone'", args: [] })).rows[0];
    if (row?.value && typeof row.value === "string") { new Intl.DateTimeFormat("en", { timeZone: row.value }); return row.value; }
  } catch { /* Migration may not have landed yet. */ }
  return "Africa/Kampala";
}

export async function cloudinaryRotationStatus(date = new Date()): Promise<{ timezone: string; dayKey: string; accountId: string | null }> {
  const timezone = await rotationTimezone();
  const dayKey = localDateKey(timezone, date);
  const rows = (await db.execute({ sql: `${accountSelectSql()} WHERE enabled=1 ORDER BY created_at,id`, args: [] })).rows as unknown as Account[];
  if (!rows.length) return { timezone, dayKey, accountId: null };
  const saved = (await db.execute({ sql: "SELECT timezone,day_key,account_id FROM cloudinary_rotation_state WHERE id=1", args: [] })).rows[0] as unknown as { timezone: string; day_key: string; account_id: string } | undefined;
  if (saved?.timezone === timezone && saved.day_key === dayKey && rows.some((row) => row.id === saved.account_id)) {
    return { timezone, dayKey, accountId: saved.account_id };
  }
  const [year, month, dateOfMonth] = dayKey.split("-").map(Number);
  const ordinal = Math.floor(Date.UTC(year, month - 1, dateOfMonth) / 86_400_000);
  const index = ((ordinal % rows.length) + rows.length) % rows.length;
  const accountId = rows[index]!.id;
  await db.execute({
    sql: `INSERT INTO cloudinary_rotation_state(id,timezone,day_key,account_id) VALUES(1,?,?,?)
          ON CONFLICT(id) DO UPDATE SET timezone=excluded.timezone,day_key=excluded.day_key,account_id=excluded.account_id,updated_at=datetime('now')`,
    args: [timezone, dayKey, accountId],
  });
  return { timezone, dayKey, accountId };
}

async function activeAccount(date = new Date()): Promise<Account & { api_key: string; api_secret: string }> {
  const status = await cloudinaryRotationStatus(date);
  if (!status.accountId) throw new Error("Cloudinary media storage is not configured. Link an account in Admin → Settings → Media storage.");
  const row = (await db.execute({ sql: `${accountSelectSql()} WHERE id=? AND enabled=1`, args: [status.accountId] })).rows[0] as unknown as Account | undefined;
  if (!row) return activeAccount(date);
  return accountCredentials(row);
}

function signParameters(values: Record<string, string>, secret: string): string {
  const payload = Object.keys(values).sort().map((key) => `${key}=${values[key]}`).join("&") + secret;
  return createHash("sha1").update(payload).digest("hex");
}

function resourceType(contentType: string, key: string): "image" | "video" | "raw" {
  if (contentType.startsWith("image/")) return "image";
  if (contentType.startsWith("video/") || contentType.startsWith("audio/")) return "video";
  const extension = key.split(".").pop()?.toLowerCase();
  if (["mp3", "wav", "m4a", "ogg", "mp4", "mov", "webm", "m3u8"].includes(extension ?? "")) return "video";
  return "raw";
}

function publicId(key: string, type: "image" | "video" | "raw", contentType: string): string {
  const normalized = key.replace(/^\/+/, "").replace(/\.[^/.]+$/, "");
  if (type !== "raw") return normalized;
  const rawKey = key.replace(/^\/+/, "");
  if (/\.[^/.]+$/.test(rawKey)) return rawKey;
  const extensionByType: Record<string, string> = {
    "application/pdf": "pdf", "application/zip": "zip", "application/json": "json", "application/wasm": "wasm",
    "application/vnd.android.package-archive": "apk", "text/plain": "txt", "text/html": "html", "text/css": "css",
    "text/csv": "csv", "application/octet-stream": "bin",
  };
  return `${rawKey}.${extensionByType[contentType] ?? "bin"}`;
}

async function toBytes(value: ArrayBuffer | ArrayBufferView | ReadableStream | string): Promise<Uint8Array> {
  if (typeof value === "string") return new TextEncoder().encode(value);
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return new Uint8Array(await new Response(value).arrayBuffer());
}

async function cloudinaryUpload(account: Account, type: "image" | "video" | "raw", id: string, bytes: Uint8Array, mime: string): Promise<UploadReply & { public_id: string }> {
  if (bytes.length === 0) throw new Error("Cloudinary cannot store an empty file.");
  const timestamp = String(Math.floor(Date.now() / 1000));
  const fields: Record<string, string> = { overwrite: "true", public_id: id, timestamp, type: "authenticated" };
  const signature = signParameters(fields, account.api_secret);
  const url = `https://api.cloudinary.com/v1_1/${encodeURIComponent(account.cloud_name)}/${type}/upload`;
  const uploadId = randomUUID();
  let final: UploadReply | null = null;
  for (let start = 0; start < bytes.length; start += CHUNK_SIZE) {
    const end = Math.min(start + CHUNK_SIZE, bytes.length) - 1;
    const form = new FormData();
    form.set("file", new Blob([bytes.slice(start, end + 1)], { type: mime }), id.split("/").pop() || "upload");
    form.set("api_key", account.api_key); form.set("timestamp", timestamp); form.set("signature", signature);
    form.set("public_id", id); form.set("overwrite", "true"); form.set("type", "authenticated");
    const response = await fetch(url, { method: "POST", body: form, headers: { "X-Unique-Upload-Id": uploadId, "Content-Range": `bytes ${start}-${end}/${bytes.length}` }, signal: AbortSignal.timeout(120000) });
    const payload = await response.json().catch(() => null) as UploadReply | null;
    if (!response.ok) throw new Error(payload?.error?.message ?? `Cloudinary upload failed (${response.status}).`);
    final = payload;
  }
  if (!final?.public_id) throw new Error("Cloudinary returned no asset identifier.");
  return final as UploadReply & { public_id: string };
}

async function rowFor(key: string): Promise<MediaRow | undefined> {
  const row = (await db.execute({ sql: "SELECT account_id,public_id,resource_type,delivery_type,format,content_type,size_bytes FROM cloudinary_media WHERE storage_key=?", args: [key] })).rows[0];
  return row as unknown as MediaRow | undefined;
}

async function storedAccount(id: string): Promise<Account & { api_key: string; api_secret: string }> {
  const row = (await db.execute({ sql: `${accountSelectSql()} WHERE id=?`, args: [id] })).rows[0] as unknown as Account | undefined;
  if (!row) throw new Error("The Cloudinary account used by this file has been removed.");
  return accountCredentials(row);
}

async function destroyAsset(account: Account & { api_key: string; api_secret: string }, row: MediaRow): Promise<void> {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = signParameters({ invalidate: "true", public_id: row.public_id, timestamp, type: row.delivery_type }, account.api_secret);
  const form = new FormData(); form.set("public_id", row.public_id); form.set("timestamp", timestamp); form.set("type", row.delivery_type); form.set("invalidate", "true"); form.set("api_key", account.api_key); form.set("signature", signature);
  const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(account.cloud_name)}/${row.resource_type}/destroy`, { method: "POST", body: form, signal: AbortSignal.timeout(30000) });
  const result = await response.json().catch(() => null) as { result?: string; error?: { message?: string } } | null;
  if (!response.ok || (result?.result !== "ok" && result?.result !== "not found")) throw new Error(result?.error?.message ?? "Cloudinary could not remove this file.");
}

function safePathPart(value: string): string { return value.split("/").map(encodeURIComponent).join("/"); }

function signedDeliveryUrl(account: Account, row: MediaRow): string {
  const extension = row.resource_type !== "raw" && row.format ? `.${row.format}` : "";
  const assetPath = `${row.public_id}${extension}`;
  const payload = `${assetPath}${account.api_secret}`;
  const digest = createHash("sha1").update(payload).digest("base64url").slice(0, 8);
  return `https://res.cloudinary.com/${encodeURIComponent(account.cloud_name)}/${row.resource_type}/${row.delivery_type}/s--${digest}--/${safePathPart(assetPath)}`;
}

class CloudinaryMediaStorage implements MediaStorage {
  async put(key: string, value: ArrayBuffer | ArrayBufferView | ReadableStream | string, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown> {
    const contentType = options?.httpMetadata?.contentType ?? "application/octet-stream";
    const type = resourceType(contentType, key);
    const id = publicId(key, type, contentType);
    const bytes = await toBytes(value);
    const account = await activeAccount();
    const previous = await rowFor(key);
    const uploaded = await cloudinaryUpload(account, type, id, bytes, contentType);
    await db.execute({
      sql: `INSERT INTO cloudinary_media(storage_key,account_id,public_id,resource_type,delivery_type,format,content_type,size_bytes)
            VALUES(?,?,?,?,'authenticated',?,?,?)
            ON CONFLICT(storage_key) DO UPDATE SET account_id=excluded.account_id,public_id=excluded.public_id,resource_type=excluded.resource_type,delivery_type=excluded.delivery_type,format=excluded.format,content_type=excluded.content_type,size_bytes=excluded.size_bytes,created_at=datetime('now')`,
      args: [key, account.id, uploaded.public_id, type, uploaded.format ?? "", contentType, uploaded.bytes ?? bytes.length],
    });
    if (previous && (previous.account_id !== account.id || previous.public_id !== uploaded.public_id || previous.resource_type !== type)) {
      try { await destroyAsset(await storedAccount(previous.account_id), previous); } catch (error) { console.error("Old Cloudinary asset cleanup failed after replacement", error); }
    }
    return { key, size: uploaded.bytes ?? bytes.length };
  }

  async get(key: string, options?: { range?: { offset: number; length?: number } }): Promise<StoredObject | null> {
    const row = await rowFor(key); if (!row) return null;
    const account = await storedAccount(row.account_id);
    const headers = new Headers(); if (options?.range) headers.set("Range", `bytes=${options.range.offset}-${options.range.length ? options.range.offset + options.range.length - 1 : ""}`);
    const response = await fetch(signedDeliveryUrl(account, row), { headers, signal: AbortSignal.timeout(30000) });
    if (response.status === 404) return null;
    if (!response.ok || !response.body) throw new Error(`Cloudinary media read failed (${response.status}).`);
    const contentRange = response.headers.get("content-range")?.match(/bytes (\d+)-\d+\/(\d+|\*)/);
    return { body: response.body, size: Number(response.headers.get("content-length")) || row.size_bytes, httpMetadata: { contentType: row.content_type }, ...(contentRange ? { range: { offset: Number(contentRange[1]), length: Number(response.headers.get("content-length")) || 0 } } : {}) };
  }

  async head(key: string): Promise<{ size: number } | null> {
    const row = await rowFor(key); return row ? { size: row.size_bytes } : null;
  }

  async delete(key: string): Promise<void> {
    const row = await rowFor(key); if (!row) return;
    const account = await storedAccount(row.account_id);
    await destroyAsset(account, row);
    await db.execute({ sql: "DELETE FROM cloudinary_media WHERE storage_key=?", args: [key] });
  }
}

let workerStorage: MediaStorage = new CloudinaryMediaStorage();

/** Tests can supply an in-memory store; production always uses Cloudinary. */
export function setMediaStorage(storage: MediaStorage | undefined): void { workerStorage = storage ?? new CloudinaryMediaStorage(); }
export function getMediaStorage(): MediaStorage { return testStorage ?? workerStorage; }

export function uploadResponseHeaders(contentType: string | undefined, fallback: string): Record<string, string> {
  return { "Content-Type": contentType ?? fallback, "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline" };
}
