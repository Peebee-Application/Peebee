import { Hono, type Context } from "hono";
import {parseOriginalAccessibility,MAX_CAPTION_TEXT} from "@peebee/shared/learn-original-captions";
import { z } from "zod";
import type {
  CourseAboutMetadata,
  CourseBlueprint,
  CourseDepth,
  LearnStudioQuestionType,
  LessonAttachment,
  PracticalFeedbackMode,
  ProfessionalTeachingBrief,
} from "@peebee/shared";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { db, executeBatch, requireChangedRow, type DbStatement } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { consume, tooManyRequests } from "../lib/ratelimit.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { getBoolSetting, getNumSetting } from "./entitlements.js";
import { createLearnAiSuite } from "./ai/index.js";
import {getOptions} from "../lib/option-settings.js";
import {generateStudioBlockRewrite} from "./ai/text-provider.js";
import {rewriteRequestSchema,privateOrUnsafeText} from "./block-rewrite.js";
import {safePublicVisualQuery} from "./ai/licensed-images.js";
import {lessonProposalEditSchema,issueLessonUndo,verifyLessonUndo} from "./lesson-proposal.js";
import { getLearnStudioOptions } from "./ai/config.js";
import { saveMediaAsset, sha256Hex } from "./ai/media-store.js";
import { decodeOriginalUpload, originalMime } from "./original-upload.js";
import {originalResumableRoutes} from "./original-resumable.js";
import {controlledLearnRefundRoutes} from "./controlled-refunds.js";
import { resolveAllowedCourseLanguage } from "./learning-ai-config.js";
import { runCourseGenerationJob } from "./pipeline.js";
import {
  getActiveProviderStudioSubscription,
  getPremiumImageCreditsBalance,
  getProviderCapabilities,
  getProviderStudioSubscriptionSettings,
  isCourseStaff,
  recordOutcomeEvent,
  requireProviderSellAccess,
  requireProviderStudioAccess,
} from "./entitlements.js";
import {
  LearnStudioError,
  ensureLearnUser,
  getCourseDetail,
  oneRow,
  slugifyCourseTopic,
} from "./service.js";

type Row = Record<string, unknown>;

export const professionalStudioRoutes = new Hono();
export const adminProfessionalStudioRoutes = new Hono();

const handleStudioError = (err: unknown, c: Context) => {
  if (err instanceof LearnStudioError) {
    return c.json({ error: err.code, message: err.message }, err.status);
  }
  if (err instanceof z.ZodError) {
    return c.json(
      { error: "invalid_body", message: err.issues[0]?.message ?? "Invalid request payload." },
      400,
    );
  }
  console.error("Professional Studio error:", err);
  return c.json({ error: "studio_error", message: "Something went wrong in Provider Studio." }, 500);
};

professionalStudioRoutes.onError(handleStudioError);
adminProfessionalStudioRoutes.onError(handleStudioError);

async function readJson<T extends z.ZodTypeAny>(
  c: Context,
  schema: T,
): Promise<{ ok: true; data: z.infer<T> } | { ok: false; res: Response }> {
  const parsed = schema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return {
      ok: false,
      res: c.json(
        { error: "invalid_body", message: parsed.error.issues[0]?.message ?? "Invalid request body." },
        400,
      ),
    };
  }
  return { ok: true, data: parsed.data };
}

// ---------------------------------------------------------------------------
// Shared Professional Blueprint & Quality Engine (Provider + Admin Parity)
// ---------------------------------------------------------------------------

const GENERIC_OPENINGS = [
  "welcome to this course",
  "in this course you will learn",
  "have you ever wondered",
  "in today's fast-paced world",
];

export function evaluateBlueprintQuality(blueprint: CourseBlueprint): string[] {
  const warnings: string[] = [];
  const lowerTitle = `${blueprint.title} ${blueprint.subtitle}`.toLowerCase();
  if (GENERIC_OPENINGS.some((phrase) => lowerTitle.includes(phrase))) {
    warnings.push("Avoid generic opening phrasing; lead with the concrete learner outcome.");
  }
  const lessonTitles = blueprint.modules.flatMap((m) => m.lessons.map((l) => l.title.trim().toLowerCase()));
  const uniqueTitles = new Set(lessonTitles);
  if (uniqueTitles.size < lessonTitles.length) {
    warnings.push("Duplicate lesson titles detected; ensure each lesson teaches a distinct skill.");
  }
  if (!blueprint.practicalTaskOutline || blueprint.practicalTaskOutline.rubric.length === 0) {
    warnings.push("Add a practical final task with clear success criteria tied to the learning outcome.");
  }
  return warnings;
}

export function buildProfessionalBlueprint(brief: ProfessionalTeachingBrief): CourseBlueprint {
  const approach =
    brief.teachingApproach?.trim() ||
    (brief.level?.toLowerCase().includes("advanced") ? "Case studies & worked analysis" : "Worked examples & guided practice");
  const pace = brief.pace || "standard";
  const moduleCount = pace === "short" ? 2 : pace === "deep" ? 4 : 3;

  const moduleBlueprints: CourseBlueprint["modules"] = [
    {
      id: newId("bmod"),
      title: `Core Mechanics of ${brief.topic}`,
      summary: `Build accurate mental models and avoid common misconceptions in ${brief.topic}.`,
      orderIndex: 0,
      lessons: [
        {
          id: newId("bles"),
          title: `Foundations & First Worked Example: ${brief.topic}`,
          objective: `Apply the core framework of ${brief.topic} to a realistic starting scenario.`,
          teachingApproach: approach,
          estimatedMinutes: 12,
          isFreePreview: true,
        },
        {
          id: newId("bles"),
          title: `Common Mistakes & Error Diagnosis`,
          objective: `Identify and correct the top mistakes learners make in ${brief.topic}.`,
          teachingApproach: "Error spotting & counter-examples",
          estimatedMinutes: 10,
          isFreePreview: false,
        },
      ],
      assessmentPlan: "Scenario-based diagnostic check + error spotting",
    },
    {
      id: newId("bmod"),
      title: `Applied Practice Toward the Outcome`,
      summary: `Step-by-step execution so learners can achieve: ${brief.outcome}.`,
      orderIndex: 1,
      lessons: [
        {
          id: newId("bles"),
          title: `Worked Step-by-Step Walkthrough`,
          objective: brief.outcome,
          teachingApproach: approach,
          estimatedMinutes: 15,
          isFreePreview: false,
        },
        {
          id: newId("bles"),
          title: `Guided Practice & Edge Cases`,
          objective: `Handle real-world edge cases independently without guesswork.`,
          teachingApproach: "Guided practice",
          estimatedMinutes: 15,
          isFreePreview: false,
        },
      ],
      assessmentPlan: "Ordering + matching + short-answer application check",
    },
  ];

  if (moduleCount >= 3) {
    moduleBlueprints.push({
      id: newId("bmod"),
      title: `Verification & Practical Finish Line`,
      summary: `Demonstrate mastery of ${brief.outcome} with verifiable evidence.`,
      orderIndex: 2,
      lessons: [
        {
          id: newId("bles"),
          title: `Putting It Together: End-to-End Case`,
          objective: `Execute a complete end-to-end workflow and verify results against success criteria.`,
          teachingApproach: "Case study",
          estimatedMinutes: 15,
          isFreePreview: false,
        },
      ],
      assessmentPlan: "Practical final task with explicit rubric",
    });
  }

  if (moduleCount >= 4) {
    moduleBlueprints.push({
      id: newId("bmod"),
      title: `Advanced Scenarios & Troubleshooting`,
      summary: `Handle complex exceptions and high-stakes decisions in ${brief.topic}.`,
      orderIndex: 3,
      lessons: [
        {
          id: newId("bles"),
          title: `Troubleshooting Complex Failures`,
          objective: `Diagnose multi-factor issues and document corrective actions.`,
          teachingApproach: "Case analysis",
          estimatedMinutes: 18,
          isFreePreview: false,
        },
      ],
      assessmentPlan: "Multi-step diagnostic scenario",
    });
  }

  const blueprint: CourseBlueprint = {
    title: `${brief.topic}: Practical Mastery`,
    subtitle: brief.outcome,
    outcome: brief.outcome,
    teachingApproach: approach,
    modules: moduleBlueprints,
    practicalTaskOutline: {
      title: `Practical Capstone: ${brief.topic}`,
      outcomeStatement: brief.outcome,
      feedbackMode: "self_check",
      rubric: [
        `Accurately applies the core steps of ${brief.topic} to the given scenario`,
        `Identifies and resolves at least one realistic discrepancy or edge case`,
        `Explains the reasoning clearly using evidence from the worked materials`,
      ],
    },
  };
  blueprint.qualityWarnings = evaluateBlueprintQuality(blueprint);
  return blueprint;
}

const teachingBriefSchema = z.object({
  topic: z.string().trim().min(2).max(300),
  outcome: z.string().trim().min(5).max(500),
  audience: z.string().trim().min(2).max(200).default("Practitioners seeking a concrete skill"),
  priorKnowledge: z.string().trim().max(400).optional(),
  level: z.string().trim().max(60).default("Intermediate"),
  pace: z.enum(["short", "standard", "deep"]).default("standard"),
  language: z.string().trim().min(1).max(60).default("English"),
  sources: z.array(z.string().trim().max(300)).max(20).optional(),
  examples: z.array(z.string().trim().max(400)).max(15).optional(),
  misconceptions: z.array(z.string().trim().max(300)).max(15).optional(),
  teachingApproach: z.string().trim().max(160).optional(),
  suppliedAssets: z.array(z.string().trim().max(300)).max(20).optional(),
  destinationSchoolId: z.string().trim().min(1).max(120).nullable().optional(),
  category: z.string().trim().max(80).default("General"),
});

