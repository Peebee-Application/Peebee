import { Hono } from "hono";
import { z } from "zod";
import type { MediaSearchResult } from "@peebee/shared";
import { requireAuth, resolveOptionalAuth } from "../auth/middleware.js";
import {searchMetOpenAccess} from "./ai/met-open-access.js";
import {requireProviderStudioAccess,isCourseStaff,getNumSetting} from "./entitlements.js";
import {consume,tooManyRequests} from "../lib/ratelimit.js";
import { searchLicensedCommons,safePublicVisualQuery } from "./ai/licensed-images.js";
import { createLearnAiSuite } from "./ai/index.js";
import { toSpokenNarration } from "./ai/curriculum-fallback.js";
import { LearnStudioError, getCourseDetail,oneRow } from "./service.js";

async function searchWikimediaCommons(query: string, limit = 8): Promise<MediaSearchResult[]> {
  return (await searchLicensedCommons(query, 900, limit)).map(asset => ({
    id: asset.id, url: asset.url, thumbUrl: asset.url, alt: asset.alt, sourceProvider: "wikimedia",
    photographer: asset.creator, license: asset.license, licenseUrl: asset.licenseUrl,
    attribution: asset.attribution, width: asset.width, height: asset.height,
  }));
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
learnStageRoutes.get("/media/search",requireAuth,async c=>{
  const user=c.get("user");await requireProviderStudioAccess(user);
  const rawQuery=(c.req.query("q")||"").trim(),provider=(c.req.query("provider")||"all").trim();
  if(!rawQuery||rawQuery.length>120||!safePublicVisualQuery(rawQuery))return c.json({error:"invalid_query",message:"Use a public educational subject, without personal information."},400);
  if(!["all","wikimedia","met-open-access","openverse"].includes(provider))return c.json({error:"invalid_provider",message:"Choose an available open image collection."},400);
  const quota=await consume(`learn-visual-search:${user.sub}`,Math.max(1,Math.min(500,Math.floor(await getNumSetting("learn_studio_visual_search_per_day",80)))),86400);
  if(!quota.allowed)return tooManyRequests(c,quota,"Daily licensed image search limit reached.");
  const [wiki,met]=await Promise.all([
    provider==="all"||provider==="wikimedia"?searchWikimediaCommons(rawQuery,8):Promise.resolve([]),
    provider==="all"||provider==="met-open-access"?searchMetOpenAccess(rawQuery,4):Promise.resolve([]),
  ]);
  const records:MediaSearchResult[]=met.map(asset=>({id:asset.id,url:asset.url,thumbUrl:asset.url,alt:asset.alt,sourceProvider:"met-open-access",photographer:asset.creator,license:asset.license,licenseUrl:asset.licenseUrl,attribution:asset.attribution}));
  return c.json({query:rawQuery,results:[...wiki,...records].slice(0,12),providersUsed:[...(wiki.length?["wikimedia"]:[]),...(records.length?["met-open-access"]:[])]});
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
  const user=c.get("user");await requireProviderStudioAccess(user);
  if(!courseId||!safePublicVisualQuery(prompt))return c.json({error:"invalid_prompt",message:"Choose a professional course and use a public educational prompt without personal information."},400);
  const course=await oneRow("SELECT * FROM learn_courses WHERE id=?",[courseId]);
  if(!course||String(course.origin_mode||"explorer")==="explorer"||!(await isCourseStaff(course,user.sub,user.role==="admin")))return c.json({error:"course_not_found",message:"Select an authorised Provider Studio course."},404);
  const limit=Math.max(0,Math.min(200,Math.floor(await getNumSetting("learn_studio_open_images_per_day",25))));
  if(!limit)return c.json({error:"image_generation_disabled",message:"Image generation is disabled. Search licensed originals instead."},403);
  for(let i=0;i<count;i++){
    const quota=await consume(`learn-open-img:${user.sub}`,limit,86400);
    if(!quota.allowed)return tooManyRequests(c,quota,"Daily open visual generation quota reached.");
  }
  const styleCue = STYLE_GUARDRAILS[style] || STYLE_GUARDRAILS["Realistic Photo"];
  const guardedPrompt = `${prompt}. ${styleCue}.`;

  const ai = await createLearnAiSuite(courseId || "stage-media");
  const variants = Array.from({ length: count }, (_, idx) =>
    idx === 0 ? guardedPrompt : `${prompt}, alternate editorial framing. ${styleCue}.`,
  );

  const generated = await Promise.all(
    variants.map(async (variantPrompt, idx) => {
      const img = await ai.image.generateImage(variantPrompt,{courseId,label:prompt});
      return {
        id: `ai-${Date.now()}-${idx}`,
        url: img.url,
        thumbUrl: img.url,
        alt: `${prompt} (${style})`,
        sourceProvider: img.source?.id.startsWith("met-")?"met-open-access" as const:img.source?"wikimedia" as const:"flux-schnell" as const,
        attribution: img.source?.attribution??`AI illustration (${img.providerUsed}) — ${style}`,
        licenseUrl:img.source?.licenseUrl,
        promptUsed: variantPrompt,
        providerUsed: img.providerUsed,
      };
    }),
  );

  return c.json({
    options: generated.filter(img=>Boolean(img.url)).map(({ providerUsed: _p, ...rest }) => rest),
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
  await requireProviderStudioAccess(c.get("user"));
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
