import { Hono, type Context } from "hono";
import { z } from "zod";
import { requireAuth } from "../auth/middleware.js";
import { db, executeBatch, requireChangedRow, type DbStatement } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { hasTable } from "../lib/schema.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { getR2Bucket, r2IsReady } from "../storage/r2.js";
import { getLearnAiConfig, getLearnAiKeysDecrypted } from "./learning-ai-config.js";
import { sha256Hex } from "./ai/media-store.js";
import {
  getBoolSetting,
  getNumSetting,
  isLearnProviderAccount,
  type AuthUserLike,
} from "./entitlements.js";
import { LearnStudioError, oneRow } from "./service.js";

type Row = Record<string, unknown>;

export type VoiceCloneEngine = "pocket-tts" | "elevenlabs";
export type VoiceCloneTier = "standard" | "premium";

export type VoiceCloneSettings = {
  enabled: boolean;
  paidRequired: boolean;
  standardPriceUgx: number;
  durationDays: number;
  maxVoicesPerProvider: number;
  elevenLabsEnabled: boolean;
  elevenLabsPriceUgx: number;
};

export type CustomVoiceRecord = {
  id: string;
  ownerId: string;
  visibility: "private" | "org" | "public";
  name: string;
  gender: string;
  style: string;
  language: string;
  engine: VoiceCloneEngine;
  sampleR2Key: string;
  sampleContentType: string;
  sampleSha256: string;
  sampleDurationSec: number | null;
  profileR2Key: string | null;
  remoteVoiceId: string | null;
  status: "pending" | "compiled" | "error";
  compileError: string | null;
  isActive: boolean;
  consentConfirmedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

const MAX_SAMPLE_BYTES = 15 * 1024 * 1024;
const MIN_SAMPLE_BYTES = 1024;
const COMPILE_TIMEOUT_MS = 90_000;
const SYNTH_TIMEOUT_MS = 55_000;
const COLD_START_RETRY_DELAY_MS = 2_500;

// In-memory blob fallback for local Node / integration tests when R2 binding is absent.
const memBlobs = new Map<string, { bytes: Uint8Array; contentType: string }>();

export function clearVoiceCloneMemoryForTests(): void {
  memBlobs.clear();
}

async function putBlob(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
  if (r2IsReady()) {
    await getR2Bucket().put(key, bytes, { httpMetadata: { contentType } });
  } else {
    memBlobs.set(key, { bytes: bytes.slice(), contentType });
  }
}

async function getBlob(key: string): Promise<{ bytes: Uint8Array; contentType: string } | null> {
  if (r2IsReady()) {
    const obj = await getR2Bucket().get(key);
    if (!obj) return null;
    const buf = new Uint8Array(await new Response(obj.body).arrayBuffer());
    return { bytes: buf, contentType: obj.httpMetadata?.contentType || "application/octet-stream" };
  }
  const hit = memBlobs.get(key);
  return hit ? { bytes: hit.bytes.slice(), contentType: hit.contentType } : null;
}

async function deleteBlob(key: string | null | undefined): Promise<void> {
  if (!key) return;
  if (r2IsReady()) {
    await getR2Bucket().delete(key).catch(() => undefined);
  } else {
    memBlobs.delete(key);
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.byteLength; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(b64, "base64"));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function slugifyVoiceName(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 24) || "voice"
  );
}

function randomHex(len = 8): string {
  const bytes = new Uint8Array(Math.ceil(len / 2));
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, len);
}

function mapVoiceRow(row: Row): CustomVoiceRecord {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    visibility: (String(row.visibility || "private") as CustomVoiceRecord["visibility"]),
    name: String(row.name || "Custom Voice"),
    gender: String(row.gender || "Neutral"),
    style: String(row.style || "Custom Cloned Voice"),
    language: String(row.language || "en"),
    engine: String(row.engine || "pocket-tts") === "elevenlabs" ? "elevenlabs" : "pocket-tts",
    sampleR2Key: String(row.sample_r2_key || ""),
    sampleContentType: String(row.sample_content_type || "audio/wav"),
    sampleSha256: String(row.sample_sha256 || ""),
    sampleDurationSec: row.sample_duration_sec != null ? Number(row.sample_duration_sec) : null,
    profileR2Key: row.profile_r2_key ? String(row.profile_r2_key) : null,
    remoteVoiceId: row.remote_voice_id ? String(row.remote_voice_id) : null,
    status: (String(row.status || "pending") as CustomVoiceRecord["status"]),
    compileError: row.compile_error ? String(row.compile_error) : null,
    isActive: Number(row.is_active ?? 1) === 1,
    consentConfirmedAt: row.consent_confirmed_at ? String(row.consent_confirmed_at) : null,
    createdAt: String(row.created_at || ""),
    updatedAt: String(row.updated_at || ""),
  };
}

function publicVoiceJson(v: CustomVoiceRecord) {
  return {
    id: v.id,
    ownerId: v.ownerId,
    visibility: v.visibility,
    name: v.name,
    gender: v.gender,
    style: v.style,
    language: v.language,
    engine: v.engine,
    sampleDurationSec: v.sampleDurationSec,
    status: v.status,
    compileError: v.compileError,
    isActive: v.isActive,
    consentConfirmedAt: v.consentConfirmedAt,
    createdAt: v.createdAt,
    updatedAt: v.updatedAt,
    sampleUrl: `/v1/learn/studio/voices/${encodeURIComponent(v.id)}/sample`,
  };
}

