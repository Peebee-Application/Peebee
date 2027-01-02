import {
  decodeBase64ToBytes,
  isSafeHttpsUrl,
  type ImageProviderAdapter,
  type ImageProviderCallOptions,
  type ImageProviderPayload,
} from "./types.js";

const DEFAULT_MODEL = "gpt-image-2.6-flare";

/**
 * OpenAI GPT Image 2.6 (`gpt-image-2.6-flare` fast / `gpt-image-2.6-sunburst` high-quality async).
 */
export const openaiGptImageAdapter: ImageProviderAdapter = {
  id: "openai_gpt_image",
  category: "ai_paid",
  mode: "ai",

  async generate(prompt: string, opts: ImageProviderCallOptions): Promise<ImageProviderPayload | null> {
    if (!opts.apiKey) return null;
    const model = opts.model || DEFAULT_MODEL;
    const res = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${opts.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        prompt: `${prompt}. Clean educational visual, accurate typography if needed, zero watermarks.`,
        size: "1536x1024",
        n: 1,
      }),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 30_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      data?: Array<{ b64_json?: string; url?: string }>;
    };
    const item = data.data?.[0];
    if (item?.b64_json) {
      return {
        bytes: decodeBase64ToBytes(item.b64_json),
        mimeType: "image/png",
        providerUsed: "openai_gpt_image",
        modelUsed: model,
      };
    }
    if (item?.url && isSafeHttpsUrl(item.url)) {
      return {
        remoteUrl: item.url,
        mimeType: "image/png",
        providerUsed: "openai_gpt_image",
        modelUsed: model,
      };
    }
    return null;
  },

  async testConnection(apiKey: string | null) {
    if (!apiKey) return { ok: false, detail: "Missing OpenAI API key." };
    try {
      const res = await fetch("https://api.openai.com/v1/models", {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(8_000),
      });
      if (res.ok) return { ok: true, detail: `Connected to OpenAI API (${DEFAULT_MODEL}).` };
      return { ok: false, detail: `OpenAI returned HTTP ${res.status}.` };
    } catch (err) {
      return { ok: false, detail: err instanceof Error ? err.message : "Network error." };
    }
  },
};