/**
 * Shared Professional course draft + blueprint creator used by BOTH Provider Studio and Admin Course Studio.
 * Origin mode and generation profile are ALWAYS selected server-side from the authenticated workflow/role.
 */
async function createProfessionalDraftWithBlueprint(params: {
  userId: string;
  originMode: "provider" | "admin";
  brief: ProfessionalTeachingBrief;
  autoExpand?: boolean;
  includeImages?: boolean;
  includeAudio?: boolean;
}) {
  // If a destination school is specified, verify it exists and is active.
  // Never silently convert a school-destined course into a standalone course if the school is unavailable!
  if (params.brief.destinationSchoolId) {
    if(params.originMode==="provider"&&!await oneRow("SELECT id FROM edu_schools WHERE id=? AND owner_id=? AND COALESCE(status, 'active')!='suspended'",[params.brief.destinationSchoolId,params.userId])){
      throw new LearnStudioError(403,"school_destination_not_authorized","Choose a school you own or create a standalone provider course.");
    }
    const school = await oneRow(
      "SELECT id, name, COALESCE(status, 'active') AS status FROM edu_schools WHERE id = ? LIMIT 1",
      [params.brief.destinationSchoolId],
    );
    if (!school || String(school.status) === "suspended") {
      throw new LearnStudioError(
        409,
        "school_unavailable",
        "The selected destination school is unavailable. Course generation paused rather than converting to standalone.",
      );
    }
  }

  await ensureLearnUser(params.userId);
  const cfg = await getLearnStudioOptions();
  const courseId = newId("lcrs");
  const slug = slugifyCourseTopic(params.brief.topic);
  const blueprint = buildProfessionalBlueprint(params.brief);
  const byline = params.originMode === "admin" ? "Course by Peebee" : "";

  const about: CourseAboutMetadata = {
    intendedOutcome: params.brief.outcome,
    aiAssistanceNote:
      "Drafted with Peebee Professional Studio tools and subject to educator review before publication.",
    materialsIncluded: [
      `${blueprint.modules.length} structured modules`,
      "Worked examples and common-mistake guides",
      "Practical final task with clear success criteria",
    ],
  };

  const resolvedLanguage = resolveAllowedCourseLanguage(
    params.brief.topic,
    params.brief.language,
    cfg.activeLanguages,
    params.originMode === "admin",
  );

  await db.execute({
    sql: `INSERT INTO learn_courses
          (id, creator_id, title, slug, prompt_topic, description, category, difficulty, language, audience, module_length,
           status, visibility, monetization_type, price_amount, certificate_price_amount, platform_fee_pct, llm_provider_used,
           origin_mode, generation_profile, destination_school_id, author_byline, teaching_brief_json, blueprint_json, about_json, review_status)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', 'private', 'free', 0, 0, ?, ?, ?, 'professional', ?, ?, ?, ?, ?, 'draft')`,
    args: [
      courseId,
      params.userId,
      blueprint.title,
      slug,
      params.brief.topic,
      params.brief.outcome,
      params.brief.category || "General",
      params.brief.level || "Intermediate",
      resolvedLanguage,
      params.brief.audience,
      (params.brief.pace || "standard") as CourseDepth,
      cfg.platformFeePct,
      cfg.textProvider,
      params.originMode,
      params.brief.destinationSchoolId ?? null,
      byline,
      JSON.stringify(params.brief),
      JSON.stringify(blueprint),
      JSON.stringify(about),
    ],
  });

  if (params.autoExpand) {
    await expandBlueprintIntoCourse({
      courseId,
      userId: params.userId,
      brief: params.brief,
      blueprint,
      includeImages: params.includeImages ?? false,
      includeAudio: params.includeAudio ?? false,
    });
  }

  return { courseId, blueprint };
}

async function expandBlueprintIntoCourse(params: {
  courseId: string;
  userId: string;
  brief: ProfessionalTeachingBrief;
  blueprint: CourseBlueprint;
  includeImages: boolean;
  includeAudio: boolean;
}) {
  const cfg = await getLearnStudioOptions();
  const jobId = newId("ljob");
  await db.execute({
    sql: `INSERT INTO learn_generation_jobs
          (id, course_id, user_id, stage, progress_pct, status, stage_log_json, providers_json)
          VALUES (?, ?, ?, 'research', 5, 'queued', ?, ?)`,
    args: [
      jobId,
      params.courseId,
      params.userId,
      JSON.stringify([{ stage: "queued", label: "Expanding Professional Blueprint", at: new Date().toISOString() }]),
      JSON.stringify({ text: cfg.textProvider, image: cfg.imageProvider, tts: cfg.ttsPrimary }),
    ],
  });

  await runCourseGenerationJob({
    jobId,
    courseId: params.courseId,
    userId: params.userId,
    generationProfile: "professional",
    topic: params.brief.topic,
    audience: params.brief.audience,
    learningGoal: params.brief.outcome,
    misconceptions: (params.brief.misconceptions || []).join("; "),
    priorKnowledge: params.brief.priorKnowledge,
    teachingApproach: params.brief.teachingApproach,
    sources: params.brief.sources,
    examples: params.brief.examples,
    language: params.brief.language || "English",
    depth: params.brief.pace || "standard",
    category: params.brief.category || "General",
    difficulty: params.brief.level || "Intermediate",
    includeImages: params.includeImages,
    includeAudio: params.includeAudio,
    includeVideo: false,
    useVoiceClone: false,
  });

  // Mark the first lesson as free preview by default so buyers always have a representative preview
  const firstLesson = await oneRow(
    "SELECT id FROM learn_lessons WHERE course_id = ? ORDER BY order_index ASC LIMIT 1",
    [params.courseId],
  );
  if (firstLesson) {
    await db.execute({
      sql: "UPDATE learn_lessons SET is_free_preview = 1 WHERE id = ?",
      args: [String(firstLesson.id)],
    });
  }

  // Create practical final task tied to the published outcome
  const taskOutline = params.blueprint.practicalTaskOutline;
  const rubricItems = (taskOutline?.rubric ?? [
    `Demonstrates concrete ability to achieve: ${params.brief.outcome}`,
    "Explains key decisions and resolves a realistic error or discrepancy",
  ]).map((criterion, idx) => ({
    id: `rub-${idx + 1}`,
    criterion,
    required: true,
  }));

  await db.execute({
    sql: `INSERT INTO learn_practical_tasks (id, course_id, title, outcome_statement, instructions, rubric_json, feedback_mode, sample_scenario)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(course_id) DO UPDATE SET
            title = excluded.title,
            outcome_statement = excluded.outcome_statement,
            instructions = excluded.instructions,
            rubric_json = excluded.rubric_json,
            feedback_mode = excluded.feedback_mode,
            updated_at = datetime('now')`,
    args: [
      newId("lptk"),
      params.courseId,
      taskOutline?.title || `Practical Final Task: ${params.brief.topic}`,
      params.brief.outcome,
      `Complete this practical exercise to prove you can achieve: ${params.brief.outcome}. Document your steps clearly and verify each rubric item.`,
      JSON.stringify(rubricItems),
      taskOutline?.feedbackMode || "self_check",
      `Apply ${params.brief.topic} to a realistic workplace or everyday scenario and explain how you checked for errors.`,
    ],
  });

  // Keep expanded course private draft awaiting expert review
  await db.execute({
    sql: "UPDATE learn_courses SET status = 'ready', visibility = 'private', review_status = 'draft', updated_at = datetime('now') WHERE id = ?",
    args: [params.courseId],
  });

  return { jobId };
}

// ---------------------------------------------------------------------------
// Authenticated Provider Studio Routes (/v1/learn/studio/*)
// ---------------------------------------------------------------------------
professionalStudioRoutes.use("*", requireAuth);
professionalStudioRoutes.route("/",originalResumableRoutes);

professionalStudioRoutes.get("/subscription", async (c) => {
  const user = c.get("user");
  const caps = await getProviderCapabilities(user);
  return c.json({
    required: caps.studioSubscriptionRequired,
    priceUgx: caps.studioSubscriptionPriceUgx,
    durationDays: caps.studioSubscriptionDays,
    active: caps.hasActiveStudioSubscription,
    expiresAt: caps.studioSubscriptionExpiresAt,
    canAccessStudio: caps.canAccessStudio,
    isAdminExempt: caps.isAdmin,
  });
});

