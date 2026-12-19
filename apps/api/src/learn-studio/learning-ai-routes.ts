import { Hono } from "hono";
import { z } from "zod";
import { logActivity } from "../admin/activity.js";
import { requirePermission } from "../admin/permissions.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { db } from "../db/client.js";
import { isCredentialsEncryptionConfigured } from "../lib/crypto.js";
import { newId } from "../lib/ids.js";
import { clientIp } from "../lib/ratelimit.js";
import { setRawSetting } from "../lib/settings.js";
import { getBoolSetting, getNumSetting } from "./entitlements.js";
import { getLearnStudioOptions } from "./ai/config.js";
import { GLOBAL_LIBRARY_SEEDS } from "./global-catalog-seeds.js";
import { runCourseGenerationJob } from "./pipeline.js";
import { ensureLearnUser, oneRow } from "./service.js";
import {
  ALL_LEARN_LANGUAGES,
  LEARN_AI_OBJECTIVES,
  LEARN_IMAGE_PROVIDERS,
  LEARN_LLM_PROVIDERS,
  LEARN_STT_PROVIDERS,
  LEARN_TTS_PROVIDERS,
  getLearnAiConfig,
  getLearnAiKeysDecrypted,
  getLearnAiKeysMasked,
  saveLearnAiConfig,
  setLearnAiKey,
  testLearnAiKey,
  type LearnAiKeyKind,
  type LearnAiObjectiveId,
} from "./learning-ai-config.js";

import { activeLanguageSqlValues } from "./language-policy.js";

/**
 * Dedicated Admin API for Learning AIs (/v1/admin/learning-ai).
 * Completely isolated from Peebee's general AI key rotation and generic AI settings.
 */
export const learningAiAdminRoutes = new Hono();
const gate = [requireAuth, requireRole("admin"), requirePermission("settings.manage")] as const;

async function getDisabledLanguageAccessConflicts(activeLanguages: string[]): Promise<{
  disabledCoursesCount: number;
  enrolledLearnersCount: number;
  paidLearnersCount: number;
  languages: string[];
}> {
  const allowed = activeLanguageSqlValues(activeLanguages);
  const placeholders = allowed.map(() => "?").join(", ");
  try {
    const [courseRes, enrollRes] = await Promise.all([
      db.execute({
        sql: `SELECT language, COUNT(*) AS cnt
              FROM learn_courses
              WHERE LOWER(COALESCE(language, 'english')) NOT IN (${placeholders})
              GROUP BY language`,
        args: [...allowed],
      }),
      db.execute({
        sql: `SELECT COUNT(*) AS enrolled_count,
                SUM(CASE WHEN COALESCE(e.has_paid_course, 0) = 1 THEN 1 ELSE 0 END) AS paid_count
              FROM learn_enrollments e
              JOIN learn_courses c ON c.id = e.course_id
              WHERE LOWER(COALESCE(c.language, 'english')) NOT IN (${placeholders})`,
        args: [...allowed],
      }),
    ]);
    let disabledCoursesCount = 0;
    const languages: string[] = [];
    for (const row of courseRes.rows as Array<Record<string, unknown>>) {
      disabledCoursesCount += Number(row.cnt ?? 0);
      const lang = String(row.language || "").trim();
      if (lang) languages.push(lang);
    }
    const enrollRow = (enrollRes.rows[0] as Record<string, unknown> | undefined) ?? {};
    return {
      disabledCoursesCount,
      enrolledLearnersCount: Number(enrollRow.enrolled_count ?? 0),
      paidLearnersCount: Number(enrollRow.paid_count ?? 0),
      languages,
    };
  } catch {
    return { disabledCoursesCount: 0, enrolledLearnersCount: 0, paidLearnersCount: 0, languages: [] };
  }
}

