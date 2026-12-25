import { z } from "zod";
import {
  TEMPLATE_REGISTRY,
  type AdaptiveTemplateId,
  type AudienceStageTag,
  type LearnTemplatesConfig,
  type LearningModeTag,
  type LessonTemplateDefinition,
  type TemplateFamilyId,
} from "@peebee/shared/learn-templates/registry";
import { getSetting } from "../lib/settings.js";

const VALID_TEMPLATE_IDS = new Set<string>(TEMPLATE_REGISTRY.map((t) => t.templateId));
const BASELINE_RELEASED_IDS = new Set<string>(
  TEMPLATE_REGISTRY.filter((t) => t.releaseStatus === "released").map((t) => t.templateId),
);

const releaseGatesSchema = z.object({
  schemaValidated: z.boolean(),
  visualChecked: z.boolean(),
  a11yChecked: z.boolean(),
  educatorReviewed: z.boolean(),
});

const overrideEntrySchema = z
  .object({
    releaseStatus: z.enum(["released", "beta", "disabled"]),
    aiSelectable: z.boolean(),
    pinnedVersion: z.string().trim().min(1).max(32).optional(),
    releaseGates: releaseGatesSchema.optional(),
  })
  .transform((entry) => ({
    ...entry,
    // Structural safety rail: non-released templates can never be AI-selectable.
    aiSelectable: entry.releaseStatus === "released" ? entry.aiSelectable : false,
  }));

export const learnTemplatesConfigSchema = z
  .object({
    overrides: z.record(z.string(), overrideEntrySchema).default({}),
  })
  .superRefine((val, ctx) => {
    for (const [key, entry] of Object.entries(val.overrides)) {
      if (!VALID_TEMPLATE_IDS.has(key)) {
        ctx.addIssue({
          code: "custom",
          path: ["overrides", key],
          message: `Unknown adaptive template ID: ${key}`,
        });
        continue;
      }
      if (
        entry.releaseStatus === "released" &&
        entry.aiSelectable &&
        !BASELINE_RELEASED_IDS.has(key)
      ) {
        const g = entry.releaseGates;
        if (!g || !g.schemaValidated || !g.visualChecked || !g.a11yChecked || !g.educatorReviewed) {
          ctx.addIssue({
            code: "custom",
            path: ["overrides", key, "releaseGates"],
            message: `Template "${key}" requires all 4 release gates (schema, visual, accessibility, educator review) before AI approval.`,
          });
        }
      }
    }
  });

export const DEFAULT_LEARN_TEMPLATES_CONFIG: LearnTemplatesConfig = { overrides: {} };

export function resolveLearnTemplatesConfig(raw: unknown): LearnTemplatesConfig {
  const parsed = learnTemplatesConfigSchema.safeParse(raw);
  if (!parsed.success) return DEFAULT_LEARN_TEMPLATES_CONFIG;
  return {
    overrides: parsed.data.overrides as LearnTemplatesConfig["overrides"],
  };
}

/** Existing settings table; no new columns and no migration dependency. */
export async function getLearnTemplatesSettings(): Promise<LearnTemplatesConfig> {
  try {
    return resolveLearnTemplatesConfig(
      JSON.parse((await getSetting("learn_templates_config")) || "null"),
    );
  } catch {
    return DEFAULT_LEARN_TEMPLATES_CONFIG;
  }
}

/**
 * Resolves the effective AI-selectable templates after applying Admin overrides
 * from `learn_templates_config`. Used by AI Learn generation routes so Admin
 * approvals and rollbacks take effect immediately without redeployment.
 */
export function resolveEffectiveSelectableTemplates(
  config: LearnTemplatesConfig,
  options?: {
    stage?: AudienceStageTag;
    family?: TemplateFamilyId;
    mode?: LearningModeTag;
  },
): LessonTemplateDefinition[] {
  return TEMPLATE_REGISTRY.map((tpl) => {
    const ov = config.overrides[tpl.templateId as AdaptiveTemplateId];
    if (!ov) return tpl;
    return {
      ...tpl,
      releaseStatus: ov.releaseStatus,
      aiSelectable: ov.releaseStatus === "released" && ov.aiSelectable,
      version: ov.pinnedVersion ?? tpl.version,
    };
  }).filter((tpl) => {
    if (tpl.releaseStatus !== "released" || !tpl.aiSelectable) return false;
    if (options?.family && tpl.family !== options.family) return false;
    if (
      options?.stage &&
      !tpl.stages.includes(options.stage) &&
      !tpl.stages.includes("universal")
    ) {
      return false;
    }
    if (options?.mode && !tpl.learningModes.includes(options.mode)) return false;
    return true;
  });
}

export async function getEffectiveSelectableTemplates(options?: {
  stage?: AudienceStageTag;
  family?: TemplateFamilyId;
  mode?: LearningModeTag;
}): Promise<LessonTemplateDefinition[]> {
  const config = await getLearnTemplatesSettings();
  return resolveEffectiveSelectableTemplates(config, options);
}
