import { getSetting, setSetting } from "../lib/settings.js";
import { VIDEO_ADAPTERS } from "../video/adapters/index.js";
import { hasRequiredFields, loadCredentials, PLATFORM } from "../video/credentials.js";
import { VideoProviderError } from "../video/types.js";

export type LearnMediaProvider = "cloudinary" | "cloudflare_stream";
export type PaidCourseProviderOverride = "use_active" | "cloudflare_stream" | "cloudinary_authenticated";
export type FallbackMediaProvider = "none" | "cloudinary" | "cloudflare_stream";

export type LearnMediaSettings = {
  activeMediaProvider: LearnMediaProvider;
  paidCourseProviderOverride: PaidCourseProviderOverride;
  fallbackProvider: FallbackMediaProvider;
  allowYoutubeCuration: boolean;
  maxVideoMinutesPerJob: number;
};

export const LEARN_MEDIA_SETTING_KEYS = {
  activeMediaProvider: "active_media_provider",
  paidCourseProviderOverride: "paid_course_provider_override",
  fallbackProvider: "fallback_provider",
  allowYoutubeCuration: "allow_youtube_curation",
  maxVideoMinutesPerJob: "max_video_minutes_per_job",
} as const;

export const DEFAULT_LEARN_MEDIA_SETTINGS: LearnMediaSettings = {
  activeMediaProvider: "cloudinary",
  paidCourseProviderOverride: "use_active",
  fallbackProvider: "none",
  allowYoutubeCuration: false,
  maxVideoMinutesPerJob: 120,
};

function parseMediaProvider(raw: string | null | undefined, fallback: LearnMediaProvider): LearnMediaProvider {
  return raw === "cloudflare_stream" || raw === "cloudinary" ? raw : fallback;
}

function parsePaidOverride(raw: string | null | undefined, fallback: PaidCourseProviderOverride): PaidCourseProviderOverride {
  return raw === "cloudflare_stream" || raw === "cloudinary_authenticated" || raw === "use_active" ? raw : fallback;
}

function parseFallback(raw: string | null | undefined, fallback: FallbackMediaProvider): FallbackMediaProvider {
  return raw === "cloudinary" || raw === "cloudflare_stream" || raw === "none" ? raw : fallback;
}

export function clampMaxVideoMinutes(raw: unknown, fallback = DEFAULT_LEARN_MEDIA_SETTINGS.maxVideoMinutesPerJob): number {
  const num = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  if (!Number.isFinite(num)) return fallback;
  return Math.max(5, Math.min(240, Math.round(num)));
}

export async function getLearnMediaSettings(): Promise<LearnMediaSettings> {
  const [activeRaw, paidRaw, fallbackRaw, ytRaw, maxMinRaw] = await Promise.all([
    getSetting(LEARN_MEDIA_SETTING_KEYS.activeMediaProvider),
    getSetting(LEARN_MEDIA_SETTING_KEYS.paidCourseProviderOverride),
    getSetting(LEARN_MEDIA_SETTING_KEYS.fallbackProvider),
    getSetting(LEARN_MEDIA_SETTING_KEYS.allowYoutubeCuration),
    getSetting(LEARN_MEDIA_SETTING_KEYS.maxVideoMinutesPerJob),
  ]);
  const d = DEFAULT_LEARN_MEDIA_SETTINGS;
  return {
    activeMediaProvider: parseMediaProvider(activeRaw, d.activeMediaProvider),
    paidCourseProviderOverride: parsePaidOverride(paidRaw, d.paidCourseProviderOverride),
    fallbackProvider: parseFallback(fallbackRaw, d.fallbackProvider),
    allowYoutubeCuration: ytRaw === "true" || ytRaw === "1",
    maxVideoMinutesPerJob: clampMaxVideoMinutes(maxMinRaw, d.maxVideoMinutesPerJob),
  };
}

export async function saveLearnMediaSettings(
  patch: Partial<LearnMediaSettings>,
): Promise<{ before: LearnMediaSettings; after: LearnMediaSettings }> {
  const before = await getLearnMediaSettings();
  const after: LearnMediaSettings = {
    activeMediaProvider: patch.activeMediaProvider
      ? parseMediaProvider(patch.activeMediaProvider, before.activeMediaProvider)
      : before.activeMediaProvider,
    paidCourseProviderOverride: patch.paidCourseProviderOverride
      ? parsePaidOverride(patch.paidCourseProviderOverride, before.paidCourseProviderOverride)
      : before.paidCourseProviderOverride,
    fallbackProvider: patch.fallbackProvider
      ? parseFallback(patch.fallbackProvider, before.fallbackProvider)
      : before.fallbackProvider,
    allowYoutubeCuration:
      typeof patch.allowYoutubeCuration === "boolean" ? patch.allowYoutubeCuration : before.allowYoutubeCuration,
    maxVideoMinutesPerJob:
      patch.maxVideoMinutesPerJob !== undefined
        ? clampMaxVideoMinutes(patch.maxVideoMinutesPerJob, before.maxVideoMinutesPerJob)
        : before.maxVideoMinutesPerJob,
  };

  await Promise.all([
    setSetting(LEARN_MEDIA_SETTING_KEYS.activeMediaProvider, after.activeMediaProvider),
    setSetting(LEARN_MEDIA_SETTING_KEYS.paidCourseProviderOverride, after.paidCourseProviderOverride),
    setSetting(LEARN_MEDIA_SETTING_KEYS.fallbackProvider, after.fallbackProvider),
    setSetting(LEARN_MEDIA_SETTING_KEYS.allowYoutubeCuration, after.allowYoutubeCuration ? "true" : "false"),
    setSetting(LEARN_MEDIA_SETTING_KEYS.maxVideoMinutesPerJob, String(after.maxVideoMinutesPerJob)),
  ]);

  return { before, after };
}