async function buildPayload() {
  const [config, keys, studioSubRequired, studioSubPriceUgx, studioSubDays, premiumImagesEnabled, premiumImageCreditCost] =
    await Promise.all([
      getLearnAiConfig(),
      getLearnAiKeysMasked(),
      getBoolSetting("learn_provider_studio_subscription_required", false),
      getNumSetting("learn_provider_studio_price_ugx", 50_000),
      getNumSetting("learn_provider_studio_days", 30),
      getBoolSetting("learn_premium_image_providers_enabled", false),
      getNumSetting("learn_premium_image_credit_cost", 1),
    ]);
  const disabledLanguageAccessConflicts = await getDisabledLanguageAccessConflicts(config.activeLanguages);
  return {
    config,
    keys,
    encryptionConfigured: isCredentialsEncryptionConfigured(),
    disabledLanguageAccessConflicts,
    providerStudioSubscription: {
      required: studioSubRequired,
      priceUgx: studioSubPriceUgx,
      durationDays: studioSubDays,
    },
    premiumImageProviders: {
      enabled: premiumImagesEnabled,
      creditCost: premiumImageCreditCost,
      supportedProviders: ["openai-gpt-image-1", "gemini-imagen"],
    },
    catalog: {
      objectives: LEARN_AI_OBJECTIVES,
      llmProviders: LEARN_LLM_PROVIDERS,
      imageProviders: LEARN_IMAGE_PROVIDERS,
      ttsProviders: LEARN_TTS_PROVIDERS,
      sttProviders: LEARN_STT_PROVIDERS,
      allLanguages: ALL_LEARN_LANGUAGES,
    },
  };
}

learningAiAdminRoutes.get("/admin/learning-ai", ...gate, async (c) => {
  return c.json(await buildPayload());
});

const objectiveSchema = z.object({
  provider: z.string().trim().min(1).max(80),
  language: z.string().trim().min(1).max(60),
});

const putSchema = z.object({
  objectives: z.record(z.string(), objectiveSchema).optional(),
  activeLanguages: z.array(z.string().trim().min(1).max(60)).min(1).max(20).optional(),
  allowOpenSourceFallback: z.boolean().optional(),
  keys: z
    .object({
      gemini: z.string().max(300).nullable().optional(),
      groq: z.string().max(300).nullable().optional(),
      openai: z.string().max(300).nullable().optional(),
      anthropic: z.string().max(300).nullable().optional(),
    })
    .optional(),
  providerStudioSubscription: z
    .object({
      required: z.boolean().optional(),
      priceUgx: z.number().int().min(0).max(50_000_000).optional(),
      durationDays: z.number().int().min(1).max(365).optional(),
    })
    .optional(),
  premiumImageProviders: z
    .object({
      enabled: z.boolean().optional(),
      creditCost: z.number().int().min(1).max(100).optional(),
    })
    .optional(),
});

