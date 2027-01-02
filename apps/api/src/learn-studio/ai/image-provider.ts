import type { ImageMode, ImageProvider, MediaAttribution } from "@peebee/shared";
import { executeImageProvider } from "../image-providers/index.js";
import {searchMetOpenAccess} from "./met-open-access.js";
import { searchLicensedCommons, safePublicVisualQuery, type LicensedImage } from "./licensed-images.js";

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
    context?: {
      courseId?: string;
      label?: string;
      mode?: ImageMode;
      providerId?: string;
      model?: string;
      isPaidUser?: boolean;
      userId?: string;
    },
  ): Promise<{ url: string; providerUsed: string; source?: LicensedImage; attribution?: MediaAttribution | null }> {
    if (this.override) return this.override(prompt);
    if (this.name === "disabled") {
      return { url: "", providerUsed: "disabled", attribution: null };
    }

    const mode: ImageMode =
      context?.mode ?? (this.name === "wikimedia-only" ? "archival" : "ai");
    const providerId =
      context?.providerId ??
      (this.name === "wikimedia-only" ? "wikimedia_commons" : undefined);

    const res = await executeImageProvider(prompt, {
      mode,
      providerId,
      model: context?.model,
      courseId: context?.courseId,
      label: context?.label,
      isPaidUser: context?.isPaidUser,
      userId: context?.userId,
    });

    if (res.url) {
      return {
        url: res.url,
        providerUsed: res.providerUsed,
        attribution: res.attribution,
      };
    }

    const queries = [prompt, context?.label].filter((q): q is string => Boolean(q && q.trim()));
    for (const q of queries) {
      const photo = await findFreeWikimediaPhoto(q);
      if (photo) return { url: photo.url, providerUsed: "wikimedia", source: photo };
    }

    const museum=await historicalCollectionFallback(context?.label||prompt,`${context?.label??""} ${prompt}`);
    if(museum)return {url:museum.url,providerUsed:"met-open-access",source:museum};
    return { url: "", providerUsed: "icon-fallback", attribution: null };
  }
}
