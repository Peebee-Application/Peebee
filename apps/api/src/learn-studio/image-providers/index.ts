import type { ImageMode, ImageProviderInfo, MediaAttribution } from "@peebee/shared";
import { consume } from "../../lib/ratelimit.js";
import { bflFluxAdapter } from "./bfl-flux.js";
import { cloudflareAiAdapter } from "./cloudflare-ai.js";
import {
  getImageProviderKeyDecrypted,
  getLearnStudioImageConfig,
  isImageProviderConfigured,
} from "./config.js";
import { europeanaAdapter } from "./europeana.js";
import { falAiAdapter } from "./fal-ai.js";
import { geminiNanoBananaAdapter } from "./gemini-nano-banana.js";
import { locChroniclingAmericaAdapter } from "./loc-chronicling-america.js";
import { metOpenAccessAdapter } from "./met-open-access.js";
import { nasaImagesAdapter } from "./nasa-images.js";
import { openaiGptImageAdapter } from "./openai-gpt-image.js";
import { openverseAdapter } from "./openverse.js";
import { pexelsAdapter } from "./pexels.js";
import { pixabayAdapter } from "./pixabay.js";
import { mirrorImageToR2 } from "./r2-mirror.js";
import { recraftAdapter } from "./recraft.js";
import { runwareFreeAdapter } from "./runware-free.js";
import { runwarePaidAdapter } from "./runware-paid.js";
import { smithsonianAdapter } from "./smithsonian.js";
import {
  IMAGE_PROVIDER_BY_ID,
  IMAGE_PROVIDER_REGISTRY,
  type ImageProviderAdapter,
  type ImageProviderId,
} from "./types.js";
import { unsplashAdapter } from "./unsplash.js";
import { wikimediaCommonsAdapter } from "./wikimedia-commons.js";

export * from "./types.js";
export * from "./config.js";
export { mirrorImageToR2 } from "./r2-mirror.js";

export const IMAGE_ADAPTERS: Record<ImageProviderId, ImageProviderAdapter> = {
  // Stock
  pixabay: pixabayAdapter,
  pexels: pexelsAdapter,
  unsplash: unsplashAdapter,
  // Historical & Archival
  openverse: openverseAdapter,
  wikimedia_commons: wikimediaCommonsAdapter,
  loc_chronicling_america: locChroniclingAmericaAdapter,
  europeana: europeanaAdapter,
  smithsonian: smithsonianAdapter,
  nasa_images: nasaImagesAdapter,
  met_open_access: metOpenAccessAdapter,
  // AI Free
  cloudflare_ai: cloudflareAiAdapter,
  runware_free: runwareFreeAdapter,
  // AI Paid
  gemini_nano_banana: geminiNanoBananaAdapter,
  openai_gpt_image: openaiGptImageAdapter,
  bfl_flux: bflFluxAdapter,
  recraft: recraftAdapter,
  fal_ai: falAiAdapter,
  runware_paid: runwarePaidAdapter,
};

/**
 * Returns only Admin-enabled, configured providers tagged with category and whether the
 * caller's tier (Free vs. Paid/Pro) is allowed to execute them.
 */
export async function listAvailableImageProviders(isPaidUser: boolean): Promise<{
  providers: ImageProviderInfo[];
  defaults: { stock: string; archival: string; ai_free: string; ai_paid: string };
  userTier: "free" | "paid";
}> {
  const cfg = await getLearnStudioImageConfig();
  const providers: ImageProviderInfo[] = [];

  for (const spec of IMAGE_PROVIDER_REGISTRY) {
    if (!cfg.enabled[spec.id]) continue;
    const configured = await isImageProviderConfigured(spec.id);
    if (!configured) continue;

    const isDefault =
      (spec.category === "stock" && cfg.defaults.stock === spec.id) ||
      (spec.category === "archival" && cfg.defaults.archival === spec.id) ||
      (spec.category === "ai_free" && cfg.defaults.ai_free === spec.id) ||
      (spec.category === "ai_paid" && cfg.defaults.ai_paid === spec.id);

    providers.push({
      id: spec.id,
      label: spec.label,
      category: spec.category,
      mode: spec.mode,
      defaultModel: spec.defaultModel,
      models: [...spec.models],
      description: spec.description,
      keyless: spec.keyless,
      hotlinkOnly: spec.hotlinkOnly,
      isDefault,
      allowed_for_user: spec.category !== "ai_paid" || isPaidUser,
      supportsAsync: spec.supportsAsync,
      note: spec.note,
    });
  }

  return {
    providers,
    defaults: { ...cfg.defaults },
    userTier: isPaidUser ? "paid" : "free",
  };
}

