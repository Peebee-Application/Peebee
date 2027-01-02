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
 * Keyless NASA Image & Video Library adapter (images-api.nasa.gov).
 * All assets are US Government Public Domain.
 */
export const nasaImagesAdapter: ImageProviderAdapter = {
  id: "nasa_images",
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
      media_type: "image",
      page_size: "10",
    });
    const res = await fetch(`https://images-api.nasa.gov/search?${params.toString()}`, {
      signal: AbortSignal.timeout(opts.timeoutMs ?? 8_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      collection?: {
        items?: Array<{
          data?: Array<{
            nasa_id?: string;
            title?: string;
            center?: string;
            date_created?: string;
            photographer?: string;
            description?: string;
          }>;
          links?: Array<{ href?: string; rel?: string; render?: string }>;
        }>;
      };
    };
    const ranked = (data.collection?.items ?? [])
      .map((item) => {
        const link = item.links?.find((l) => l.rel === "preview" && isSafeHttpsUrl(l.href));
        const meta = item.data?.[0];
        const score = scoreVisualMatch(`${meta?.title || ""} ${meta?.description || ""}`, anchorTerms);
        return { url: link?.href, meta, score };
      })
      .filter((entry) => Boolean(entry.url && !opts.excludeUrls?.has(entry.url!)))
      .sort((a, b) => b.score - a.score);

    const best = ranked[0];
    if (!best || (anchorTerms.length > 0 && best.score === 0)) return null;

    const meta = best.meta;
    return {
      remoteUrl: best.url!,
      providerUsed: "nasa_images",
      modelUsed: "nasa-images-api",
      attribution: {
        title: meta?.title || q,
        author: meta?.photographer || meta?.center || "NASA",
        date: meta?.date_created?.slice(0, 10) || null,
        license: "Public Domain (NASA)",
        license_url: "https://www.nasa.gov/multimedia/guidelines/index.html",
        source_name: "NASA Image Library",
        source_url: meta?.nasa_id
          ? `https://images.nasa.gov/details/${encodeURIComponent(meta.nasa_id)}`
          : "https://images.nasa.gov",
      },
    };
  },

  async testConnection() {
    try {
      const res = await fetch("https://images-api.nasa.gov/search?q=earth&media_type=image&page_size=1", {
        signal: AbortSignal.timeout(8_000),
      });
      if (res.ok) return { ok: true, detail: "Connected to NASA Image Library (keyless)." };
      return { ok: false, detail: `NASA Images returned HTTP ${res.status}.` };
    } catch (err) {
      return { ok: false, detail: err instanceof Error ? err.message : "Network error." };
    }
  },
};
