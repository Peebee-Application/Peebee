import {
  decodeBase64ToBytes,
  isSafeHttpsUrl,
  type ImageProviderAdapter,
  type ImageProviderCallOptions,
  type ImageProviderPayload,
} from "./types.js";

const DEFAULT_MODEL = "recraft-v4.1-flash-v2";

/**
 * Recraft OpenAI-compatible REST adapter (`recraft-v4.1-flash-v2` raster / `recraft-v4.1-vector-svg`).
 */
export const recraftAdapter: ImageProviderAdapter = {
  id: "recraft",
  category: "ai_paid",
  mode: "ai",

  async generate(prompt: string, opts: ImageProviderCallOptions): Promise<ImageProviderPayload | null> {
    if (!opts.apiKey) return null;
    const model = opts.model || DEFAULT_MODEL;
    const isVector = model.includes("vector") || model.includes("svg");
    const res = await fetch("https://external.api.recraft.ai/v1/images/generations", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${opts.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        prompt: `${prompt}. Clean educational visual, zero watermarks.`,
        style: isVector ? "vector_illustration" : "realistic_image",
        size: "1024x1024",
      }),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 20_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      data?: Array<{ url?: string; b64_json?: string }>;
    };
    const item = data.data?.[0];
    if (item?.b64_json) {
      return {
        bytes: decodeBase64ToBytes(item.b64_json),
        mimeType: isVector ? "image/svg+xml" : "image/webp",
        providerUsed: "recraft",
        modelUsed: model,
      };
    }
    if (item?.url && isSafeHttpsUrl(item.url)) {
      return {
        remoteUrl: item.url,
        mimeType: isVector ? "image/svg+xml" : "image/webp",
        providerUsed: "recraft",
        modelUsed: model,
      };
    }
    return null;
  },

  async testConnection(apiKey: string | null) {
    if (!apiKey) return { ok: false, detail: "Missing Recraft API key." };
    try {
      const res = await fetch("https://external.api.recraft.ai/v1/users/me", {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(8_000),
      });
      if (res.ok) return { ok: true, detail: `Connected to Recraft API (${DEFAULT_MODEL}).` };
      return { ok: false, detail: `Recraft returned HTTP ${res.status}.` };
    } catch (err) {
      return { ok: false, detail: err instanceof Error ? err.message : "Network error." };
    }
  },
};