professionalStudioRoutes.post("/subscription/checkout", async (c) => {
  const user = c.get("user");
  const body = await readJson(
    c,
    z.object({
      paymentMethod: z.enum(["wallet", "mobile_money", "card"]).default("wallet"),
      paymentRef: z.string().trim().max(120).optional(),
    }),
  );
  if (!body.ok) return body.res;

  await requireProviderSellAccess(user);
  const settings = await getProviderStudioSubscriptionSettings();
  const amount = settings.priceUgx;
  if (amount > 0 && body.data.paymentMethod !== "wallet") {
    throw new LearnStudioError(409, "verified_checkout_required", "Use your funded Peebee wallet until verified external subscriptions are available.");
  }
  const env = await getPlatformEnvironment();
  if (env !== "live") {
    throw new LearnStudioError(409, "sandbox_checkout_unavailable", "Use simulated Practice checkout; sandbox funds cannot activate a live subscription.");
  }
  const alreadyActive = await getActiveProviderStudioSubscription(user.sub);
  if (alreadyActive) return c.json({ ok: true, subscriptionId: alreadyActive.id, active: true, expiresAt: alreadyActive.expiresAt }, 200);
  const subId = newId("lpsub");
  const paymentRef = body.data.paymentRef || newId("lpsref");
  if (body.data.paymentRef && await oneRow("SELECT id FROM learn_provider_studio_subscriptions WHERE payment_ref = ?", [paymentRef])) {
    throw new LearnStudioError(409, "payment_reference_conflict", "This payment reference cannot activate another subscription.");
  }

  const statements: DbStatement[] = [];
  if (amount > 0) {
    const col = "wallet_balance";
    statements.push(
      {
        sql: `UPDATE users SET ${col} = ${col} - ?, updated_at = datetime('now') WHERE id = ? AND ${col} >= ?
              AND NOT EXISTS (SELECT 1 FROM learn_provider_studio_subscriptions WHERE user_id = ? AND status = 'active' AND datetime(expires_at) > datetime('now'))`,
        args: [amount, user.sub, amount, user.sub],
      },
      requireChangedRow,
      {
        sql: `INSERT INTO wallet_ledger (id, user_id, type, amount, balance_after, note, environment)
              SELECT ?, id, 'order_payment', ?, ${col}, 'Peebee Provider Studio subscription', ? FROM users WHERE id = ?`,
        args: [newId("wl"), -amount, env, user.sub],
      },
    );
  }

  statements.push({
    sql: `INSERT INTO learn_provider_studio_subscriptions
          (id, user_id, status, amount_ugx, currency, payment_method, payment_ref, starts_at, expires_at)
          SELECT ?, ?, 'active', ?, 'UGX', ?, ?, datetime('now'), datetime('now', '+' || ? || ' days')
          WHERE NOT EXISTS (SELECT 1 FROM learn_provider_studio_subscriptions WHERE payment_ref = ? OR
            (user_id = ? AND status = 'active' AND datetime(expires_at) > datetime('now')))`,
    args: [subId, user.sub, amount, body.data.paymentMethod, paymentRef, settings.durationDays, paymentRef, user.sub],
  }, requireChangedRow);

  try {
    await executeBatch(statements);
  } catch {
    const active = await getActiveProviderStudioSubscription(user.sub);
    if (active) return c.json({ ok: true, subscriptionId: active.id, active: true, expiresAt: active.expiresAt }, 200);
    throw new LearnStudioError(402, "insufficient_balance", "Subscription could not be settled. Check your wallet balance and retry.");
  }

  const active = await getActiveProviderStudioSubscription(user.sub);
  return c.json({ ok: true, subscriptionId: subId, active: Boolean(active), expiresAt: active?.expiresAt ?? null }, 201);
});

// 1. Blueprint-first Professional course creation (Provider Studio)
professionalStudioRoutes.post("/blueprint", async (c) => {
  const user = c.get("user");
  await requireProviderStudioAccess(user);
  const body = await readJson(c, teachingBriefSchema);
  if (!body.ok) return body.res;

  const originMode = user.role === "admin" ? "admin" : "provider";
  const { courseId, blueprint } = await createProfessionalDraftWithBlueprint({
    userId: user.sub,
    originMode,
    brief: body.data,
    autoExpand: false,
  });

  const course = await getCourseDetail(courseId, user.sub, false, user.role);
  return c.json({ ok: true, courseId, blueprint, course }, 201);
});

// 2. Edit/reorder blueprint before expanding
professionalStudioRoutes.patch("/courses/:id/blueprint", async (c) => {
  const user = c.get("user");
  await requireProviderStudioAccess(user);
  const courseId = c.req.param("id");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");
  if (!(await isCourseStaff(course, user.sub, user.role === "admin"))) {
    throw new LearnStudioError(403, "forbidden", "Only authorized course staff can edit this blueprint.");
  }
  if (String(course.origin_mode || "explorer") === "explorer") {
    throw new LearnStudioError(403, "explorer_readonly_blueprint", "Explorer courses do not use Professional blueprints.");
  }

  const body = await readJson(
    c,
    z.object({
      title: z.string().trim().min(2).max(180),
      subtitle: z.string().trim().max(500).default(""),
      outcome: z.string().trim().min(5).max(500),
      teachingApproach: z.string().trim().max(200).default("Worked examples"),
      modules: z.array(
        z.object({
          id: z.string(),
          title: z.string().trim().min(1).max(180),
          summary: z.string().trim().max(500).default(""),
          orderIndex: z.number().int().min(0),
          assessmentPlan: z.string().trim().max(300).optional(),
          lessons: z.array(
            z.object({
              id: z.string(),
              title: z.string().trim().min(1).max(180),
              objective: z.string().trim().max(400).default(""),
              teachingApproach: z.string().trim().max(160).optional(),
              estimatedMinutes: z.number().int().min(1).max(180).default(10),
              isFreePreview: z.boolean().optional(),
            }),
          ),
        }),
      ),
      practicalTaskOutline: z
        .object({
          title: z.string().trim().min(2).max(180),
          outcomeStatement: z.string().trim().min(5).max(500),
          feedbackMode: z.enum(["self_check", "automated", "educator_reviewed"]),
          rubric: z.array(z.string().trim().min(2).max(300)).min(1),
        })
        .optional(),
    }),
  );
  if (!body.ok) return body.res;

  const blueprint: CourseBlueprint = {
    ...body.data,
    qualityWarnings: evaluateBlueprintQuality(body.data),
  };

  await db.execute({
    sql: `UPDATE learn_courses
          SET title = ?, description = ?, blueprint_json = ?, current_revision=current_revision+1,review_status='draft',updated_at = datetime('now')
          WHERE id = ?`,
    args: [blueprint.title, blueprint.outcome, JSON.stringify(blueprint), courseId],
  });

  return c.json({ ok: true, blueprint });
});

// 3. Expand approved blueprint into full lessons, worked examples, practical task & assessments
professionalStudioRoutes.post("/courses/:id/expand", async (c) => {
  const user = c.get("user");
  await requireProviderStudioAccess(user);
  const courseId = c.req.param("id");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");
  if (!(await isCourseStaff(course, user.sub, user.role === "admin"))) {
    throw new LearnStudioError(403, "forbidden", "Only authorized course staff can expand this course.");
  }
  if (String(course.origin_mode || "explorer") === "explorer") {
    throw new LearnStudioError(403, "explorer_cannot_expand", "Explorer courses cannot use Professional expansion.");
  }
  if(String(course.status)==="published")throw new LearnStudioError(409,"published_expansion_requires_draft","Edit individual lessons in the working draft instead. Re-expansion must not replace the published students' records.");

  const body = await readJson(
    c,
    z.object({
      includeImages: z.boolean().default(false),
      includeAudio: z.boolean().default(false),
    }),
  );
  if (!body.ok) return body.res;

  const brief: ProfessionalTeachingBrief = course.teaching_brief_json
    ? (JSON.parse(String(course.teaching_brief_json)) as ProfessionalTeachingBrief)
    : {
        topic: String(course.prompt_topic),
        outcome: String(course.description || course.title),
        audience: String(course.audience || "Learners"),
      };
  const blueprint: CourseBlueprint = course.blueprint_json
    ? (JSON.parse(String(course.blueprint_json)) as CourseBlueprint)
    : buildProfessionalBlueprint(brief);

  const { jobId } = await expandBlueprintIntoCourse({
    courseId,
    userId: user.sub,
    brief,
    blueprint,
    includeImages: body.data.includeImages,
    includeAudio: body.data.includeAudio,
  });

  const detail = await getCourseDetail(courseId, user.sub, false, user.role);
  return c.json({ ok: true, jobId, course: detail });
});

