import type { ImageProvider } from "@peebee/shared";
import { getAiBinding, isAiConfigured } from "../../ai/binding.js";
import { findCachedMedia, saveMediaAsset, sha256Hex } from "./media-store.js";

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "from", "into", "about", "that", "this", "your",
  "course", "cover", "lesson", "module", "overview", "introduction", "guide",
  "editorial", "authentic", "realistic", "photograph", "photo", "illustration",
  "illustrating", "diagram", "visual", "image", "picture", "showing", "clean",
  "high", "resolution", "modern", "educational", "concept", "how", "why", "what",
]);

function extractVisualQuery(raw: string, maxWords = 4): string {
  const cleaned = raw
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-zA-Z0-9\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const words = cleaned
    .split(" ")
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w.toLowerCase()));
  return (words.length > 0 ? words : cleaned.split(" "))
    .slice(0, maxWords)
    .join(" ")
    .trim();
}

/**
 * Tier A: English Wikipedia lead photograph (`pageimages`) — ultra-fast (~300ms) and
 * returns genuine, high-resolution historical, scientific, or editorial photos for real subjects.
 */
async function findWikipediaLeadPhoto(
  query: string,
  thumbSize = 960,
  excludeUrls?: Set<string>,
): Promise<{ url: string; attribution: string } | null> {
  const q = extractVisualQuery(query, 4);
  if (!q) return null;

  const params = new URLSearchParams({
    action: "query",
    format: "json",
    origin: "*",
    generator: "search",
    gsrsearch: q,
    gsrlimit: "6",
    prop: "pageimages",
    piprop: "thumbnail",
    pithumbsize: String(thumbSize),
  });

  try {
    const res = await fetch(`https://en.wikipedia.org/w/api.php?${params.toString()}`, {
      headers: { "User-Agent": "PeebeeLearnStudio/1.0 (https://peebee.online)", Accept: "application/json" },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      query?: {
        pages?: Record<
          string,
          {
            index?: number;
            title?: string;
            thumbnail?: { source?: string; width?: number; height?: number };
          }
        >;
      };
    };
    const pages = Object.values(data.query?.pages ?? {}).sort(
      (a, b) => (a.index ?? 99) - (b.index ?? 99),
    );
    for (const page of pages) {
      const src = page.thumbnail?.source;
      const w = page.thumbnail?.width ?? 0;
      if (!src || !src.startsWith("https://")) continue;
      if (excludeUrls?.has(src)) continue;
      if (/\.svg(\.png)?$/i.test(src) || /Flag_of_|Coat_of_arms/i.test(src)) continue;
      if (w >= Math.min(200, thumbSize)) {
        return { url: src, attribution: `${page.title || q} via Wikipedia` };
      }
    }
  } catch {
    /* ignore */
  }
  return null;
}

/**
 * Tier B: Wikimedia Commons bitmap search for open-license photographs & illustrations.
 */
async function findFreeWikimediaPhoto(
  query: string,
  thumbWidth = 960,
  excludeUrls?: Set<string>,
): Promise<{ url: string; attribution: string } | null> {
  const q = extractVisualQuery(query, 4);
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
    iiprop: "url|mime|size",
    iiurlwidth: String(thumbWidth),
  });

  try {
    const res = await fetch(`https://commons.wikimedia.org/w/api.php?${params.toString()}`, {
      headers: { "User-Agent": "PeebeeLearnStudio/1.0 (https://peebee.online)", Accept: "application/json" },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      query?: {
        pages?: Record<
          string,
          {
            title?: string;
            imageinfo?: Array<{ url?: string; thumburl?: string; mime?: string; width?: number }>;
          }
        >;
      };
    };
    for (const page of Object.values(data.query?.pages ?? {})) {
      const info = page.imageinfo?.[0];
      const mime = info?.mime ?? "";
      if (!mime.startsWith("image/") || mime.includes("svg") || mime.includes("tiff") || mime.includes("djvu")) continue;
      const url = info?.thumburl || info?.url;
      if (url && url.startsWith("https://") && !excludeUrls?.has(url)) {
        return { url, attribution: `${(page.title || q).replace(/^File:/i, "")} via Wikimedia Commons` };
      }
    }
  } catch {
    /* ignore */
  }
  return null;
}

/**
 * Fast, zero-cost illustrative thumbnail lookup for individual information cards/tiles.
 * Tries Wikipedia 320px thumbnail first, then Wikimedia Commons 320px bitmap, avoiding duplicates.
 */
