import {
  isSafeHttpsUrl,
  type ImageProviderAdapter,
  type ImageProviderCallOptions,
  type ImageProviderPayload,
} from "./types.js";

const DEFAULT_MODEL = "flux-3.1";

/**
 * Black Forest Labs (FLUX 3.1 / FLUX.2 [pro]).
 * Note: Returned URLs expire in ~10 minutes; `mirrorImageToR2` immediately streams them to R2.
 */
export const bflFluxAdapter: ImageProviderAdapter = {
  id: "bfl_flux",
  category: "ai_paid",
  mode: "ai",

  async generate(prompt: string, opts: ImageProviderCallOptions): Promise<ImageProviderPayload | null> {
    if (!opts.apiKey) return null;
    const model = opts.model || DEFAULT_MODEL;
    const submitRes = await fetch(`https://api.bfl.ai/v1/${encodeURIComponent(model)}`, {
      method: "POST",
      headers: {
        "x-key": opts.apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        prompt: `${prompt}. Photorealistic editorial visual, natural lighting, zero watermarks.`,
        width: 1024,
        height: 576,
      }),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000),
    });
    if (!submitRes.ok) return null;
    const submitted = (await submitRes.json()) as { id?: string; polling_url?: string };
    const pollUrl =
      submitted.polling_url && isSafeHttpsUrl(submitted.polling_url)
        ? submitted.polling_url
        : submitted.id
          ? `https://api.bfl.ai/v1/get_result?id=${encodeURIComponent(submitted.id)}`
          : null;
    if (!pollUrl) return null;

    // Brief inline polling (up to ~14s) for fast completions; otherwise return async job ref.
    for (let attempt = 0; attempt < 7; attempt += 1) {
      await new Promise((r) => setTimeout(r, 2_000));
      const pollRes = await fetch(pollUrl, {
        headers: { "x-key": opts.apiKey },
        signal: AbortSignal.timeout(6_000),
      });
      if (!pollRes.ok) continue;
      const result = (await pollRes.json()) as {
        status?: string;
        result?: { sample?: string };
      };
      if (result.status === "Ready" && isSafeHttpsUrl(result.result?.sample)) {
        return {
          remoteUrl: result.result!.sample!,
          mimeType: "image/jpeg",
          providerUsed: "bfl_flux",
          modelUsed: model,
        };
      }
      if (result.status === "Error" || result.status === "Failed") {
        return null;
      }
    }

    if (submitted.id) {
      return {
        asyncJobId: submitted.id,
        providerUsed: "bfl_flux",
        modelUsed: model,
      };
    }
    return null;
  },

  async testConnection(apiKey: string | null) {
    if (!apiKey) return { ok: false, detail: "Missing BFL API key." };
    try {
      const res = await fetch("https://api.bfl.ai/v1/get_result?id=healthcheck", {
        headers: { "x-key": apiKey },
        signal: AbortSignal.timeout(8_000),
      });
      // 404/400/422 means auth passed and endpoint is reachable; 401/403 means bad key.
      if (res.status === 401 || res.status === 403) {
        return { ok: false, detail: `BFL rejected API key (HTTP ${res.status}).` };
      }
      return { ok: true, detail: `BFL API reachable (${DEFAULT_MODEL}).` };
    } catch (err) {
      return { ok: false, detail: err instanceof Error ? err.message : "Network error." };
    }
  },
};
