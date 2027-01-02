import type { TTSResult, TTSService } from "@peebee/shared";
import { getAiBinding, isAiConfigured } from "../../ai/binding.js";
import { getLearnAiConfig, getLearnAiKeysDecrypted, type LearnAiConfig } from "../learning-ai-config.js";
import { DEFAULT_KOKORO_VOICE_ID, findKokoroVoice, kokoroLangCodeForVoice } from "../kokoro-voices.js";
import { isCustomVoiceId, synthesizeWithCustomVoice } from "../voice-cloning.js";
import { uploadAudioToActiveCdn } from "./audio-cdn.js";
import { toSpokenNarration } from "./curriculum-fallback.js";
import { findCachedMedia, saveMediaAsset, sha256Hex } from "./media-store.js";

const DEFAULT_PROVIDER_TIMEOUT_MS = 15_000;
const MAX_CHUNK_CHARS = 3200;

/**
 * Per-provider input limits. Deepgram Aura (Workers AI and REST) rejects more than 2,000 characters per
 * request, so a 3,200-character lesson chunk always failed there and English narration had no working
 * fallback when the primary voice returned nothing.
 */
export const TIER_MAX_CHUNK_CHARS: Readonly<Record<string, number>> = {
  "deepgram-aura-cf": 1900,
  // The Kokoro / Pocket TTS server accepts at most 1,000 characters for Pocket TTS.
  "kokoro-onnx": 900,
  "kyutai-pocket": 900,
};

/** Kokoro runs on a sleeping container: allow for a cold start and retry once, like the Keep Saying It app. */
const KOKORO_TIMEOUT_MS = 45_000;
const KOKORO_RETRY_DELAY_MS = 2_500;

export function resolveKokoroCandidates(
  cfg?: Pick<LearnAiConfig, "kokoroBackend" | "kokoroRailwayUrl" | "kokoroCloudflareUrl"> | null,
): Array<{ backend: string; url: string; apiKey: string; model: string }> {
  const mode = cfg?.kokoroBackend ?? "railway";
  const model = (process.env.KOKORO_MODEL || "kokoro").trim();
  const toSpeechUrl = (raw: string) => {
    const base = raw.trim().replace(/\/+$/, "");
    if (!base) return "";
    return /\/v1\/audio\/speech$/.test(base) ? base : `${base}/v1/audio/speech`;
  };
  const railwayUrl = toSpeechUrl(cfg?.kokoroRailwayUrl || process.env.KOKORO_RAILWAY_URL || "");
  const cloudflareUrl = toSpeechUrl(cfg?.kokoroCloudflareUrl || process.env.KOKORO_CLOUDFLARE_URL || "");
  const legacyUrl = toSpeechUrl(process.env.KOKORO_TTS_URL || process.env.KOKORO_API_URL || "");
  const railwayKey = (process.env.KOKORO_RAILWAY_KEY || process.env.KOKORO_TTS_KEY || process.env.KOKORO_API_KEY || "").trim();
  const cloudflareKey = (process.env.KOKORO_CLOUDFLARE_KEY || process.env.KOKORO_TTS_KEY || process.env.KOKORO_API_KEY || "").trim();

  const out: Array<{ backend: string; url: string; apiKey: string; model: string }> = [];
  const push = (backend: string, url: string, apiKey: string) => {
    if (url && !out.some((c) => c.url === url)) out.push({ backend, url, apiKey, model });
  };

  if (mode === "railway") {
    push("railway", railwayUrl, railwayKey);
    if (!railwayUrl) push("legacy", legacyUrl, railwayKey);
  } else if (mode === "cloudflare") {
    push("cloudflare", cloudflareUrl, cloudflareKey);
    if (!cloudflareUrl) push("legacy", legacyUrl, cloudflareKey);
  } else {
    push("railway", railwayUrl, railwayKey);
    push("cloudflare", cloudflareUrl, cloudflareKey);
    push("legacy", legacyUrl, railwayKey || cloudflareKey);
  }
  return out;
}

export function kokoroConfig(): { url: string; apiKey: string; model: string } | null {
  const first = resolveKokoroCandidates(null)[0];
  return first ? { url: first.url, apiKey: first.apiKey, model: first.model } : null;
}

