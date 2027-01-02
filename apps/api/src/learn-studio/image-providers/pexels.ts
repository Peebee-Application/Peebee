import {
  extractSubjectTerms,
  extractVisualQuery,
  isSafeHttpsUrl,
  scoreVisualMatch,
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
    const anchorTerms = extractSubjectTerms(opts.label || query);
    const rawQuery = extractVisualQuery(query, 4);
    const anchoredQuery =
      anchorTerms.length > 0 && !anchorTerms.some((t) => rawQuery.toLowerCase().includes(t))
        ? `${anchorTerms.slice(0, 2).join(" ")} ${rawQuery}`.trim()
        : rawQuery;
    const q = extractVisualQuery(anchoredQuery, 5);
    if (!q) return null;
    const params = new URLSearchParams({
      query: q,
      orientation: "landscape",
      per_page: "12",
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
    const ranked = (data.photos ?? [])
      .map((photo) => {
        const url = photo.src?.large || photo.src?.medium;
        const score = scoreVisualMatch(`${photo.alt || ""} ${photo.url || ""}`, anchorTerms);
        return { photo, url, score };
      })
      .filter((entry) => Boolean(entry.url && isSafeHttpsUrl(entry.url) && !opts.excludeUrls?.has(entry.url!)))
      .sort((a, b) => b.score - a.score);

    const best = ranked[0];
    if (!best || (anchorTerms.length > 0 && best.score === 0)) return null;

    return {
      remoteUrl: best.url!,
      providerUsed: "pexels",
      modelUsed: "pexels-search-v1",
      attribution: {
        title: best.photo.alt || q,
        author: best.photo.photographer || "Pexels Photographer",
        license: "Pexels License",
        license_url: "https://www.pexels.com/license/",
        source_name: "Pexels",
        source_url: best.photo.url || "https://www.pexels.com",
      },
    };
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
