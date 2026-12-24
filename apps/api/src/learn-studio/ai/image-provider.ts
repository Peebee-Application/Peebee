import type { ImageProvider } from "@peebee/shared";
import { getAiBinding, isAiConfigured } from "../../ai/binding.js";
import {searchMetOpenAccess} from "./met-open-access.js";
import { searchLicensedCommons, safePublicVisualQuery, type LicensedImage } from "./licensed-images.js";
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

async function findFreeWikimediaPhoto(query: string, width = 960, excludeUrls?: Set<string>): Promise<LicensedImage | null> {
  if(!safePublicVisualQuery(query))return null;
  const q = extractVisualQuery(query, 4);
  if (!q) return null;
  const rows = await searchLicensedCommons(q, width);
  return rows.find(row => !excludeUrls?.has(row.url)) ?? null;
}

const artHistory=/\b(?:history|historic|historical|art|painting|artwork|museum|ancient|medieval|renaissance|napoleon|revolution|dynasty|archaeology|empire|sculpture|civilization|civilisation)\b/i;
async function historicalCollectionFallback(query:string,context:string,excluded?:Set<string>){
  if(!artHistory.test(context)||!safePublicVisualQuery(query)||!safePublicVisualQuery(context))return null;
  const terms=extractVisualQuery(query).toLowerCase().split(/\s+/).filter(t=>t.length>=3&&!/^(history|historic|historical|art|museum|ancient)$/.test(t));
  if(!terms.length)return null;
  const rows=await searchMetOpenAccess(extractVisualQuery(query),4);
  return rows.find(row=>!excluded?.has(row.url)&&terms.some(term=>`${row.alt} ${row.creator}`.toLowerCase().includes(term)))??null;
}

/** Only return assets with per-file reuse metadata; Wikipedia lead thumbnails are not a licence. */
export async function findFastTileImage(
  tileText: string, courseContext?: string, excludeUrls?: Set<string>,
): Promise<LicensedImage | null> {
  if(!safePublicVisualQuery(tileText)|| (courseContext&&!safePublicVisualQuery(courseContext)))return null;
  const primary = extractVisualQuery(tileText, 4);
  const combined = courseContext ? `${primary} ${extractVisualQuery(courseContext, 2)}`.trim() : primary;
  for (const q of new Set([primary, combined].filter(Boolean))) {
    const row = await findFreeWikimediaPhoto(q, 320, excludeUrls);
    if (row) return row;
  }
  return historicalCollectionFallback(primary,courseContext??tileText,excludeUrls);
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
  ): Promise<{ url: string; providerUsed: string; source?: LicensedImage }> {
    if (this.override) return this.override(prompt);
    if (this.name === "disabled") {
      return { url: "", providerUsed: "disabled" };
    }

    // Generated illustrations may contain course-specific material; do not reuse
    // their private bytes or prompt fingerprint across unrelated courses.
    const cacheKey = await sha256Hex(`img:v3:${context?.courseId ?? "isolated"}:${this.name}:${prompt.trim()}`);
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

    const queries = [prompt, context?.label].filter((q): q is string => Boolean(q && q.trim()));
    for (const q of queries) {
      const photo = await findFreeWikimediaPhoto(q);
      if (photo) return { url: photo.url, providerUsed: "wikimedia", source: photo };
    }

    const museum=await historicalCollectionFallback(context?.label||prompt,`${context?.label??""} ${prompt}`);
    if(museum)return {url:museum.url,providerUsed:"met-open-access",source:museum};
    return { url: "", providerUsed: "icon-fallback" };
  }
}