export async function getVoiceCloneSettings(): Promise<VoiceCloneSettings> {
  const [
    enabled,
    paidRequired,
    standardPriceUgx,
    durationDays,
    maxVoicesPerProvider,
    elevenLabsEnabled,
    elevenLabsPriceUgx,
  ] = await Promise.all([
    getBoolSetting("learn_voice_clone_enabled", true),
    getBoolSetting("learn_voice_clone_paid_required", true),
    getNumSetting("learn_voice_clone_price_ugx", 25_000),
    getNumSetting("learn_voice_clone_days", 30),
    getNumSetting("learn_voice_clone_max_voices", 3),
    getBoolSetting("learn_voice_clone_elevenlabs_enabled", true),
    getNumSetting("learn_voice_clone_elevenlabs_price_ugx", 75_000),
  ]);
  return {
    enabled,
    paidRequired,
    standardPriceUgx: Math.max(0, Math.round(standardPriceUgx)),
    durationDays: Math.max(1, Math.round(durationDays)),
    maxVoicesPerProvider: Math.max(1, Math.round(maxVoicesPerProvider)),
    elevenLabsEnabled,
    elevenLabsPriceUgx: Math.max(0, Math.round(elevenLabsPriceUgx)),
  };
}

export async function getElevenLabsApiKey(): Promise<string> {
  const keys = await getLearnAiKeysDecrypted().catch(() => ({ elevenlabs: "" } as Record<string, string>));
  return (keys.elevenlabs || process.env.ELEVENLABS_API_KEY || "").trim();
}

export async function resolvePocketBaseConfig(): Promise<{ baseUrl: string; apiKey: string } | null> {
  const cfg = await getLearnAiConfig().catch(() => null);
  const strip = (raw: string) =>
    raw
      .trim()
      .replace(/\/v1\/audio\/speech\/?$/i, "")
      .replace(/\/+$/, "");

  const dedicatedUrl = strip(process.env.POCKET_TTS_API_URL || process.env.KYUTAI_TTS_URL || "");
  const dedicatedKey = (process.env.POCKET_TTS_API_KEY || process.env.KYUTAI_TTS_KEY || "").trim();
  if (dedicatedUrl) return { baseUrl: dedicatedUrl, apiKey: dedicatedKey };

  const fallbackUrl = strip(
    cfg?.kokoroRailwayUrl ||
      process.env.KOKORO_RAILWAY_URL ||
      process.env.KOKORO_TTS_URL ||
      process.env.KOKORO_API_URL ||
      "",
  );
  const fallbackKey = (
    process.env.KOKORO_RAILWAY_KEY ||
    process.env.KOKORO_TTS_KEY ||
    process.env.KOKORO_API_KEY ||
    process.env.TTS_API_KEY ||
    ""
  ).trim();
  return fallbackUrl ? { baseUrl: fallbackUrl, apiKey: fallbackKey } : null;
}

export async function getActiveVoiceCloneSubscription(userId: string): Promise<{
  id: string;
  tier: VoiceCloneTier;
  startsAt: string;
  expiresAt: string;
} | null> {
  if (!(await hasTable("learn_voice_clone_subscriptions"))) return null;
  try {
    const row = await oneRow(
      `SELECT id, tier, starts_at, expires_at
       FROM learn_voice_clone_subscriptions
       WHERE user_id = ? AND status = 'active' AND datetime(expires_at) > datetime('now')
       ORDER BY CASE WHEN tier = 'premium' THEN 1 ELSE 0 END DESC, datetime(expires_at) DESC
       LIMIT 1`,
      [userId],
    );
    if (!row) return null;
    return {
      id: String(row.id),
      tier: String(row.tier) === "premium" ? "premium" : "standard",
      startsAt: String(row.starts_at),
      expiresAt: String(row.expires_at),
    };
  } catch {
    return null;
  }
}

export async function getVoiceCloneEntitlement(user: AuthUserLike) {
  const isAdmin = user.role === "admin";
  const [isProvider, settings, activeSub, elKey, pocketCfg] = await Promise.all([
    isAdmin ? Promise.resolve(true) : isLearnProviderAccount(user.sub),
    getVoiceCloneSettings(),
    getActiveVoiceCloneSubscription(user.sub),
    getElevenLabsApiKey(),
    resolvePocketBaseConfig(),
  ]);

  let voiceCount = 0;
  if ((isAdmin || isProvider) && (await hasTable("learn_custom_voices"))) {
    const countRow = await oneRow(
      "SELECT COUNT(*) AS cnt FROM learn_custom_voices WHERE owner_id = ?",
      [user.sub],
    ).catch(() => null);
    voiceCount = Number(countRow?.cnt ?? 0);
  }

  const isAuthorized = isAdmin || isProvider;
  const activeTier: VoiceCloneTier | null = isAdmin
    ? "premium"
    : activeSub
      ? activeSub.tier
      : !settings.paidRequired && isProvider
        ? "standard"
        : null;

  const canClonePocket =
    settings.enabled && isAuthorized && (isAdmin || !settings.paidRequired || Boolean(activeSub));
  const elevenLabsConfigured = Boolean(elKey);
  const canCloneElevenLabs =
    settings.enabled &&
    settings.elevenLabsEnabled &&
    elevenLabsConfigured &&
    isAuthorized &&
    (isAdmin || (!settings.paidRequired && isProvider) || activeSub?.tier === "premium");

  return {
    ready: await hasTable("learn_custom_voices"),
    enabled: settings.enabled,
    isAdmin,
    isAdminExempt: isAdmin,
    isProvider,
    isAuthorized,
    paidRequired: settings.paidRequired,
    activeTier,
    hasActiveSubscription: isAdmin || Boolean(activeSub),
    subscriptionExpiresAt: activeSub?.expiresAt ?? null,
    standardPriceUgx: settings.standardPriceUgx,
    elevenLabsPriceUgx: settings.elevenLabsPriceUgx,
    durationDays: settings.durationDays,
    maxVoicesPerProvider: isAdmin ? 100 : settings.maxVoicesPerProvider,
    voiceCount,
    canClonePocket,
    canCloneElevenLabs,
    elevenLabsEnabled: settings.elevenLabsEnabled,
    elevenLabsConfigured,
    pocketConfigured: Boolean(pocketCfg),
  };
}

