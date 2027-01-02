import { Hono, type Context } from "hono";
import { z } from "zod";
import { logActivity } from "../admin/activity.js";
import { requirePermission } from "../admin/permissions.js";
import { requireAuth, requireRole, resolveOptionalAuth } from "../auth/middleware.js";
import { db } from "../db/client.js";
import { isCredentialsEncryptionConfigured } from "../lib/crypto.js";
import { clientIp } from "../lib/ratelimit.js";
import { getActiveProviderStudioSubscription, getLearnProviderSchools } from "./entitlements.js";
import {
  IMAGE_PROVIDER_BY_ID,
  IMAGE_PROVIDER_REGISTRY,
  getImageProviderKeysMasked,
  getLearnStudioImageConfig,
  listAvailableImageProviders,
  saveLearnStudioImageConfig,
  setImageProviderKey,
  testImageProviderConnection,
  type ImageProviderId,
} from "./image-providers/index.js";

/**
 * Determines whether a caller qualifies as a Paid / Pro account for Paid AI image providers:
 * - Admin role
 * - Active Provider Studio subscription
 * - Active school subscription (edu_subscriptions)
 * - Active Learn Provider with a paid course published
 */
export async function isPaidImageTierUser(user: { sub: string; role: string } | null | undefined): Promise<boolean> {
  if (!user) return false;
  if (user.role === "admin") return true;
  try {
    const activeStudioSub = await getActiveProviderStudioSubscription(user.sub);
    if (activeStudioSub) return true;
    const schoolSub = await db.execute({
      sql: `SELECT 1 AS ok FROM edu_subscriptions
            WHERE user_id = ? AND status = 'active' AND datetime(expires_at) > datetime('now')
            LIMIT 1`,
      args: [user.sub],
    });
    if (schoolSub.rows.length > 0) return true;
    const schools = await getLearnProviderSchools(user.sub);
    if (schools.length > 0) {
      const paidCourse = await db.execute({
        sql: `SELECT 1 AS ok FROM learn_courses
              WHERE creator_id = ? AND monetization_type = 'paid' AND price_amount > 0
              LIMIT 1`,
        args: [user.sub],
      });
      if (paidCourse.rows.length > 0) return true;
    }
  } catch {
    /* ignore missing tables in minimal test envs */
  }
  return false;
}

/**
 * Public/Authenticated routes mounted under /v1 (and /api):
 * - GET /v1/learn-studio/image-providers
 * - GET /v1/learn/image-providers (alias for client convenience)
 * - GET /v1/admin/learn-studio/image-providers
 * - PUT /v1/admin/learn-studio/image-providers
 * - POST /v1/admin/learn-studio/image-providers/:providerId/test
 */
export const imageProviderRoutes = new Hono();

const handleListAvailable = async (c: Context) => {
  const user = await resolveOptionalAuth(c);
  const isPaid = await isPaidImageTierUser(user);
  const payload = await listAvailableImageProviders(isPaid);
  return c.json(payload);
};

imageProviderRoutes.get("/learn-studio/image-providers", handleListAvailable);
imageProviderRoutes.get("/learn/image-providers", handleListAvailable);

const adminGate = [requireAuth, requireRole("admin"), requirePermission("settings.manage")] as const;

async function buildAdminPayload() {
  const [config, keys] = await Promise.all([
    getLearnStudioImageConfig(),
    getImageProviderKeysMasked(),
  ]);
  return {
    config,
    keys,
    encryptionConfigured: isCredentialsEncryptionConfigured(),
    providers: IMAGE_PROVIDER_REGISTRY.map((p) => ({
      id: p.id,
      label: p.label,
      category: p.category,
      mode: p.mode,
      defaultModel: p.defaultModel,
      models: [...p.models],
      description: p.description,
      portalUrl: p.portalUrl,
      keyless: p.keyless,
      nativeBinding: Boolean(p.nativeBinding),
      hotlinkOnly: Boolean(p.hotlinkOnly),
      supportsAsync: Boolean(p.supportsAsync),
      note: p.note ?? null,
    })),
  };
}

imageProviderRoutes.get("/admin/learn-studio/image-providers", ...adminGate, async (c) => {
  return c.json(await buildAdminPayload());
});

const validIds = new Set<string>(IMAGE_PROVIDER_REGISTRY.map((p) => p.id));

