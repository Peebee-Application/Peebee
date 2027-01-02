import {
  extractVisualQuery,
  isSafeHttpsUrl,
  type ImageProviderAdapter,
  type ImageProviderCallOptions,
  type ImageProviderPayload,
} from "./types.js";

/**
 * Unsplash adapter (OFF by default).
 * Compliance: Unsplash prohibits re-hosting/mirroring; images MUST be hotlinked with
 * the returned `ixid` URL and `download_location` triggered.
 */
export const unsplashAdapter: ImageProviderAdapter = {
  id: "unsplash",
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
    const res = await fetch(`https://api.unsplash.com/search/photos?${params.toString()}`, {
      headers: { Authorization: `Client-ID ${opts.apiKey}` },
      signal: AbortSignal.timeout(opts.timeoutMs ?? 8_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      results?: Array<{
        id: string;
        alt_description?: string | null;
        description?: string | null;
        urls?: { regular?: string; small?: string };
        links?: { html?: string; download_location?: string };
        user?: { name?: string; links?: { html?: string } };
      }>;
    };
    for (const item of data.results ?? []) {
      const url = item.urls?.regular || item.urls?.small;
      if (!url || !isSafeHttpsUrl(url) || opts.excludeUrls?.has(url)) continue;
      return {
        remoteUrl: url,
        hotlinkOnly: true,
        downloadTriggerUrl: item.links?.download_location,
        providerUsed: "unsplash",
        modelUsed: "unsplash-search-v1",
        attribution: {
          title: item.alt_description || item.description || q,
          author: item.user?.name || "Unsplash Photographer",
          license: "Unsplash License (Hotlink)",
          license_url: "https://unsplash.com/license",
          source_name: "Unsplash",
          source_url: item.links?.html || "https://unsplash.com",
        },
      };
    }
    return null;
  },

  async testConnection(apiKey: string | null) {
    if (!apiKey) return { ok: false, detail: "Missing Unsplash Access Key." };
    try {
      const res = await fetch("https://api.unsplash.com/search/photos?query=education&per_page=1", {
        headers: { Authorization: `Client-ID ${apiKey}` },
        signal: AbortSignal.timeout(8_000),
      });
      if (res.ok) return { ok: true, detail: "Connected to Unsplash API (hotlink-only mode)." };
      return { ok: false, detail: `Unsplash returned HTTP ${res.status}.` };
    } catch (err) {
      return { ok: false, detail: err instanceof Error ? err.message : "Network error." };
    }
  },
};