// 4. Lesson-aware AI Assistant (propose changes without mutating draft or live version)
professionalStudioRoutes.post("/courses/:id/lessons/:lessonId/assist", async (c) => {
  const user = c.get("user");
  await requireProviderStudioAccess(user);
  const courseId = c.req.param("id");
  const lessonId = c.req.param("lessonId");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");
  if(String(course.origin_mode||"explorer")==="explorer")throw new LearnStudioError(403,"provider_studio_only","Create a separate authorized Provider Studio draft; learner courses cannot be authored here.");
  if (!(await isCourseStaff(course, user.sub, user.role === "admin"))) {
    throw new LearnStudioError(403, "forbidden", "Only authorized course staff can use the lesson assistant.");
  }
  const lesson = await oneRow("SELECT * FROM learn_lessons WHERE id = ? AND course_id = ? LIMIT 1", [lessonId, courseId]);
  if (!lesson) throw new LearnStudioError(404, "lesson_not_found", "Lesson not found.");

  const body = await readJson(
    c,
    z.object({
      action: z
        .enum(["write_section", "worked_example", "matching_quiz", "revise_questions", "illustrative_chart", "custom"])
        .default("custom"),
      prompt: z.string().trim().min(2).max(1200),
      selectedMaterials: z.array(z.string().trim().max(500)).max(10).default([]),
    }),
  );
  if (!body.ok) return body.res;

  const lessonTitle = String(lesson.title);
  const proposalId = newId("lprop");

  const proposedSlide =
    body.data.action === "illustrative_chart"
      ? {
          id: newId("sl"),
          heading: `${lessonTitle}: Illustrative Comparison`,
          template: "chart_visual" as const,
          bullets: ["Illustrative example values — replace with verified data before publication."],
          takeaway: "Use real measurements from your practice context when applying this pattern.",
          chart: {
            type: "bar" as const,
            title: `Illustrative Breakdown: ${lessonTitle}`,
            unit: "%",
            source: "Illustrative example (not sourced empirical data)",
            isIllustrative: true,
            showLegend: true,
            accessibleSummary: `Illustrative example comparing 3 stages in ${lessonTitle}: Stage A (30%), Stage B (45%), Stage C (25%).`,
            series: [
              { label: "Step 1", value: 30 },
              { label: "Step 2", value: 45 },
              { label: "Step 3", value: 25 },
            ],
          },
        }
      : {
          id: newId("sl"),
          heading:
            body.data.action === "worked_example"
              ? `Worked Example: ${lessonTitle}`
              : `${lessonTitle} — Draft Section`,
          template: "text_image_split" as const,
          bullets: [
            `Context: ${body.data.prompt.slice(0, 140)}`,
            "Step 1: State the starting inputs and constraints clearly.",
            "Step 2: Apply the core method step by step, checking for common errors.",
            "Step 3: Verify the final result against the lesson objective.",
          ],
          takeaway: `Always verify each step against the concrete criteria for ${lessonTitle}.`,
        };

  const proposedQuizItem =
    body.data.action === "matching_quiz" || body.data.action === "revise_questions"
      ? {
          questionType: "matching" as LearnStudioQuestionType,
          placement: "in_lesson" as const,
          difficulty: "medium" as const,
          aim: "application",
          gradingMode: "auto" as const,
          prompt: `Match each concept from ${lessonTitle} to its practical role.`,
          pairs: [
            { left: "Core Rule", right: "Guides the primary decision step" },
            { left: "Common Mistake", right: "Skipped verification check" },
            { left: "Evidence of Mastery", right: "Documented, reproducible result" },
          ],
          explanation: "Each item connects the principle in this lesson to its concrete operational role.",
        }
      : null;

  return c.json({
    ok: true,
    proposalId,
    revision:Number(course.current_revision??1),
    source:"guided_template",
    scopedTo: { courseId, lessonId, lessonTitle, selectedMaterialsCount: body.data.selectedMaterials.length },
    applied: false,
    note: "This is a guided template, not a model-generated or verified lesson. Review and replace placeholder examples before applying. Nothing has been saved or published yet.",
    proposal: {
      slide: proposedSlide,
      studyNotesAddition:
        body.data.action === "worked_example"
          ? `### Worked Example (${lessonTitle})\nPrompt focus: ${body.data.prompt}\n1. Identify inputs.\n2. Execute method.\n3. Check for common mistakes.`
          : null,
      quizItem: proposedQuizItem,
    },
  });
});

// Selected block text regeneration is a read-only proposal. Only explicit, reviewed
// draft saving can apply it, via the existing revision-checked course update.
professionalStudioRoutes.post("/courses/:id/lessons/:lessonId/rewrite-block",async c=>{
  const user=c.get("user"),courseId=c.req.param("id"),lessonId=c.req.param("lessonId");
  await requireProviderStudioAccess(user);
  if(user.practice)return c.json({error:"practice_only",message:"Real AI requests are not available in Practice."},403);
  const course=await oneRow("SELECT * FROM learn_courses WHERE id=? LIMIT 1",[courseId]);
  if(!course||String(course.origin_mode||"explorer")==="explorer"||!(await isCourseStaff(course,user.sub,user.role==="admin")))return c.json({error:"course_not_found",message:"Choose an authorized professional draft."},404);
  const lesson=await oneRow("SELECT id FROM learn_lessons WHERE id=? AND course_id=?",[lessonId,courseId]);
  if(!lesson)return c.json({error:"lesson_not_found",message:"Select an authorized teaching lesson."},404);
  const body=await readJson(c,rewriteRequestSchema);if(!body.ok)return body.res;
  if(Number(course.current_revision??1)!==body.data.revision)return c.json({error:"revision_changed",message:"This draft changed. Refresh before requesting a rewrite."},409);
  const {copy}=body.data;
  if(privateOrUnsafeText([copy.title,copy.subtitle,...copy.items.flatMap(i=>[i.title,i.subtitle])].join(" ")))return c.json({error:"private_text",message:"Remove private identifiers, links and credentials before requesting a rewrite."},400);
  const opts=await getOptions(["learn_studio_block_rewrite_enabled","learn_studio_block_rewrite_per_day","learn_studio_block_rewrite_global_per_day","learn_studio_block_rewrite_model"]);
  const daily=Math.max(0,Math.min(50,Number(opts.learn_studio_block_rewrite_per_day)||0)),global=Math.max(0,Math.min(1000,Number(opts.learn_studio_block_rewrite_global_per_day)||0));
  if(!opts.learn_studio_block_rewrite_enabled||!daily||!global)return c.json({error:"rewrite_disabled",message:"AI rewriting is not enabled. You can still edit the block manually."},403);
  const quota=await consume(`learn-block-rewrite:${user.sub}`,daily,86400);
  if(!quota.allowed)return tooManyRequests(c,quota,"Daily Studio rewrite allowance reached.");
  const total=await consume("learn-block-rewrite:global",global,86400);
  if(!total.allowed)return tooManyRequests(c,total,"Studio model budget reached.");
  const proposal=await generateStudioBlockRewrite({provider:String(opts.learn_studio_block_rewrite_model),copy,instruction:body.data.instruction}).catch(()=>null);
  if(!proposal)return c.json({error:"rewrite_unavailable",message:"No safe rewrite was returned. Keep editing manually or try again later."},503);
  const current=await oneRow("SELECT current_revision FROM learn_courses WHERE id=?",[courseId]);
  if(Number(current?.current_revision??0)!==body.data.revision)return c.json({error:"revision_changed",message:"This draft changed while the model was working. Refresh before editing."},409);
  c.header("Cache-Control","private, no-store");
  return c.json({blockId:body.data.blockId,lessonId,revision:body.data.revision,proposal,applied:false,mode:"ai_rewrite"});
});

// Selectively apply lesson assistant proposal to private draft (with undo snapshot)
professionalStudioRoutes.post("/courses/:id/lessons/:lessonId/apply-proposal", async (c) => {
  const user = c.get("user");
  await requireProviderStudioAccess(user);
  const courseId = c.req.param("id");
  const lessonId = c.req.param("lessonId");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");
  if(String(course.origin_mode||"explorer")==="explorer")throw new LearnStudioError(403,"provider_studio_only","Create a separate authorized Provider Studio draft; learner courses cannot be authored here.");
  if (!(await isCourseStaff(course, user.sub, user.role === "admin"))) {
    throw new LearnStudioError(403, "forbidden", "Only authorized course staff can apply edits.");
  }
  const lesson = await oneRow("SELECT * FROM learn_lessons WHERE id = ? AND course_id = ? LIMIT 1", [lessonId, courseId]);
  if (!lesson) throw new LearnStudioError(404, "lesson_not_found", "Lesson not found.");

  const body=await readJson(c,lessonProposalEditSchema);if(!body.ok)return body.res;
  const revision=Number(course.current_revision??1);
  if(body.data.expectedRevision!==revision)return c.json({error:"revision_changed",message:"The draft changed. Request a new proposal before editing."},409);
  const previousContent=lesson.content_json?JSON.parse(String(lesson.content_json)):{slides:[],studyNotes:""};
  if(!previousContent||typeof previousContent!=="object"||Array.isArray(previousContent))return c.json({error:"invalid_draft",message:"Open the visual Studio to repair this legacy draft."},409);
  // The saved visual course snapshot is the rendered authority. Appending to
  // legacy slide data after visual authoring would silently hide the edit.
  const first=await oneRow(`SELECT l.content_json FROM learn_lessons l JOIN learn_modules m ON m.id=l.module_id
    WHERE l.course_id=? ORDER BY m.order_index,l.order_index LIMIT 1`,[courseId]);
  if(first?.content_json&&JSON.parse(String(first.content_json)).stageData?.length)return c.json({error:"visual_draft_active",message:"This course uses a visual draft. Edit individual blocks in the visual Studio."},409);
  const scope={courseId,lessonId,userId:user.sub,revision};
  let nextContent:unknown;
  if(body.data.restoreContent){
    if(!await verifyLessonUndo(scope,body.data.restoreContent,body.data.undoGrant!))return c.json({error:"invalid_undo",message:"Undo is expired, changed or belongs to another draft."},409);
    nextContent=body.data.restoreContent;
  }else{
    const slides=Array.isArray(previousContent.slides)?previousContent.slides:[];
    if(body.data.appendSlide&&(slides.length>=60||slides.some((sl:{id?:string})=>sl?.id===body.data.appendSlide!.id)))return c.json({error:"invalid_slide",message:"Slide identity already exists or the lesson has reached its block limit."},409);
    nextContent={...previousContent,slides:body.data.appendSlide?[...slides,body.data.appendSlide]:slides,
      studyNotes:body.data.appendStudyNotes?`${String(previousContent.studyNotes||"")}\n\n${body.data.appendStudyNotes}`.trim():previousContent.studyNotes??""};
  }
  const serialized=JSON.stringify(nextContent);
  if(serialized.length>1_500_000||JSON.stringify(previousContent).length>1_500_000)return c.json({error:"draft_too_large",message:"This draft exceeds the supported size."},400);
  // Issue the inverse grant before committing so token failures cannot leave
  // an applied mutation with no undo response.
  const undoGrant=await issueLessonUndo({...scope,revision:revision+1},previousContent);
  try{
    await executeBatch([
      {sql:"UPDATE learn_courses SET current_revision=current_revision+1,review_status='draft',updated_at=datetime('now') WHERE id=? AND current_revision=?",args:[courseId,revision]},
      requireChangedRow,
      {sql:"UPDATE learn_lessons SET content_json=? WHERE id=? AND course_id=?",args:[serialized,lessonId,courseId]},
      requireChangedRow
    ]);
  }catch(err){
    const latest=await oneRow("SELECT current_revision FROM learn_courses WHERE id=?",[courseId]);
    if(Number(latest?.current_revision)!==revision)return c.json({error:"revision_changed",message:"The draft changed before saving. Refresh before editing."},409);
    throw err;
  }
  c.header("Cache-Control","private, no-store");
  return c.json({ok:true,lessonId,revision:revision+1,content:nextContent,undoSnapshot:previousContent,undoGrant});

});