export async function requireVoiceCloneAccess(
  user: AuthUserLike,
  engine?: VoiceCloneEngine,
): Promise<Awaited<ReturnType<typeof getVoiceCloneEntitlement>>> {
  const ent = await getVoiceCloneEntitlement(user);
  if (!ent.enabled && !ent.isAdmin) {
    throw new LearnStudioError(403, "voice_cloning_disabled", "Custom voice cloning is currently disabled.");
  }
  if (!ent.isAuthorized) {
    throw new LearnStudioError(
      403,
      "provider_role_required",
      "Voice cloning is only available to Learn Providers and Peebee Admin inside Course Studio.",
    );
  }
  if (ent.isAdmin) return ent;
  if (ent.paidRequired && !ent.hasActiveSubscription) {
    throw new LearnStudioError(
      402,
      "voice_clone_subscription_required",
      `Activate a Voice Cloning plan (${ent.standardPriceUgx.toLocaleString()} UGX / ${ent.durationDays} days) to clone your voice.`,
    );
  }
  if (engine === "elevenlabs") {
    if (!ent.elevenLabsEnabled) {
      throw new LearnStudioError(403, "elevenlabs_disabled", "ElevenLabs premium voice cloning is currently disabled.");
    }
    if (!ent.elevenLabsConfigured) {
      throw new LearnStudioError(503, "elevenlabs_not_configured", "ElevenLabs API key is not configured on the server.");
    }
    if (ent.paidRequired && ent.activeTier !== "premium") {
      throw new LearnStudioError(
        402,
        "voice_clone_premium_required",
        `Upgrade to Premium Voice Cloning (${ent.elevenLabsPriceUgx.toLocaleString()} UGX / ${ent.durationDays} days) to use ElevenLabs.`,
      );
    }
  }
  return ent;
}

export function isCustomVoiceId(voiceId?: string | null): boolean {
  const id = (voiceId || "").trim();
  return id.startsWith("pocket-") || id.startsWith("el_");
}

async function fetchWithColdStartRetry(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  retries = 1,
): Promise<Response> {
  let lastErr: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt < retries) {
        await new Promise((r) => setTimeout(r, COLD_START_RETRY_DELAY_MS));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, COLD_START_RETRY_DELAY_MS));
        continue;
      }
    }
  }
  throw lastErr ?? new Error("TTS server unreachable");
}

async function compileVoiceOnRailway(args: {
  voiceId: string;
  name: string;
  language: string;
  sampleBytes: Uint8Array;
  contentType: string;
  filename: string;
}): Promise<{ durationSec: number | null; profileBytes: Uint8Array | null }> {
  const cfg = await resolvePocketBaseConfig();
  if (!cfg) {
    throw new LearnStudioError(
      503,
      "pocket_tts_not_configured",
      "Pocket TTS server URL is not configured (set POCKET_TTS_API_URL or KOKORO_RAILWAY_URL).",
    );
  }
  const form = new FormData();
  const ab = args.sampleBytes.slice().buffer;
  form.append("file", new File([ab], args.filename, { type: args.contentType }));
  form.append("voice_id", args.voiceId);
  form.append("name", args.name);
  form.append("language", args.language);

  const headers: Record<string, string> = {};
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;

  const res = await fetchWithColdStartRetry(
    `${cfg.baseUrl}/v1/voices/compile`,
    { method: "POST", headers, body: form },
    COMPILE_TIMEOUT_MS,
    1,
  );
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let detail = text.slice(0, 200);
    try {
      const parsed = JSON.parse(text) as { detail?: string; error?: string };
      detail = parsed.detail || parsed.error || detail;
    } catch {
      // keep raw
    }
    throw new Error(
      detail ||
        (res.status === 502 || res.status === 503
          ? "Railway TTS container returned 502/503 (check RAM >= 1GB, cold start, or HF_TOKEN)."
          : `Voice compile failed (HTTP ${res.status}).`),
    );
  }
  const data = (await res.json()) as { duration_sec?: number; profile_b64?: string | null };
  return {
    durationSec: typeof data.duration_sec === "number" ? data.duration_sec : null,
    profileBytes: data.profile_b64 ? base64ToBytes(data.profile_b64) : null,
  };
}

