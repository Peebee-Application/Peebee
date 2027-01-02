import {
  extractVisualQuery,
  isSafeHttpsUrl,
  type ImageProviderAdapter,
  type ImageProviderCallOptions,
  type ImageProviderPayload,
} from "./types.js";

/**
 * Keyless Library of Congress / Chronicling America adapter.
 * Returns digitized historic newspaper pages (through 1963), maps, and archival photos.
 */
export const locChroniclingAmericaAdapter: ImageProviderAdapter = {
  id: "loc_chronicling_america",
  category: "archival",
  mode: "archival",

  async searchMedia(query: string, opts: ImageProviderCallOptions): Promise<ImageProviderPayload | null> {
    const q = extractVisualQuery(query, 5);
    if (!q) return null;
    const params = new URLSearchParams({
      q,
      fo: "json",
      c: "10",
    });
    const res = await fetch(`https://www.loc.gov/photos/?${params.toString()}`, {
      headers: {
        "User-Agent": "PeebeeLearnStudio/1.0 (https://peebee.online)",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(opts.timeoutMs ?? 9_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      results?: Array<{
        title?: string;
        date?: string;
        id?: string;
        url?: string;
        contributor?: string[];
        image_url?: string[];
        rights_advisory?: string;
      }>;
    };
    for (const item of data.results ?? []) {
      const candidates = item.image_url ?? [];
      const url = candidates.find((u) => isSafeHttpsUrl(u) && /\.(jpe?g|png|webp)(\?|$)/i.test(u)) || candidates.find(isSafeHttpsUrl);
      if (!url || opts.excludeUrls?.has(url)) continue;
      return {
        remoteUrl: url,
        providerUsed: "loc_chronicling_america",
        modelUsed: "loc-gov-api",
        attribution: {
          title: item.title || q,
          author: item.contributor?.[0] || "Library of Congress",
          date: item.date || null,
          license: "Public Domain / No Known Restrictions",
          license_url: "https://www.loc.gov/legal/",
          source_name: "Library of Congress",
          source_url: isSafeHttpsUrl(item.url || item.id) ? (item.url || item.id)! : "https://www.loc.gov",
        },
      };
    }
    return null;
  },

  async testConnection() {
    try {
      const res = await fetch("https://www.loc.gov/photos/?q=history&fo=json&c=1", {
        headers: {
          "User-Agent": "PeebeeLearnStudio/1.0 (https://peebee.online)",
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(8_000),
      });
      if (res.ok) return { ok: true, detail: "Connected to Library of Congress API (keyless)." };
      if (res.status === 403) {
        return {
          ok: false,
          detail:
            "Blocked by loc.gov anti-bot challenge (HTTP 403) for server-side Worker requests. Toggle OFF and use Wikimedia Commons, Met Museum, or NASA.",
        };
      }
      return { ok: false, detail: `Library of Congress returned HTTP ${res.status}.` };
    } catch (err) {
      return { ok: false, detail: err instanceof Error ? err.message : "Network error." };
    }
  },
};
