import { Hono } from "hono";
import { z } from "zod";
import type { MediaSearchResult } from "@peebee/shared";
import { requireAuth, resolveOptionalAuth } from "../auth/middleware.js";
import { createLearnAiSuite } from "./ai/index.js";
import { toSpokenNarration } from "./ai/curriculum-fallback.js";
import { LearnStudioError, getCourseDetail } from "./service.js";

const stripHtml = (input: string): string =>
  input
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const isSafeHttpsUrl = (url: string): boolean => {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
};

async function searchWikimediaCommons(query: string, limit = 8): Promise<MediaSearchResult[]> {
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    origin: "*",
    generator: "search",
    gsrsearch: `${query} filetype:bitmap`,
    gsrnamespace: "6",
    gsrlimit: String(Math.min(limit, 12)),
    prop: "imageinfo",
    iiprop: "url|extmetadata|size|mime",
    iiurlwidth: "900",
  });

  try {
    const response = await fetch(`https://commons.wikimedia.org/w/api.php?${params.toString()}`, {
      headers: {
        "User-Agent": "PeebeeStageStudio/1.0 (Educational Learning Engine)",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(7000),
    });
    if (!response.ok) return [];
    const data = (await response.json()) as {
      query?: {
        pages?: Record<
          string,
          {
            pageid: number;
            title?: string;
            imageinfo?: Array<{
              url?: string;
              thumburl?: string;
              mime?: string;
              width?: number;
              height?: number;
              extmetadata?: {
                Artist?: { value?: string };
                LicenseShortName?: { value?: string };
                LicenseUrl?: { value?: string };
                ImageDescription?: { value?: string };
              };
            }>;
          }
        >;
      };
    };

    const pages = Object.values(data.query?.pages ?? {});
    const results: MediaSearchResult[] = [];

    for (const page of pages) {
      const info = page.imageinfo?.[0];
      if (!info) continue;
      const mime = info.mime ?? "";
      if (!mime.startsWith("image/") || mime.includes("tiff") || mime.includes("djvu")) continue;
      const imageUrl = info.thumburl || info.url;
      if (!imageUrl || !isSafeHttpsUrl(imageUrl)) continue;

      const meta = info.extmetadata ?? {};
      const photographer = stripHtml(meta.Artist?.value || "Wikimedia Commons Contributor").slice(0, 80);
      const license = stripHtml(meta.LicenseShortName?.value || "CC / Public Domain").slice(0, 40);
      const licenseUrl =
        meta.LicenseUrl?.value && isSafeHttpsUrl(meta.LicenseUrl.value)
          ? meta.LicenseUrl.value
          : "https://commons.wikimedia.org";
      const cleanTitle = (page.title || query)
        .replace(/^File:/i, "")
        .replace(/\.[a-z0-9]+$/i, "")
        .replace(/_/g, " ");
      const desc = stripHtml(meta.ImageDescription?.value || cleanTitle).slice(0, 140);

      results.push({
        id: `wiki-${page.pageid}`,
        url: imageUrl,
        thumbUrl: imageUrl,
        alt: desc || cleanTitle,
        sourceProvider: "wikimedia",
        photographer,
        license,
        licenseUrl,
        attribution: `${cleanTitle} — ${photographer} via Wikimedia Commons (${license})`,
        width: info.width,
        height: info.height,
      });
    }
    return results;
  } catch {
    return [];
  }
}

