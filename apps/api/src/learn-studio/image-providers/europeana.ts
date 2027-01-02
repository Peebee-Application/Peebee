import {
  extractSubjectTerms,
  extractVisualQuery,
  isSafeHttpsUrl,
  scoreVisualMatch,
  type ImageProviderAdapter,
  type ImageProviderCallOptions,
  type ImageProviderPayload,
} from "./types.js";

/**
 * Europeana Search API v2 — historic photos & digitized newspapers.
 * Always filters by `reusability=open` (commercial/open-license safe).
 */
export const europeanaAdapter: ImageProviderAdapter = {
  id: "europeana",
  category: "archival",
  mode: "archival",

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
      wskey: opts.apiKey,
      query: q,
      media: "true",
      qf: "TYPE:IMAGE",
      reusability: "open",
      rows: "12",
    });
    const res = await fetch(`https://api.europeana.eu/record/v2/search.json?${params.toString()}`, {
      signal: AbortSignal.timeout(opts.timeoutMs ?? 9_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      items?: Array<{
        title?: string[];
        dcCreator?: string[];
        year?: string[];
        rights?: string[];
        dataProvider?: string[];
        edmPreview?: string[];
        edmIsShownBy?: string[];
        guid?: string;
      }>;
    };
    const ranked = (data.items ?? [])
      .map((item) => {
        const url = item.edmPreview?.[0] || item.edmIsShownBy?.[0];
        const score = scoreVisualMatch(`${item.title?.[0] || ""} ${item.dcCreator?.[0] || ""}`, anchorTerms);
        return { item, url, score };
      })
      .filter((entry) => Boolean(entry.url && isSafeHttpsUrl(entry.url) && !opts.excludeUrls?.has(entry.url!)))
      .sort((a, b) => b.score - a.score);

    const best = ranked[0];
    if (!best || (anchorTerms.length > 0 && best.score === 0)) return null;

    const item = best.item;
    const rightsUrl = item.rights?.[0];
    return {
      remoteUrl: best.url!,
      providerUsed: "europeana",
      modelUsed: "europeana-search-v2",
      attribution: {
        title: item.title?.[0] || q,
        author: item.dcCreator?.[0] || item.dataProvider?.[0] || "Europeana Archive",
        date: item.year?.[0] || null,
        license: "Europeana Open Reuse",
        license_url: isSafeHttpsUrl(rightsUrl) ? rightsUrl! : null,
        source_name: item.dataProvider?.[0] ? `Europeana (${item.dataProvider[0]})` : "Europeana",
        source_url: isSafeHttpsUrl(item.guid) ? item.guid! : "https://www.europeana.eu",
      },
    };
  },

  async testConnection(apiKey: string | null) {
    if (!apiKey) return { ok: false, detail: "Missing Europeana API key." };
    try {
      const res = await fetch(
        `https://api.europeana.eu/record/v2/search.json?wskey=${encodeURIComponent(apiKey)}&query=history&rows=1&reusability=open`,
        { signal: AbortSignal.timeout(8_000) },
      );
      if (res.ok) return { ok: true, detail: "Connected to Europeana API (open-reuse filter active)." };
      return { ok: false, detail: `Europeana returned HTTP ${res.status}.` };
    } catch (err) {
      return { ok: false, detail: err instanceof Error ? err.message : "Network error." };
    }
  },
};
