import { Hono } from "hono";
import { getR2Bucket, uploadResponseHeaders } from "../storage/r2.js";

/**
 * Files for Peebee Hire.
 *
 * - talent-media/…  public showcase files (profile photo, cover, portfolio photos and videos). Served by
 *   /v1/public/media like other public media.
 * - talent-docs/…   PRIVATE verification documents (LC1 letter, National ID, proof of residence). No public route
 *   serves this prefix. The worker who owns a file, and staff, get a short-lived signed address minted by an
 *   authenticated endpoint; the address is bound to that viewer and expires in a few minutes.
 */
export const TALENT_MEDIA_PREFIX = "talent-media/";
export const TALENT_DOCS_PREFIX = "talent-docs/";
export const SIGNED_URL_TTL_SECONDS = 5 * 60;

const enc = new TextEncoder();
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (ch) => ch.charCodeAt(0));

async function hmac(data: string): Promise<Uint8Array> {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is not set");
  const key = await crypto.subtle.importKey("raw", enc.encode(`talent-docs:${secret}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}

function sameBytes(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** A signed, expiring path for one private document file, for one viewer (the owner or a staff member). */
export async function signDocumentPath(key: string, viewerId: string, ttlSeconds = SIGNED_URL_TTL_SECONDS, now = Date.now()): Promise<string> {
  if (!key.startsWith(TALENT_DOCS_PREFIX) || key.includes("..")) throw new Error("not a talent document key");
  const payload = b64url(enc.encode(JSON.stringify({ k: key, v: viewerId, e: Math.floor(now / 1000) + ttlSeconds })));
  const sig = b64url(await hmac(payload));
  return `/v1/public/talent-file/${payload}.${sig}`;
}

export async function verifyDocumentToken(token: string, now = Date.now()): Promise<{ key: string; viewerId: string } | null> {
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  try {
    if (!sameBytes(fromB64url(sig), await hmac(payload))) return null;
    const data = JSON.parse(new TextDecoder().decode(fromB64url(payload))) as { k?: unknown; v?: unknown; e?: unknown };
    if (typeof data.k !== "string" || typeof data.v !== "string" || typeof data.e !== "number") return null;
    if (data.e < Math.floor(now / 1000)) return null;
    if (!data.k.startsWith(TALENT_DOCS_PREFIX) || data.k.includes("..")) return null;
    return { key: data.k, viewerId: data.v };
  } catch {
    return null;
  }
}

/** Mounted at /v1 without auth: the signature is the permission. Never cached, never indexed. */
export const talentFileRoutes = new Hono();
talentFileRoutes.get("/public/talent-file/:token", async (c) => {
  const ok = await verifyDocumentToken(c.req.param("token"));
  if (!ok) return c.json({ error: "not_found" }, 404);
  const object = await getR2Bucket().get(ok.key);
  if (!object) return c.json({ error: "not_found" }, 404);
  return new Response(object.body, {
    headers: { ...uploadResponseHeaders(object.httpMetadata?.contentType, "application/octet-stream"), "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex", "Referrer-Policy": "no-referrer" },
  });
});

/** Magic-byte check: the declared type is never trusted. Documents may also be PDFs. */
export function detectUpload(bytes: Uint8Array): { kind: "image" | "video" | "pdf"; ext: string; type: string } | null {
  const at = (offset: number, ...sig: number[]) => sig.every((b, i) => bytes[offset + i] === b);
  if (at(0, 0xff, 0xd8, 0xff)) return { kind: "image", ext: "jpg", type: "image/jpeg" };
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return { kind: "image", ext: "png", type: "image/png" };
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return { kind: "image", ext: "webp", type: "image/webp" };
  if (at(0, 0x25, 0x50, 0x44, 0x46)) return { kind: "pdf", ext: "pdf", type: "application/pdf" };
  if (at(4, 0x66, 0x74, 0x79, 0x70)) return { kind: "video", ext: "mp4", type: "video/mp4" };
  if (at(0, 0x1a, 0x45, 0xdf, 0xa3)) return { kind: "video", ext: "webm", type: "video/webm" };
  return null;
}

export const publicMediaPath = (key: string | null | undefined) => (key && key.startsWith(TALENT_MEDIA_PREFIX) ? `/v1/public/media/${key}` : null);