export async function findFastTileImage(
  tileText: string,
  courseContext?: string,
  excludeUrls?: Set<string>,
): Promise<string | null> {
  const primaryQuery = extractVisualQuery(tileText, 4);
  const combinedQuery = courseContext ? `${primaryQuery} ${extractVisualQuery(courseContext, 2)}`.trim() : primaryQuery;

  const candidates = [primaryQuery, combinedQuery].filter(Boolean);
  for (const q of candidates) {
    const wp = await findWikipediaLeadPhoto(q, 320, excludeUrls);
    if (wp?.url) return wp.url;
  }
  for (const q of candidates) {
    const wm = await findFreeWikimediaPhoto(q, 320, excludeUrls);
    if (wm?.url) return wm.url;
  }
  return null;
}

export class SwappableImageProvider implements ImageProvider {
  public readonly name: string;
  private readonly override?: (prompt: string) => Promise<{ url: string; providerUsed: string }>;

  constructor(
    provider: string,
    override?: (prompt: string) => Promise<{ url: string; providerUsed: string }>,
  ) {
    this.name = provider;
    this.override = override;
  }

  async generateImage(
    prompt: string,
    context?: { courseId?: string; label?: string },
  ): Promise<{ url: string; providerUsed: string }> {
    if (this.override) return this.override(prompt);
    if (this.name === "disabled") {
      return { url: "", providerUsed: "disabled" };
    }

    const cacheKey = await sha256Hex(`img:v2:${this.name}:${prompt.trim()}`);
    const cached = await findCachedMedia(cacheKey);
    if (cached) {
      return { url: cached.url, providerUsed: cached.providerUsed };
    }

    // Tier 1: AI-generated realistic photography / editorial illustration (Cloudflare FLUX / SDXL)
    if (this.name !== "wikimedia-only") {
      try {
        if ((this.name === "cf-flux-schnell" || this.name === "cf-sdxl") && isAiConfigured()) {
          const ai = getAiBinding();
          const model =
            this.name === "cf-sdxl"
              ? "@cf/stabilityai/stable-diffusion-xl-base-1.0"
              : "@cf/black-forest-labs/flux-1-schnell";
          const out = (await Promise.race([
            ai.run(model, {
              prompt: `${prompt}. Authentic documentary photograph or crisp editorial illustration, natural lighting, high detail, zero text, zero watermarks.`,
              num_steps: 4,
            }),
            new Promise<never>((_, reject) => {
              setTimeout(() => reject(new Error(`Image generation timed out (${model})`)), 18_000);
            }),
          ])) as
            | { image?: string }
            | Uint8Array
            | ArrayBuffer
            | ReadableStream;

          let bytes: Uint8Array | null = null;
          let mimeType = "image/png";

          if (out instanceof Uint8Array) {
            bytes = out;
          } else if (out instanceof ArrayBuffer) {
            bytes = new Uint8Array(out);
          } else if (out && typeof out === "object" && "image" in out && typeof out.image === "string") {
            const bin = atob(out.image);
            bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
            mimeType = "image/jpeg";
          } else if (out && typeof (out as ReadableStream).getReader === "function") {
            bytes = new Uint8Array(await new Response(out as ReadableStream).arrayBuffer());
          }

          if (bytes && bytes.byteLength > 0) {
            const saved = await saveMediaAsset({
              cacheKey,
              kind: "image",
              mimeType,
              bytes,
              providerUsed: this.name,
              courseId: context?.courseId ?? null,
            });
            return { url: saved.url, providerUsed: this.name };
          }
        }
      } catch (err) {
        console.warn(`Learn Studio ImageProvider (${this.name}) failed, falling back to real photo search:`, err);
      }
    }

    // Tier 2: Wikipedia real lead photograph (tries prompt first, then lesson/course label)
    const queries = [prompt, context?.label].filter((q): q is string => Boolean(q && q.trim()));
    for (const q of queries) {
      const wp = await findWikipediaLeadPhoto(q);
      if (wp) {
        return { url: wp.url, providerUsed: "wikipedia" };
      }
    }

    // Tier 3: Wikimedia Commons real bitmap photograph
    for (const q of queries) {
      const wikiPhoto = await findFreeWikimediaPhoto(q);
      if (wikiPhoto) {
        return { url: wikiPhoto.url, providerUsed: "wikimedia" };
      }
    }

    return { url: "", providerUsed: "icon-fallback" };
  }
}
