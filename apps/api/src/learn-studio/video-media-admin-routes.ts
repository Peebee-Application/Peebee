import { Hono } from "hono";
import { z } from "zod";
import { logActivity } from "../admin/activity.js";
import { requirePermission } from "../admin/permissions.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { clientIp } from "../lib/ratelimit.js";
import {
  checkProviderHealth,
  getLearnMediaSettings,
  saveLearnMediaSettings,
  type LearnMediaProvider,
} from "./media-provider-settings.js";
import { getLearnVideoStorageStats, videoToCourseReady } from "./video-to-course-service.js";

/** Admin controls for Peebee Learn dual-provider media switching, guardrails, and cost visibility. */
export const videoMediaAdminRoutes = new Hono();

const gate = [requireAuth, requireRole("admin"), requirePermission("settings.manage")] as const;

videoMediaAdminRoutes.get("/", ...gate, async (c) => {
  const [settings, migrationReady, storage, cloudinaryHealth, cfHealth] = await Promise.all([
    getLearnMediaSettings(),
    videoToCourseReady(),
    getLearnVideoStorageStats(),
    checkProviderHealth("cloudinary"),
    checkProviderHealth("cloudflare_stream"),
  ]);

  return c.json({
    settings,
    migrationReady,
    storage,
    providers: [cloudinaryHealth, cfHealth],
  });
});

const settingsPatchSchema = z.object({
  activeMediaProvider: z.enum(["cloudinary", "cloudflare_stream"]).optional(),
  paidCourseProviderOverride: z.enum(["use_active", "cloudflare_stream", "cloudinary_authenticated"]).optional(),
  fallbackProvider: z.enum(["none", "cloudinary", "cloudflare_stream"]).optional(),
  allowYoutubeCuration: z.boolean().optional(),
  maxVideoMinutesPerJob: z.number().int().min(5).max(240).optional(),
  skipHealthCheck: z.boolean().optional(),
});

videoMediaAdminRoutes.put("/settings", ...gate, async (c) => {
  const user = c.get("user");
  const parsed = settingsPatchSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) {
    return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  }

  const data = parsed.data;
  if (!data.skipHealthCheck) {
    const toCheck = new Set<LearnMediaProvider>();
    if (data.activeMediaProvider) toCheck.add(data.activeMediaProvider);
    if (data.paidCourseProviderOverride === "cloudflare_stream") toCheck.add("cloudflare_stream");
    if (data.paidCourseProviderOverride === "cloudinary_authenticated") toCheck.add("cloudinary");

    for (const provider of toCheck) {
      const health = await checkProviderHealth(provider);
      if (!health.ok) {
        return c.json(
          {
            error: "provider_unhealthy",
            provider,
            message: health.message ?? `${provider} failed credential health check.`,
          },
          400,
        );
      }
    }
  }

  const { before, after } = await saveLearnMediaSettings({
    activeMediaProvider: data.activeMediaProvider,
    paidCourseProviderOverride: data.paidCourseProviderOverride,
    fallbackProvider: data.fallbackProvider,
    allowYoutubeCuration: data.allowYoutubeCuration,
    maxVideoMinutesPerJob: data.maxVideoMinutesPerJob,
  });

  await logActivity({
    actor: user,
    action: "learn.media_settings.update",
    entityType: "settings",
    entityId: "learn_media_provider",
    summary: `Updated Peebee Learn media settings (active: ${after.activeMediaProvider})`,
    before,
    after,
    ip: clientIp(c),
  });

  return c.json({ settings: after });
});

videoMediaAdminRoutes.post("/health-check/:provider", ...gate, async (c) => {
  const provider = c.req.param("provider");
  if (provider !== "cloudinary" && provider !== "cloudflare_stream") {
    return c.json({ error: "invalid_provider" }, 400);
  }
  return c.json(await checkProviderHealth(provider));
});