const adminPutSchema = z.object({
  enabled: z.record(z.string(), z.boolean()).optional(),
  defaults: z
    .object({
      stock: z.string().optional(),
      archival: z.string().optional(),
      ai_free: z.string().optional(),
      ai_paid: z.string().optional(),
    })
    .optional(),
  caps: z
    .object({
      freeUserDaily: z.number().int().min(0).max(10_000).optional(),
      paidUserDaily: z.number().int().min(0).max(100_000).optional(),
      globalDailyAi: z.number().int().min(0).max(1_000_000).optional(),
      cloudflareDailyNeuronsBudget: z.number().int().min(0).max(10_000).optional(),
    })
    .optional(),
  keys: z.record(z.string(), z.string().max(400).nullable()).optional(),
});

imageProviderRoutes.put("/admin/learn-studio/image-providers", ...adminGate, async (c) => {
  const parsed = adminPutSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json(
      { error: "invalid_body", message: parsed.error.issues[0]?.message ?? "Invalid image provider config." },
      400,
    );
  }

  const before = await getLearnStudioImageConfig();
  const data = parsed.data;

  const enabledPatch: Partial<Record<ImageProviderId, boolean>> = {};
  if (data.enabled) {
    for (const [k, v] of Object.entries(data.enabled)) {
      if (validIds.has(k)) enabledPatch[k as ImageProviderId] = v;
    }
  }

  const defaultsPatch: Partial<{
    stock: ImageProviderId;
    archival: ImageProviderId;
    ai_free: ImageProviderId;
    ai_paid: ImageProviderId;
  }> = {};
  if (data.defaults) {
    if (data.defaults.stock && validIds.has(data.defaults.stock)) {
      defaultsPatch.stock = data.defaults.stock as ImageProviderId;
    }
    if (data.defaults.archival && validIds.has(data.defaults.archival)) {
      defaultsPatch.archival = data.defaults.archival as ImageProviderId;
    }
    if (data.defaults.ai_free && validIds.has(data.defaults.ai_free)) {
      defaultsPatch.ai_free = data.defaults.ai_free as ImageProviderId;
    }
    if (data.defaults.ai_paid && validIds.has(data.defaults.ai_paid)) {
      defaultsPatch.ai_paid = data.defaults.ai_paid as ImageProviderId;
    }
  }

  const saved = await saveLearnStudioImageConfig({
    enabled: enabledPatch,
    defaults: defaultsPatch,
    caps: data.caps,
  });

  const updatedKeys: string[] = [];
  if (data.keys) {
    for (const [k, val] of Object.entries(data.keys)) {
      if (!validIds.has(k)) continue;
      const spec = IMAGE_PROVIDER_BY_ID.get(k as ImageProviderId);
      if (!spec || spec.nativeBinding) continue;
      if (val === null || val.trim() === "") {
        await setImageProviderKey(spec.id, null);
        updatedKeys.push(`${spec.id}:cleared`);
      } else {
        await setImageProviderKey(spec.id, val);
        updatedKeys.push(`${spec.id}:updated`);
      }
    }
  }

  await logActivity({
    actor: c.get("user"),
    action: "learn_studio.image_providers.updated",
    entityType: "settings",
    summary: `Updated Course Studio Image Providers (stock=${saved.defaults.stock}, archival=${saved.defaults.archival}, ai_free=${saved.defaults.ai_free}, ai_paid=${saved.defaults.ai_paid}${updatedKeys.length ? `, keys: ${updatedKeys.join(", ")}` : ""})`,
    before,
    after: saved,
    ip: clientIp(c),
  });

  return c.json(await buildAdminPayload());
});

const testSchema = z.object({
  key: z.string().trim().max(400).optional(),
});

imageProviderRoutes.post(
  "/admin/learn-studio/image-providers/:providerId/test",
  ...adminGate,
  async (c) => {
    const providerId = c.req.param("providerId") as ImageProviderId;
    if (!validIds.has(providerId)) {
      return c.json({ ok: false, detail: `Unknown provider: ${providerId}` }, 404);
    }
    const parsed = testSchema.safeParse(await c.req.json().catch(() => ({})));
    const overrideKey = parsed.success ? parsed.data.key : undefined;
    const res = await testImageProviderConnection(providerId, overrideKey);
    return c.json(res);
  },
);
