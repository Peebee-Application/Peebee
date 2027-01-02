import {
  extractVisualQuery,
  isSafeHttpsUrl,
  stripHtml,
  type ImageProviderAdapter,
  type ImageProviderCallOptions,
  type ImageProviderPayload,
} from "./types.js";

/**
 * Keyless Historical & Archival provider for real people, global/African history,
 * treaties, and monuments. Reads `extmetadata` for Artist, UsageTerms, Credit, DateTimeOriginal.
 */
export const wikimediaCommonsAdapter: ImageProviderAdapter = {
  id: "wikimedia_commons",
  category: "archival",
  mode: "archival",

  async searchMedia(query: string, opts: ImageProviderCallOptions): Promise<ImageProviderPayload | null> {
    const q = extractVisualQuery(query, 5);
    if (!q) return null;
    const params = new URLSearchParams({
      action: "query",
      format: "json",
      origin: "*",
      generator: "search",
      gsrsearch: `${q} filetype:bitmap`,
      gsrnamespace: "6",
      gsrlimit: "8",
      prop: "imageinfo",
      iiprop: "url|extmetadata|mime|size",
      iiurlwidth: "1024",
    });
    const res = await fetch(`https://commons.wikimedia.org/w/api.php?${params.toString()}`, {
      headers: {
        "User-Agent": "PeebeeLearnStudio/1.0 (https://peebee.online)",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(opts.timeoutMs ?? 8_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      query?: {
        pages?: Record<
          string,
          {
            title?: string;
            imageinfo?: Array<{
              url?: string;
              thumburl?: string;
              descriptionurl?: string;
              mime?: string;
              extmetadata?: {
                Artist?: { value?: string };
                Credit?: { value?: string };
                UsageTerms?: { value?: string };
                LicenseShortName?: { value?: string };
                LicenseUrl?: { value?: string };
                DateTimeOriginal?: { value?: string };
                ObjectName?: { value?: string };
              };
            }>;
          }
        >;
      };
    };

    for (const page of Object.values(data.query?.pages ?? {})) {
      const info = page.imageinfo?.[0];
      if (!info) continue;
      const mime = info.mime ?? "";
      if (!mime.startsWith("image/") || mime.includes("svg") || mime.includes("tiff") || mime.includes("djvu")) continue;
      const url = info.thumburl || info.url;
      if (!url || !isSafeHttpsUrl(url) || opts.excludeUrls?.has(url)) continue;

      const meta = info.extmetadata ?? {};
      const cleanTitle =
        stripHtml(meta.ObjectName?.value || "") ||
        (page.title || q)
          .replace(/^File:/i, "")
          .replace(/\.[a-z0-9]+$/i, "")
          .replace(/_/g, " ");
      const author = stripHtml(meta.Artist?.value || meta.Credit?.value || "Wikimedia Commons Contributor").slice(0, 90);
      const license = stripHtml(meta.UsageTerms?.value || meta.LicenseShortName?.value || "CC / Public Domain").slice(0, 60);
      const date = stripHtml(meta.DateTimeOriginal?.value || "").slice(0, 40) || null;
      const licenseUrl = isSafeHttpsUrl(meta.LicenseUrl?.value) ? meta.LicenseUrl?.value : null;
      const sourceUrl = isSafeHttpsUrl(info.descriptionurl) ? info.descriptionurl : "https://commons.wikimedia.org";

      return {
        remoteUrl: url,
        providerUsed: "wikimedia_commons",
        modelUsed: "commons-mediawiki-api",
        attribution: {
          title: cleanTitle,
          author,
          date,
          license,
          license_url: licenseUrl,
          source_name: "Wikimedia Commons",
          source_url: sourceUrl,
        },
      };
    }
    return null;
  },

  async testConnection() {
    try {
      const res = await fetch(
        "https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&meta=siteinfo",
        {
          headers: { "User-Agent": "PeebeeLearnStudio/1.0 (https://peebee.online)" },
          signal: AbortSignal.timeout(8_000),
        },
      );
      if (res.ok) return { ok: true, detail: "Connected to Wikimedia Commons (keyless)." };
      return { ok: false, detail: `Wikimedia Commons returned HTTP ${res.status}.` };
    } catch (err) {
      return { ok: false, detail: err instanceof Error ? err.message : "Network error." };
    }
  },
};