// 5. Upload lesson materials with REQUIRED creator rights confirmation
professionalStudioRoutes.post("/courses/:id/assets", async (c) => {
  const user = c.get("user");
  await requireProviderStudioAccess(user);
  const courseId = c.req.param("id");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");
  if(String(course.origin_mode||"explorer")==="explorer")throw new LearnStudioError(403,"provider_studio_only","Create a separate authorized Provider Studio draft; learner courses cannot be authored here.");
  if (!(await isCourseStaff(course, user.sub, user.role === "admin"))) {
    throw new LearnStudioError(403, "forbidden", "Only authorized course staff can upload materials.");
  }

  const limit=Math.max(1,Math.min(100,Math.floor(await getNumSetting("learn_studio_original_uploads_per_day",25))));
  const quota=await consume(`learn-original-upload:${user.sub}`,limit,86_400);
  if(!quota.allowed)return tooManyRequests(c,quota,"Daily original lesson upload limit reached.");

  const body = await readJson(
    c,
    z.object({
      lessonId: z.string().trim().min(1).optional(),
      kind: z.enum(["image", "video", "audio", "document", "slide_deck"]),
      title: z.string().trim().min(1).max(180),
      mimeType: z.string().trim().min(3).max(120),
      dataBase64: z.string().min(4).max(12_000_000),
      rightsConfirmed: z.boolean(),
    }),
  );
  if (!body.ok) return body.res;

  if (!body.data.rightsConfirmed) {
    throw new LearnStudioError(
      400,
      "rights_confirmation_required",
      "You must confirm you hold the rights to upload and distribute this material.",
    );
  }

  if (body.data.lessonId && !(await oneRow("SELECT id FROM learn_lessons WHERE id=? AND course_id=?",[body.data.lessonId,courseId]))) {
    throw new LearnStudioError(404,"lesson_not_found","Select a lesson in this course.");
  }
  const bytes=decodeOriginalUpload(body.data.dataBase64);
  const mime=bytes ? originalMime(bytes,body.data.kind,body.data.mimeType) : null;
  if(!bytes || !mime) throw new LearnStudioError(400,"unsupported_asset","Select a supported image, video, audio, PDF, DOCX or PPTX file (up to 9 MB). The actual file must match its type.");
  const hash = await sha256Hex(`${courseId}:${body.data.title}:${crypto.randomUUID()}`);
  const saved = await saveMediaAsset({
    kind: body.data.kind === "audio" ? "audio" : body.data.kind === "video" ? "video" : "image",
    cacheKey: `upload:${hash}`,
    courseId,
    ownerId:user.sub,
    providerUsed: "creator-upload",
    mimeType: mime,
    bytes,
  });

  await db.execute({
    sql: `UPDATE learn_media_assets
          SET uploaded_by = ?, rights_confirmed = 1, rights_confirmed_at = datetime('now'),
              original_filename = ?, asset_kind = ?
          WHERE id = ?`,
    args: [user.sub, body.data.title, body.data.kind, saved.id],
  });

  const attachment: LessonAttachment = {
    id: newId("latt"),
    assetId: saved.id,
    kind: body.data.kind,
    title: body.data.title,
    url: saved.url,
    mimeType: mime,
    rightsConfirmed: true,
    ...(body.data.kind === "slide_deck"
      ? { note: "Attached slide deck for download/preview (not converted to editable native slides)." }
      : {}),
  };

  if (body.data.lessonId) {
    // Append against the current row, not a stale read that could lose
    // another upload. Approved live snapshots remain untouched.
    await executeBatch([
      {sql: "UPDATE learn_lessons SET attachments_json=json_insert(COALESCE(attachments_json,'[]'),'$[#]',json(?)) WHERE id=? AND course_id=?",args:[JSON.stringify(attachment),body.data.lessonId,courseId]},
      requireChangedRow,
      {sql: "UPDATE learn_courses SET current_revision=current_revision+1, review_status='draft', updated_at=datetime('now') WHERE id=?",args:[courseId]},
    ]);
  }

  return c.json({ ok: true, assetId: saved.id, attachment }, 201);
});

// Edit reviewed transcript and timed captions in the current working draft.
// The approved live snapshot is unchanged until editorial review/publish.
professionalStudioRoutes.patch("/courses/:id/lessons/:lessonId/assets/:attachmentId/accessibility",async c=>{
 const user=c.get("user");await requireProviderStudioAccess(user);
 const courseId=c.req.param("id"),lessonId=c.req.param("lessonId"),attachmentId=c.req.param("attachmentId");
 const course=await oneRow("SELECT * FROM learn_courses WHERE id=?",[courseId]);
 if(!course||String(course.origin_mode??"explorer")==="explorer"||!await isCourseStaff(course,user.sub,user.role==="admin"))throw new LearnStudioError(404,"course_not_found","Choose an authorized Provider Studio course.");
 const body=await readJson(c,z.object({expectedRevision:z.number().int().min(1),transcript:z.string().max(40_000),captionLanguage:z.string().max(16),captionsVtt:z.string().max(MAX_CAPTION_TEXT)}));
 if(!body.ok)return body.res;
 if(Number(course.current_revision??1)!==body.data.expectedRevision)return c.json({error:"revision_changed",message:"The draft changed. Refresh before editing captions."},409);
 const accessibility=parseOriginalAccessibility(body.data);
 if(!accessibility)return c.json({error:"invalid_captions",message:"Use plain text and valid non-overlapping WEBVTT captions, without styling or markup."},400);
 const lesson=await oneRow("SELECT id,attachments_json FROM learn_lessons WHERE id=? AND course_id=?",[lessonId,courseId]);
 let attachments:LessonAttachment[]=[];
 try{const parsed=JSON.parse(String(lesson?.attachments_json??"[]"));if(Array.isArray(parsed))attachments=parsed;}catch{/* invalid attachment record fails closed */}
 const attachment=attachments.find(a=>a?.id===attachmentId);
 if(!lesson||!attachment?.assetId||!["video","audio"].includes(attachment.kind)||!attachment.rightsConfirmed)throw new LearnStudioError(404,"asset_not_found","Select an original audio or video attached to this lesson.");
 const asset=await oneRow("SELECT id FROM learn_media_assets WHERE id=? AND course_id=? AND provider_used='creator-upload' AND rights_confirmed=1 AND removed_at IS NULL",[attachment.assetId,courseId]);
 if(!asset)throw new LearnStudioError(404,"asset_not_found","The original resource is unavailable.");
 const edited={...attachment,accessibility};
 const next=attachments.map(a=>a.id===attachmentId?edited:a);
 const serialized=JSON.stringify(next);
 if(serialized.length>1_000_000)return c.json({error:"resource_metadata_too_large",message:"Reduce the length of captions or transcripts on this lesson."},400);
 try{
   await executeBatch([
     {sql:"UPDATE learn_courses SET current_revision=current_revision+1,review_status='draft',updated_at=datetime('now') WHERE id=? AND current_revision=?",args:[courseId,body.data.expectedRevision]},requireChangedRow,
     {sql:"UPDATE learn_lessons SET attachments_json=? WHERE id=? AND course_id=? AND attachments_json=? AND EXISTS(SELECT 1 FROM learn_media_assets WHERE id=? AND course_id=? AND rights_confirmed=1 AND removed_at IS NULL)",args:[serialized,lessonId,courseId,String(lesson.attachments_json),attachment.assetId,courseId]},requireChangedRow,
   ]);
 }catch{return c.json({error:"revision_changed",message:"The draft or original resource changed. Refresh before saving."},409);}
 c.header("Cache-Control","private, no-store");
 return c.json({ok:true,revision:body.data.expectedRevision+1,attachment:edited});
});

