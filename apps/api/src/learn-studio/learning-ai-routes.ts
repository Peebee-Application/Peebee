import { Hono } from "hono";
import { z } from "zod";
import { logActivity } from "../admin/activity.js";
import { requirePermission } from "../admin/permissions.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { isCredentialsEncryptionConfigured } from "../lib/crypto.js";
import { clientIp } from "../lib/ratelimit.js";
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

/**
 * Dedicated Admin API for Learning AIs (/v1/admin/learning-ai).
 * Completely isolated from Peebee's general AI key rotation and generic AI settings.
 */
export const learningAiAdminRoutes = new Hono();
const gate = [requireAuth, requireRole("admin"), requirePermission("settings.manage")] as const;

async function buildPayload() {
  const [config, keys] = await Promise.all([getLearnAiConfig(), getLearnAiKeysMasked()]);
  return {
    config,
    keys,
    encryptionConfigured: isCredentialsEncryptionConfigured(),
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
