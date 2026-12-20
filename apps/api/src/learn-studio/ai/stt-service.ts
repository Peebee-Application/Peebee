import type { STTResult, STTService } from "@peebee/shared";
import { getAiBinding, isAiConfigured } from "../../ai/binding.js";

export const ALLOWED_STT_MIME_TYPES = new Set([
  "audio/webm",
  "audio/mp4",
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/ogg",
  "audio/m4a",
  "audio/x-m4a",
]);

export const MAX_STT_AUDIO_BYTES = 10 * 1024 * 1024;

export type SttTestHook = (args: {
  provider: string;
  audio: Uint8Array;
  lang?: string;
}) => Promise<STTResult>;

export function isAllowedAudioMime(mimeType: string): boolean {
  const base = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  return ALLOWED_STT_MIME_TYPES.has(base);
}

export class SwappableSTTService implements STTService {
  private readonly provider: string;
  private readonly testHook?: SttTestHook;

  constructor(opts: { provider: string; testHook?: SttTestHook }) {
    this.provider = opts.provider;
    this.testHook = opts.testHook;
  }

  async transcribeAudio(audio: Blob | ArrayBuffer, lang?: string): Promise<STTResult> {
    const buffer = audio instanceof ArrayBuffer ? audio : await audio.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (bytes.byteLength === 0) {
      throw new Error("Audio recording is empty.");
    }
    if (bytes.byteLength > MAX_STT_AUDIO_BYTES) {
      throw new Error("Audio file exceeds the 10 MB transcription limit.");
    }

    if (this.testHook) {
      return this.testHook({ provider: this.provider, audio: bytes, lang });
    }

    if (this.provider === "deepgram" && process.env.DEEPGRAM_API_KEY?.trim()) {
      const mimeType = audio instanceof Blob && audio.type ? audio.type : "audio/webm";
      const qs = new URLSearchParams({ model: "nova-2", smart_format: "true" });
      if (lang && lang !== "auto") qs.set("language", lang);
      const res = await fetch(`https://api.deepgram.com/v1/listen?${qs.toString()}`, {
        method: "POST",
        headers: {
          Authorization: `Token ${process.env.DEEPGRAM_API_KEY.trim()}`,
          "Content-Type": mimeType,
        },
        signal: AbortSignal.timeout(30_000),
        body: bytes,
      });
      if (!res.ok) {
        throw new Error(`Deepgram transcription failed (${res.status}).`);
      }
      const data = (await res.json()) as {
        results?: {
          channels?: Array<{
            alternatives?: Array<{ transcript?: string; confidence?: number }>;
          }>;
        };
      };
      const alt = data.results?.channels?.[0]?.alternatives?.[0];
      return {
        text: (alt?.transcript ?? "").trim(),
        providerUsed: "deepgram",
        language: lang,
        confidence: alt?.confidence,
      };
    }

    if (isAiConfigured()) {
      const ai = getAiBinding();
      const res = (await ai.run("@cf/openai/whisper", {
        audio: Array.from(bytes),
        ...(lang ? { language: lang } : {}),
      })) as { text?: string };
      return {
        text: (res.text ?? "").trim(),
        providerUsed: "whisper-cf",
        language: lang,
      };
    }

    if (this.provider === "web-speech") {
      return {
        text: "",
        providerUsed: "web-speech",
        language: lang,
      };
    }

    throw new Error(
      "Cloud audio transcription requires Cloudflare Workers AI (wrangler dev/deploy) or Deepgram API configuration. Use live browser dictation in the prompt box.",
    );
  }
}