// 6. Open-source-first Image Generation + Optional Premium Image Providers with explicit credit confirmation
professionalStudioRoutes.post("/courses/:id/images/generate", async (c) => {
  const user = c.get("user");
  await requireProviderStudioAccess(user);
  const courseId = c.req.param("id");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");
  if(String(course.origin_mode||"explorer")==="explorer")throw new LearnStudioError(403,"provider_studio_only","Create a separate authorized Provider Studio draft; learner courses cannot be authored here.");
  if (!(await isCourseStaff(course, user.sub, user.role === "admin"))) {
    throw new LearnStudioError(403, "forbidden", "Only authorized course staff can generate course images.");
  }

  const body = await readJson(
    c,
    z.object({
      prompt: z.string().trim().min(3).max(500),
      providerTier: z.enum(["open_default", "premium_openai", "premium_gemini"]).default("open_default"),
      confirmPremiumSpend: z.boolean().default(false),
    }),
  );
  if (!body.ok) return body.res;

  if(user.practice||!safePublicVisualQuery(body.data.prompt))return c.json({error:"invalid_prompt",message:"Use a public educational subject without private identifiers. Real image requests are unavailable in Practice."},400);
  if (body.data.providerTier === "open_default") {
    const limit=Math.max(0,Math.min(200,Math.floor(await getNumSetting("learn_studio_open_images_per_day",25))));
    if(!limit)throw new LearnStudioError(403,"image_generation_disabled","Image generation is disabled. Search licensed visuals instead.");
    const quota = await consume(`learn-open-img:${user.sub}`, limit, 86_400);
    if (!quota.allowed) {
      return tooManyRequests(c, quota, "Daily open-source image generation quota reached.");
    }
    const ai = await createLearnAiSuite(courseId);
    if (ai.config.imageProvider === "disabled") {
      throw new LearnStudioError(
        503,
        "open_image_unavailable",
        "The open-source image route is currently disabled or unavailable. Upload your own image or retry later (Peebee never silently switches to a paid proprietary provider).",
      );
    }
    const img = await ai.image.generateImage(body.data.prompt, { courseId, label: body.data.prompt });
    return c.json({
      ok: true,
      url: img.url,
      providerUsed: img.providerUsed,
      tier: "open_default",
      creditsSpent: 0,
      source:img.source??null,
    });
  }

  // Optional premium image provider path — MUST be enabled in Admin, MUST have explicit confirmation, NEVER silently spend credits!
  const premiumEnabled = await getBoolSetting("learn_premium_image_providers_enabled", false);
  if (!premiumEnabled) {
    throw new LearnStudioError(
      403,
      "premium_image_disabled",
      "Optional premium image providers are currently disabled by Peebee Admin. Use the open-source default or upload your own image.",
    );
  }
  const creditCost = Math.max(1, Math.round(await getNumSetting("learn_premium_image_credit_cost", 1)));
  const balance = await getPremiumImageCreditsBalance(user.sub);
  if (!body.data.confirmPremiumSpend) {
    return c.json(
      {
        error: "premium_confirmation_required",
        message: `This premium image request costs ${creditCost} credit(s). Your current balance is ${balance}. Confirm to proceed.`,
        creditCost,
        creditsBalance: balance,
        providerTier: body.data.providerTier,
      },
      402,
    );
  }
  if (balance < creditCost) {
    throw new LearnStudioError(
      402,
      "insufficient_premium_credits",
      `You need ${creditCost} premium image credit(s) but have ${balance}. Use the free open-source default or purchase credits.`,
    );
  }

  // There is no dedicated verified premium image adapter/settlement path in
  // this release. Never debit credits and then call the open-source image
  // route under a premium provider label, even after explicit confirmation.
  return c.json({error:"premium_provider_not_ready",message:"The selected premium image provider is not verified for billing. No credits were spent. Use licensed originals or the open image route.",creditsSpent:0,creditsRemaining:balance},503);

});