/**
 * Computes the safe automatic fallback waterfall for a requested mode & provider:
 * - AI Mode: Selected AI Provider -> Default Free AI (cloudflare_ai) -> Default Stock (pixabay)
 * - Archival Mode: Selected Archival Provider -> openverse -> wikimedia_commons -> Default Stock (pixabay)
 * - Stock Mode: Selected Stock Provider -> Default Stock (pixabay) -> openverse -> wikimedia_commons
 */
export function buildFallbackWaterfall(
  mode: ImageMode,
  requestedProviderId: ImageProviderId | undefined,
  defaults: {
    stock: ImageProviderId;
    archival: ImageProviderId;
    ai_free: ImageProviderId;
    ai_paid: ImageProviderId;
  },
  isPaidUser: boolean,
): ImageProviderId[] {
  const chain: ImageProviderId[] = [];
  const pushUnique = (id: ImageProviderId | undefined) => {
    if (!id) return;
    const spec = IMAGE_PROVIDER_BY_ID.get(id);
    if (!spec) return;
    if (spec.category === "ai_paid" && !isPaidUser) return;
    if (!chain.includes(id)) chain.push(id);
  };

  if (mode === "ai") {
    pushUnique(requestedProviderId);
    pushUnique(defaults.ai_free);
    pushUnique("cloudflare_ai");
    pushUnique(defaults.stock);
    pushUnique("pixabay");
    pushUnique("openverse");
    pushUnique("wikimedia_commons");
  } else if (mode === "archival") {
    pushUnique(requestedProviderId);
    pushUnique(defaults.archival);
    pushUnique("openverse");
    pushUnique("wikimedia_commons");
    pushUnique(defaults.stock);
    pushUnique("pixabay");
  } else {
    pushUnique(requestedProviderId);
    pushUnique(defaults.stock);
    pushUnique("pixabay");
    pushUnique("openverse");
    pushUnique("wikimedia_commons");
  }

  return chain;
}

export type ResolvedMediaResult = {
  url: string;
  providerUsed: string;
  modelUsed?: string;
  attribution: MediaAttribution | null;
  mirrored: boolean;
  asyncJobId?: string;
  downgraded?: boolean;
};

/**
 * Executes an image generation or stock/archival search using the unified adapter registry,
 * enforcing server-side tier gating, daily generation caps, immediate R2 mirroring,
 * and automatic fallback waterfall.
 */
