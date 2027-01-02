import {
  isSafeHttpsUrl,
  type ImageProviderAdapter,
  type ImageProviderCallOptions,
  type ImageProviderPayload,
} from "./types.js";

const DEFAULT_MODEL = "runware:flux-2-pro";

export const runwarePaidAdapter: ImageProviderAdapter = {
  id: "runware_paid",
  category: "ai_paid",
  mode: "ai",

  async generate(prompt: string, opts: ImageProviderCallOptions): Promise<ImageProviderPayload | null> {
    if (!opts.apiKey) return null;
    const model = opts.model || DEFAULT_MODEL;
    const res = await fetch("https://api.runware.ai/v1", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${opts.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        {
          taskType: "imageInference",
          taskUUID: crypto.randomUUID(),
          positivePrompt: `${prompt}. Crisp editorial visual or illustration, zero watermarks.`,
          model,
          width: 1024,
          height: 576,
          numberResults: 1,
          outputFormat: "WEBP",
        },
      ]),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 25_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { data?: Array<{ imageURL?: string }> };
    const url = data.data?.[0]?.imageURL;
    if (!url || !isSafeHttpsUrl(url)) return null;
    return {
      remoteUrl: url,
      mimeType: "image/webp",
      providerUsed: "runware_paid",
      modelUsed: model,
    };
  },

  async testConnection(apiKey: string | null) {
    if (!apiKey) return { ok: false, detail: "Missing Runware API key." };
    try {
      const res = await fetch("https://api.runware.ai/v1", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify([{ taskType: "authentication", apiKey }]),
        signal: AbortSignal.timeout(8_000),
      });
      if (res.ok) return { ok: true, detail: `Connected to Runware Pro API (${DEFAULT_MODEL}).` };
      return { ok: false, detail: `Runware returned HTTP ${res.status}.` };
    } catch (err) {
      return { ok: false, detail: err instanceof Error ? err.message : "Network error." };
    }
  },
};