async function cloneVoiceOnElevenLabs(args: {
  name: string;
  description: string;
  sampleBytes: Uint8Array;
  contentType: string;
  filename: string;
}): Promise<{ remoteVoiceId: string }> {
  const apiKey = await getElevenLabsApiKey();
  if (!apiKey) {
    throw new LearnStudioError(503, "elevenlabs_not_configured", "ElevenLabs API key is not configured.");
  }
  const form = new FormData();
  form.append("name", args.name);
  form.append("description", args.description);
  form.append("files", new File([args.sampleBytes.slice().buffer], args.filename, { type: args.contentType }));

  const res = await fetch("https://api.elevenlabs.io/v1/voices/add", {
    method: "POST",
    headers: { "xi-api-key": apiKey },
    body: form,
    signal: AbortSignal.timeout(COMPILE_TIMEOUT_MS),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`ElevenLabs voice clone failed (HTTP ${res.status}): ${errText.slice(0, 180)}`);
  }
  const data = (await res.json()) as { voice_id?: string };
  if (!data.voice_id) {
    throw new Error("ElevenLabs did not return a voice_id.");
  }
  return { remoteVoiceId: data.voice_id };
}

async function deleteVoiceOnElevenLabs(remoteVoiceId: string): Promise<void> {
  const apiKey = await getElevenLabsApiKey();
  if (!apiKey || !remoteVoiceId) return;
  await fetch(`https://api.elevenlabs.io/v1/voices/${encodeURIComponent(remoteVoiceId)}`, {
    method: "DELETE",
    headers: { "xi-api-key": apiKey },
    signal: AbortSignal.timeout(15_000),
  }).catch(() => undefined);
}

async function deleteVoiceOnRailway(voiceId: string): Promise<void> {
  const cfg = await resolvePocketBaseConfig();
  if (!cfg || !voiceId) return;
  const headers: Record<string, string> = {};
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
  await fetch(`${cfg.baseUrl}/v1/voices/${encodeURIComponent(voiceId)}`, {
    method: "DELETE",
    headers,
    signal: AbortSignal.timeout(10_000),
  }).catch(() => undefined);
}

export async function synthesizeWithPocketRecord(
  voice: CustomVoiceRecord,
  text: string,
  lang: string,
  signal?: AbortSignal,
): Promise<{ bytes: Uint8Array; mimeType: string }> {
  const cfg = await resolvePocketBaseConfig();
  if (!cfg) {
    throw new Error("Pocket TTS server URL is not configured.");
  }
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;

  const doPost = async (extra: { profile_b64?: string; sample_b64?: string }) =>
    fetch(`${cfg.baseUrl}/v1/pocket/synthesize`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        voice_id: voice.remoteVoiceId || voice.id,
        text,
        language: lang || voice.language || "en",
        response_format: "mp3",
        bitrate: "96k",
        ...extra,
      }),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(SYNTH_TIMEOUT_MS)]) : AbortSignal.timeout(SYNTH_TIMEOUT_MS),
    });

  // First attempt: fast path using in-memory voice state on Railway.
  let res = await doPost({});

  // Self-healing hydration if the container slept/restarted or evicted the voice state.
  if (res.status === 404 || res.status === 409) {
    let profileB64: string | undefined;
    let sampleB64: string | undefined;
    if (voice.profileR2Key) {
      const prof = await getBlob(voice.profileR2Key);
      if (prof && prof.bytes.byteLength > 0) profileB64 = bytesToBase64(prof.bytes);
    }
    if (!profileB64 && voice.sampleR2Key) {
      const samp = await getBlob(voice.sampleR2Key);
      if (samp && samp.bytes.byteLength > 0) sampleB64 = bytesToBase64(samp.bytes);
    }
    if (!profileB64 && !sampleB64) {
      throw new Error("Voice profile is missing from storage; please recompile this voice.");
    }
    res = await doPost(profileB64 ? { profile_b64: profileB64 } : { sample_b64: sampleB64 });
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Pocket TTS synthesize failed (HTTP ${res.status}): ${errText.slice(0, 160)}`);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength === 0) throw new Error("Pocket TTS returned empty audio.");
  return { bytes, mimeType: res.headers.get("content-type") || "audio/mpeg" };
}

export async function synthesizeWithElevenLabsId(
  remoteVoiceId: string,
  text: string,
  signal?: AbortSignal,
): Promise<{ bytes: Uint8Array; mimeType: string }> {
  const apiKey = await getElevenLabsApiKey();
  if (!apiKey) throw new Error("ElevenLabs API key is not configured.");
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(remoteVoiceId)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "xi-api-key": apiKey },
    body: JSON.stringify({
      text,
      model_id: "eleven_multilingual_v2",
    }),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(SYNTH_TIMEOUT_MS)]) : AbortSignal.timeout(SYNTH_TIMEOUT_MS),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`ElevenLabs synthesize failed (HTTP ${res.status}): ${errText.slice(0, 160)}`);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength === 0) throw new Error("ElevenLabs returned empty audio.");
  return { bytes, mimeType: res.headers.get("content-type") || "audio/mpeg" };
}

export async function synthesizeWithCustomVoice(args: {
  voiceId: string;
  text: string;
  lang: string;
  signal?: AbortSignal;
}): Promise<{ bytes: Uint8Array; mimeType: string; engine: VoiceCloneEngine } | null> {
  const cleanId = args.voiceId.trim();
  if (!isCustomVoiceId(cleanId)) return null;
  if (!(await hasTable("learn_custom_voices"))) return null;

  const row = await oneRow(
    "SELECT * FROM learn_custom_voices WHERE id = ? AND status = 'compiled' AND is_active = 1 LIMIT 1",
    [cleanId],
  );
  if (!row) return null;
  const voice = mapVoiceRow(row);
  if (voice.engine === "elevenlabs") {
    const remoteId = voice.remoteVoiceId || cleanId.replace(/^el_/, "");
    const out = await synthesizeWithElevenLabsId(remoteId, args.text, args.signal);
    return { ...out, engine: "elevenlabs" };
  }
  const out = await synthesizeWithPocketRecord(voice, args.text, args.lang, args.signal);
  return { ...out, engine: "pocket-tts" };
}

export async function listAvailableCustomVoicesForUser(user: AuthUserLike | null): Promise<
  Array<{
    id: string;
    name: string;
    accent: "US" | "UK";
    gender: "Female" | "Male";
    langCode: "a" | "b";
    warmComment: string;
    sampleText: string;
    sampleUrl: string;
    isCustom: true;
    engine: VoiceCloneEngine;
  }>
> {
  if (!user || !(await hasTable("learn_custom_voices"))) return [];
  const isAdmin = user.role === "admin";
  const isProvider = isAdmin || (await isLearnProviderAccount(user.sub));
  if (!isProvider) return [];

  const res = isAdmin
    ? await db.execute({
        sql: "SELECT * FROM learn_custom_voices WHERE status = 'compiled' AND is_active = 1 ORDER BY created_at DESC LIMIT 50",
        args: [],
      })
    : await db.execute({
        sql: "SELECT * FROM learn_custom_voices WHERE (owner_id = ? OR visibility = 'public') AND status = 'compiled' AND is_active = 1 ORDER BY created_at DESC LIMIT 50",
        args: [user.sub],
      });

  return (res.rows as Row[]).map((r) => {
    const v = mapVoiceRow(r);
    return {
      id: v.id,
      name: v.name,
      accent: "US",
      gender: v.gender.toLowerCase() === "male" ? "Male" : "Female",
      langCode: "a",
      warmComment:
        v.engine === "elevenlabs"
          ? `Premium cloned voice (ElevenLabs) · ${v.style}`
          : `Custom cloned voice (Pocket TTS) · ${v.style}`,
      sampleText: `Hello, I'm ${v.name}, ready to narrate your course.`,
      sampleUrl: `/v1/learn/studio/voices/${encodeURIComponent(v.id)}/sample`,
      isCustom: true,
      engine: v.engine,
    };
  });
}

