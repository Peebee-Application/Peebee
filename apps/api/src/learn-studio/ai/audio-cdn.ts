import { createHash } from "node:crypto";
import { loadCredentials, hasRequiredFields, PLATFORM } from "../../video/credentials.js";
import { getLearnMediaSettings } from "../media-provider-settings.js";

/**
 * Uploads synthesized TTS audio to Cloudinary CDN when `active_media_provider` is `cloudinary`
 * and platform Cloudinary credentials are configured. Returns the direct HTTPS CDN URL, or null
 * so callers fall back cleanly to Cloudflare R2 (`saveMediaAsset`).
 */
export async function uploadAudioToActiveCdn(input: {
  bytes: Uint8Array;
  mimeType: string;
  publicId: string;
  folder: string;
}): Promise<{ url: string; provider: "cloudinary" } | null> {
  const settings = await getLearnMediaSettings().catch(() => null);
  if (!settings || settings.activeMediaProvider !== "cloudinary") {
    return null;
  }

  const creds = await loadCredentials(PLATFORM, "cloudinary").catch(() => ({} as Record<string, string>));
  if (!hasRequiredFields("cloudinary", creds)) {
    return null;
  }

  const cloudName = creds.cloudName!.trim();
  const apiKey = creds.apiKey!.trim();
  const apiSecret = creds.apiSecret!.trim();
  const timestamp = String(Math.floor(Date.now() / 1000));
  const fullFolder = `peebee-learn/${input.folder}`.replace(/\/+/g, "/");
  const cleanPublicId = input.publicId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 120);

  const paramsToSign: Record<string, string> = {
    folder: fullFolder,
    overwrite: "true",
    public_id: cleanPublicId,
    timestamp,
  };
  const signatureBase = Object.keys(paramsToSign)
    .sort()
    .map((k) => `${k}=${paramsToSign[k]}`)
    .join("&");
  const signature = createHash("sha1").update(signatureBase + apiSecret).digest("hex");

  const ext = input.mimeType.includes("wav") ? "wav" : "mp3";
  const form = new FormData();
  const copy = new Uint8Array(input.bytes.byteLength);
  copy.set(input.bytes);
  form.append("file", new Blob([copy.buffer], { type: input.mimeType }), `${cleanPublicId}.${ext}`);
  form.append("api_key", apiKey);
  form.append("timestamp", timestamp);
  form.append("folder", fullFolder);
  form.append("public_id", cleanPublicId);
  form.append("overwrite", "true");
  form.append("signature", signature);

  try {
    // Cloudinary stores audio files under resource_type=video for CDN streaming + range requests.
    const res = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/video/upload`,
      { method: "POST", body: form, signal: AbortSignal.timeout(30_000) },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { secure_url?: string };
    if (typeof data.secure_url === "string" && data.secure_url.startsWith("https://")) {
      return { url: data.secure_url, provider: "cloudinary" };
    }
    return null;
  } catch {
    return null;
  }
}