export type ResolvedUploadTarget = {
  provider: LearnMediaProvider;
  accessMode: "public" | "signed_private";
  usedFallback: boolean;
};

/**
 * Pure routing helper (easy to unit-test): determines primary + fallback provider
 * and access mode for a new upload session at time T.
 */
export function selectUploadPlan(
  settings: LearnMediaSettings,
  input: { isPaidCourse: boolean; protectedPlayback?: boolean },
): {
  primary: { provider: LearnMediaProvider; accessMode: "public" | "signed_private" };
  fallback: LearnMediaProvider | null;
} {
  let provider: LearnMediaProvider = settings.activeMediaProvider;
  let accessMode: "public" | "signed_private" = input.protectedPlayback || input.isPaidCourse ? "signed_private" : "public";

  if (input.isPaidCourse && settings.paidCourseProviderOverride !== "use_active") {
    if (settings.paidCourseProviderOverride === "cloudflare_stream") {
      provider = "cloudflare_stream";
      accessMode = "signed_private";
    } else if (settings.paidCourseProviderOverride === "cloudinary_authenticated") {
      provider = "cloudinary";
      accessMode = "signed_private";
    }
  }

  const fallback =
    settings.fallbackProvider !== "none" && settings.fallbackProvider !== provider
      ? settings.fallbackProvider
      : null;

  return { primary: { provider, accessMode }, fallback };
}

/**
 * Resolves the live upload destination at time T, checking saved platform credentials
 * and honoring `fallback_provider` when the primary provider lacks keys.
 */
export async function resolveUploadProvider(input: {
  isPaidCourse: boolean;
  protectedPlayback?: boolean;
}): Promise<ResolvedUploadTarget & { creds: Record<string, string> }> {
  const settings = await getLearnMediaSettings();
  const plan = selectUploadPlan(settings, input);

  const primaryCreds = await loadCredentials(PLATFORM, plan.primary.provider);
  const primaryAdapter = VIDEO_ADAPTERS[plan.primary.provider];
  const primaryOk =
    hasRequiredFields(plan.primary.provider, primaryCreds) &&
    (plan.primary.accessMode !== "signed_private" || primaryAdapter.supportsSignedPlayback(primaryCreds));

  if (primaryOk) {
    return {
      provider: plan.primary.provider,
      accessMode: plan.primary.accessMode,
      usedFallback: false,
      creds: primaryCreds,
    };
  }

  if (plan.fallback) {
    const fbCreds = await loadCredentials(PLATFORM, plan.fallback);
    const fbAdapter = VIDEO_ADAPTERS[plan.fallback];
    const fbOk =
      hasRequiredFields(plan.fallback, fbCreds) &&
      (plan.primary.accessMode !== "signed_private" || fbAdapter.supportsSignedPlayback(fbCreds));
    if (fbOk) {
      return {
        provider: plan.fallback,
        accessMode: plan.primary.accessMode,
        usedFallback: true,
        creds: fbCreds,
      };
    }
  }

  throw new VideoProviderError(
    plan.primary.provider,
    "not_configured",
    `No configured media provider is ready for ${plan.primary.accessMode === "signed_private" ? "signed private" : "public"} course videos.`,
  );
}

export type ProviderHealthResult = {
  provider: LearnMediaProvider;
  ok: boolean;
  configured: boolean;
  supportsSignedPlayback: boolean;
  message?: string;
};

/**
 * Lightweight credential health check before committing a provider switch in Admin.
 */
export async function checkProviderHealth(provider: LearnMediaProvider): Promise<ProviderHealthResult> {
  const adapter = VIDEO_ADAPTERS[provider];
  const creds = await loadCredentials(PLATFORM, provider);
  const configured = hasRequiredFields(provider, creds);
  const supportsSignedPlayback = adapter.supportsSignedPlayback(creds);

  if (!configured) {
    return {
      provider,
      ok: false,
      configured: false,
      supportsSignedPlayback,
      message: `Save all required credentials for ${adapter.displayName} before switching.`,
    };
  }

  try {
    await adapter.verifyCredentials(creds);
    return { provider, ok: true, configured: true, supportsSignedPlayback };
  } catch (err) {
    const msg =
      err instanceof VideoProviderError
        ? err.clientMessage
        : `Could not verify ${adapter.displayName} credentials.`;
    return { provider, ok: false, configured: true, supportsSignedPlayback, message: msg };
  }
}