// ---------------------------------------------------------------------------
// Authenticated Voice Cloning Studio Routes (/v1/learn/studio/voices/*)
// ---------------------------------------------------------------------------
export const voiceCloningRoutes = new Hono();

voiceCloningRoutes.onError((err: unknown, c: Context) => {
  if (err instanceof LearnStudioError) {
    return c.json({ error: err.code, message: err.message }, err.status);
  }
  if (err instanceof z.ZodError) {
    return c.json({ error: "invalid_body", message: err.issues[0]?.message ?? "Invalid request." }, 400);
  }
  console.error("Voice Cloning error:", err);
  return c.json({ error: "voice_cloning_error", message: "Something went wrong in Voice Cloning Studio." }, 500);
});

voiceCloningRoutes.use("*", requireAuth);

voiceCloningRoutes.get("/entitlement", async (c) => {
  const user = c.get("user");
  const ent = await getVoiceCloneEntitlement(user);
  return c.json(ent);
});

voiceCloningRoutes.post("/checkout", async (c) => {
  const user = c.get("user");
  const parsed = z
    .object({
      tier: z.enum(["standard", "premium"]).default("standard"),
      paymentMethod: z.enum(["wallet", "mobile_money", "card"]).default("wallet"),
      paymentRef: z.string().trim().max(120).optional(),
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "invalid_body", message: parsed.error.issues[0]?.message ?? "Invalid request." }, 400);
  }

  const isAdmin = user.role === "admin";
  if (!isAdmin && !(await isLearnProviderAccount(user.sub))) {
    throw new LearnStudioError(
      403,
      "provider_role_required",
      "Only Learn Providers can purchase Voice Cloning plans.",
    );
  }

  const settings = await getVoiceCloneSettings();
  const amount = parsed.data.tier === "premium" ? settings.elevenLabsPriceUgx : settings.standardPriceUgx;
  if (parsed.data.tier === "premium" && !settings.elevenLabsEnabled) {
    throw new LearnStudioError(403, "elevenlabs_disabled", "Premium ElevenLabs cloning is currently disabled.");
  }
  if (amount > 0 && parsed.data.paymentMethod !== "wallet") {
    throw new LearnStudioError(
      409,
      "verified_checkout_required",
      "Use your funded Peebee wallet until external subscription checkout is enabled.",
    );
  }
  const env = await getPlatformEnvironment();
  if (env !== "live") {
    throw new LearnStudioError(
      409,
      "sandbox_checkout_unavailable",
      "Sandbox funds cannot activate a live Voice Cloning subscription.",
    );
  }
  if (!(await hasTable("learn_voice_clone_subscriptions"))) {
    throw new LearnStudioError(503, "migration_pending", "Apply migration 0387_learn_custom_voices.sql first.");
  }

  const existing = await getActiveVoiceCloneSubscription(user.sub);
  if (existing && (existing.tier === "premium" || existing.tier === parsed.data.tier)) {
    return c.json({ ok: true, subscriptionId: existing.id, tier: existing.tier, active: true, expiresAt: existing.expiresAt }, 200);
  }

  const subId = newId("lvcsub");
  const paymentRef = parsed.data.paymentRef || newId("lvcref");
  const statements: DbStatement[] = [];
  if (amount > 0 && !isAdmin) {
    statements.push(
      {
        sql: "UPDATE users SET wallet_balance = wallet_balance - ?, updated_at = datetime('now') WHERE id = ? AND wallet_balance >= ?",
        args: [amount, user.sub, amount],
      },
      requireChangedRow,
      {
        sql: `INSERT INTO wallet_ledger (id, user_id, type, amount, balance_after, note, environment)
              SELECT ?, id, 'order_payment', ?, wallet_balance, ?, ? FROM users WHERE id = ?`,
        args: [
          newId("wl"),
          -amount,
          `Peebee Voice Cloning (${parsed.data.tier})`,
          env,
          user.sub,
        ],
      },
    );
  }
  statements.push(
    {
      sql: `INSERT INTO learn_voice_clone_subscriptions
            (id, user_id, tier, status, amount_ugx, currency, payment_method, payment_ref, starts_at, expires_at)
            VALUES (?, ?, ?, 'active', ?, 'UGX', ?, ?, datetime('now'), datetime('now', '+' || ? || ' days'))`,
      args: [subId, user.sub, parsed.data.tier, isAdmin ? 0 : amount, parsed.data.paymentMethod, paymentRef, settings.durationDays],
    },
    requireChangedRow,
  );

  try {
    await executeBatch(statements);
  } catch {
    throw new LearnStudioError(
      402,
      "insufficient_balance",
      "Subscription could not be settled. Check your wallet balance and retry.",
    );
  }

  const active = await getActiveVoiceCloneSubscription(user.sub);
  return c.json({
    ok: true,
    subscriptionId: subId,
    tier: active?.tier ?? parsed.data.tier,
    active: Boolean(active),
    expiresAt: active?.expiresAt ?? null,
  }, 201);
});