export async function executeImageProvider(
  prompt: string,
  opts: {
    mode?: ImageMode;
    providerId?: string;
    model?: string;
    courseId?: string;
    label?: string;
    userId?: string;
    isPaidUser?: boolean;
    excludeUrls?: Set<string>;
  } = {},
): Promise<ResolvedMediaResult> {
  const cfg = await getLearnStudioImageConfig();
  const isPaidUser = Boolean(opts.isPaidUser);
  const mode: ImageMode = opts.mode || "ai";

  let requestedId = opts.providerId as ImageProviderId | undefined;
  let downgraded = false;

  // Server-side tier enforcement: never trust client selection for Paid AI providers.
  if (requestedId) {
    const spec = IMAGE_PROVIDER_BY_ID.get(requestedId);
    if (!spec || !cfg.enabled[requestedId]) {
      requestedId = undefined;
    } else if (spec.category === "ai_paid" && !isPaidUser) {
      requestedId = cfg.defaults.ai_free;
      downgraded = true;
    }
  }

  // Enforce daily caps for AI mode generation (non-blocking downgrade to Stock on cap hit).
  let aiAllowedByCap = true;
  if (mode === "ai" && opts.userId) {
    const userLimit = isPaidUser ? cfg.caps.paidUserDaily : cfg.caps.freeUserDaily;
    const [userQuota, globalQuota] = await Promise.all([
      userLimit > 0
        ? consume(`learn-img-user:${opts.userId}`, userLimit, 86_400)
        : Promise.resolve({ allowed: true }),
      cfg.caps.globalDailyAi > 0
        ? consume("learn-img-global-ai", cfg.caps.globalDailyAi, 86_400)
        : Promise.resolve({ allowed: true }),
    ]);
    if (!userQuota.allowed || !globalQuota.allowed) {
      aiAllowedByCap = false;
    }
  }

  const effectiveMode: ImageMode = mode === "ai" && !aiAllowedByCap ? "stock" : mode;
  const waterfall = buildFallbackWaterfall(
    effectiveMode,
    aiAllowedByCap ? requestedId : undefined,
    cfg.defaults,
    isPaidUser,
  );

  const queries = [prompt, opts.label].filter((q): q is string => Boolean(q && q.trim()));

  for (const candidateId of waterfall) {
    const spec = IMAGE_PROVIDER_BY_ID.get(candidateId);
    const adapter = IMAGE_ADAPTERS[candidateId];
    if (!spec || !adapter) continue;
    // Only skip disabled non-keyless providers or providers missing required API keys;
    // always keep keyless openverse / wikimedia_commons as last-resort safety net.
    const isLastResort = candidateId === "openverse" || candidateId === "wikimedia_commons";
    if (!cfg.enabled[candidateId] && !isLastResort) continue;

    const apiKey = await getImageProviderKeyDecrypted(candidateId);
    if (!spec.keyless && !spec.nativeBinding && !apiKey) continue;

    try {
      const callOpts = {
        apiKey,
        model: candidateId === requestedId ? opts.model : spec.defaultModel,
        courseId: opts.courseId,
        label: opts.label,
        excludeUrls: opts.excludeUrls,
      };

      const payload = adapter.generate
        ? await adapter.generate(prompt, callOpts)
        : adapter.searchMedia
          ? await (async () => {
              for (const q of queries) {
                const hit = await adapter.searchMedia!(q, callOpts);
                if (hit) return hit;
              }
              return null;
            })()
          : null;

      if (!payload) continue;
      if (payload.asyncJobId && !payload.bytes && !payload.remoteUrl) {
        return {
          url: "",
          providerUsed: payload.providerUsed,
          modelUsed: payload.modelUsed,
          attribution: payload.attribution ?? null,
          mirrored: false,
          asyncJobId: payload.asyncJobId,
          downgraded,
        };
      }

      const mirrored = await mirrorImageToR2(payload, {
        cacheKeySeed: `${candidateId}:${payload.modelUsed || spec.defaultModel}:${prompt.trim()}`,
        courseId: opts.courseId,
        ownerId: opts.userId,
      });

      return {
        url: mirrored.url,
        providerUsed: mirrored.providerUsed,
        modelUsed: payload.modelUsed,
        attribution: payload.attribution ?? null,
        mirrored: mirrored.mirrored,
        downgraded,
      };
    } catch (err) {
      console.warn(`Learn Studio image provider (${candidateId}) failed, trying next fallback:`, err);
    }
  }

  return {
    url: "",
    providerUsed: "icon-fallback",
    attribution: null,
    mirrored: false,
    downgraded,
  };
}

export async function testImageProviderConnection(
  providerId: ImageProviderId,
  overrideKey?: string | null,
): Promise<{ ok: boolean; detail: string }> {
  const adapter = IMAGE_ADAPTERS[providerId];
  const spec = IMAGE_PROVIDER_BY_ID.get(providerId);
  if (!adapter || !spec) {
    return { ok: false, detail: `Unknown image provider: ${providerId}` };
  }
  const key =
    overrideKey && overrideKey.trim().length > 0
      ? overrideKey.trim()
      : await getImageProviderKeyDecrypted(providerId);
  return adapter.testConnection(key);
}
