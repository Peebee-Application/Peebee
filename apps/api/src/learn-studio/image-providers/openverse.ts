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
 * Default Historical & Archival Media provider.
 * Always passes `license_type=commercial` and returns full attribution metadata.
 */
export const openverseAdapter: ImageProviderAdapter = {
  id: "openverse",
  category: "archival",
  mode: "archival",

  async searchMedia(query: string, opts: ImageProviderCallOptions): Promise<ImageProviderPayload | null> {
    const anchorTerms = extractSubjectTerms(opts.label || query);
    const rawQuery = extractVisualQuery(query, 4);
    const anchoredQuery =
      anchorTerms.length > 0 && !anchorTerms.some((t) => rawQuery.toLowerCase().includes(t))
        ? `${anchorTerms.slice(0, 2).join(" ")} ${rawQuery}`.trim()
        : rawQuery;
    const q = extractVisualQuery(anchoredQuery, 5);
    if (!q) return null;
    const params = new URLSearchParams({
      q,
      page_size: "12",
      license_type: "commercial",
    });
    const headers: Record<string, string> = {
      "User-Agent": "PeebeeLearnStudio/1.0 (https://peebee.online)",
      Accept: "application/json",
    };
    if (opts.apiKey) {
      headers.Authorization = `Bearer ${opts.apiKey}`;
    }
    const res = await fetch(`https://api.openverse.org/v1/images/?${params.toString()}`, {
      headers,
      signal: AbortSignal.timeout(opts.timeoutMs ?? 8_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      results?: Array<{
        id?: string;
        title?: string;
        url?: string;
        thumbnail?: string;
        creator?: string;
        license?: string;
        license_version?: string;
        license_url?: string;
        source?: string;
        foreign_landing_url?: string;
      }>;
    };
    const ranked = (data.results ?? [])
      .map((item) => {
        const url = item.url || item.thumbnail;
        const score = scoreVisualMatch(`${item.title || ""} ${item.foreign_landing_url || ""}`, anchorTerms);
        return { item, url, score };
      })
      .filter((entry) => Boolean(entry.url && isSafeHttpsUrl(entry.url) && !opts.excludeUrls?.has(entry.url!)))
      .sort((a, b) => b.score - a.score);

    const best = ranked[0];
    if (!best || (anchorTerms.length > 0 && best.score === 0)) return null;

    const item = best.item;
    const license = [item.license?.toUpperCase(), item.license_version].filter(Boolean).join(" ") || "CC Commercial";
    return {
      remoteUrl: best.url!,
      providerUsed: "openverse",
      modelUsed: "openverse-v1",
      attribution: {
        title: item.title || q,
        author: item.creator || "Openverse Contributor",
        license,
        license_url: isSafeHttpsUrl(item.license_url) ? item.license_url : null,
        source_name: item.source ? `Openverse (${item.source})` : "Openverse",
        source_url: isSafeHttpsUrl(item.foreign_landing_url) ? item.foreign_landing_url : "https://openverse.org",
      },
    };
  },

  async testConnection(apiKey: string | null) {
    try {
      const headers: Record<string, string> = {
        "User-Agent": "PeebeeLearnStudio/1.0 (https://peebee.online)",
        Accept: "application/json",
      };
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
      const res = await fetch(
        "https://api.openverse.org/v1/images/?q=history&page_size=1&license_type=commercial",
        { headers, signal: AbortSignal.timeout(8_000) },
      );
      if (res.ok) {
        return {
          ok: true,
          detail: apiKey
            ? "Connected to Openverse API with token (commercial license filter active)."
            : "Connected to Openverse API (anonymous, commercial license filter active).",
        };
      }
      if (res.status === 429) {
        return {
          ok: false,
          detail:
            "Openverse rate-limited the shared Cloudflare Worker IP (HTTP 429). Add an optional Openverse API token above, or switch Default Archival to Wikimedia Commons / Met Museum / NASA.",
        };
      }
      return { ok: false, detail: `Openverse returned HTTP ${res.status}.` };
    } catch (err) {
      return { ok: false, detail: err instanceof Error ? err.message : "Network error." };
    }
  },
};