voiceCloningRoutes.get("/", async (c) => {
  const user = c.get("user");
  const ent = await getVoiceCloneEntitlement(user);
  if (!ent.isAuthorized) {
    throw new LearnStudioError(
      403,
      "provider_role_required",
      "Voice cloning is only available to Learn Providers and Peebee Admin.",
    );
  }
  if (!(await hasTable("learn_custom_voices"))) {
    return c.json({ voices: [], entitlement: ent });
  }
  const res = ent.isAdmin
    ? await db.execute({
        sql: "SELECT * FROM learn_custom_voices ORDER BY created_at DESC LIMIT 100",
        args: [],
      })
    : await db.execute({
        sql: "SELECT * FROM learn_custom_voices WHERE owner_id = ? ORDER BY created_at DESC LIMIT 50",
        args: [user.sub],
      });
  return c.json({
    voices: (res.rows as Row[]).map((r) => publicVoiceJson(mapVoiceRow(r))),
    entitlement: ent,
  });
});

voiceCloningRoutes.post("/clone", async (c) => {
  const user = c.get("user");
  const form = await c.req.formData().catch(() => null);
  if (!form) {
    throw new LearnStudioError(400, "invalid_body", "Expected multipart/form-data upload.");
  }
  const rawEngine = String(form.get("engine") || "pocket-tts").trim();
  const engine: VoiceCloneEngine = rawEngine === "elevenlabs" ? "elevenlabs" : "pocket-tts";
  const ent = await requireVoiceCloneAccess(user, engine);

  if (!(await hasTable("learn_custom_voices"))) {
    throw new LearnStudioError(503, "migration_pending", "Apply migration 0387_learn_custom_voices.sql first.");
  }

  if (ent.voiceCount >= ent.maxVoicesPerProvider) {
    throw new LearnStudioError(
      409,
      "voice_limit_reached",
      `You have reached your limit of ${ent.maxVoicesPerProvider} custom voices. Delete an unused voice to add another.`,
    );
  }

  const name = String(form.get("name") || "").trim();
  if (name.length < 2 || name.length > 60) {
    throw new LearnStudioError(400, "invalid_name", "Voice name must be between 2 and 60 characters.");
  }
  const gender = String(form.get("gender") || "Neutral").trim().slice(0, 20);
  const style = String(form.get("style") || "Custom Cloned Voice").trim().slice(0, 100);
  const language = String(form.get("language") || "en").trim().slice(0, 20);
  const consentConfirmed = form.get("consentConfirmed") === "true" || form.get("consentConfirmed") === "1";
  if (!consentConfirmed) {
    throw new LearnStudioError(
      400,
      "consent_required",
      "Please confirm this is your own voice or that you have explicit permission to clone it.",
    );
  }

  const file = form.get("file") || form.get("audio");
  if (!(file instanceof File)) {
    throw new LearnStudioError(400, "missing_audio", "Record or upload an audio sample first.");
  }
  if (file.size < MIN_SAMPLE_BYTES || file.size > MAX_SAMPLE_BYTES) {
    throw new LearnStudioError(400, "invalid_audio_size", "Voice sample must be between 1 KB and 15 MB.");
  }

  const sampleBytes = new Uint8Array(await file.arrayBuffer());
  const contentType = file.type || "audio/wav";
  const sampleSha256 = await sha256Hex(bytesToBase64(sampleBytes.slice(0, 2048)) + `:${sampleBytes.byteLength}`);
  const slug = slugifyVoiceName(name);
  const tempId = engine === "pocket-tts" ? `pocket-${slug}-${randomHex(8)}` : `el_pending_${randomHex(8)}`;
  const sampleR2Key = `voice-clone/samples/${user.sub}/${tempId}.audio`;

  await putBlob(sampleR2Key, sampleBytes, contentType);

  let finalId = tempId;
  let profileR2Key: string | null = null;
  let remoteVoiceId: string | null = null;
  let durationSec: number | null = null;
  let status: "pending" | "compiled" | "error" = "pending";
  let compileError: string | null = null;

  try {
    if (engine === "elevenlabs") {
      const cloned = await cloneVoiceOnElevenLabs({
        name,
        description: `${style} (${gender}, ${language})`,
        sampleBytes,
        contentType,
        filename: file.name || "sample.wav",
      });
      remoteVoiceId = cloned.remoteVoiceId;
      finalId = `el_${cloned.remoteVoiceId}`;
      status = "compiled";
    } else {
      const compiled = await compileVoiceOnRailway({
        voiceId: tempId,
        name,
        language,
        sampleBytes,
        contentType,
        filename: file.name || "sample.wav",
      });
      durationSec = compiled.durationSec;
      remoteVoiceId = tempId;
      if (compiled.profileBytes && compiled.profileBytes.byteLength > 0) {
        profileR2Key = `voice-clone/profiles/${user.sub}/${tempId}.safetensors`;
        await putBlob(profileR2Key, compiled.profileBytes, "application/octet-stream");
      }
      status = "compiled";
    }
  } catch (err) {
    status = "error";
    compileError = err instanceof Error ? err.message.slice(0, 300) : "Voice compilation failed.";
  }

  await db.execute({
    sql: `INSERT INTO learn_custom_voices
          (id, owner_id, visibility, name, gender, style, language, engine, sample_r2_key, sample_content_type,
           sample_sha256, sample_duration_sec, profile_r2_key, remote_voice_id, status, compile_error,
           is_active, consent_confirmed_at, created_at, updated_at)
          VALUES (?, ?, 'private', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, datetime('now'), datetime('now'), datetime('now'))`,
    args: [
      finalId,
      user.sub,
      name,
      gender,
      style,
      language,
      engine,
      sampleR2Key,
      contentType,
      sampleSha256,
      durationSec,
      profileR2Key,
      remoteVoiceId,
      status,
      compileError,
    ],
  });

  const row = await oneRow("SELECT * FROM learn_custom_voices WHERE id = ? LIMIT 1", [finalId]);
  return c.json(
    {
      ok: status === "compiled",
      voice: row ? publicVoiceJson(mapVoiceRow(row)) : null,
      error: compileError,
    },
    status === "compiled" ? 201 : 502,
  );
});