learningAiAdminRoutes.put("/admin/learning-ai", ...gate, async (c) => {
  const parsed = putSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json(
      { error: "invalid_body", message: parsed.error.issues[0]?.message ?? "Invalid settings payload." },
      400,
    );
  }

  const before = await getLearnAiConfig();
  const data = parsed.data;

  // Save config fields
  const validObjectiveIds = new Set<string>(LEARN_AI_OBJECTIVES.map((o) => o.id));
  const nextObjectives: Partial<Record<LearnAiObjectiveId, { provider: string; language: string }>> = {};
  if (data.objectives) {
    for (const [k, v] of Object.entries(data.objectives)) {
      if (validObjectiveIds.has(k)) {
        nextObjectives[k as LearnAiObjectiveId] = v;
      }
    }
  }

  const savedConfig = await saveLearnAiConfig({
    ...(Object.keys(nextObjectives).length > 0
      ? { objectives: { ...before.objectives, ...nextObjectives } }
      : {}),
    ...(data.activeLanguages ? { activeLanguages: data.activeLanguages } : {}),
    ...(typeof data.allowOpenSourceFallback === "boolean"
      ? { allowOpenSourceFallback: data.allowOpenSourceFallback }
      : {}),
  });

  // Save or clear dedicated encrypted Learn AI keys (only when explicitly included in payload)
  const keyKinds: LearnAiKeyKind[] = ["gemini", "groq", "openai", "anthropic"];
  const updatedKeyLabels: string[] = [];
    if (data.keys) {
      for (const kind of keyKinds) {
        const val = data.keys[kind];
        if (val === undefined) continue;
        if (val === null || val.trim() === "") {
          await setLearnAiKey(kind, null);
          updatedKeyLabels.push(`${kind}:cleared`);
        } else {
          await setLearnAiKey(kind, val);
          updatedKeyLabels.push(`${kind}:updated`);
        }
      }
    }

  if (data.providerStudioSubscription) {
    if (typeof data.providerStudioSubscription.required === "boolean") {
      await setRawSetting("learn_provider_studio_subscription_required", data.providerStudioSubscription.required ? "1" : "0");
    }
    if (typeof data.providerStudioSubscription.priceUgx === "number") {
      await setRawSetting("learn_provider_studio_price_ugx", String(data.providerStudioSubscription.priceUgx));
    }
    if (typeof data.providerStudioSubscription.durationDays === "number") {
      await setRawSetting("learn_provider_studio_days", String(data.providerStudioSubscription.durationDays));
    }
  }
  if (data.premiumImageProviders) {
    if (typeof data.premiumImageProviders.enabled === "boolean") {
      await setRawSetting("learn_premium_image_providers_enabled", data.premiumImageProviders.enabled ? "1" : "0");
    }
    if (typeof data.premiumImageProviders.creditCost === "number") {
      await setRawSetting("learn_premium_image_credit_cost", String(data.premiumImageProviders.creditCost));
    }
  }

  await logActivity({
    actor: c.get("user"),
    action: "learning_ai.updated",
    entityType: "settings",
    summary: `Updated Learning AIs (${savedConfig.objectives.lesson_writing.provider}, ${savedConfig.activeLanguages.length} languages${updatedKeyLabels.length ? `, keys: ${updatedKeyLabels.join(", ")}` : ""})`,
    before: { objectives: before.objectives, activeLanguages: before.activeLanguages },
    after: { objectives: savedConfig.objectives, activeLanguages: savedConfig.activeLanguages },
    ip: clientIp(c),
  });

  return c.json(await buildPayload());
});

const testKeySchema = z.object({
  kind: z.enum(["gemini", "groq", "openai", "anthropic"]),
  key: z.string().trim().max(300).optional(),
});

learningAiAdminRoutes.post("/admin/learning-ai/test-key", ...gate, async (c) => {
  const parsed = testKeySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ ok: false, detail: "Invalid key test request." }, 400);
  }
  const { kind, key } = parsed.data;
  let secret = key?.trim() || "";
  if (!secret) {
    const saved = await getLearnAiKeysDecrypted();
    secret = saved[kind] ?? "";
  }
  if (!secret) {
    return c.json({ ok: false, detail: `No dedicated Learn ${kind} API key is saved yet.` });
  }
  const res = await testLearnAiKey(kind, secret);
  return c.json(res);
});

learningAiAdminRoutes.get("/admin/learning-ai/global-seeds", ...gate, async (c) => {
  const existingRes = await db.execute({
    sql: `SELECT id, slug, title, status, visibility, cover_image_url
          FROM learn_courses
          WHERE slug LIKE 'seed-%'`,
    args: [],
  });
  const bySlug = new Map<string, Record<string, unknown>>();
  for (const row of existingRes.rows as Record<string, unknown>[]) {
    if (typeof row.slug === "string") bySlug.set(row.slug, row);
  }

  const seeds = GLOBAL_LIBRARY_SEEDS.map((s, index) => {
    const found = bySlug.get(s.slug);
    return {
      index,
      ...s,
      courseId: found ? String(found.id) : null,
      status: found ? String(found.status) : null,
      visibility: found ? String(found.visibility) : null,
      published: Boolean(found && found.status === "published" && found.visibility === "public"),
    };
  });

  return c.json({
    total: seeds.length,
    publishedCount: seeds.filter((s) => s.published).length,
    seeds,
  });
});

const seedGenSchema = z.object({
  slug: z.string().trim().min(2).max(120),
  force: z.boolean().optional(),
});

