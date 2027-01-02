import {
  extractSubjectTerms,
  extractVisualQuery,
  isSafeHttpsUrl,
  scoreVisualMatch,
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
    const anchorTerms = extractSubjectTerms(opts.label || query);
    const rawQuery = extractVisualQuery(query, 4);
    const anchoredQuery =
      anchorTerms.length > 0 && !anchorTerms.some((t) => rawQuery.toLowerCase().includes(t))
        ? `${anchorTerms.slice(0, 2).join(" ")} ${rawQuery}`.trim()
        : rawQuery;
    const q = extractVisualQuery(anchoredQuery, 5);
    if (!q) return null;
    const params = new URLSearchParams({
      key: opts.apiKey,
      q,
      image_type: "photo",
      orientation: "horizontal",
      safesearch: "true",
      per_page: "12",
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

    const ranked = (data.hits ?? [])
      .map((hit) => {
        const url = hit.largeImageURL || hit.webformatURL;
        const score = scoreVisualMatch(`${hit.tags || ""} ${hit.pageURL || ""}`, anchorTerms);
        return { hit, url, score };
      })
      .filter((entry) => Boolean(entry.url && isSafeHttpsUrl(entry.url) && !opts.excludeUrls?.has(entry.url!)))
      .sort((a, b) => b.score - a.score);

    const best = ranked[0];
    // Reject completely off-topic hits (e.g. swimming pool or window raindrop for a mushroom course).
    if (!best || (anchorTerms.length > 0 && best.score === 0)) return null;

    return {
      remoteUrl: best.url!,
      providerUsed: "pixabay",
      modelUsed: "pixabay-search-v1",
      attribution: {
        title: best.hit.tags || q,
        author: best.hit.user || "Pixabay Contributor",
        license: "Pixabay Content License",
        license_url: "https://pixabay.com/service/license-summary/",
        source_name: "Pixabay",
        source_url: best.hit.pageURL || "https://pixabay.com",
      },
    };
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