async function loadOwnedVoiceOrThrow(voiceId: string, user: AuthUserLike): Promise<CustomVoiceRecord> {
  if (!(await hasTable("learn_custom_voices"))) {
    throw new LearnStudioError(404, "voice_not_found", "Voice not found.");
  }
  const row = await oneRow("SELECT * FROM learn_custom_voices WHERE id = ? LIMIT 1", [voiceId]);
  if (!row) throw new LearnStudioError(404, "voice_not_found", "Voice not found.");
  const voice = mapVoiceRow(row);
  if (user.role !== "admin" && voice.ownerId !== user.sub) {
    throw new LearnStudioError(403, "forbidden", "You do not own this voice.");
  }
  return voice;
}

voiceCloningRoutes.post("/:id/recompile", async (c) => {
  const user = c.get("user");
  const voice = await loadOwnedVoiceOrThrow(c.req.param("id"), user);
  await requireVoiceCloneAccess(user, voice.engine);

  const blob = await getBlob(voice.sampleR2Key);
  if (!blob || blob.bytes.byteLength === 0) {
    throw new LearnStudioError(404, "sample_missing", "Original voice sample is missing from storage.");
  }

  let status: "compiled" | "error" = "compiled";
  let compileError: string | null = null;
  let profileR2Key = voice.profileR2Key;
  let remoteVoiceId = voice.remoteVoiceId;
  let durationSec = voice.sampleDurationSec;

  try {
    if (voice.engine === "elevenlabs") {
      const cloned = await cloneVoiceOnElevenLabs({
        name: voice.name,
        description: `${voice.style} (${voice.gender}, ${voice.language})`,
        sampleBytes: blob.bytes,
        contentType: blob.contentType,
        filename: "sample.wav",
      });
      remoteVoiceId = cloned.remoteVoiceId;
    } else {
      const compiled = await compileVoiceOnRailway({
        voiceId: voice.id,
        name: voice.name,
        language: voice.language,
        sampleBytes: blob.bytes,
        contentType: blob.contentType,
        filename: "sample.wav",
      });
      durationSec = compiled.durationSec ?? durationSec;
      remoteVoiceId = voice.id;
      if (compiled.profileBytes && compiled.profileBytes.byteLength > 0) {
        profileR2Key = `voice-clone/profiles/${voice.ownerId}/${voice.id}.safetensors`;
        await putBlob(profileR2Key, compiled.profileBytes, "application/octet-stream");
      }
    }
  } catch (err) {
    status = "error";
    compileError = err instanceof Error ? err.message.slice(0, 300) : "Recompilation failed.";
  }

  await db.execute({
    sql: `UPDATE learn_custom_voices
          SET status = ?, compile_error = ?, profile_r2_key = ?, remote_voice_id = ?,
              sample_duration_sec = ?, updated_at = datetime('now')
          WHERE id = ?`,
    args: [status, compileError, profileR2Key, remoteVoiceId, durationSec, voice.id],
  });

  const updated = await oneRow("SELECT * FROM learn_custom_voices WHERE id = ? LIMIT 1", [voice.id]);
  return c.json(
    { ok: status === "compiled", voice: updated ? publicVoiceJson(mapVoiceRow(updated)) : null, error: compileError },
    status === "compiled" ? 200 : 502,
  );
});

