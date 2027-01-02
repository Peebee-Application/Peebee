import {
  extractVisualQuery,
  isSafeHttpsUrl,
  type ImageProviderAdapter,
  type ImageProviderCallOptions,
  type ImageProviderPayload,
} from "./types.js";

/**
 * Smithsonian Open Access API (via api.data.gov). All returned assets are CC0 Public Domain.
 */
export const smithsonianAdapter: ImageProviderAdapter = {
  id: "smithsonian",
  category: "archival",
  mode: "archival",

  async searchMedia(query: string, opts: ImageProviderCallOptions): Promise<ImageProviderPayload | null> {
    if (!opts.apiKey) return null;
    const q = extractVisualQuery(query, 5);
    if (!q) return null;
    const params = new URLSearchParams({
      api_key: opts.apiKey,
      q: `${q} AND online_media_type:Images`,
      rows: "8",
    });
    const res = await fetch(`https://api.si.edu/openaccess/api/v1.0/search?${params.toString()}`, {
      signal: AbortSignal.timeout(opts.timeoutMs ?? 9_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      response?: {
        rows?: Array<{
          title?: string;
          content?: {
            descriptiveNonRepeating?: {
              data_source?: string;
              record_link?: string;
              online_media?: {
                media?: Array<{ content?: string; thumbnail?: string; type?: string }>;
              };
            };
            freetext?: {
              date?: Array<{ content?: string }>;
              name?: Array<{ content?: string }>;
            };
          };
        }>;
      };
    };
    for (const row of data.response?.rows ?? []) {
      const desc = row.content?.descriptiveNonRepeating;
      const media = desc?.online_media?.media?.find((m) => m.type === "Images" || m.thumbnail || m.content);
      const url = media?.thumbnail || media?.content;
      if (!url || !isSafeHttpsUrl(url) || opts.excludeUrls?.has(url)) continue;
      return {
        remoteUrl: url,
        providerUsed: "smithsonian",
        modelUsed: "smithsonian-openaccess-v1",
        attribution: {
          title: row.title || q,
          author: row.content?.freetext?.name?.[0]?.content || desc?.data_source || "Smithsonian Institution",
          date: row.content?.freetext?.date?.[0]?.content || null,
          license: "CC0 Public Domain",
          license_url: "https://creativecommons.org/publicdomain/zero/1.0/",
          source_name: desc?.data_source ? `Smithsonian (${desc.data_source})` : "Smithsonian Open Access",
          source_url: isSafeHttpsUrl(desc?.record_link) ? desc!.record_link! : "https://www.si.edu/openaccess",
        },
      };
    }
    return null;
  },

  async testConnection(apiKey: string | null) {
    if (!apiKey) return { ok: false, detail: "Missing api.data.gov key for Smithsonian Open Access." };
    try {
      const res = await fetch(
        `https://api.si.edu/openaccess/api/v1.0/search?api_key=${encodeURIComponent(apiKey)}&q=space&rows=1`,
        { signal: AbortSignal.timeout(8_000) },
      );
      if (res.ok) return { ok: true, detail: "Connected to Smithsonian Open Access (CC0)." };
      return { ok: false, detail: `Smithsonian returned HTTP ${res.status}.` };
    } catch (err) {
      return { ok: false, detail: err instanceof Error ? err.message : "Network error." };
    }
  },
};