/** One request to the Kokoro server in its OpenAI-compatible shape (input, voice, lang_code, response_format). */
export function kokoroRequestBody(text: string, model = "kokoro", voiceId?: string): Record<string, unknown> {
  const voice = voiceId?.trim() ? findKokoroVoice(voiceId).id : DEFAULT_KOKORO_VOICE_ID;
  const lang_code = kokoroLangCodeForVoice(voice);
  return { model, input: text, voice, lang_code, response_format: "mp3", speed: 1.0 };
}

export function maxChunkCharsForTier(tier: string): number {
  return TIER_MAX_CHUNK_CHARS[tier] ?? MAX_CHUNK_CHARS;
}

/** Short, credential-free reason for a failed provider call, kept for the lesson's narration error. */
function providerFailure(reason: string): Error {
  return new Error(reason.replace(/\s+/g, " ").slice(0, 160));
}

function pcm16ToWav(pcm: Uint8Array, sampleRate = 24000, channels = 1): Uint8Array {
  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  const writeStr = (off: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
  };
  const byteRate = sampleRate * channels * 2;
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + pcm.byteLength, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, pcm.byteLength, true);
  const out = new Uint8Array(44 + pcm.byteLength);
  out.set(new Uint8Array(header), 0);
  out.set(pcm, 44);
  return out;
}

/**
 * Verified server-side TTS tiers per normalized course language.
 * A language must NEVER fall back to a voice/provider that is not verified for that language
 * (e.g., Luganda must never fall back to English-only Kokoro or Deepgram Aura-2-en).
 */
export const VERIFIED_TIERS_BY_LANGUAGE: Record<string, readonly string[]> = {
  en: ["kokoro-onnx", "kyutai-pocket", "deepgram-aura-cf", "gemini-tts", "elevenlabs", "mms-tts"],
  lug: ["sunbird-ug", "mms-tts"],
  sw: ["sunbird-ug", "mms-tts", "gemini-tts", "elevenlabs"],
  nyn: ["sunbird-ug", "mms-tts"],
  ach: ["sunbird-ug", "mms-tts"],
  teo: ["sunbird-ug", "mms-tts"],
};

export function normalizeNarrationLanguage(lang: string | null | undefined): string {
  const l = (lang || "en").trim().toLowerCase();
  if (!l || l === "auto" || l.startsWith("en")) return "en";
  if (l.startsWith("lug")) return "lug";
  if (l.startsWith("sw") || l.includes("kiswahili")) return "sw";
  if (l.startsWith("nyn") || l.includes("nyankole")) return "nyn";
  if (l.startsWith("ach")) return "ach";
  if (l.startsWith("teo") || l.includes("teso")) return "teo";
  return l;
}

export function getVerifiedTiersForLanguage(lang: string): readonly string[] {
  const code = normalizeNarrationLanguage(lang);
  return VERIFIED_TIERS_BY_LANGUAGE[code] ?? ["mms-tts", "gemini-tts", "elevenlabs"];
}

export function isTierVerifiedForLanguage(tier: string, lang: string): boolean {
  if (tier === "web-speech") return false;
  return getVerifiedTiersForLanguage(lang).includes(tier);
}

function toProviderLangCode(lang: string): string {
  const code = normalizeNarrationLanguage(lang);
  if (code === "sw") return "swa";
  return code;
}

/**
 * Splits a full lesson script into sentence-aligned chunks so the complete script is narrated
 * without truncating after 4,000 characters.
 */