voiceCloningRoutes.post("/:id/preview", async (c) => {
  const user = c.get("user");
  const voice = await loadOwnedVoiceOrThrow(c.req.param("id"), user);
  if (voice.status !== "compiled") {
    throw new LearnStudioError(409, "voice_not_ready", "Compile this voice before previewing.");
  }
  const body = (await c.req.json().catch(() => ({}))) as { text?: string };
  const text = String(body.text || `Hello! This is a preview of ${voice.name} narrating a Peebee course lesson.`)
    .trim()
    .slice(0, 300);

  const audio =
    voice.engine === "elevenlabs"
      ? await synthesizeWithElevenLabsId(voice.remoteVoiceId || voice.id.replace(/^el_/, ""), text)
      : await synthesizeWithPocketRecord(voice, text, voice.language);

  return new Response(audio.bytes.slice().buffer, {
    status: 200,
    headers: {
      "Content-Type": audio.mimeType,
      "Cache-Control": "private, no-store",
      "X-TTS-Engine": voice.engine,
    },
  });
});

voiceCloningRoutes.get("/:id/sample", async (c) => {
  const user = c.get("user");
  const voice = await loadOwnedVoiceOrThrow(c.req.param("id"), user);
  const blob = await getBlob(voice.sampleR2Key);
  if (!blob) throw new LearnStudioError(404, "sample_not_found", "Voice sample not found.");
  return new Response(blob.bytes.slice().buffer, {
    status: 200,
    headers: {
      "Content-Type": voice.sampleContentType || blob.contentType,
      "Cache-Control": "private, max-age=3600",
    },
  });
});

voiceCloningRoutes.patch("/:id", async (c) => {
  const user = c.get("user");
  const voice = await loadOwnedVoiceOrThrow(c.req.param("id"), user);
  const parsed = z
    .object({
      name: z.string().trim().min(2).max(60).optional(),
      gender: z.string().trim().min(1).max(20).optional(),
      style: z.string().trim().min(1).max(100).optional(),
      language: z.string().trim().min(1).max(20).optional(),
      isActive: z.boolean().optional(),
      visibility: z.enum(["private", "org", "public"]).optional(),
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "invalid_body", message: parsed.error.issues[0]?.message ?? "Invalid request." }, 400);
  }
  const d = parsed.data;
  const visibility = user.role === "admin" && d.visibility ? d.visibility : voice.visibility;
  await db.execute({
    sql: `UPDATE learn_custom_voices
          SET name = ?, gender = ?, style = ?, language = ?, is_active = ?, visibility = ?, updated_at = datetime('now')
          WHERE id = ?`,
    args: [
      d.name ?? voice.name,
      d.gender ?? voice.gender,
      d.style ?? voice.style,
      d.language ?? voice.language,
      d.isActive !== undefined ? (d.isActive ? 1 : 0) : voice.isActive ? 1 : 0,
      visibility,
      voice.id,
    ],
  });
  const updated = await oneRow("SELECT * FROM learn_custom_voices WHERE id = ? LIMIT 1", [voice.id]);
  return c.json({ ok: true, voice: updated ? publicVoiceJson(mapVoiceRow(updated)) : null });
});

voiceCloningRoutes.delete("/:id", async (c) => {
  const user = c.get("user");
  const voice = await loadOwnedVoiceOrThrow(c.req.param("id"), user);

  await Promise.all([deleteBlob(voice.sampleR2Key), deleteBlob(voice.profileR2Key)]);
  await db.execute({ sql: "DELETE FROM learn_custom_voices WHERE id = ?", args: [voice.id] });

  if (voice.engine === "elevenlabs" && voice.remoteVoiceId) {
    void deleteVoiceOnElevenLabs(voice.remoteVoiceId);
  } else if (voice.engine === "pocket-tts") {
    void deleteVoiceOnRailway(voice.remoteVoiceId || voice.id);
  }

  return c.json({ ok: true, deletedId: voice.id });
});