learningAiAdminRoutes.post("/admin/learning-ai/global-seeds/generate", ...gate, async (c) => {
  const parsed = seedGenSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "invalid_body", message: "Provide a valid seed slug." }, 400);
  }

  const seed = GLOBAL_LIBRARY_SEEDS.find((s) => s.slug === parsed.data.slug);
  if (!seed) {
    return c.json({ error: "not_found", message: "Seed course not found." }, 404);
  }

  const existing = await oneRow(
    `SELECT id, title, status, visibility FROM learn_courses WHERE slug = ? LIMIT 1`,
    [seed.slug],
  );
  if (existing && existing.status === "published" && existing.visibility === "public" && !parsed.data.force) {
    return c.json({
      ok: true,
      skipped: true,
      courseId: String(existing.id),
      title: String(existing.title),
    });
  }

  const user = c.get("user");
  const creator = await ensureLearnUser(user.sub);
  const cfg = await getLearnStudioOptions();

  const courseId = existing ? String(existing.id) : newId("lcrs");
  const jobId = newId("ljob");

  if (!existing) {
    await db.execute({
      sql: `INSERT INTO learn_courses
            (id, creator_id, title, slug, prompt_topic, description, category, difficulty, language, audience, module_length, status, visibility, monetization_type, price_amount, certificate_price_amount, platform_fee_pct, llm_provider_used)
            VALUES (?, ?, ?, ?, ?, '', ?, ?, 'English', ?, ?, 'generating', 'public', 'free', 0, 0, ?, ?)`,
      args: [
        courseId,
        creator.id,
        seed.topic.slice(0, 120),
        seed.slug,
        seed.topic,
        seed.category,
        seed.difficulty,
        seed.audience,
        seed.depth,
        cfg.platformFeePct,
        cfg.lessonProvider,
      ],
    });
  } else {
    await db.execute({
      sql: `UPDATE learn_courses SET status = 'generating', updated_at = datetime('now') WHERE id = ?`,
      args: [courseId],
    });
  }

  await db.execute({
    sql: `INSERT INTO learn_generation_jobs
          (id, course_id, user_id, stage, progress_pct, status, stage_log_json, providers_json)
          VALUES (?, ?, ?, 'research', 5, 'queued', ?, ?)`,
    args: [
      jobId,
      courseId,
      user.sub,
      JSON.stringify([{ stage: "queued", label: "Queued global library seed", at: new Date().toISOString() }]),
      JSON.stringify({ text: cfg.lessonProvider, image: cfg.imageProvider }),
    ],
  });

  await runCourseGenerationJob({
    jobId,
    courseId,
    userId: user.sub,
    topic: seed.topic,
    audience: seed.audience,
    learningGoal: seed.learningGoal,
    misconceptions: seed.misconceptions,
    language: "English",
    depth: seed.depth,
    preset: "mobile_default",
    category: seed.category,
    difficulty: seed.difficulty,
    includeImages: true,
    includeAudio: false,
    includeVideo: false,
    useVoiceClone: false,
  });

  const afterRow = await oneRow(
    `SELECT id, title, status FROM learn_courses WHERE id = ? LIMIT 1`,
    [courseId],
  );
  if (!afterRow || afterRow.status === "failed") {
    const jobRow = await oneRow(
      `SELECT error_message FROM learn_generation_jobs WHERE id = ? LIMIT 1`,
      [jobId],
    );
    return c.json(
      {
        ok: false,
        error: "generation_failed",
        message: String(jobRow?.error_message || "Course generation failed."),
      },
      500,
    );
  }

  await db.execute({
    sql: `UPDATE learn_courses
          SET status = 'published',
              visibility = 'public',
              monetization_type = 'free',
              price_amount = 0,
              certificate_price_amount = 0,
              updated_at = datetime('now')
          WHERE id = ?`,
    args: [courseId],
  });

  await logActivity({
    actor: user,
    action: "learning_ai.seed_global_course",
    entityType: "learn_course",
    entityId: courseId,
    summary: `Published free Global AI Library course: ${String(afterRow.title)} (${seed.category}, ${seed.depth})`,
    ip: clientIp(c),
  });

  return c.json({
    ok: true,
    skipped: false,
    courseId,
    title: String(afterRow.title),
  });
});
