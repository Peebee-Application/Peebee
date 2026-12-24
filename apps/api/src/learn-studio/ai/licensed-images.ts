/** A conservative image policy for educational and commercial courses.
 * Do not infer a licence from a thumbnail, a host name, or a missing metadata field.
 * Share-alike and other licences require a separate compliance workflow.
 */
export type LicensedImage = {
  id: string; url: string; sourceUrl: string; creator: string;
  license: string; licenseUrl: string; attribution: string; alt: string;
  width?: number; height?: number;
};
type Meta = Record<string, { value?: string } | undefined>;
const plain = (value?: string) => (value || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
export function verifiedImageLicense(name: string, rawUrl: string, creator: string, sourceUrl: string) {
  const normalized = name.trim().toLowerCase();
  let url: URL | null = null;
  try { url = new URL(rawUrl); } catch { /* public-domain label can have no CC link */ }
  const cc = url && ["creativecommons.org", "www.creativecommons.org"].includes(url.hostname) &&
      ["http:", "https:"].includes(url.protocol);
  if (normalized === "public domain" || normalized === "public domain mark" || normalized === "pdm") {
    if (rawUrl && (!cc || !/^\/publicdomain\/mark\/1\.0\/?$/.test(url!.pathname))) return null;
    return { license: "Public domain", licenseUrl: "https://creativecommons.org/publicdomain/mark/1.0/" };
  }
  if (/^cc0(?: 1\.0)?$/.test(normalized) && cc && /^\/publicdomain\/zero\/1\.0\/?$/.test(url!.pathname)) {
    return { license: "CC0 1.0", licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/" };
  }
  const by = /^cc by (1\.0|2\.0|2\.5|3\.0|4\.0)$/.exec(normalized);
  if (by && creator && sourceUrl && cc && url!.pathname.replace(/\/$/, "") === `/licenses/by/${by[1]}`) {
    return { license: `CC BY ${by[1]}`, licenseUrl: `https://creativecommons.org/licenses/by/${by[1]}/` };
  }
  return null;
}
export function parseCommonsImage(page: {
  pageid?: number; title?: string;
  imageinfo?: Array<{ url?: string; thumburl?: string; mime?: string; width?: number; height?: number; descriptionurl?: string; extmetadata?: Meta }>;
}): LicensedImage | null {
  const info = page.imageinfo?.[0];
  if (!page.pageid || !page.title || !info || !["image/jpeg", "image/png", "image/webp", "image/gif"].includes(info.mime || "")) return null;
  const url = info.thumburl || info.url || "";
  try { const u = new URL(url); if (u.protocol !== "https:" || u.hostname !== "upload.wikimedia.org") return null; } catch { return null; }
  const sourceUrl = `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, "_"))}`;
  const meta = info.extmetadata ?? {};
  const creator = plain(meta.Artist?.value).slice(0, 300);
  // Non-copyright restrictions / warnings need human review rather than automated publication.
  if (plain(meta.Restrictions?.value)) return null;
  const license = verifiedImageLicense(plain(meta.LicenseShortName?.value), plain(meta.LicenseUrl?.value), creator, sourceUrl);
  if (!license) return null;
  const title = plain(page.title.replace(/^File:/i, "").replace(/_/g, " "));
  return {
    id: `commons-${page.pageid}`, url, sourceUrl, creator: creator || "Not recorded", ...license,
    attribution: `${title} — ${creator || "Creator not recorded"}, ${license.license} (${sourceUrl})`,
    alt: plain(meta.ImageDescription?.value).slice(0, 140) || title, width: info.width, height: info.height,
  };
}
/** Do not send obvious learner identifiers or contact/address material to a public image API. */
export function safePublicVisualQuery(query:string):string|null{
  const clean=query.trim().replace(/\s+/g," ").slice(0,120);
  if(!clean||/@|https?:\/\/|\b(?:\+?\d[\s()-]*){8,}\b|\b(?:my (?:name|address|phone|email|child|school) is|student id|national id)\b/i.test(query))return null;
  return clean;
}
const cache = new Map<string, { until: number; rows: LicensedImage[] }>();
export async function searchLicensedCommons(query: string, thumbWidth = 960, limit = 8): Promise<LicensedImage[]> {
  const safe=safePublicVisualQuery(query);if(!safe)return [];
  query=safe;
  const key = JSON.stringify([query, thumbWidth, limit]);
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.rows;
  const params = new URLSearchParams({
    action: "query", format: "json", generator: "search", gsrsearch: `${query} filetype:bitmap`,
    gsrnamespace: "6", gsrlimit: String(Math.min(limit, 12)), prop: "imageinfo",
    iiprop: "url|extmetadata|mime|size", iiurlwidth: String(thumbWidth),
  });
  try {
    const res = await fetch(`https://commons.wikimedia.org/w/api.php?${params}`, {
      headers: { "User-Agent": "PeebeeLearnStudio/1.0 (https://peebee.online)", Accept: "application/json" },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return [];
    const data = await res.json() as { query?: { pages?: Record<string, Parameters<typeof parseCommonsImage>[0]> } };
    const rows = Object.values(data.query?.pages ?? {}).map(parseCommonsImage).filter((v): v is LicensedImage => v !== null);
    rows.sort((a,b) => Number(b.license === "Public domain" || b.license.startsWith("CC0")) - Number(a.license === "Public domain" || a.license.startsWith("CC0")));
    if (cache.size > 200) cache.delete(cache.keys().next().value!);
    cache.set(key, { until: Date.now() + 15 * 60_000, rows });
    return rows;
  } catch { return []; }
}