async function searchOpenverse(query: string, limit = 6): Promise<MediaSearchResult[]> {
  const params = new URLSearchParams({
    q: query,
    page_size: String(Math.min(limit, 10)),
    license_type: "commercial,modification",
  });

  try {
    const response = await fetch(`https://api.openverse.org/v1/images/?${params.toString()}`, {
      headers: {
        "User-Agent": "PeebeeStageStudio/1.0 (Educational Learning Engine)",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(6500),
    });
    if (!response.ok) return [];
    const data = (await response.json()) as {
      results?: Array<{
        id: string;
        title?: string;
        url?: string;
        thumbnail?: string;
        creator?: string;
        license?: string;
        license_version?: string;
        license_url?: string;
        width?: number;
        height?: number;
      }>;
    };

    const results: MediaSearchResult[] = [];
    for (const item of data.results ?? []) {
      const displayUrl = item.thumbnail || item.url;
      if (!displayUrl || !isSafeHttpsUrl(displayUrl)) continue;
      const photographer = (item.creator || "Openverse Creator").slice(0, 80);
      const license = item.license
        ? `CC ${item.license.toUpperCase()} ${item.license_version ?? ""}`.trim()
        : "Open License";
      const licenseUrl =
        item.license_url && isSafeHttpsUrl(item.license_url)
          ? item.license_url
          : "https://openverse.org";
      const alt = (item.title || query).slice(0, 140);

      results.push({
        id: `ov-${item.id}`,
        url: displayUrl,
        thumbUrl: item.thumbnail && isSafeHttpsUrl(item.thumbnail) ? item.thumbnail : displayUrl,
        alt,
        sourceProvider: "openverse",
        photographer,
        license,
        licenseUrl,
        attribution: `${alt} — ${photographer} via Openverse (${license})`,
        width: item.width,
        height: item.height,
      });
    }
    return results;
  } catch {
    return [];
  }
}

const STYLE_GUARDRAILS: Record<string, string> = {
  "Realistic Photo":
    "Photorealistic documentary photograph, natural daylight, authentic setting, crisp focus, high contrast, no embedded text, no watermarks",
  "Medical Illustration":
    "Clean modern flat-shaded medical textbook illustration, clear anatomical focus, high contrast, educational clarity, no embedded text, no labels, no watermarks",
  "Flat Educational Vector":
    "Clean contemporary vector educational illustration, balanced geometric composition, vibrant emerald and amber accents, no embedded text, no watermarks",
  "East African Setting":
    "Warm authentic East African community scene, natural golden daylight, respectful everyday realism, crisp subject centered, no embedded text, no watermarks",
};

function condensePhrase(text: string, maxChars: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxChars) return clean;
  const cut = clean.slice(0, maxChars - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > maxChars * 0.55 ? cut.slice(0, lastSpace) : cut).trim()}…`;
}

function buildCaptionsFromScript(
  script: string,
  itemCount: number,
): Array<{ id: string; text: string; highlightIndex: number | null; estSeconds: number }> {
  const clean = toSpokenNarration(script);
  const sentences = clean
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length === 0) {
    return [{ id: "cue-1", text: "Review the key points on this slide.", highlightIndex: null, estSeconds: 4 }];
  }

  return sentences.slice(0, 6).map((sentence, idx) => {
    const words = sentence.split(/\s+/).length;
    const estSeconds = Math.max(3, Math.min(8, Math.round(words / 2.6)));
    let highlightIndex: number | null = null;
    if (itemCount > 0 && idx > 0 && idx <= itemCount) {
      highlightIndex = idx - 1;
    }
    return {
      id: `cue-${idx + 1}`,
      text: sentence,
      highlightIndex,
      estSeconds,
    };
  });
}

export const learnStageRoutes = new Hono();

/**
 * 1. Federated Free Stock & Open-License Search (Wikimedia Commons + Openverse)
 * Zero API key required; returns normalized attribution metadata for Stage 11.
 */
learnStageRoutes.get("/media/search", async (c) => {
  const rawQuery = (c.req.query("q") || "").trim();
  const provider = (c.req.query("provider") || "all").trim();

  if (!rawQuery || rawQuery.length > 120) {
    return c.json({ error: "invalid_query", message: "Provide a search query between 1 and 120 characters." }, 400);
  }

  const [wiki, openverse] = await Promise.all([
    provider === "openverse" ? Promise.resolve([]) : searchWikimediaCommons(rawQuery, 8),
    provider === "wikimedia" ? Promise.resolve([]) : searchOpenverse(rawQuery, 6),
  ]);

  const combined: MediaSearchResult[] = [];
  const maxLen = Math.max(wiki.length, openverse.length);
  for (let i = 0; i < maxLen; i++) {
    if (wiki[i]) combined.push(wiki[i]);
    if (openverse[i]) combined.push(openverse[i]);
  }

  return c.json({
    query: rawQuery,
    results: combined.slice(0, 12),
    providersUsed: [
      ...(wiki.length > 0 ? ["wikimedia"] : []),
      ...(openverse.length > 0 ? ["openverse"] : []),
    ],
  });
});

/**
 * 2. Zero-login Interactive Course Trailer / Preview Endpoint
 */
learnStageRoutes.get("/preview/:id", async (c) => {
  const user = await resolveOptionalAuth(c);
  const idOrSlug = c.req.param("id");
  const isSlug = !idOrSlug.startsWith("lcrs_");
  let course;
  try {
    course = await getCourseDetail(idOrSlug, user?.sub ?? null, isSlug, user?.role ?? null);
  } catch (err) {
    if (err instanceof LearnStudioError && err.code === "narration_incomplete") {
      throw err;
    }
    course = await getCourseDetail(idOrSlug, user?.sub ?? null, !isSlug, user?.role ?? null);
  }
  const isTrailer = !course.hasAccess;
  return c.json({ course, isTrailer });
});

/**
 * 3. Guided AI Image Generation (FLUX.1 [schnell] / configured ImageProvider -> R2)
 */
const mediaGenerateSchema = z.object({
  prompt: z.string().trim().min(3).max(400),
  style: z.string().trim().max(80).default("Realistic Photo"),
  courseId: z.string().trim().max(100).optional(),
  slideTag: z.string().trim().max(100).optional(),
  count: z.number().int().min(1).max(2).default(2),
});

learnStageRoutes.post("/media/generate", requireAuth, async (c) => {
  const parsed = mediaGenerateSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "invalid_body", message: parsed.error.issues[0]?.message ?? "Invalid prompt." }, 400);
  }

  const { prompt, style, courseId, count } = parsed.data;
  const styleCue = STYLE_GUARDRAILS[style] || STYLE_GUARDRAILS["Realistic Photo"];
  const guardedPrompt = `${prompt}. ${styleCue}.`;

  const ai = await createLearnAiSuite(courseId || "stage-media");
  const variants = Array.from({ length: count }, (_, idx) =>
    idx === 0 ? guardedPrompt : `${prompt}, alternate editorial framing. ${styleCue}.`,
  );

  const generated = await Promise.all(
    variants.map(async (variantPrompt, idx) => {
      const img = await ai.image.generateImage(variantPrompt);
      return {
        id: `ai-${Date.now()}-${idx}`,
        url: img.url,
        thumbUrl: img.url,
        alt: `${prompt} (${style})`,
        sourceProvider: "flux-schnell" as const,
        attribution: `AI Visual (${img.providerUsed}) — ${style}`,
        promptUsed: variantPrompt,
        providerUsed: img.providerUsed,
      };
    }),
  );

  return c.json({
    options: generated.map(({ providerUsed: _p, ...rest }) => rest),
    providerUsed: generated[0]?.providerUsed ?? ai.config.imageProvider,
  });
});

/**
 * 4. Auto-Condense Slide Text (moves verbose on-screen copy into audioScript & synced captions)
 */
const condenseSchema = z.object({
  title: z.string().max(300),
  subtitle: z.string().max(600).optional(),
  items: z
    .array(
      z.object({
        id: z.string(),
        title: z.string(),
        subtitle: z.string().optional(),
        badge: z.string().optional(),
        variant: z.enum(["neutral", "positive", "negative"]).optional(),
        meta: z.string().optional(),
        icon: z.any().optional(),
      }),
    )
    .optional(),
  audioScript: z.string().max(6000).optional(),
  captions: z
    .array(
      z.object({
        id: z.string(),
        text: z.string(),
        highlightIndex: z.number().nullable(),
        hotspotIndex: z.number().nullable().optional(),
        estSeconds: z.number(),
      }),
    )
    .optional(),
});

learnStageRoutes.post("/ai/condense-slide", requireAuth, async (c) => {
  const parsed = condenseSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "invalid_body", message: "Invalid slide content to condense." }, 400);
  }

  const { title, subtitle = "", items = [], audioScript = "" } = parsed.data;

  // Move any overflow text cleanly into spoken narration so zero-scroll card budgets hold
  const overflowParts: string[] = [];
  if (title.length > 55) overflowParts.push(title);
  if (subtitle.length > 90) overflowParts.push(subtitle);
  for (const item of items) {
    if (item.title.length > 42 || (item.subtitle?.length ?? 0) > 85) {
      overflowParts.push(`${item.title}. ${item.subtitle ?? ""}`.trim());
    }
  }

  const mergedScript = toSpokenNarration(
    [audioScript, ...overflowParts].filter(Boolean).join(" "),
  );

  const condensedItems = items.map((item) => ({
    ...item,
    title: condensePhrase(item.title, 40),
    ...(item.subtitle ? { subtitle: condensePhrase(item.subtitle, 80) } : {}),
  }));

  const captions = buildCaptionsFromScript(mergedScript || `${title}. ${subtitle}`, condensedItems.length);

  return c.json({
    title: condensePhrase(title, 52),
    subtitle: condensePhrase(subtitle, 88),
    items: condensedItems,
    audioScript: mergedScript || `${title}. ${subtitle}`.trim(),
    captions,
    source: "heuristic" as const,
  });
});
