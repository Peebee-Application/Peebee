import type { TTSResult, TTSService } from "@peebee/shared";
import { getAiBinding, isAiConfigured } from "../../ai/binding.js";
import { getLearnAiKeysDecrypted } from "../learning-ai-config.js";
import { toSpokenNarration } from "./curriculum-fallback.js";
import { findCachedMedia, saveMediaAsset, sha256Hex } from "./media-store.js";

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

const UGANDAN_LOCAL_LANGS = new Set([
  "lug",
  "luganda",
  "nyn",
  "runyankole",
  "ach",
  "acholi",
  "teo",
  "ateso",
  "sw",
  "swahili",
  "kiswahili",
]);

export type TtsTierAttempt = {
  tier: string;
  synthesize: (args: {
    text: string;
    lang: string;
    voiceId?: string;
  }) => Promise<{ bytes: Uint8Array; mimeType: string } | null>;
};

export type TtsTestHook = (args: {
  tier: string;
  text: string;
  lang: string;
  voiceId?: string;
}) => Promise<{ bytes: Uint8Array; mimeType: string } | null>;

function isUgandanLocalLanguage(lang: string): boolean {
  const normalized = lang.trim().toLowerCase();
  return UGANDAN_LOCAL_LANGS.has(normalized);
}

function toLocalLangCode(lang: string): string {
  const l = lang.trim().toLowerCase();
  if (l.startsWith("lug")) return "lug";
  if (l.startsWith("nyn") || l.includes("nyankole")) return "nyn";
  if (l.startsWith("ach")) return "ach";
  if (l.startsWith("teo") || l.includes("teso")) return "teo";
  if (l.startsWith("sw")) return "swa";
  return l || "en";
}

