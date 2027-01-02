import {
  extractVisualQuery,
  isSafeHttpsUrl,
  type ImageProviderAdapter,
  type ImageProviderCallOptions,
  type ImageProviderPayload,
} from "./types.js";

export const pixabayAdapter: ImageProviderAdapter = {
  id: "pixabay",
  category: "stock",
  mode: "stock",

  async searchMedia(query: string, opts: ImageProviderCallOptions): Promise<ImageProviderPayload | null> {
    if (!opts.apiKey) return null;
    const q = extractVisualQuery(query, 5);
    if (!q) return null;
    const params = new URLSearchParams({
      key: opts.apiKey,
      q,
      image_type: "photo",
      orientation: "horizontal",
      safesearch: "true",
      per_page: "8",
    });
    const res = await fetch(`https://pixabay.com/api/?${params.toString()}`, {
      signal: AbortSignal.timeout(opts.timeoutMs ?? 8_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      hits?: Array<{
        id: number;
        pageURL?: string;
        largeImageURL?: string;
        webformatURL?: string;
        user?: string;
        tags?: string;
      }>;
    };
    for (const hit of data.hits ?? []) {
      const url = hit.largeImageURL || hit.webformatURL;
      if (!url || !isSafeHttpsUrl(url) || opts.excludeUrls?.has(url)) continue;
      return {
        remoteUrl: url,
        providerUsed: "pixabay",
        modelUsed: "pixabay-search-v1",
        attribution: {
          title: hit.tags || q,
          author: hit.user || "Pixabay Contributor",
          license: "Pixabay Content License",
          license_url: "https://pixabay.com/service/license-summary/",
          source_name: "Pixabay",
          source_url: hit.pageURL || "https://pixabay.com",
        },
      };
    }
    return null;
  },

  async testConnection(apiKey: string | null) {
    if (!apiKey) return { ok: false, detail: "Missing Pixabay API key." };
    try {
      const res = await fetch(
        `https://pixabay.com/api/?key=${encodeURIComponent(apiKey)}&q=education&per_page=3`,
        { signal: AbortSignal.timeout(8_000) },
      );
      if (res.ok) return { ok: true, detail: "Connected to Pixabay API." };
      return { ok: false, detail: `Pixabay returned HTTP ${res.status}.` };
    } catch (err) {
      return { ok: false, detail: err instanceof Error ? err.message : "Network error." };
    }
  },
};
