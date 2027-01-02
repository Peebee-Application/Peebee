import {
  decodeBase64ToBytes,
  type ImageProviderAdapter,
  type ImageProviderCallOptions,
  type ImageProviderPayload,
} from "./types.js";

const DEFAULT_MODEL = "gemini-nano-banana-3";

/**
 * Default Paid / Pro AI Image provider (Gemini Nano Banana 3 — Standard & Batch).
 */
export const geminiNanoBananaAdapter: ImageProviderAdapter = {
  id: "gemini_nano_banana",
  category: "ai_paid",
  mode: "ai",

  async generate(prompt: string, opts: ImageProviderCallOptions): Promise<ImageProviderPayload | null> {
    if (!opts.apiKey) return null;
    const model = opts.model || DEFAULT_MODEL;
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model.replace(/-batch$/, ""),
    )}:generateContent`;

    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "x-goog-api-key": opts.apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                text: `Create a clean, crisp educational visual or diagram for: ${prompt}. Accurate composition, no watermarks.`,
              },
            ],
          },
        ],
        generationConfig: {
          responseModalities: ["IMAGE"],
        },
      }),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 25_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{
            inlineData?: { mimeType?: string; data?: string };
          }>;
        };
      }>;
    };
    const inline = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
    if (!inline?.data) return null;
    return {
      bytes: decodeBase64ToBytes(inline.data),
      mimeType: inline.mimeType || "image/png",
      providerUsed: "gemini_nano_banana",
      modelUsed: model,
    };
  },

  async testConnection(apiKey: string | null) {
    if (!apiKey) return { ok: false, detail: "Missing Gemini API key." };
    try {
      const res = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1",
        {
          headers: { "x-goog-api-key": apiKey },
          signal: AbortSignal.timeout(8_000),
        },
      );
      if (res.ok) return { ok: true, detail: `Connected to Gemini API (${DEFAULT_MODEL}).` };
      return { ok: false, detail: `Google returned HTTP ${res.status}.` };
    } catch (err) {
      return { ok: false, detail: err instanceof Error ? err.message : "Network error." };
    }
  },
};
