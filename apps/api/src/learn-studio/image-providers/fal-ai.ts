import {
  isSafeHttpsUrl,
  type ImageProviderAdapter,
  type ImageProviderCallOptions,
  type ImageProviderPayload,
} from "./types.js";

const DEFAULT_MODEL = "fal-ai/flux-2-pro";

/**
 * Fal.ai burst-safe multi-model queue adapter (`fal-ai/flux-2-pro`, `fal-ai/z-image-turbo`).
 */
export const falAiAdapter: ImageProviderAdapter = {
  id: "fal_ai",
  category: "ai_paid",
  mode: "ai",

  async generate(prompt: string, opts: ImageProviderCallOptions): Promise<ImageProviderPayload | null> {
    if (!opts.apiKey) return null;
    const model = opts.model || DEFAULT_MODEL;
    const res = await fetch(`https://fal.run/${model}`, {
      method: "POST",
      headers: {
        Authorization: `Key ${opts.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        prompt: `${prompt}. Authentic educational editorial visual, crisp detail, zero watermarks.`,
        image_size: "landscape_16_9",
        num_images: 1,
      }),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 25_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      images?: Array<{ url?: string; content_type?: string }>;
    };
    const img = data.images?.[0];
    if (!img?.url || !isSafeHttpsUrl(img.url)) return null;
    return {
      remoteUrl: img.url,
      mimeType: img.content_type || "image/jpeg",
      providerUsed: "fal_ai",
      modelUsed: model,
    };
  },

  async testConnection(apiKey: string | null) {
    if (!apiKey) return { ok: false, detail: "Missing Fal.ai API key." };
    try {
      const res = await fetch("https://queue.fal.run/fal-ai/flux-2-pro/requests/healthcheck/status", {
        headers: { Authorization: `Key ${apiKey}` },
        signal: AbortSignal.timeout(8_000),
      });
      if (res.status === 401 || res.status === 403) {
        return { ok: false, detail: `Fal.ai rejected API key (HTTP ${res.status}).` };
      }
      return { ok: true, detail: `Fal.ai API reachable (${DEFAULT_MODEL}).` };
    } catch (err) {
      return { ok: false, detail: err instanceof Error ? err.message : "Network error." };
    }
  },
};
