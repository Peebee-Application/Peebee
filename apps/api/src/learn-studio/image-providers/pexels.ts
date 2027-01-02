import {
  extractVisualQuery,
  isSafeHttpsUrl,
  type ImageProviderAdapter,
  type ImageProviderCallOptions,
  type ImageProviderPayload,
} from "./types.js";

export const pexelsAdapter: ImageProviderAdapter = {
  id: "pexels",
  category: "stock",
  mode: "stock",

  async searchMedia(query: string, opts: ImageProviderCallOptions): Promise<ImageProviderPayload | null> {
    if (!opts.apiKey) return null;
    const q = extractVisualQuery(query, 5);
    if (!q) return null;
    const params = new URLSearchParams({
      query: q,
      orientation: "landscape",
      per_page: "6",
    });
    const res = await fetch(`https://api.pexels.com/v1/search?${params.toString()}`, {
      headers: { Authorization: opts.apiKey },
      signal: AbortSignal.timeout(opts.timeoutMs ?? 8_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      photos?: Array<{
        id: number;
        url?: string;
        photographer?: string;
        alt?: string;
        src?: { large?: string; large2x?: string; medium?: string };
      }>;
    };
    for (const photo of data.photos ?? []) {
      const url = photo.src?.large || photo.src?.medium;
      if (!url || !isSafeHttpsUrl(url) || opts.excludeUrls?.has(url)) continue;
      return {
        remoteUrl: url,
        providerUsed: "pexels",
        modelUsed: "pexels-search-v1",
        attribution: {
          title: photo.alt || q,
          author: photo.photographer || "Pexels Photographer",
          license: "Pexels License",
          license_url: "https://www.pexels.com/license/",
          source_name: "Pexels",
          source_url: photo.url || "https://www.pexels.com",
        },
      };
    }
    return null;
  },

  async testConnection(apiKey: string | null) {
    if (!apiKey) return { ok: false, detail: "Missing Pexels API key." };
    try {
      const res = await fetch("https://api.pexels.com/v1/search?query=education&per_page=1", {
        headers: { Authorization: apiKey },
        signal: AbortSignal.timeout(8_000),
      });
      if (res.ok) return { ok: true, detail: "Connected to Pexels API." };
      return { ok: false, detail: `Pexels returned HTTP ${res.status}.` };
    } catch (err) {
      return { ok: false, detail: err instanceof Error ? err.message : "Network error." };
    }
  },
};