export function splitNarrationChunks(text: string, maxChars = MAX_CHUNK_CHARS): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];

  const sentences = clean.split(/(?<=[.!?])\s+/).filter(Boolean);
  const chunks: string[] = [];
  let current = "";
  for (const sentence of sentences) {
    if (sentence.length > maxChars) {
      if (current) {
        chunks.push(current.trim());
        current = "";
      }
      for (let i = 0; i < sentence.length; i += maxChars) {
        chunks.push(sentence.slice(i, i + maxChars).trim());
      }
      continue;
    }
    if ((current ? `${current} ${sentence}` : sentence).length > maxChars) {
      if (current) chunks.push(current.trim());
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

function concatAudioBuffers(parts: Uint8Array[], mimeType: string): Uint8Array {
  if (parts.length === 1) return parts[0];
  // If RIFF WAV, strip subsequent 44-byte headers when all chunks are PCM WAV and update chunk sizes.
  const isWav =
    /wav/i.test(mimeType) &&
    parts.every((p) => p.byteLength > 44 && p[0] === 0x52 && p[1] === 0x49 && p[2] === 0x46 && p[3] === 0x46);
  if (isWav) {
    const header = parts[0].slice(0, 44);
    const pcmParts = parts.map((p) => p.slice(44));
    const totalPcm = pcmParts.reduce((n, p) => n + p.byteLength, 0);
    const out = new Uint8Array(44 + totalPcm);
    out.set(header, 0);
    const view = new DataView(out.buffer);
    view.setUint32(4, 36 + totalPcm, true);
    view.setUint32(40, totalPcm, true);
    let offset = 44;
    for (const p of pcmParts) {
      out.set(p, offset);
      offset += p.byteLength;
    }
    return out;
  }
  const total = parts.reduce((n, p) => n + p.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.byteLength;
  }
  return out;
}

function withDeadline<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Voice provider timed out (${label} after ${timeoutMs}ms)`));
    }, timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export type TtsTierAttempt = {
  tier: string;
  synthesize: (args: {
    text: string;
    lang: string;
    voiceId?: string;
    signal?: AbortSignal;
  }) => Promise<{ bytes: Uint8Array; mimeType: string } | null>;
};

export type TtsTestHook = (args: {
  tier: string;
  text: string;
  lang: string;
  voiceId?: string;
  signal?: AbortSignal;
}) => Promise<{ bytes: Uint8Array; mimeType: string } | null>;

export type CanonicalNarrationResult =
  | {
      ok: true;
      audioUrl: string;
      assetId: string;
      providerUsed: string;
      languageCode: string;
      sizeBytes: number;
      mimeType: string;
      scriptHash: string;
      cached: boolean;
      attemptedTiers: string[];
    }
  | {
      ok: false;
      audioUrl: null;
      assetId: null;
      providerUsed: null;
      languageCode: string;
      sizeBytes: 0;
      mimeType: null;
      scriptHash: string;
      cached: false;
      attemptedTiers: string[];
      error: string;
    };

async function fetchAudioEndpoint(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
  const combinedSignal = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
    : AbortSignal.timeout(timeoutMs);
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    signal: combinedSignal,
    body: JSON.stringify(body),
  });
  if (!res.ok) throw providerFailure("HTTP " + res.status);
  const ct = res.headers.get("content-type") || "audio/mpeg";
  if (ct.includes("application/json")) {
    const data = (await res.json()) as { audioBase64?: string; audio_url?: string };
    if (data.audioBase64) {
      const bin = atob(data.audioBase64);
      return { bytes: Uint8Array.from(bin, (ch) => ch.charCodeAt(0)), mimeType: "audio/wav" };
    }
    if (data.audio_url) {
      const fetched = await fetch(data.audio_url, { signal: combinedSignal });
      if (!fetched.ok) return null;
      return {
        bytes: new Uint8Array(await fetched.arrayBuffer()),
        mimeType: fetched.headers.get("content-type") || "audio/mpeg",
      };
    }
    return null;
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  return bytes.byteLength > 0 ? { bytes, mimeType: ct } : null;
}

export class FourTierTTSService implements TTSService {
  private readonly primary: string;
  private readonly courseId?: string;
  private readonly testHook?: TtsTestHook;
  private readonly perProviderTimeoutMs: number;

  constructor(opts: {
    primary: string;
    courseId?: string;
    testHook?: TtsTestHook;
    perProviderTimeoutMs?: number;
  }) {
    this.primary = opts.primary;
    this.courseId = opts.courseId;
    this.testHook = opts.testHook;
    this.perProviderTimeoutMs = Math.max(50, opts.perProviderTimeoutMs ?? DEFAULT_PROVIDER_TIMEOUT_MS);
  }

  /**
   * Builds the ordered list of verified server-side voice tiers for the given language.
   * Never includes tiers that are unverified for the target language.
   */
  buildVerifiedServerPlan(lang: string, voiceId?: string): string[] {
    const langCode = normalizeNarrationLanguage(lang);
    const verified = getVerifiedTiersForLanguage(langCode);
    const plan: string[] = [];
    const pushIfVerified = (tier: string) => {
      if (!tier || tier === "web-speech") return;
      if (!verified.includes(tier)) return;
      if (tier === "kyutai-pocket" && !voiceId?.trim()) return;
      if (!plan.includes(tier)) plan.push(tier);
    };

    // Custom creator voice clone only if verified for this language
    if (voiceId && voiceId.trim()) {
      const cleanVoiceId = voiceId.trim();
      if (cleanVoiceId.startsWith("el_") || this.primary === "elevenlabs") {
        pushIfVerified("elevenlabs");
      }
      if (cleanVoiceId.startsWith("pocket-") || !cleanVoiceId.startsWith("el_")) {
        pushIfVerified("kyutai-pocket");
      }
    }

    // Prefer configured primary if it is verified for this language
    if (this.primary !== "web-speech") {
      pushIfVerified(this.primary);
    }

    // Fall back ONLY to other verified voices in the exact same language
    for (const tier of verified) {
      pushIfVerified(tier);
    }

    return plan;
  }

  private buildTierPlan(lang: string, voiceId?: string): string[] {
    if (this.primary === "web-speech") return ["web-speech"];
    const plan = this.buildVerifiedServerPlan(lang, voiceId);
    plan.push("web-speech");
    return plan;
  }

  private async runTier(
    tier: string,
    text: string,
    lang: string,
    voiceId: string | undefined,
    timeoutMs: number,
  ): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
    const controller = new AbortController();
    const kokoroTimeout = Math.max(timeoutMs, KOKORO_TIMEOUT_MS);
    const run = async (): Promise<{ bytes: Uint8Array; mimeType: string } | null> => {
      if (this.testHook) {
        return this.testHook({ tier, text, lang, voiceId, signal: controller.signal });
      }

      if (tier === "kokoro-onnx") {
        const cfg = await getLearnAiConfig().catch(() => null);
        const candidates = resolveKokoroCandidates(cfg);
        if (candidates.length === 0) {
          throw providerFailure("not configured (no Kokoro Railway or Cloudflare URL set)");
        }
        let lastErr: unknown = null;
        for (const kokoro of candidates) {
          const headers: Record<string, string> = kokoro.apiKey ? { Authorization: "Bearer " + kokoro.apiKey } : {};
          const call = () => fetchAudioEndpoint(kokoro.url, headers, kokoroRequestBody(text, kokoro.model, voiceId), kokoroTimeout, controller.signal);
          try {
            return await call();
          } catch (err) {
            lastErr = err;
            // A sleeping container answers 502/503 or drops the connection while it wakes: retry once.
            const msg = err instanceof Error ? err.message : String(err);
            const isAuthOrClientErr = /HTTP 401|HTTP 403|HTTP 4[0-9][0-9]/.test(msg) && !/HTTP 408|HTTP 429/.test(msg);
            if (!isAuthOrClientErr) {
              try {
                await new Promise((r) => setTimeout(r, KOKORO_RETRY_DELAY_MS));
                return await call();
              } catch (retryErr) {
                lastErr = retryErr;
              }
            }
            if (candidates.length > 1) {
              console.warn(`Kokoro (${kokoro.backend}) failed, trying next configured backend:`, lastErr);
            }
          }
        }
        throw lastErr ?? providerFailure("all Kokoro backends failed");
      }

      if (tier === "kyutai-pocket") {
        if (!voiceId?.trim()) return null;
        if (voiceId.trim().startsWith("pocket-")) {
          const custom = await synthesizeWithCustomVoice({
            voiceId: voiceId.trim(),
            text,
            lang,
            signal: controller.signal,
          });
          return custom ? { bytes: custom.bytes, mimeType: custom.mimeType } : null;
        }
        const endpoint = process.env.KYUTAI_TTS_URL?.trim();
        if (!endpoint) return null;
        return fetchAudioEndpoint(
          endpoint,
          process.env.KYUTAI_TTS_KEY ? { Authorization: `Bearer ${process.env.KYUTAI_TTS_KEY}` } : {},
          { model: "kyutai/pocket-tts", text, lang, voiceSampleRef: voiceId },
          timeoutMs,
          controller.signal,
        );
      }

      if (tier === "sunbird-ug") {
        const apiKey = process.env.SUNBIRD_API_KEY?.trim();
        if (!apiKey) return null;
        const endpoint = process.env.SUNBIRD_TTS_URL?.trim() || "https://api.sunbird.ai/tasks/tts";
        return fetchAudioEndpoint(
          endpoint,
          { Authorization: `Bearer ${apiKey}` },
          { model: "sunbird-orpheus-tts", text, language: toProviderLangCode(lang) },
          timeoutMs,
          controller.signal,
        );
      }

      if (tier === "mms-tts") {
        const endpoint = process.env.MMS_TTS_URL?.trim();
        if (!endpoint) throw providerFailure("not configured (MMS_TTS_URL is not set)");
        return fetchAudioEndpoint(
          endpoint,
          {},
          { model: "facebook/mms-tts", text, language: toProviderLangCode(lang) },
          timeoutMs,
          controller.signal,
        );
      }

      if (tier === "elevenlabs") {
        if (voiceId?.trim() && isCustomVoiceId(voiceId) && voiceId.trim().startsWith("el_")) {
          const custom = await synthesizeWithCustomVoice({
            voiceId: voiceId.trim(),
            text,
            lang,
            signal: controller.signal,
          });
          if (custom) return { bytes: custom.bytes, mimeType: custom.mimeType };
        }
        const keys = await getLearnAiKeysDecrypted();
        const apiKey = (keys.elevenlabs || process.env.ELEVENLABS_API_KEY || "").trim();
        if (!apiKey) throw providerFailure("not configured (no ElevenLabs key)");
        const elVoice = voiceId?.startsWith("el_")
          ? voiceId.slice(3)
          : process.env.ELEVENLABS_VOICE_ID || "21m00Tcm4TlvDq8ikWAM";
        return fetchAudioEndpoint(
          `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(elVoice)}`,
          { "xi-api-key": apiKey },
          { text, model_id: "eleven_multilingual_v2" },
          timeoutMs,
          controller.signal,
        );
      }

      if (tier === "gemini-tts") {
        const keys = await getLearnAiKeysDecrypted();
        if (!keys.gemini) throw providerFailure("not configured (no Gemini key)");
        const res = await fetch(
          "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent",
          {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": keys.gemini },
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(timeoutMs)]),
            body: JSON.stringify({
              contents: [{ parts: [{ text }] }],
              generationConfig: {
                responseModalities: ["AUDIO"],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName: "Kore" },
                  },
                },
              },
            }),
          },
        );
        if (!res.ok) throw providerFailure("HTTP " + res.status);
        const data = (await res.json()) as {
          candidates?: Array<{
            content?: { parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }> };
          }>;
        };
        const inline = data.candidates?.[0]?.content?.parts?.[0]?.inlineData;
        if (!inline?.data) return null;
        const bin = atob(inline.data);
        const rawBytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
        if (rawBytes.byteLength === 0) return null;
        const mime = inline.mimeType || "audio/L16;rate=24000";
        if (/L16|pcm/i.test(mime)) {
          const rateMatch = /rate=(\d+)/i.exec(mime);
          const rate = rateMatch ? Number(rateMatch[1]) : 24000;
          return { bytes: pcm16ToWav(rawBytes, rate, 1), mimeType: "audio/wav" };
        }
        return { bytes: rawBytes, mimeType: mime };
      }

      if (tier === "deepgram-aura-cf") {
        // Deepgram Aura-2-en is verified for English only.
        if (normalizeNarrationLanguage(lang) !== "en") return null;
        const cfErrors: string[] = [];
        if (isAiConfigured()) {
          const ai = getAiBinding();
          const cfAttempts: Array<{ model: string; args: Record<string, unknown> }> = [
            { model: "@cf/deepgram/aura-2-en", args: { text, speaker: "asteria", encoding: "mp3" } },
            { model: "@cf/deepgram/aura-1", args: { text, speaker: "asteria", encoding: "mp3" } },
            { model: "@cf/myshell-ai/melotts", args: { prompt: text, lang: "en" } },
          ];
          for (const attempt of cfAttempts) {
            try {
              const out = (await withDeadline(
                ai.run(attempt.model, attempt.args),
                Math.min(timeoutMs, 10_000),
                attempt.model,
              )) as Uint8Array | ArrayBuffer | ReadableStream | { audio?: string };

              let bytes: Uint8Array | null = null;
              if (typeof Response !== "undefined" && (out as unknown) instanceof Response) {
                const raw = out as unknown as Response;
                if (!raw.ok) throw providerFailure("HTTP " + raw.status);
                bytes = new Uint8Array(await raw.arrayBuffer());
              } else if (out instanceof Uint8Array) bytes = out;
              else if (out instanceof ArrayBuffer) bytes = new Uint8Array(out);
              else if (out && typeof out === "object" && "audio" in out && typeof out.audio === "string") {
                const bin = atob(out.audio);
                bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
              } else if (out && typeof (out as ReadableStream).getReader === "function") {
                bytes = new Uint8Array(await new Response(out as ReadableStream).arrayBuffer());
              }
              if (bytes && bytes.byteLength > 0) {
                return { bytes, mimeType: "audio/mpeg" };
              }
            } catch (err) {
              cfErrors.push(attempt.model.replace("@cf/", "") + " " + (err instanceof Error ? err.message : String(err)).slice(0, 90));
              console.warn(`Learn Studio CF TTS (${attempt.model}) failed, trying next:`, err);
            }
          }
        }
        if (process.env.DEEPGRAM_API_KEY?.trim()) {
          return fetchAudioEndpoint(
            "https://api.deepgram.com/v1/speak?model=aura-2-asteria-en",
            { Authorization: `Token ${process.env.DEEPGRAM_API_KEY.trim()}` },
            { text },
            timeoutMs,
            controller.signal,
          );
        }
        if (cfErrors.length) throw providerFailure(cfErrors.join("; "));
        if (!isAiConfigured()) throw providerFailure("not configured (no Workers AI binding or Deepgram key)");
        return null;
      }

      return null;
    };

    try {
      // Kokoro may wake from sleep and retry once, so its deadline covers two calls plus the pause.
      // Deepgram Workers AI tries three models sequentially (each capped at 10s), so give it room to try all three and report real errors.
      const cfAttemptTimeout = Math.min(timeoutMs, 10_000);
      const deadline =
        tier === "kokoro-onnx" && !this.testHook
          ? kokoroTimeout * 2 + KOKORO_RETRY_DELAY_MS
          : tier === "deepgram-aura-cf" && !this.testHook
            ? Math.max(timeoutMs, cfAttemptTimeout * 3 + 5_000)
            : timeoutMs;
      return await withDeadline(run(), deadline, tier);
    } catch (err) {
      controller.abort();
      throw err;
    }
  }

  /**
   * Canonical full-lesson narration synthesis:
   * - Narrates the COMPLETE spoken script (chunking long scripts cleanly at sentence boundaries).
   * - Uses only verified same-language server-side voices (never browser speech, never wrong-language fallback).
   * - Applies real per-provider deadlines so a hung voice provider never stalls the lesson.
   * - Saves the canonical recording under a separate cache namespace from preview/caption clips.
   */
  async synthesizeCanonicalNarration(input: {
    text: string;
    lang: string;
    voiceId?: string;
    timeoutMs?: number;
  }): Promise<CanonicalNarrationResult> {
    const cleanText = toSpokenNarration(input.text);
    const langCode = normalizeNarrationLanguage(input.lang);
    const normalizedVoice = (input.voiceId || "default").trim();
    const scriptHash = await sha256Hex(`canonical:${cleanText}:${langCode}:${normalizedVoice}`);

    if (!cleanText) {
      return {
        ok: false,
        audioUrl: null,
        assetId: null,
        providerUsed: null,
        languageCode: langCode,
        sizeBytes: 0,
        mimeType: null,
        scriptHash,
        cached: false,
        attemptedTiers: [],
        error: "Lesson has no narration script to synthesize.",
      };
    }

    const plan = this.buildVerifiedServerPlan(langCode, input.voiceId);
    const timeoutMs = Math.max(50, input.timeoutMs ?? this.perProviderTimeoutMs);
    const attemptedTiers: string[] = [];
    const errors: string[] = [];

    for (const tier of plan) {
      const cacheKey = await sha256Hex(`tts-canonical:v1:${scriptHash}:${tier}:${langCode}`);
      const cached = await findCachedMedia(cacheKey);
      if (cached && cached.sizeBytes > 0) {
        return {
          ok: true,
          audioUrl: cached.url,
          assetId: cached.id,
          providerUsed: cached.providerUsed,
          languageCode: langCode,
          sizeBytes: cached.sizeBytes,
          mimeType: cached.mimeType,
          scriptHash,
          cached: true,
          attemptedTiers,
        };
      }

      attemptedTiers.push(tier);
      const chunks = splitNarrationChunks(cleanText, maxChunkCharsForTier(tier));
      try {
        const renderedChunks: Uint8Array[] = [];
        let mimeType = "audio/mpeg";
        let tierFailed = false;

        for (const chunk of chunks) {
          const audio = await this.runTier(tier, chunk, langCode, input.voiceId, timeoutMs);
          if (!audio || audio.bytes.byteLength === 0) {
            tierFailed = true;
            break;
          }
          renderedChunks.push(audio.bytes);
          mimeType = audio.mimeType || mimeType;
        }

        if (!tierFailed && renderedChunks.length === chunks.length) {
          const merged = concatAudioBuffers(renderedChunks, mimeType);
          const cdnUpload = await uploadAudioToActiveCdn({
            bytes: merged,
            mimeType,
            publicId: cacheKey.slice(0, 32),
            folder: this.courseId ? `narration/${this.courseId}` : "narration",
          });
          const saved = await saveMediaAsset({
            cacheKey,
            kind: "audio",
            mimeType,
            bytes: merged,
            providerUsed: tier,
            courseId: this.courseId ?? null,
          });
          return {
            ok: true,
            audioUrl: cdnUpload?.url ?? saved.url,
            assetId: saved.id,
            providerUsed: tier,
            languageCode: langCode,
            sizeBytes: saved.sizeBytes,
            mimeType: saved.mimeType,
            scriptHash,
            cached: false,
            attemptedTiers,
          };
        }
        errors.push(`${tier}: returned no audio`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`${tier}: ${msg}`);
        console.warn(`Learn Studio canonical TTS tier ${tier} (${langCode}) failed, advancing same-language fallback:`, msg);
      }
    }

    return {
      ok: false,
      audioUrl: null,
      assetId: null,
      providerUsed: null,
      languageCode: langCode,
      sizeBytes: 0,
      mimeType: null,
      scriptHash,
      cached: false,
      attemptedTiers,
      error:
        errors.length > 0
          ? `No verified ${input.lang || langCode} voice succeeded (${errors.join("; ")}).`
          : `No verified ${input.lang || langCode} voice provider is configured.`,
    };
  }

  /**
   * Preview / ad-hoc speech synthesis (kept separate from canonical full-lesson recordings).
   */
  async synthesizeSpeech(rawText: string, lang: string, voiceId?: string): Promise<TTSResult> {
    const cleanText = toSpokenNarration(rawText).slice(0, 4000);
    if (!cleanText) {
      return {
        audioUrl: null,
        providerUsed: "web-speech",
        cached: false,
        fallbackToBrowser: true,
      };
    }

    const normalizedLang = normalizeNarrationLanguage(lang);
    const normalizedVoice = (voiceId || "default").trim();
    const plan = this.buildTierPlan(normalizedLang, voiceId);

    for (const tier of plan) {
      if (tier === "web-speech") {
        return {
          audioUrl: null,
          providerUsed: "web-speech",
          cached: false,
          fallbackToBrowser: true,
        };
      }

      const cacheKey = await sha256Hex(`tts-preview:${cleanText}:${normalizedVoice}:${tier}:${normalizedLang}`);
      const cached = await findCachedMedia(cacheKey);
      if (cached) {
        return {
          audioUrl: cached.url,
          providerUsed: cached.providerUsed,
          cached: true,
          fallbackToBrowser: false,
        };
      }

      try {
        const parts: { bytes: Uint8Array; mimeType: string }[] = [];
        for (const chunk of splitNarrationChunks(cleanText, maxChunkCharsForTier(tier))) {
          const part = await this.runTier(tier, chunk, normalizedLang, voiceId, this.perProviderTimeoutMs);
          if (!part || part.bytes.byteLength === 0) break;
          parts.push(part);
        }
        const audio = parts.length && parts.length === splitNarrationChunks(cleanText, maxChunkCharsForTier(tier)).length
          ? { bytes: concatAudioBuffers(parts.map((x) => x.bytes), parts[0].mimeType), mimeType: parts[0].mimeType }
          : null;
        if (audio && audio.bytes.byteLength > 0) {
          const saved = await saveMediaAsset({
            cacheKey,
            kind: "audio",
            mimeType: audio.mimeType,
            bytes: audio.bytes,
            providerUsed: tier,
            courseId: this.courseId ?? null,
          });
          return {
            audioUrl: saved.url,
            providerUsed: tier,
            cached: false,
            fallbackToBrowser: false,
          };
        }
      } catch (err) {
        console.warn(`Learn Studio TTS tier ${tier} failed, advancing fallback:`, err);
      }
    }

    return {
      audioUrl: null,
      providerUsed: "web-speech",
      cached: false,
      fallbackToBrowser: true,
    };
  }
}