async function fetchAudioEndpoint(
  url: string,
  headers: Record<string, string>,
  body: unknown,
): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    signal: AbortSignal.timeout(20_000),
    body: JSON.stringify(body),
  });
  if (!res.ok) return null;
  const ct = res.headers.get("content-type") || "audio/mpeg";
  if (ct.includes("application/json")) {
    const data = (await res.json()) as { audioBase64?: string; audio_url?: string };
    if (data.audioBase64) {
      const bin = atob(data.audioBase64);
      return { bytes: Uint8Array.from(bin, (ch) => ch.charCodeAt(0)), mimeType: "audio/wav" };
    }
    if (data.audio_url) {
      const fetched = await fetch(data.audio_url, { signal: AbortSignal.timeout(20_000) });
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

  constructor(opts: { primary: string; courseId?: string; testHook?: TtsTestHook }) {
    this.primary = opts.primary;
    this.courseId = opts.courseId;
    this.testHook = opts.testHook;
  }

  private buildTierPlan(lang: string, voiceId?: string): string[] {
    if (this.primary === "web-speech") return ["web-speech"];

    const plan: string[] = [];
    const pushUnique = (tier: string) => {
      if (!plan.includes(tier)) plan.push(tier);
    };

    if (isUgandanLocalLanguage(lang)) {
      if (this.primary === "sunbird-ug") {
        pushUnique("sunbird-ug");
        pushUnique("mms-tts");
      } else if (this.primary === "mms-tts") {
        pushUnique("mms-tts");
        pushUnique("sunbird-ug");
      } else {
        pushUnique("sunbird-ug");
        pushUnique("mms-tts");
      }
    }

    if (voiceId && voiceId.trim()) {
      // Tier 2 custom voice cloning takes precedence when creator voice sample is selected.
      if (this.primary === "elevenlabs") pushUnique("elevenlabs");
      pushUnique("kyutai-pocket");
    }

    pushUnique(this.primary);
    pushUnique("kokoro-onnx");
    if (voiceId && voiceId.trim()) pushUnique("kyutai-pocket");
    pushUnique("deepgram-aura-cf");
    pushUnique("web-speech");
    return plan;
  }

  private async runTier(tier: string, text: string, lang: string, voiceId?: string): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
    if (this.testHook) {
      return this.testHook({ tier, text, lang, voiceId });
    }

    if (tier === "kokoro-onnx") {
      const endpoint = process.env.KOKORO_TTS_URL?.trim();
      if (!endpoint) return null;
      return fetchAudioEndpoint(
        endpoint,
        process.env.KOKORO_TTS_KEY ? { Authorization: `Bearer ${process.env.KOKORO_TTS_KEY}` } : {},
        { model: "kokoro-82m-int8-onnx", text, lang, voice: "af_heart" },
      );
    }

    if (tier === "kyutai-pocket") {
      if (!voiceId?.trim()) return null;
      const endpoint = process.env.KYUTAI_TTS_URL?.trim();
      if (!endpoint) return null;
      return fetchAudioEndpoint(
        endpoint,
        process.env.KYUTAI_TTS_KEY ? { Authorization: `Bearer ${process.env.KYUTAI_TTS_KEY}` } : {},
        { model: "kyutai/pocket-tts", text, lang, voiceSampleRef: voiceId },
      );
    }

    if (tier === "sunbird-ug") {
      const apiKey = process.env.SUNBIRD_API_KEY?.trim();
      if (!apiKey) return null;
      const endpoint = process.env.SUNBIRD_TTS_URL?.trim() || "https://api.sunbird.ai/tasks/tts";
      return fetchAudioEndpoint(
        endpoint,
        { Authorization: `Bearer ${apiKey}` },
        { model: "sunbird-orpheus-tts", text, language: toLocalLangCode(lang) },
      );
    }

    if (tier === "mms-tts") {
      const endpoint = process.env.MMS_TTS_URL?.trim();
      if (!endpoint) return null;
      return fetchAudioEndpoint(endpoint, {}, { model: "facebook/mms-tts", text, language: toLocalLangCode(lang) });
    }

    if (tier === "elevenlabs") {
      const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
      if (!apiKey) return null;
      const elVoice = voiceId?.startsWith("el_") ? voiceId.slice(3) : process.env.ELEVENLABS_VOICE_ID || "21m00Tcm4TlvDq8ikWAM";
      return fetchAudioEndpoint(
        `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(elVoice)}`,
        { "xi-api-key": apiKey },
        { text, model_id: "eleven_multilingual_v2" },
      );
    }

    if (tier === "gemini-tts") {
      const keys = await getLearnAiKeysDecrypted();
      if (!keys.gemini) return null;
      const res = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent",
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": keys.gemini },
          signal: AbortSignal.timeout(25_000),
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
      if (!res.ok) return null;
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
      if (isAiConfigured()) {
        const ai = getAiBinding();
        const cfAttempts: Array<{ model: string; args: Record<string, unknown> }> = [
          { model: "@cf/deepgram/aura-2-en", args: { text, speaker: "asteria" } },
          { model: "@cf/deepgram/aura-1", args: { text, speaker: "asteria" } },
          { model: "@cf/myshell-ai/melotts", args: { prompt: text, lang: "en" } },
        ];
        for (const attempt of cfAttempts) {
          try {
            const out = (await Promise.race([
              ai.run(attempt.model, attempt.args),
              new Promise<never>((_, reject) => {
                setTimeout(() => reject(new Error(`CF TTS timed out (${attempt.model})`)), 10_000);
              }),
            ])) as
              | Uint8Array
              | ArrayBuffer
              | ReadableStream
              | { audio?: string };

            let bytes: Uint8Array | null = null;
            if (out instanceof Uint8Array) bytes = out;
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
            console.warn(`Learn Studio CF TTS (${attempt.model}) failed, trying next:`, err);
          }
        }
      }
      if (process.env.DEEPGRAM_API_KEY?.trim()) {
        return fetchAudioEndpoint(
          "https://api.deepgram.com/v1/speak?model=aura-2-asteria-en",
          { Authorization: `Token ${process.env.DEEPGRAM_API_KEY.trim()}` },
          { text },
        );
      }
      return null;
    }

    return null;
  }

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

    const normalizedLang = (lang || "en").trim().toLowerCase();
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

      const cacheKey = await sha256Hex(`tts:${cleanText}:${normalizedVoice}:${tier}:${normalizedLang}`);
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
        const audio = await this.runTier(tier, cleanText, normalizedLang, voiceId);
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
