import {
  extractVisualQuery,
  isSafeHttpsUrl,
  type ImageProviderAdapter,
  type ImageProviderCallOptions,
  type ImageProviderPayload,
} from "./types.js";

/**
 * Keyless Metropolitan Museum of Art Open Access API (CC0 Public Domain, 80 req/s).
 * Uses the current paginated v1.1 search endpoint (/public/collection/v1.1/search).
 */
export const metOpenAccessAdapter: ImageProviderAdapter = {
  id: "met_open_access",
  category: "archival",
  mode: "archival",

  async searchMedia(query: string, opts: ImageProviderCallOptions): Promise<ImageProviderPayload | null> {
    const q = extractVisualQuery(query, 4);
    if (!q) return null;
    const params = new URLSearchParams({
      hasImages: "true",
      limit: "6",
      offset: "0",
      q,
    });
    const searchRes = await fetch(
      `https://collectionapi.metmuseum.org/public/collection/v1.1/search?${params.toString()}`,
      {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(opts.timeoutMs ?? 8_000),
      },
    );
    if (!searchRes.ok) return null;
    const searchData = (await searchRes.json()) as { objectIDs?: number[] | null };
    const ids = (searchData.objectIDs ?? []).slice(0, 5);
    for (const id of ids) {
      const objRes = await fetch(
        `https://collectionapi.metmuseum.org/public/collection/v1/objects/${id}`,
        { signal: AbortSignal.timeout(opts.timeoutMs ?? 6_000) },
      );
      if (!objRes.ok) continue;
      const obj = (await objRes.json()) as {
        isPublicDomain?: boolean;
        primaryImageSmall?: string;
        primaryImage?: string;
        title?: string;
        artistDisplayName?: string;
        objectDate?: string;
        objectURL?: string;
      };
      if (!obj.isPublicDomain) continue;
      const url = obj.primaryImageSmall || obj.primaryImage;
      if (!url || !isSafeHttpsUrl(url) || opts.excludeUrls?.has(url)) continue;
      return {
        remoteUrl: url,
        providerUsed: "met_open_access",
        modelUsed: "met-collection-v1",
        attribution: {
          title: obj.title || q,
          author: obj.artistDisplayName || "The Metropolitan Museum of Art",
          date: obj.objectDate || null,
          license: "CC0 Public Domain",
          license_url: "https://creativecommons.org/publicdomain/zero/1.0/",
          source_name: "The Met Open Access",
          source_url: isSafeHttpsUrl(obj.objectURL) ? obj.objectURL! : "https://www.metmuseum.org/art/collection",
        },
      };
    }
    return null;
  },

  async testConnection() {
    try {
      const res = await fetch(
        "https://collectionapi.metmuseum.org/public/collection/v1.1/search?hasImages=true&limit=1&offset=0&q=egypt",
        {
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(8_000),
        },
      );
      if (res.ok) return { ok: true, detail: "Connected to Met Museum Open Access v1.1 (keyless CC0)." };
      return { ok: false, detail: `Met Museum API returned HTTP ${res.status}.` };
    } catch (err) {
      return { ok: false, detail: err instanceof Error ? err.message : "Network error." };
    }
  },
};