// 7. Advanced Provider Assessments (MCQ, short answer, fill-in-the-blank, ordering, matching, open_ended)
professionalStudioRoutes.put("/courses/:id/assessments/:assessmentId/questions", async (c) => {
  const user = c.get("user");
  await requireProviderStudioAccess(user);
  const courseId = c.req.param("id");
  const assessmentId = c.req.param("assessmentId");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");
  if(String(course.origin_mode||"explorer")==="explorer")throw new LearnStudioError(403,"provider_studio_only","Create a separate authorized Provider Studio draft; learner courses cannot be authored here.");
  if (!(await isCourseStaff(course, user.sub, user.role === "admin"))) {
    throw new LearnStudioError(403, "forbidden", "Only authorized course staff can edit assessments.");
  }

  const body = await readJson(
    c,
    z.object({
      questions: z.array(
        z.object({
          id: z.string().optional(),
          questionType: z.enum(["single", "short_answer", "fill_blank", "ordering", "matching", "open_ended"]).default("single"),
          placement: z.enum(["in_lesson", "between_lessons", "end_of_module", "final"]).default("in_lesson"),
          difficulty: z.enum(["easy", "medium", "hard"]).default("medium"),
          aim: z.string().trim().max(80).default("recall"),
          topicTag: z.string().trim().max(80).default("Core concept"),
          prompt: z.string().trim().min(3).max(800),
          options: z.array(z.string().max(300)).default([]),
          correctIndex: z.number().int().min(0).default(0),
          acceptedAnswers: z.array(z.string().trim().min(1).max(200)).optional(),
          items: z.array(z.string().trim().min(1).max(200)).optional(),
          pairs: z.array(z.object({ left: z.string().min(1).max(200), right: z.string().min(1).max(200) })).optional(),
          explanation: z.string().trim().max(800).default(""),
        }),
      ),
    }),
  );
  if (!body.ok) return body.res;

  if(!(await oneRow("SELECT id FROM learn_assessments WHERE id=? AND course_id=?",[assessmentId,courseId])))throw new LearnStudioError(404,"assessment_not_found","Choose an assessment in this course.");
  if(body.data.questions.some(q=>q.questionType==="single"&&(q.options.length<2||q.correctIndex>=q.options.length)))throw new LearnStudioError(400,"invalid_question","Single-answer questions require valid options and a correct answer.");
  const stmts: DbStatement[] = [
    {sql:"UPDATE learn_courses SET current_revision=current_revision+1,review_status='draft',updated_at=datetime('now') WHERE id=? AND current_revision=?",args:[courseId,Number(course.current_revision??1)]},requireChangedRow,
    { sql: "DELETE FROM learn_questions WHERE assessment_id = ?", args: [assessmentId] }
  ];
  body.data.questions.forEach((q, idx) => {
    // Open-ended questions MUST be manual grading — never silently auto-grade open-ended work!
    const gradingMode = q.questionType === "open_ended" ? "manual" : "auto";
    stmts.push({
      sql: `INSERT INTO learn_questions
            (id, assessment_id, topic_tag, prompt, options_json, correct_index, explanation, order_index,
             question_type, placement, difficulty, aim, grading_mode, accepted_answers_json, items_json, pairs_json)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        q.id || newId("lq"),
        assessmentId,
        q.topicTag,
        q.prompt,
        JSON.stringify(q.options),
        q.correctIndex,
        q.explanation,
        idx,
        q.questionType,
        q.placement,
        q.difficulty,
        q.aim,
        gradingMode,
        q.acceptedAnswers ? JSON.stringify(q.acceptedAnswers) : null,
        q.items ? JSON.stringify(q.items) : null,
        q.pairs ? JSON.stringify(q.pairs) : null,
      ],
    });
  });

  await executeBatch(stmts);
  return c.json({ ok: true, count: body.data.questions.length });
});

// 8. Practical final task authoring
professionalStudioRoutes.put("/courses/:id/practical-task", async (c) => {
  const user = c.get("user");
  await requireProviderStudioAccess(user);
  const courseId = c.req.param("id");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");
  if(String(course.origin_mode||"explorer")==="explorer")throw new LearnStudioError(403,"provider_studio_only","Create a separate authorized Provider Studio draft; learner courses cannot be authored here.");
  if (!(await isCourseStaff(course, user.sub, user.role === "admin"))) {
    throw new LearnStudioError(403, "forbidden", "Only authorized course staff can edit the practical task.");
  }

  const body = await readJson(
    c,
    z.object({
      title: z.string().trim().min(3).max(180),
      outcomeStatement: z.string().trim().min(5).max(500),
      instructions: z.string().trim().min(10).max(4000),
      feedbackMode: z.enum(["self_check", "automated", "educator_reviewed"]),
      sampleScenario: z.string().trim().max(2000).default(""),
      rubric: z
        .array(
          z.object({
            id: z.string().optional(),
            criterion: z.string().trim().min(3).max(300),
            required: z.boolean().default(true),
          }),
        )
        .min(1),
    }),
  );
  if (!body.ok) return body.res;

  const rubric = body.data.rubric.map((r, i) => ({ id: r.id || `rub-${i + 1}`, criterion: r.criterion, required: r.required }));
  const taskId = newId("lptk");

  await executeBatch([{sql:"UPDATE learn_courses SET current_revision=current_revision+1,review_status='draft',updated_at=datetime('now') WHERE id=? AND current_revision=?",args:[courseId,Number(course.current_revision??1)]},requireChangedRow,{
    sql: `INSERT INTO learn_practical_tasks (id, course_id, title, outcome_statement, instructions, rubric_json, feedback_mode, sample_scenario)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(course_id) DO UPDATE SET
            title = excluded.title,
            outcome_statement = excluded.outcome_statement,
            instructions = excluded.instructions,
            rubric_json = excluded.rubric_json,
            feedback_mode = excluded.feedback_mode,
            sample_scenario = excluded.sample_scenario,
            updated_at = datetime('now')`,
    args: [
      taskId,
      courseId,
      body.data.title,
      body.data.outcomeStatement,
      body.data.instructions,
      JSON.stringify(rubric),
      body.data.feedbackMode,
      body.data.sampleScenario,
    ],
  },requireChangedRow]);

  return c.json({ ok: true, practicalTask: { id: taskId, courseId, ...body.data, rubric } });
});

// 9. About this course, free preview lessons, and rights confirmation
professionalStudioRoutes.put("/courses/:id/about", async (c) => {
  const user = c.get("user");
  await requireProviderStudioAccess(user);
  const courseId = c.req.param("id");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");
  if(String(course.origin_mode||"explorer")==="explorer")throw new LearnStudioError(403,"provider_studio_only","Create a separate authorized Provider Studio draft; learner courses cannot be authored here.");
  if (!(await isCourseStaff(course, user.sub, user.role === "admin"))) {
    throw new LearnStudioError(403, "forbidden", "Only authorized course staff can edit About metadata.");
  }

  const body = await readJson(
    c,
    z.object({
      intendedOutcome: z.string().trim().min(5).max(500),
      creatorBio: z.string().trim().max(1500).optional(),
      credentials: z
        .array(
          z.object({
            label: z.string().trim().min(2).max(200),
            verificationStatus: z.enum(["self_reported", "verified"]).default("self_reported"),
          }),
        )
        .max(10)
        .optional(),
      aiAssistanceNote: z.string().trim().max(600).optional(),
      materialsIncluded: z.array(z.string().trim().min(2).max(200)).max(15).optional(),
      freePreviewLessonIds: z.array(z.string()).optional(),
      rightsConfirmed: z.boolean().optional(),
      allowsMinors: z.boolean().optional(),
    }),
  );
  if (!body.ok) return body.res;

  // Only Admin can mark a credential as "verified"; Providers default to "self_reported"
  const safeCredentials = (body.data.credentials || []).map((cred) => ({
    label: cred.label,
    verificationStatus: user.role === "admin" ? cred.verificationStatus : ("self_reported" as const),
  }));

  const about: CourseAboutMetadata = {
    intendedOutcome: body.data.intendedOutcome,
    creatorBio: body.data.creatorBio,
    credentials: safeCredentials,
    aiAssistanceNote: body.data.aiAssistanceNote,
    materialsIncluded: body.data.materialsIncluded,
  };

  const writes:DbStatement[]=[];
  writes.push({
    sql: `UPDATE learn_courses
          SET about_json = ?,
              rights_confirmed_at = CASE WHEN ? = 1 THEN COALESCE(rights_confirmed_at, datetime('now')) ELSE rights_confirmed_at END,
              rights_confirmed_by = CASE WHEN ? = 1 THEN COALESCE(rights_confirmed_by, ?) ELSE rights_confirmed_by END,
              allows_minors = COALESCE(?, allows_minors),
              current_revision=current_revision+1,review_status='draft',updated_at = datetime('now')
          WHERE id = ? AND current_revision=?`,
    args: [
      JSON.stringify(about),
      body.data.rightsConfirmed ? 1 : 0,
      body.data.rightsConfirmed ? 1 : 0,
      user.sub,
      body.data.allowsMinors === undefined ? null : body.data.allowsMinors ? 1 : 0,
      courseId,Number(course.current_revision??1),
    ],
  },requireChangedRow);

  if (body.data.freePreviewLessonIds) {
    writes.push({ sql: "UPDATE learn_lessons SET is_free_preview = 0 WHERE course_id = ?", args: [courseId] });
    for (const lid of body.data.freePreviewLessonIds) {
      writes.push({
        sql: "UPDATE learn_lessons SET is_free_preview = 1 WHERE id = ? AND course_id = ?",
        args: [lid, courseId],
      },requireChangedRow);
    }
  }

  await executeBatch(writes);

  return c.json({ ok: true, about });
});

// 10. Expert Review, Approval, and Revisioned Paid Publication
professionalStudioRoutes.post("/courses/:id/submit-review", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");
  if (!(await isCourseStaff(course, user.sub, user.role === "admin"))) {
    throw new LearnStudioError(403, "forbidden", "Only authorized course staff can submit for review.");
  }
  if (String(course.origin_mode || "explorer") === "explorer") {
    throw new LearnStudioError(403, "explorer_no_review", "Customer Explorer courses cannot enter paid review.");
  }

  const body = await readJson(
    c,
    z.object({
      correctionSummary: z.string().trim().max(1000).optional(),
      isSignificantCorrection: z.boolean().default(false),
    }),
  );
  if (!body.ok) return body.res;

  const detail = await getCourseDetail(courseId, user.sub, false, user.role);
  if(!detail.modules.some(m=>m.lessons.length>0))throw new LearnStudioError(409,"course_content_required","Create and review the course lessons before submitting an edition.");
  const revNum = Number(course.current_revision ?? 1);
  const existing=await oneRow("SELECT status FROM learn_course_revisions WHERE course_id=? AND revision_number=?",[courseId,revNum]);
  if(existing?.status==="pending_review"&&course.review_status==="pending_review")return c.json({ok:true,revisionNumber:revNum,reviewStatus:"pending_review"});
  if(existing)throw new LearnStudioError(409,"review_revision_already_recorded","Make a new draft edit before submitting another review of this course.");
  const revId=newId("lrev");
  const snapshotJson=JSON.stringify({title:detail.title,description:detail.description,about:detail.about,modules:detail.modules,finalExam:detail.finalExam,
    practicalTask:detail.practicalTask,narration:detail.narration});
  try{
    await executeBatch([
      {sql:"UPDATE learn_courses SET review_status='pending_review',updated_at=datetime('now') WHERE id=? AND current_revision=?",args:[courseId,revNum]},requireChangedRow,
      {sql:`INSERT INTO learn_course_revisions(id,course_id,revision_number,status,created_by,correction_summary,is_significant_correction,snapshot_json)
        VALUES(?,?,?,'pending_review',?,?,?,?)`,args:[revId,courseId,revNum,user.sub,body.data.correctionSummary??null,body.data.isSignificantCorrection?1:0,snapshotJson]},
    ]);
  }catch{throw new LearnStudioError(409,"review_draft_changed","The draft or review changed. Reload the current edition before submitting.");}
  return c.json({ ok: true, revisionNumber: revNum, reviewStatus: "pending_review" });
});

professionalStudioRoutes.post("/courses/:id/review", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");
  if(String(course.origin_mode||"explorer")==="explorer")throw new LearnStudioError(403,"provider_studio_only","Create a separate authorized Provider Studio draft; learner courses cannot be authored here.");
  if (!(await isCourseStaff(course, user.sub, user.role === "admin"))) {
    throw new LearnStudioError(403, "forbidden", "Only an authorized reviewer, educator, or Admin can review this edition.");
  }

  const body = await readJson(
    c,
    z.object({
      decision: z.enum(["approved", "changes_requested"]),
      reviewerName: z.string().trim().min(2).max(120),
      notes: z.string().trim().max(1500).default(""),
    }),
  );
  if (!body.ok) return body.res;

  const revNum = Number(course.current_revision ?? 1);
  // Server-computed independence: never claim independent review if the creator reviewed their own course!
  const isIndependent = String(course.creator_id) !== user.sub ? 1 : 0;

  try{await executeBatch([{
    sql: `UPDATE learn_course_revisions
          SET status = ?, reviewed_by = ?, reviewer_name = ?, reviewer_is_independent = ?,
              review_notes = ?, reviewed_at = datetime('now')
          WHERE course_id = ? AND revision_number = ? AND status='pending_review'`,
    args: [body.data.decision, user.sub, body.data.reviewerName, isIndependent, body.data.notes, courseId, revNum],
  },requireChangedRow,{
    sql: `UPDATE learn_courses
          SET review_status = ?, reviewed_by = ?, reviewer_name = ?, reviewer_is_independent = ?,
              reviewed_at = datetime('now'), updated_at = datetime('now')
          WHERE id = ? AND current_revision=? AND review_status='pending_review'`,
    args: [body.data.decision, user.sub, body.data.reviewerName, isIndependent, courseId,revNum],
  },requireChangedRow]);}catch{throw new LearnStudioError(409,"review_draft_changed","Only the exact pending revision can be reviewed. Reload the current draft.");}

  return c.json({
    ok: true,
    revisionNumber: revNum,
    reviewStatus: body.data.decision,
    reviewerName: body.data.reviewerName,
    reviewerIsIndependent: Boolean(isIndependent),
  });
});

professionalStudioRoutes.post("/courses/:id/publish", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");
  if (!(await isCourseStaff(course, user.sub, user.role === "admin"))) {
    throw new LearnStudioError(403, "forbidden", "Only authorized course staff can publish this course.");
  }
  if (String(course.origin_mode || "explorer") === "explorer") {
    throw new LearnStudioError(403, "explorer_cannot_monetize", "Explorer courses cannot be published through the paid Professional flow.");
  }
  await requireProviderSellAccess(user);

  const body = await readJson(
    c,
    z.object({
      monetizationType: z.enum(["free", "paid", "certificate_paid"]).default("paid"),
      priceAmount: z.number().int().min(0).max(50_000_000).default(0),
      certificatePriceAmount: z.number().int().min(0).max(50_000_000).default(0),
      visibility: z.enum(["public", "unlisted"]).default("public"),
    }),
  );
  if (!body.ok) return body.res;

  const isPaid = body.data.monetizationType !== "free" || body.data.priceAmount > 0 || body.data.certificatePriceAmount > 0;
  const revNum = Number(course.current_revision ?? 1);
  const rev = await oneRow(
    "SELECT * FROM learn_course_revisions WHERE course_id = ? AND revision_number = ? LIMIT 1",
    [courseId, revNum],
  );

  if (String(course.review_status) !== "approved" || !rev || String(rev.status) !== "approved") {
    throw new LearnStudioError(
      403,
      "review_required_before_publish",
      "The exact current revision must be reviewed and approved before publication.",
    );
  }

  if (isPaid) {
    if (!course.rights_confirmed_at) {
      throw new LearnStudioError(400, "rights_confirmation_required", "Confirm rights to all course materials before paid publication.");
    }
    const task = await oneRow("SELECT id FROM learn_practical_tasks WHERE course_id = ? LIMIT 1", [courseId]);
    if (!task) {
      throw new LearnStudioError(400, "practical_task_required", "Paid professional courses require a practical final task tied to the learning outcome.");
    }
    const previewCount = await oneRow(
      "SELECT COUNT(*) AS cnt FROM learn_lessons WHERE course_id = ? AND is_free_preview = 1",
      [courseId],
    );
    if (Number(previewCount?.cnt ?? 0) < 1) {
      throw new LearnStudioError(400, "free_preview_required", "Paid courses must include at least one representative free preview lesson.");
    }
  }

  // Publish the approved immutable snapshot so future draft edits don't alter the live version!
  const byline = String(course.origin_mode) === "admin" ? "Course by Peebee" : String(course.author_byline || "");
  try{await executeBatch([{
    sql: `UPDATE learn_courses
          SET status = 'published',
              visibility = ?,
              monetization_type = ?,
              price_amount = ?,
              certificate_price_amount = ?,
              author_byline = ?,
              published_revision = ?,
              live_snapshot_json = ?,
              last_correction_note = CASE WHEN ? = 1 THEN ? ELSE last_correction_note END,
              last_corrected_at = CASE WHEN ? = 1 THEN datetime('now') ELSE last_corrected_at END,
              updated_at = datetime('now')
          WHERE id = ? AND current_revision=? AND review_status='approved'`,
    args: [
      body.data.visibility,
      body.data.monetizationType,
      body.data.priceAmount,
      body.data.certificatePriceAmount,
      byline,
      revNum,
      String(rev.snapshot_json),
      Number(rev.is_significant_correction ?? 0),
      rev.correction_summary ? String(rev.correction_summary) : null,
      Number(rev.is_significant_correction ?? 0),
      courseId,revNum,
    ],
  },requireChangedRow,{
    sql: "UPDATE learn_course_revisions SET status = 'published', published_by = ?, published_at = datetime('now') WHERE id = ? AND status='approved'",
    args: [user.sub, String(rev.id)],
  },requireChangedRow]);}catch{throw new LearnStudioError(409,"publication_draft_changed","The current course or review changed. Reload the approved draft before publishing.");}

  // Notify affected enrolled learners on significant corrections while preserving their progress & access!
  let notifiedCount = 0;
  if (Number(rev.is_significant_correction ?? 0) === 1 && rev.correction_summary) {
    const enrolled = await db.execute({
      sql: "SELECT user_id FROM learn_enrollments WHERE course_id = ?",
      args: [courseId],
    });
    for (const row of enrolled.rows as Row[]) {
      await db.execute({
        sql: `INSERT INTO learn_course_notifications (id, course_id, user_id, kind, title, body, revision_number)
              VALUES (?, ?, ?, 'significant_correction', ?, ?, ?)`,
        args: [
          newId("lnot"),
          courseId,
          String(row.user_id),
          `Course updated (v${revNum}): ${String(course.title)}`,
          String(rev.correction_summary),
          revNum,
        ],
      });
      notifiedCount += 1;
    }
  }

  const updated = await getCourseDetail(courseId, user.sub, false, user.role);
  return c.json({ ok: true, publishedRevision: revNum, notifiedCount, course: updated });
});

// 11. Course withdrawal (distinguish stopping new sales from revoking access)
professionalStudioRoutes.post("/courses/:id/withdraw", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");
  if(String(course.origin_mode||"explorer")==="explorer")throw new LearnStudioError(403,"provider_studio_only","Create a separate authorized Provider Studio draft; learner courses cannot be authored here.");
  if (!(await isCourseStaff(course, user.sub, user.role === "admin"))) {
    throw new LearnStudioError(403, "forbidden", "Only authorized course staff can withdraw this course.");
  }

  const body = await readJson(
    c,
    z.object({
      mode: z.enum(["withdrawn_from_sale", "access_revoked", "active"]),
      reason: z.string().trim().min(3).max(600),
      refundGuidance: z.string().trim().max(1000).optional(),
    }),
  );
  if (!body.ok) return body.res;

  if (body.data.mode === "access_revoked" && !body.data.refundGuidance) {
    throw new LearnStudioError(
      400,
      "refund_guidance_required",
      "Revoking existing learner access requires explicit buyer support and refund guidance.",
    );
  }

  await db.execute({
    sql: `UPDATE learn_courses
          SET withdrawal_state = ?, withdrawal_reason = ?, refund_guidance = ?, updated_at = datetime('now')
          WHERE id = ?`,
    args: [body.data.mode, body.data.reason, body.data.refundGuidance ?? null, courseId],
  });

  return c.json({
    ok: true,
    withdrawalState: body.data.mode,
    preservesExistingBuyerAccess: body.data.mode !== "access_revoked",
  });
});

// ---------------------------------------------------------------------------
// Admin Shared Professional Generation & Asset Moderation (/v1/admin/learn-studio/*)
// ---------------------------------------------------------------------------
adminProfessionalStudioRoutes.use("*", requireAuth, requireRole("admin"));
adminProfessionalStudioRoutes.route("/",controlledLearnRefundRoutes);

/**
 * Shared Professional generation endpoint for Admin single, batch, and scheduled jobs.
 * Uses the EXACT same Professional generation engine as Provider Studio.
 * Idempotent on idempotencyKey so retries never duplicate courses or lose school links.
 */
adminProfessionalStudioRoutes.post("/generate", async (c) => {
  const user = c.get("user");
  const body = await readJson(
    c,
    z.object({
      idempotencyKey: z.string().trim().min(3).max(120).optional(),
      jobKind: z.enum(["single", "batch_item", "scheduled"]).default("single"),
      batchId: z.string().trim().max(120).optional(),
      scheduleId: z.string().trim().max(120).optional(),
      autoExpand: z.boolean().default(true),
      brief: teachingBriefSchema,
    }),
  );
  if (!body.ok) return body.res;

  // Idempotency check: retries preserve profile, brief, school link, and NEVER duplicate courses!
  if (body.data.idempotencyKey) {
    const existing = await oneRow(
      "SELECT * FROM learn_professional_jobs WHERE idempotency_key = ? LIMIT 1",
      [body.data.idempotencyKey],
    );
    if (existing && existing.course_id) {
      const course = await getCourseDetail(String(existing.course_id), user.sub, false, "admin");
      return c.json({ ok: true, idempotentReplay: true, jobId: String(existing.id), course });
    }
  }

  const jobId = newId("lpjob");
  await db.execute({
    sql: `INSERT INTO learn_professional_jobs
          (id, idempotency_key, origin_mode, job_kind, batch_id, schedule_id, requested_by, destination_school_id, brief_json, status, attempts)
          VALUES (?, ?, 'admin', ?, ?, ?, ?, ?, ?, 'running', 1)
          ON CONFLICT(idempotency_key) DO UPDATE SET attempts = attempts + 1, status = 'running', updated_at = datetime('now')`,
    args: [
      jobId,
      body.data.idempotencyKey ?? null,
      body.data.jobKind,
      body.data.batchId ?? null,
      body.data.scheduleId ?? null,
      user.sub,
      body.data.brief.destinationSchoolId ?? null,
      JSON.stringify(body.data.brief),
    ],
  });

  try {
    const { courseId, blueprint } = await createProfessionalDraftWithBlueprint({
      userId: user.sub,
      originMode: "admin",
      brief: body.data.brief,
      autoExpand: body.data.autoExpand,
      includeImages: false,
      includeAudio: false,
    });

    await db.execute({
      sql: "UPDATE learn_professional_jobs SET course_id = ?, status = 'completed', updated_at = datetime('now') WHERE id = ?",
      args: [courseId, jobId],
    });

    const course = await getCourseDetail(courseId, user.sub, false, "admin");
    return c.json({ ok: true, jobId, courseId, blueprint, course }, 201);
  } catch (err) {
    const code = err instanceof LearnStudioError ? err.code : "generation_failed";
    const msg = err instanceof Error ? err.message : "Generation failed.";
    const status = code === "school_unavailable" ? "paused" : "failed";
    await db.execute({
      sql: "UPDATE learn_professional_jobs SET status = ?, error_code = ?, error_message = ?, updated_at = datetime('now') WHERE id = ?",
      args: [status, code, msg, jobId],
    });
    throw err;
  }
});

// Admin removes a disputed uploaded media asset without disrupting unaffected lessons/courses
adminProfessionalStudioRoutes.post("/assets/:assetId/remove", async (c) => {
  const user = c.get("user");
  const assetId = c.req.param("assetId");
  const body = await readJson(
    c,
    z.object({
      reason: z.string().trim().min(3).max(500),
    }),
  );
  if (!body.ok) return body.res;

  const asset = await oneRow("SELECT id FROM learn_media_assets WHERE id = ? LIMIT 1", [assetId]);
  if (!asset) throw new LearnStudioError(404, "asset_not_found", "Media asset not found.");

  await db.execute({
    sql: "UPDATE learn_media_assets SET removed_at = datetime('now'), removed_by = ?, removal_reason = ? WHERE id = ?",
    args: [user.sub, body.data.reason, assetId],
  });

  return c.json({ ok: true, assetId, removed: true });
});

// Admin grants premium image credits to a creator account (separate from Studio & school subscriptions)
adminProfessionalStudioRoutes.post("/credits/grant", async (c) => {
  const body = await readJson(
    c,
    z.object({
      userId: z.string().trim().min(1),
      credits: z.number().int().min(1).max(10_000),
      reason: z.string().trim().min(2).max(200).default("admin_grant"),
    }),
  );
  if (!body.ok) return body.res;

  await executeBatch([
    {
      sql: `INSERT INTO learn_ai_credit_balances (user_id, credits_balance, total_purchased, total_spent)
            VALUES (?, ?, ?, 0)
            ON CONFLICT(user_id) DO UPDATE SET
              credits_balance = credits_balance + excluded.credits_balance,
              total_purchased = total_purchased + excluded.total_purchased,
              updated_at = datetime('now')`,
      args: [body.data.userId, body.data.credits, body.data.credits],
    },
    {
      sql: "INSERT INTO learn_ai_credit_ledger (id, user_id, delta, reason) VALUES (?, ?, ?, ?)",
      args: [newId("lacl"), body.data.userId, body.data.credits, body.data.reason],
    },
  ]);

  const balance = await getPremiumImageCreditsBalance(body.data.userId);
  return c.json({ ok: true, userId: body.data.userId, creditsBalance: balance });
});
