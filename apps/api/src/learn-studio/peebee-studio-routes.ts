import type { InArgs } from "@libsql/client/web";
import { Hono } from "hono";
import { z } from "zod";
import { PEEBEE_PUBLIC_AUTHOR_LABEL, type CourseDepth } from "@peebee/shared";
import { logActivity } from "../admin/activity.js";
import { requirePermission } from "../admin/permissions.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { db } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { clientIp } from "../lib/ratelimit.js";
import { hasColumn, tablesExist } from "../lib/schema.js";
import { getLearnStudioOptions } from "./ai/config.js";
import { runCourseGenerationJob } from "./pipeline.js";
import {
  computeNextRunAt,
  executeScheduledJob,
  scheduledJobsReady,
  type ScheduleKind,
} from "./scheduled-jobs.js";
import {
  LearnStudioError,
  ensureLearnUser,
  getCourseDetail,
  learnStudioReady,
  mapCourseSummary,
  oneRow,
  slugifyCourseTopic,
} from "./service.js";

type Row = Record<string, unknown>;

export const peebeeCourseStudioAdminRoutes = new Hono();
const gate = [requireAuth, requireRole("admin"), requirePermission("settings.manage")] as const;

export const PEEBEE_STUDIO_TABLES = ["learn_studio_batches", "learn_studio_batch_items"] as const;

export async function peebeeStudioReady(): Promise<boolean> {
  const [baseReady, studioTablesReady, hasCol] = await Promise.all([
    learnStudioReady(),
    tablesExist(PEEBEE_STUDIO_TABLES),
    hasColumn("learn_courses", "is_peebee_authored"),
  ]);
  return baseReady && studioTablesReady && hasCol;
}

export function normalizeTopicKey(topic: string): string {
  return topic.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Validates a destination school for Peebee Course Studio.
 * - null/undefined/empty -> Standalone (no school).
 * - non-empty -> Must be an active Peebee-owned school (`is_peebee_school = 1`).
 * Never silently falls back to standalone if a school is missing, suspended, or belongs to another educator.
 */
export async function validatePeebeeDestinationSchool(
  schoolId: string | null | undefined,
): Promise<{ id: string; name: string; slug: string } | null> {
  const clean = schoolId?.trim();
  if (!clean) return null;

  const hasFlag = await hasColumn("edu_schools", "is_peebee_school");
  if (!hasFlag) {
    throw new LearnStudioError(
      503,
      "migration_pending",
      "Peebee Schools requires migration 0208_peebee_course_studio.sql to be applied.",
    );
  }

  const school = await oneRow(
    `SELECT id, name, slug, status, is_peebee_school
     FROM edu_schools
     WHERE id = ?
     LIMIT 1`,
    [clean],
  );
  if (!school) {
    throw new LearnStudioError(
      409,
      "school_unavailable",
      "The selected Peebee school no longer exists. Choose an active Peebee school or switch destination to Standalone.",
    );
  }
  if (Number(school.is_peebee_school ?? 0) !== 1) {
    throw new LearnStudioError(
      403,
      "school_forbidden",
      "Peebee Course Studio can only target Peebee-managed schools, never another educator's school.",
    );
  }
  if (String(school.status) !== "active") {
    throw new LearnStudioError(
      409,
      "school_unavailable",
      `School "${String(school.name)}" is currently ${String(school.status)} and cannot receive new generated courses.`,
    );
  }
  return {
    id: String(school.id),
    name: String(school.name),
    slug: String(school.slug),
  };
}

export type GeneratePeebeeDraftInput = {
  adminUserId: string;
  topic: string;
  schoolId?: string | null;
  audience?: string;
  learningGoal?: string;
  misconceptions?: string;
  language?: string;
  depth?: CourseDepth;
  category?: string;
  difficulty?: string;
  includeImages?: boolean;
  includeAudio?: boolean;
  existingCourseId?: string | null;
};

export type GeneratePeebeeDraftResult =
  | { ok: true; courseId: string; jobId: string; title: string; slug: string }
  | { ok: false; courseId: string | null; jobId: string | null; errorMessage: string; schoolUnavailable?: boolean };

/**
 * Generates a single Peebee-authored course as a PRIVATE DRAFT.
 * - Links `school_id` from the moment the draft row is created.
 * - Never publishes automatically.
 * - Never silently drops `school_id` if the school is unavailable.
 */
export async function generatePeebeeDraftCourse(
  input: GeneratePeebeeDraftInput,
): Promise<GeneratePeebeeDraftResult> {
  let destination: { id: string; name: string; slug: string } | null = null;
  try {
    destination = await validatePeebeeDestinationSchool(input.schoolId);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Selected Peebee school is unavailable.";
    return { ok: false, courseId: input.existingCourseId ?? null, jobId: null, errorMessage: msg, schoolUnavailable: true };
  }

  const creator = await ensureLearnUser(input.adminUserId);
  const cfg = await getLearnStudioOptions();

  const audience = input.audience?.trim() || "Curious adult reading for themselves";
  const language = input.language?.trim() && input.language.trim().toLowerCase() !== "auto"
    ? input.language.trim()
    : "English";
  const depth: CourseDepth = input.depth ?? "standard";
  const category = input.category?.trim() || "General";
  const difficulty = input.difficulty?.trim() || "Beginner";

  const existing = input.existingCourseId
    ? await oneRow("SELECT id, slug FROM learn_courses WHERE id = ? LIMIT 1", [input.existingCourseId])
    : null;

  const courseId = existing ? String(existing.id) : newId("lcrs");
  const slug = existing ? String(existing.slug) : slugifyCourseTopic(input.topic);
  const jobId = newId("ljob");

  if (!existing) {
    await db.execute({
      sql: `INSERT INTO learn_courses
            (id, creator_id, title, slug, prompt_topic, description, category, difficulty, language, audience, module_length,
             status, visibility, monetization_type, price_amount, certificate_price_amount, platform_fee_pct, llm_provider_used,
             is_peebee_authored, school_id, created_by_admin_id)
            VALUES (?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, 'generating', 'private', 'free', 0, 0, ?, ?, 1, ?, ?)`,
      args: [
        courseId,
        creator.id,
        input.topic.slice(0, 120),
        slug,
        input.topic,
        category,
        difficulty,
        language,
        audience,
        depth,
        cfg.platformFeePct,
        cfg.lessonProvider,
        destination?.id ?? null,
        input.adminUserId,
      ],
    });
  } else {
    await db.execute({
      sql: `UPDATE learn_courses
            SET status = 'generating',
                visibility = 'private',
                is_peebee_authored = 1,
                school_id = ?,
                updated_at = datetime('now')
            WHERE id = ?`,
      args: [destination?.id ?? null, courseId],
    });
  }

  await db.execute({
    sql: `INSERT INTO learn_generation_jobs
          (id, course_id, user_id, stage, progress_pct, status, stage_log_json, providers_json)
          VALUES (?, ?, ?, 'research', 5, 'queued', ?, ?)`,
    args: [
      jobId,
      courseId,
      input.adminUserId,
      JSON.stringify([{ stage: "queued", label: "Queued in Peebee Course Studio", at: new Date().toISOString() }]),
      JSON.stringify({ text: cfg.lessonProvider, image: cfg.imageProvider }),
    ],
  });

  await runCourseGenerationJob({
    jobId,
    courseId,
    userId: input.adminUserId,
    topic: input.topic,
    audience,
    learningGoal: input.learningGoal?.trim() || undefined,
    misconceptions: input.misconceptions?.trim() || undefined,
    language,
    depth,
    preset: "mobile_default",
    category,
    difficulty,
    includeImages: input.includeImages !== false,
    includeAudio: Boolean(input.includeAudio),
    includeVideo: false,
    useVoiceClone: false,
  });

  const afterRow = await oneRow(
    `SELECT id, title, slug, status FROM learn_courses WHERE id = ? LIMIT 1`,
    [courseId],
  );
  if (!afterRow || afterRow.status === "failed") {
    const jobRow = await oneRow(
      `SELECT error_message FROM learn_generation_jobs WHERE id = ? LIMIT 1`,
      [jobId],
    );
    return {
      ok: false,
      courseId,
      jobId,
      errorMessage: String(jobRow?.error_message || "Course generation failed."),
    };
  }

  // Always save generated Admin courses as private drafts â€” never auto-publish.
  await db.execute({
    sql: `UPDATE learn_courses
          SET status = 'draft',
              visibility = 'private',
              is_peebee_authored = 1,
              school_id = ?,
              updated_at = datetime('now')
          WHERE id = ?`,
    args: [destination?.id ?? null, courseId],
  });

  return {
    ok: true,
    courseId,
    jobId,
    title: String(afterRow.title),
    slug: String(afterRow.slug),
  };
}

async function resolveAdminNames(ids: Array<string | null | undefined>): Promise<Map<string, { id: string; name: string; email: string }>> {
  const unique = Array.from(new Set(ids.filter((x): x is string => Boolean(x && x.trim()))));
  const map = new Map<string, { id: string; name: string; email: string }>();
  if (unique.length === 0) return map;
  const placeholders = unique.map(() => "?").join(", ");
  const res = await db.execute({
    sql: `SELECT id, name, email FROM users WHERE id IN (${placeholders})`,
    args: unique,
  });
  for (const row of res.rows as Row[]) {
    map.set(String(row.id), {
      id: String(row.id),
      name: String(row.name || "Admin"),
      email: String(row.email || ""),
    });
  }
  return map;
}

async function recomputeBatchState(batchId: string): Promise<void> {
  const agg = await oneRow(
    `SELECT
       COUNT(*) AS total,
       SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed,
       SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed,
       SUM(CASE WHEN status IN ('queued', 'running') THEN 1 ELSE 0 END) AS pending
     FROM learn_studio_batch_items
     WHERE batch_id = ?`,
    [batchId],
  );
  const total = Number(agg?.total ?? 0);
  const completed = Number(agg?.completed ?? 0);
  const failed = Number(agg?.failed ?? 0);
  const pending = Number(agg?.pending ?? 0);

  let status: "queued" | "running" | "completed" | "partial" | "failed" = "completed";
  if (pending > 0) status = "running";
  else if (failed === 0 && completed >= total) status = "completed";
  else if (completed > 0 && failed > 0) status = "partial";
  else if (failed > 0 && completed === 0) status = "failed";

  await db.execute({
    sql: `UPDATE learn_studio_batches
          SET status = ?, total_items = ?, completed_items = ?, failed_items = ?, updated_at = datetime('now')
          WHERE id = ?`,
    args: [status, total, completed, failed, batchId],
  });
}

async function runBatchItems(batchId: string, adminUserId: string, itemIds?: string[]): Promise<void> {
  const batch = await oneRow("SELECT * FROM learn_studio_batches WHERE id = ? LIMIT 1", [batchId]);
  if (!batch) return;

  await db.execute({
    sql: "UPDATE learn_studio_batches SET status = 'running', updated_at = datetime('now') WHERE id = ?",
    args: [batchId],
  });

  const whereItems = itemIds && itemIds.length > 0
    ? `batch_id = ? AND id IN (${itemIds.map(() => "?").join(", ")})`
    : `batch_id = ? AND status = 'queued'`;
  const args: InArgs = itemIds && itemIds.length > 0 ? [batchId, ...itemIds] : [batchId];

  const itemsRes = await db.execute({
    sql: `SELECT * FROM learn_studio_batch_items WHERE ${whereItems} ORDER BY position ASC`,
    args,
  });

  for (const item of itemsRes.rows as Row[]) {
    if (String(item.status) === "completed") continue;
    const itemId = String(item.id);

    await db.execute({
      sql: `UPDATE learn_studio_batch_items
            SET status = 'running', attempts = attempts + 1, error_message = NULL, updated_at = datetime('now')
            WHERE id = ?`,
      args: [itemId],
    });

    const result = await generatePeebeeDraftCourse({
      adminUserId,
      topic: String(item.topic),
      schoolId: batch.school_id ? String(batch.school_id) : null,
      audience: String(batch.audience || "Curious adult reading for themselves"),
      learningGoal: String(batch.learning_goal || ""),
      misconceptions: String(batch.misconceptions || ""),
      language: String(batch.language || "English"),
      depth: (batch.depth as CourseDepth) || "standard",
      category: String(batch.category || "General"),
      difficulty: String(batch.difficulty || "Beginner"),
      includeImages: Number(batch.include_images ?? 1) === 1,
      includeAudio: Number(batch.include_audio ?? 0) === 1,
      existingCourseId: item.course_id ? String(item.course_id) : null,
    });

    if (result.ok) {
      await db.execute({
        sql: `UPDATE learn_studio_batch_items
              SET status = 'completed', course_id = ?, job_id = ?, error_message = NULL, updated_at = datetime('now')
              WHERE id = ?`,
        args: [result.courseId, result.jobId, itemId],
      });
    } else {
      await db.execute({
        sql: `UPDATE learn_studio_batch_items
              SET status = 'failed', course_id = COALESCE(?, course_id), job_id = COALESCE(?, job_id), error_message = ?, updated_at = datetime('now')
              WHERE id = ?`,
        args: [result.courseId, result.jobId, result.errorMessage, itemId],
      });
      // If destination school became unavailable, fail remaining queued items clearly â€” never fall back to standalone.
      if (result.schoolUnavailable) {
        await db.execute({
          sql: `UPDATE learn_studio_batch_items
                SET status = 'failed', error_message = ?, updated_at = datetime('now')
                WHERE batch_id = ? AND status = 'queued'`,
          args: [result.errorMessage, batchId],
        });
        break;
      }
    }

    await recomputeBatchState(batchId);
  }

  await recomputeBatchState(batchId);
}

async function loadBatchDetail(batchId: string) {
  const batch = await oneRow(
    `SELECT b.*, s.name AS school_name, s.slug AS school_slug
     FROM learn_studio_batches b
     LEFT JOIN edu_schools s ON s.id = b.school_id
     WHERE b.id = ?
     LIMIT 1`,
    [batchId],
  );
  if (!batch) return null;

  const itemsRes = await db.execute({
    sql: `SELECT i.*, c.title AS course_title, c.slug AS course_slug, c.status AS course_status, c.visibility AS course_visibility, c.school_id AS course_school_id
          FROM learn_studio_batch_items i
          LEFT JOIN learn_courses c ON c.id = i.course_id
          WHERE i.batch_id = ?
          ORDER BY i.position ASC`,
    args: [batchId],
  });

  const adminMap = await resolveAdminNames([batch.created_by_admin_id ? String(batch.created_by_admin_id) : null]);
  const creatorAdmin = batch.created_by_admin_id ? adminMap.get(String(batch.created_by_admin_id)) ?? null : null;

  return {
    id: String(batch.id),
    title: String(batch.title || ""),
    schoolId: batch.school_id ? String(batch.school_id) : null,
    schoolName: batch.school_name ? String(batch.school_name) : null,
    schoolSlug: batch.school_slug ? String(batch.school_slug) : null,
    audience: String(batch.audience || ""),
    learningGoal: String(batch.learning_goal || ""),
    misconceptions: String(batch.misconceptions || ""),
    language: String(batch.language || "English"),
    depth: String(batch.depth || "standard"),
    category: String(batch.category || "General"),
    difficulty: String(batch.difficulty || "Beginner"),
    includeImages: Number(batch.include_images ?? 1) === 1,
    includeAudio: Number(batch.include_audio ?? 0) === 1,
    status: String(batch.status),
    totalItems: Number(batch.total_items ?? 0),
    completedItems: Number(batch.completed_items ?? 0),
    failedItems: Number(batch.failed_items ?? 0),
    createdByAdmin: creatorAdmin,
    createdAt: String(batch.created_at),
    updatedAt: String(batch.updated_at),
    items: (itemsRes.rows as Row[]).map((i) => ({
      id: String(i.id),
      position: Number(i.position ?? 0),
      topic: String(i.topic),
      status: String(i.status),
      courseId: i.course_id ? String(i.course_id) : null,
      courseTitle: i.course_title ? String(i.course_title) : null,
      courseSlug: i.course_slug ? String(i.course_slug) : null,
      courseStatus: i.course_status ? String(i.course_status) : null,
      courseVisibility: i.course_visibility ? String(i.course_visibility) : null,
      courseSchoolId: i.course_school_id ? String(i.course_school_id) : null,
      jobId: i.job_id ? String(i.job_id) : null,
      errorMessage: i.error_message ? String(i.error_message) : null,
      attempts: Number(i.attempts ?? 0),
      updatedAt: String(i.updated_at),
    })),
  };
}

// Middleware gate for all /admin/course-studio/* endpoints
peebeeCourseStudioAdminRoutes.use("/admin/course-studio", ...gate);
peebeeCourseStudioAdminRoutes.use("/admin/course-studio/*", ...gate);

peebeeCourseStudioAdminRoutes.use("/admin/course-studio/*", async (c, next) => {
  if (!(await peebeeStudioReady())) {
    return c.json(
      {
        error: "migration_pending",
        message: "Peebee Course Studio is waiting for migration 0208_peebee_course_studio.sql to be applied.",
      },
      503,
    );
  }
  return next();
});

peebeeCourseStudioAdminRoutes.onError((err, c) => {
  if (err instanceof LearnStudioError) {
    return c.json({ error: err.code, message: err.message }, err.status);
  }
  console.error("Peebee Course Studio Admin error:", err);
  return c.json({ error: "course_studio_error", message: "Could not complete Course Studio request." }, 500);
});

peebeeCourseStudioAdminRoutes.get("/admin/course-studio/overview", async (c) => {
  const cfg = await getLearnStudioOptions();
  const [countsRow, batchesRes, schoolsRes] = await Promise.all([
    oneRow(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN status IN ('draft', 'ready') AND visibility = 'private' THEN 1 ELSE 0 END) AS drafts,
         SUM(CASE WHEN status = 'published' AND visibility = 'public' THEN 1 ELSE 0 END) AS published,
         SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed
       FROM learn_courses
       WHERE COALESCE(is_peebee_authored, 0) = 1 OR slug LIKE 'seed-%'`,
    ),
    db.execute({
      sql: `SELECT b.id FROM learn_studio_batches b ORDER BY b.created_at DESC LIMIT 20`,
      args: [],
    }),
    db.execute({
      sql: `SELECT s.id, s.name, s.slug, s.status, s.tagline,
              (SELECT COUNT(*) FROM learn_courses c WHERE c.school_id = s.id) AS total_courses,
              (SELECT COUNT(*) FROM learn_courses c WHERE c.school_id = s.id AND c.status = 'published' AND c.visibility = 'public') AS published_courses
            FROM edu_schools s
            WHERE COALESCE(s.is_peebee_school, 0) = 1
            ORDER BY s.created_at DESC
            LIMIT 100`,
      args: [],
    }).catch(() => ({ rows: [] as Row[] })),
  ]);

  const batches = (
    await Promise.all((batchesRes.rows as Row[]).map((r) => loadBatchDetail(String(r.id))))
  ).filter((b): b is NonNullable<typeof b> => Boolean(b));

  return c.json({
    publicAuthorLabel: PEEBEE_PUBLIC_AUTHOR_LABEL,
    stats: {
      totalCourses: Number(countsRow?.total ?? 0),
      draftCount: Number(countsRow?.drafts ?? 0),
      publishedCount: Number(countsRow?.published ?? 0),
      failedCount: Number(countsRow?.failed ?? 0),
      batchCount: batches.length,
      schoolCount: schoolsRes.rows.length,
    },
    options: {
      languages: cfg.activeLanguages,
      depths: ["short", "standard", "deep"],
    },
    schools: (schoolsRes.rows as Row[]).map((s) => ({
      id: String(s.id),
      name: String(s.name),
      slug: String(s.slug),
      status: String(s.status),
      tagline: String(s.tagline || ""),
      totalCourses: Number(s.total_courses ?? 0),
      publishedCourses: Number(s.published_courses ?? 0),
    })),
    batches,
  });
});

const createBatchSchema = z.object({
  title: z.string().trim().max(160).optional(),
  topic: z.string().trim().min(2).max(400).optional(),
  topics: z.array(z.string().trim().min(2).max(400)).max(100).optional(),
  topicsText: z.string().max(40_000).optional(),
  schoolId: z.string().trim().max(120).nullable().optional(),
  audience: z.string().trim().max(200).default("Curious adult reading for themselves"),
  learningGoal: z.string().trim().max(500).default(""),
  misconceptions: z.string().trim().max(500).default(""),
  language: z.string().trim().min(1).max(60).default("English"),
  depth: z.enum(["short", "standard", "deep"]).default("standard"),
  category: z.string().trim().max(80).default("General"),
  difficulty: z.string().trim().max(40).default("Beginner"),
  includeImages: z.boolean().default(true),
  includeAudio: z.boolean().default(false),
  runNow: z.boolean().default(true),
});

function extractTopicList(input: z.infer<typeof createBatchSchema>): string[] {
  const raw: string[] = [];
  if (input.topic?.trim()) raw.push(input.topic.trim());
  if (Array.isArray(input.topics)) {
    for (const t of input.topics) {
      if (t.trim()) raw.push(t.trim());
    }
  }
  if (input.topicsText?.trim()) {
    for (const line of input.topicsText.split(/\r?\n/)) {
      const cleaned = line.replace(/^[-*â€¢\d.)\s]+/, "").trim();
      if (cleaned.length >= 2) raw.push(cleaned.slice(0, 400));
    }
  }
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const t of raw) {
    const key = normalizeTopicKey(t);
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(t);
    }
  }
  return unique.slice(0, 100);
}

peebeeCourseStudioAdminRoutes.post("/admin/course-studio/batches", async (c) => {
  const parsed = createBatchSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json(
      { error: "invalid_body", message: parsed.error.issues[0]?.message ?? "Invalid course generation request." },
      400,
    );
  }
  const data = parsed.data;
  const topics = extractTopicList(data);
  if (topics.length === 0) {
    return c.json({ error: "no_topics", message: "Provide at least one course topic." }, 400);
  }

  // Validate destination school upfront â€” never silently fall back to standalone.
  const destination = await validatePeebeeDestinationSchool(data.schoolId);

  const user = c.get("user");
  const batchId = newId("lbat");
  const batchTitle =
    data.title?.trim() ||
    (topics.length === 1 ? topics[0].slice(0, 120) : `${topics.length} courses Â· ${destination ? destination.name : "Standalone"}`);

  await db.execute({
    sql: `INSERT INTO learn_studio_batches
          (id, title, created_by_admin_id, school_id, audience, learning_goal, misconceptions, language, depth, category, difficulty,
           include_images, include_audio, status, total_items, completed_items, failed_items)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, 0, 0)`,
    args: [
      batchId,
      batchTitle,
      user.sub,
      destination?.id ?? null,
      data.audience,
      data.learningGoal,
      data.misconceptions,
      data.language,
      data.depth,
      data.category,
      data.difficulty,
      data.includeImages ? 1 : 0,
      data.includeAudio ? 1 : 0,
      topics.length,
    ],
  });

  for (let i = 0; i < topics.length; i += 1) {
    await db.execute({
      sql: `INSERT INTO learn_studio_batch_items (id, batch_id, position, topic, normalized_topic, status)
            VALUES (?, ?, ?, ?, ?, 'queued')`,
      args: [newId("lbi"), batchId, i, topics[i], normalizeTopicKey(topics[i])],
    });
  }

  if (data.runNow) {
    await runBatchItems(batchId, user.sub);
  }

  const batch = await loadBatchDetail(batchId);
  await logActivity({
    actor: user,
    action: "course_studio.batch_created",
    entityType: "learn_studio_batch",
    entityId: batchId,
    summary: `Started Peebee Course Studio batch "${batchTitle}" (${topics.length} ${topics.length === 1 ? "course" : "courses"}${destination ? ` for ${destination.name}` : ", Standalone"})`,
    ip: clientIp(c),
  });

  return c.json({ ok: true, batch }, 201);
});

peebeeCourseStudioAdminRoutes.get("/admin/course-studio/batches", async (c) => {
  const res = await db.execute({
    sql: `SELECT id FROM learn_studio_batches ORDER BY created_at DESC LIMIT 50`,
    args: [],
  });
  const batches = (
    await Promise.all((res.rows as Row[]).map((r) => loadBatchDetail(String(r.id))))
  ).filter((b): b is NonNullable<typeof b> => Boolean(b));
  return c.json({ batches });
});

peebeeCourseStudioAdminRoutes.get("/admin/course-studio/batches/:id", async (c) => {
  const batch = await loadBatchDetail(c.req.param("id"));
  if (!batch) {
    return c.json({ error: "not_found", message: "Generation batch not found." }, 404);
  }
  return c.json({ batch });
});

peebeeCourseStudioAdminRoutes.post("/admin/course-studio/batches/:id/retry-failed", async (c) => {
  const batchId = c.req.param("id");
  const existing = await oneRow("SELECT * FROM learn_studio_batches WHERE id = ? LIMIT 1", [batchId]);
  if (!existing) {
    return c.json({ error: "not_found", message: "Generation batch not found." }, 404);
  }

  // Validate destination school before retrying â€” never silently drop school link.
  await validatePeebeeDestinationSchool(existing.school_id ? String(existing.school_id) : null);

  const failedRows = await db.execute({
    sql: `SELECT id FROM learn_studio_batch_items WHERE batch_id = ? AND status = 'failed' ORDER BY position ASC`,
    args: [batchId],
  });
  const failedIds = (failedRows.rows as Row[]).map((r) => String(r.id));
  if (failedIds.length === 0) {
    const batch = await loadBatchDetail(batchId);
    return c.json({ ok: true, retriedCount: 0, batch });
  }

  const user = c.get("user");
  await runBatchItems(batchId, user.sub, failedIds);
  const batch = await loadBatchDetail(batchId);

  await logActivity({
    actor: user,
    action: "course_studio.batch_retry_failed",
    entityType: "learn_studio_batch",
    entityId: batchId,
    summary: `Retried ${failedIds.length} failed ${failedIds.length === 1 ? "item" : "items"} in batch "${String(existing.title)}"`,
    ip: clientIp(c),
  });

  return c.json({ ok: true, retriedCount: failedIds.length, batch });
});

peebeeCourseStudioAdminRoutes.post("/admin/course-studio/batches/:id/items/:itemId/retry", async (c) => {
  const batchId = c.req.param("id");
  const itemId = c.req.param("itemId");
  const existing = await oneRow("SELECT * FROM learn_studio_batches WHERE id = ? LIMIT 1", [batchId]);
  if (!existing) {
    return c.json({ error: "not_found", message: "Generation batch not found." }, 404);
  }
  await validatePeebeeDestinationSchool(existing.school_id ? String(existing.school_id) : null);

  const item = await oneRow(
    "SELECT id, status FROM learn_studio_batch_items WHERE id = ? AND batch_id = ? LIMIT 1",
    [itemId, batchId],
  );
  if (!item) {
    return c.json({ error: "not_found", message: "Batch item not found." }, 404);
  }
  if (String(item.status) === "completed") {
    const batch = await loadBatchDetail(batchId);
    return c.json({ ok: true, skipped: true, batch });
  }

  const user = c.get("user");
  await runBatchItems(batchId, user.sub, [itemId]);
  const batch = await loadBatchDetail(batchId);
  return c.json({ ok: true, skipped: false, batch });
});

peebeeCourseStudioAdminRoutes.get("/admin/course-studio/courses", async (c) => {
  const statusFilter = (c.req.query("status") || "").trim();
  const schoolFilter = (c.req.query("schoolId") || "").trim();
  const q = (c.req.query("q") || "").trim().toLowerCase();

  const conditions = ["(COALESCE(c.is_peebee_authored, 0) = 1 OR c.slug LIKE 'seed-%')"];
  const args: InArgs = [];

  if (statusFilter === "draft") {
    conditions.push("c.status IN ('draft', 'ready') AND c.visibility = 'private'");
  } else if (statusFilter === "published") {
    conditions.push("c.status = 'published' AND c.visibility = 'public'");
  } else if (statusFilter === "failed") {
    conditions.push("c.status = 'failed'");
  }

  if (schoolFilter === "standalone") {
    conditions.push("c.school_id IS NULL");
  } else if (schoolFilter && schoolFilter !== "all") {
    conditions.push("c.school_id = ?");
    args.push(schoolFilter);
  }

  if (q) {
    conditions.push("(LOWER(c.title) LIKE ? OR LOWER(c.prompt_topic) LIKE ? OR LOWER(c.category) LIKE ?)");
    const pat = `%${q}%`;
    args.push(pat, pat, pat);
  }

  const res = await db.execute({
    sql: `SELECT c.*,
            u.name AS creator_name,
            s.name AS school_name,
            s.slug AS school_slug,
            (SELECT COUNT(*) FROM learn_modules m WHERE m.course_id = c.id) AS module_count,
            (SELECT COUNT(*) FROM learn_lessons l WHERE l.course_id = c.id) AS lesson_count
          FROM learn_courses c
          JOIN learn_users u ON u.id = c.creator_id
          LEFT JOIN edu_schools s ON s.id = c.school_id
          WHERE ${conditions.join(" AND ")}
          ORDER BY c.updated_at DESC
          LIMIT 200`,
    args,
  });

  const rows = res.rows as Row[];
  const adminIds: Array<string | null> = [];
  for (const r of rows) {
    adminIds.push(
      r.created_by_admin_id ? String(r.created_by_admin_id) : String(r.creator_id),
      r.edited_by_admin_id ? String(r.edited_by_admin_id) : null,
      r.approved_by_admin_id ? String(r.approved_by_admin_id) : null,
      r.published_by_admin_id ? String(r.published_by_admin_id) : null,
    );
  }
  const admins = await resolveAdminNames(adminIds);

  const courses = rows.map((r) => ({
    ...mapCourseSummary(r),
    audit: {
      createdBy: admins.get(String(r.created_by_admin_id || r.creator_id)) ?? null,
      editedBy: r.edited_by_admin_id ? admins.get(String(r.edited_by_admin_id)) ?? null : null,
      approvedBy: r.approved_by_admin_id ? admins.get(String(r.approved_by_admin_id)) ?? null : null,
      approvedAt: r.approved_at ? String(r.approved_at) : null,
      publishedBy: r.published_by_admin_id ? admins.get(String(r.published_by_admin_id)) ?? null : null,
      publishedAt: r.published_at ? String(r.published_at) : null,
    },
  }));

  return c.json({ courses });
});

peebeeCourseStudioAdminRoutes.get("/admin/course-studio/courses/:id", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const row = await oneRow(
    `SELECT c.*, s.name AS school_name, s.slug AS school_slug
     FROM learn_courses c
     LEFT JOIN edu_schools s ON s.id = c.school_id
     WHERE c.id = ? AND (COALESCE(c.is_peebee_authored, 0) = 1 OR c.slug LIKE 'seed-%')
     LIMIT 1`,
    [courseId],
  );
  if (!row) {
    return c.json({ error: "not_found", message: "Peebee Studio course not found." }, 404);
  }
  const detail = await getCourseDetail(courseId, user.sub, false, "admin");
  const admins = await resolveAdminNames([
    row.created_by_admin_id ? String(row.created_by_admin_id) : String(row.creator_id),
    row.edited_by_admin_id ? String(row.edited_by_admin_id) : null,
    row.approved_by_admin_id ? String(row.approved_by_admin_id) : null,
    row.published_by_admin_id ? String(row.published_by_admin_id) : null,
  ]);
  return c.json({
    course: {
      ...detail,
      schoolId: row.school_id ? String(row.school_id) : null,
      schoolName: row.school_name ? String(row.school_name) : null,
      schoolSlug: row.school_slug ? String(row.school_slug) : null,
    },
    audit: {
      createdBy: admins.get(String(row.created_by_admin_id || row.creator_id)) ?? null,
      editedBy: row.edited_by_admin_id ? admins.get(String(row.edited_by_admin_id)) ?? null : null,
      approvedBy: row.approved_by_admin_id ? admins.get(String(row.approved_by_admin_id)) ?? null : null,
      approvedAt: row.approved_at ? String(row.approved_at) : null,
      publishedBy: row.published_by_admin_id ? admins.get(String(row.published_by_admin_id)) ?? null : null,
      publishedAt: row.published_at ? String(row.published_at) : null,
    },
  });
});

const patchStudioCourseSchema = z.object({
  title: z.string().trim().min(2).max(180).optional(),
  description: z.string().trim().max(3000).optional(),
  category: z.string().trim().min(2).max(80).optional(),
  difficulty: z.string().trim().min(2).max(40).optional(),
  language: z.string().trim().min(1).max(60).optional(),
  audience: z.string().trim().max(200).optional(),
  schoolId: z.string().trim().max(120).nullable().optional(),
  monetizationType: z.enum(["free", "paid", "certificate_paid"]).optional(),
  priceAmount: z.number().int().min(0).max(50_000_000).optional(),
  certificatePriceAmount: z.number().int().min(0).max(50_000_000).optional(),
  modules: z
    .array(
      z.object({
        id: z.string(),
        title: z.string().min(1).max(180),
        summary: z.string().max(1000).optional(),
        orderIndex: z.number().int().min(0),
        lessons: z.array(
          z.object({
            id: z.string(),
            title: z.string().min(1).max(180),
            orderIndex: z.number().int().min(0),
            estimatedMinutes: z.number().int().min(1).max(180).optional(),
            audioScript: z.string().max(8000).optional(),
          }),
        ),
      }),
    )
    .optional(),
});

peebeeCourseStudioAdminRoutes.patch("/admin/course-studio/courses/:id", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const existing = await oneRow(
    `SELECT * FROM learn_courses WHERE id = ? AND (COALESCE(is_peebee_authored, 0) = 1 OR slug LIKE 'seed-%') LIMIT 1`,
    [courseId],
  );
  if (!existing) {
    return c.json({ error: "not_found", message: "Peebee Studio course not found." }, 404);
  }

  const parsed = patchStudioCourseSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json(
      { error: "invalid_body", message: parsed.error.issues[0]?.message ?? "Invalid course update payload." },
      400,
    );
  }
  const p = parsed.data;

  let nextSchoolId: string | null = existing.school_id ? String(existing.school_id) : null;
  if (p.schoolId !== undefined) {
    const dest = await validatePeebeeDestinationSchool(p.schoolId);
    nextSchoolId = dest?.id ?? null;
  }

  await db.execute({
    sql: `UPDATE learn_courses
          SET title = COALESCE(?, title),
              description = COALESCE(?, description),
              category = COALESCE(?, category),
              difficulty = COALESCE(?, difficulty),
              language = COALESCE(?, language),
              audience = COALESCE(?, audience),
              school_id = ?,
              monetization_type = COALESCE(?, monetization_type),
              price_amount = COALESCE(?, price_amount),
              certificate_price_amount = COALESCE(?, certificate_price_amount),
              is_peebee_authored = 1,
              edited_by_admin_id = ?,
              updated_at = datetime('now')
          WHERE id = ?`,
    args: [
      p.title ?? null,
      p.description ?? null,
      p.category ?? null,
      p.difficulty ?? null,
      p.language ?? null,
      p.audience ?? null,
      nextSchoolId,
      p.monetizationType ?? null,
      p.priceAmount ?? null,
      p.certificatePriceAmount ?? null,
      user.sub,
      courseId,
    ],
  });

  if (p.modules) {
    for (const mod of p.modules) {
      await db.execute({
        sql: "UPDATE learn_modules SET title = ?, summary = COALESCE(?, summary), order_index = ? WHERE id = ? AND course_id = ?",
        args: [mod.title, mod.summary ?? null, mod.orderIndex, mod.id, courseId],
      });
      for (const les of mod.lessons) {
        await db.execute({
          sql: `UPDATE learn_lessons
                SET module_id = ?, title = ?, order_index = ?,
                    estimated_minutes = COALESCE(?, estimated_minutes),
                    audio_script = COALESCE(?, audio_script)
                WHERE id = ? AND course_id = ?`,
          args: [
            mod.id,
            les.title,
            les.orderIndex,
            les.estimatedMinutes ?? null,
            les.audioScript ?? null,
            les.id,
            courseId,
          ],
        });
      }
    }
  }

  await logActivity({
    actor: user,
    action: "course_studio.course_edited",
    entityType: "learn_course",
    entityId: courseId,
    summary: `Edited Peebee Studio course "${p.title ?? String(existing.title)}"`,
    ip: clientIp(c),
  });

  const detail = await getCourseDetail(courseId, user.sub, false, "admin");
  return c.json({ ok: true, course: detail });
});

peebeeCourseStudioAdminRoutes.post("/admin/course-studio/courses/:id/approve", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const existing = await oneRow(
    `SELECT * FROM learn_courses WHERE id = ? AND (COALESCE(is_peebee_authored, 0) = 1 OR slug LIKE 'seed-%') LIMIT 1`,
    [courseId],
  );
  if (!existing) {
    return c.json({ error: "not_found", message: "Peebee Studio course not found." }, 404);
  }
  if (existing.status === "generating" || existing.status === "failed") {
    return c.json({ error: "not_ready", message: "Wait until generation succeeds before approving this course." }, 409);
  }

  await db.execute({
    sql: `UPDATE learn_courses
          SET approved_by_admin_id = ?, approved_at = datetime('now'), is_peebee_authored = 1, updated_at = datetime('now')
          WHERE id = ?`,
    args: [user.sub, courseId],
  });

  await logActivity({
    actor: user,
    action: "course_studio.course_approved",
    entityType: "learn_course",
    entityId: courseId,
    summary: `Approved Peebee Studio course "${String(existing.title)}"`,
    ip: clientIp(c),
  });

  return c.json({ ok: true, courseId, approvedBy: user.sub });
});

peebeeCourseStudioAdminRoutes.post("/admin/course-studio/courses/:id/publish", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const existing = await oneRow(
    `SELECT * FROM learn_courses WHERE id = ? AND (COALESCE(is_peebee_authored, 0) = 1 OR slug LIKE 'seed-%') LIMIT 1`,
    [courseId],
  );
  if (!existing) {
    return c.json({ error: "not_found", message: "Peebee Studio course not found." }, 404);
  }
  if (existing.status === "generating" || existing.status === "failed") {
    return c.json({ error: "not_ready", message: "Only completed drafts can be published." }, 409);
  }

  if (existing.school_id) {
    await validatePeebeeDestinationSchool(String(existing.school_id));
  }

  await db.execute({
    sql: `UPDATE learn_courses
          SET status = 'published',
              visibility = 'public',
              is_peebee_authored = 1,
              approved_by_admin_id = COALESCE(approved_by_admin_id, ?),
              approved_at = COALESCE(approved_at, datetime('now')),
              published_by_admin_id = ?,
              published_at = datetime('now'),
              updated_at = datetime('now')
          WHERE id = ?`,
    args: [user.sub, user.sub, courseId],
  });

  await logActivity({
    actor: user,
    action: "course_studio.course_published",
    entityType: "learn_course",
    entityId: courseId,
    summary: `Published Peebee course "${String(existing.title)}" to public catalogue`,
    ip: clientIp(c),
  });

  const detail = await getCourseDetail(courseId, user.sub, false, "admin");
  return c.json({ ok: true, course: detail });
});

peebeeCourseStudioAdminRoutes.post("/admin/course-studio/courses/:id/unpublish", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const existing = await oneRow(
    `SELECT * FROM learn_courses WHERE id = ? AND (COALESCE(is_peebee_authored, 0) = 1 OR slug LIKE 'seed-%') LIMIT 1`,
    [courseId],
  );
  if (!existing) {
    return c.json({ error: "not_found", message: "Peebee Studio course not found." }, 404);
  }

  await db.execute({
    sql: `UPDATE learn_courses
          SET status = 'draft',
              visibility = 'private',
              updated_at = datetime('now')
          WHERE id = ?`,
    args: [courseId],
  });

  await logActivity({
    actor: user,
    action: "course_studio.course_unpublished",
    entityType: "learn_course",
    entityId: courseId,
    summary: `Moved Peebee course "${String(existing.title)}" back to private draft`,
    ip: clientIp(c),
  });

  const detail = await getCourseDetail(courseId, user.sub, false, "admin");
  return c.json({ ok: true, course: detail });
});

// ---------------------------------------------------------------------------
// Slice B: Peebee Schools Management (isolated from third-party educator schools)
// ---------------------------------------------------------------------------

function slugifySchoolName(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return base || `peebee-school-${crypto.randomUUID().slice(0, 6)}`;
}

async function ensureUniqueSchoolSlug(baseSlug: string): Promise<string> {
  const existing = await oneRow("SELECT id FROM edu_schools WHERE slug = ? LIMIT 1", [baseSlug]);
  if (!existing) return baseSlug;
  return `${baseSlug}-${crypto.randomUUID().replace(/-/g, "").slice(0, 5)}`;
}

async function loadPeebeeSchoolDetail(schoolId: string) {
  const s = await oneRow(
    `SELECT s.*,
       (SELECT COUNT(*) FROM learn_courses c WHERE c.school_id = s.id) AS total_courses,
       (SELECT COUNT(*) FROM learn_courses c WHERE c.school_id = s.id AND c.status = 'published' AND c.visibility = 'public') AS published_courses,
       (SELECT COUNT(*) FROM learn_courses c WHERE c.school_id = s.id AND (c.status != 'published' OR c.visibility != 'public')) AS draft_courses,
       (SELECT COUNT(DISTINCT sub.user_id) FROM edu_subscriptions sub WHERE sub.school_id = s.id AND sub.expires_at > datetime('now')) AS active_subscribers
     FROM edu_schools s
     WHERE s.id = ? AND COALESCE(s.is_peebee_school, 0) = 1
     LIMIT 1`,
    [schoolId],
  );
  if (!s) return null;

  const plansRes = await db
    .execute({
      sql: `SELECT id, title, summary, price_ugx, days, status, created_at
            FROM edu_plans
            WHERE school_id = ?
            ORDER BY price_ugx ASC, created_at ASC`,
      args: [schoolId],
    })
    .catch(() => ({ rows: [] as Row[] }));

  return {
    id: String(s.id),
    name: String(s.name),
    slug: String(s.slug),
    kind: String(s.kind || "academy"),
    streams: String(s.streams || "skills").split(",").filter(Boolean),
    tagline: String(s.tagline || ""),
    bio: String(s.bio || ""),
    motto: String(s.motto || ""),
    badge: String(s.badge || ""),
    location: String(s.location || ""),
    contactEmail: String(s.contact_email || ""),
    contactPhone: String(s.contact_phone || ""),
    status: String(s.status) === "suspended" ? "suspended" : "active",
    totalCourses: Number(s.total_courses ?? 0),
    publishedCourses: Number(s.published_courses ?? 0),
    draftCourses: Number(s.draft_courses ?? 0),
    activeSubscribers: Number(s.active_subscribers ?? 0),
    plans: (plansRes.rows as Row[]).map((p) => ({
      id: String(p.id),
      title: String(p.title),
      summary: String(p.summary || ""),
      priceUgx: Number(p.price_ugx ?? 0),
      days: Number(p.days ?? 30),
      status: String(p.status) === "published" ? "published" : "draft",
      autoRenew: false,
      createdAt: String(p.created_at),
    })),
    createdAt: String(s.created_at),
    updatedAt: String(s.updated_at),
  };
}

peebeeCourseStudioAdminRoutes.get("/admin/course-studio/schools", async (c) => {
  const res = await db.execute({
    sql: `SELECT id FROM edu_schools WHERE COALESCE(is_peebee_school, 0) = 1 ORDER BY created_at DESC LIMIT 100`,
    args: [],
  });
  const schools = (
    await Promise.all((res.rows as Row[]).map((r) => loadPeebeeSchoolDetail(String(r.id))))
  ).filter((x): x is NonNullable<typeof x> => Boolean(x));
  return c.json({ schools });
});

const createSchoolSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().min(2).max(80).optional(),
  kind: z.enum(["school", "academy", "college", "training_centre", "independent_tutor"]).default("academy"),
  streams: z.array(z.string().trim().min(1).max(40)).min(1).max(6).default(["skills"]),
  tagline: z.string().trim().max(240).default(""),
  bio: z.string().trim().max(2000).default(""),
  motto: z.string().trim().max(160).default(""),
  badge: z.string().trim().max(80).default("Official Peebee School"),
  location: z.string().trim().max(120).default("Kampala, Uganda"),
  contactEmail: z.string().trim().max(120).default(""),
  contactPhone: z.string().trim().max(40).default(""),
});

peebeeCourseStudioAdminRoutes.post("/admin/course-studio/schools", async (c) => {
  const parsed = createSchoolSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json(
      { error: "invalid_body", message: parsed.error.issues[0]?.message ?? "Invalid school details." },
      400,
    );
  }
  const d = parsed.data;
  const user = c.get("user");
  const schoolId = newId("sch");
  const slug = await ensureUniqueSchoolSlug(slugifySchoolName(d.slug || d.name));

  await db.execute({
    sql: `INSERT INTO edu_schools
          (id, owner_id, name, slug, kind, streams, tagline, bio, location, motto, badge, contact_email, contact_phone, status, is_peebee_school)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 1)`,
    args: [
      schoolId,
      user.sub,
      d.name,
      slug,
      d.kind,
      d.streams.join(","),
      d.tagline,
      d.bio,
      d.location,
      d.motto,
      d.badge,
      d.contactEmail,
      d.contactPhone,
    ],
  });

  await logActivity({
    actor: user,
    action: "course_studio.school_created",
    entityType: "edu_school",
    entityId: schoolId,
    summary: `Created Peebee school "${d.name}"`,
    ip: clientIp(c),
  });

  const school = await loadPeebeeSchoolDetail(schoolId);
  return c.json({ ok: true, school }, 201);
});

const patchSchoolSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  tagline: z.string().trim().max(240).optional(),
  bio: z.string().trim().max(2000).optional(),
  motto: z.string().trim().max(160).optional(),
  badge: z.string().trim().max(80).optional(),
  location: z.string().trim().max(120).optional(),
  contactEmail: z.string().trim().max(120).optional(),
  contactPhone: z.string().trim().max(40).optional(),
  status: z.enum(["active", "suspended"]).optional(),
});

peebeeCourseStudioAdminRoutes.patch("/admin/course-studio/schools/:id", async (c) => {
  const schoolId = c.req.param("id");
  const existing = await oneRow("SELECT id, name, is_peebee_school FROM edu_schools WHERE id = ? LIMIT 1", [schoolId]);
  if (!existing) {
    return c.json({ error: "not_found", message: "School not found." }, 404);
  }
  if (Number(existing.is_peebee_school ?? 0) !== 1) {
    return c.json({ error: "school_forbidden", message: "Cannot modify another educator's school from Peebee Course Studio." }, 403);
  }

  const parsed = patchSchoolSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "invalid_body", message: parsed.error.issues[0]?.message ?? "Invalid school update." }, 400);
  }
  const d = parsed.data;

  await db.execute({
    sql: `UPDATE edu_schools
          SET name = COALESCE(?, name),
              tagline = COALESCE(?, tagline),
              bio = COALESCE(?, bio),
              motto = COALESCE(?, motto),
              badge = COALESCE(?, badge),
              location = COALESCE(?, location),
              contact_email = COALESCE(?, contact_email),
              contact_phone = COALESCE(?, contact_phone),
              status = COALESCE(?, status),
              updated_at = datetime('now')
          WHERE id = ?`,
    args: [
      d.name ?? null,
      d.tagline ?? null,
      d.bio ?? null,
      d.motto ?? null,
      d.badge ?? null,
      d.location ?? null,
      d.contactEmail ?? null,
      d.contactPhone ?? null,
      d.status ?? null,
      schoolId,
    ],
  });

  await logActivity({
    actor: c.get("user"),
    action: "course_studio.school_updated",
    entityType: "edu_school",
    entityId: schoolId,
    summary: `Updated Peebee school "${d.name ?? String(existing.name)}"`,
    ip: clientIp(c),
  });

  const school = await loadPeebeeSchoolDetail(schoolId);
  return c.json({ ok: true, school });
});

peebeeCourseStudioAdminRoutes.post("/admin/course-studio/schools/:id/courses", async (c) => {
  const schoolId = c.req.param("id");
  const school = await validatePeebeeDestinationSchool(schoolId);
  const parsed = z
    .object({
      courseIds: z.array(z.string().trim().min(2)).min(1).max(100),
      action: z.enum(["assign", "unassign"]).default("assign"),
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "invalid_body", message: "Provide one or more Peebee course IDs." }, 400);
  }

  const user = c.get("user");
  const targetSchoolId = parsed.data.action === "assign" ? school!.id : null;
  let updated = 0;

  for (const cid of parsed.data.courseIds) {
    const res = await db.execute({
      sql: `UPDATE learn_courses
            SET school_id = ?, edited_by_admin_id = ?, updated_at = datetime('now')
            WHERE id = ? AND (COALESCE(is_peebee_authored, 0) = 1 OR slug LIKE 'seed-%')`,
      args: [targetSchoolId, user.sub, cid],
    });
    if ((res.rowsAffected ?? 0) > 0) updated += 1;
  }

  await logActivity({
    actor: user,
    action: parsed.data.action === "assign" ? "course_studio.school_courses_assigned" : "course_studio.school_courses_unassigned",
    entityType: "edu_school",
    entityId: school!.id,
    summary: `${parsed.data.action === "assign" ? "Assigned" : "Unassigned"} ${updated} Peebee courses ${parsed.data.action === "assign" ? "to" : "from"} "${school!.name}"`,
    ip: clientIp(c),
  });

  const detail = await loadPeebeeSchoolDetail(school!.id);
  return c.json({ ok: true, updated, school: detail });
});

const createPlanSchema = z.object({
  title: z.string().trim().min(2).max(120),
  summary: z.string().trim().max(400).default("Full access to all published courses in this Peebee school for the paid term (fixed-term pass, does not auto-renew)."),
  priceUgx: z.number().int().min(0).max(50_000_000),
  days: z.number().int().min(1).max(3650).default(30),
  status: z.enum(["draft", "published"]).default("published"),
});

peebeeCourseStudioAdminRoutes.post("/admin/course-studio/schools/:id/plans", async (c) => {
  const schoolId = c.req.param("id");
  const school = await validatePeebeeDestinationSchool(schoolId);
  const parsed = createPlanSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "invalid_body", message: parsed.error.issues[0]?.message ?? "Invalid school pass plan." }, 400);
  }
  const d = parsed.data;
  const planId = newId("pln");

  await db.execute({
    sql: `INSERT INTO edu_plans (id, school_id, title, summary, price_ugx, days, status)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: [planId, school!.id, d.title, d.summary, d.priceUgx, d.days, d.status],
  });

  await logActivity({
    actor: c.get("user"),
    action: "course_studio.school_plan_created",
    entityType: "edu_plan",
    entityId: planId,
    summary: `Created ${d.days}-day pass "${d.title}" (UGX ${d.priceUgx}) for "${school!.name}"`,
    ip: clientIp(c),
  });

  const detail = await loadPeebeeSchoolDetail(school!.id);
  return c.json({ ok: true, planId, school: detail }, 201);
});

const patchPlanSchema = z.object({
  title: z.string().trim().min(2).max(120).optional(),
  summary: z.string().trim().max(400).optional(),
  priceUgx: z.number().int().min(0).max(50_000_000).optional(),
  days: z.number().int().min(1).max(3650).optional(),
  status: z.enum(["draft", "published"]).optional(),
});

peebeeCourseStudioAdminRoutes.patch("/admin/course-studio/schools/:id/plans/:planId", async (c) => {
  const schoolId = c.req.param("id");
  const planId = c.req.param("planId");
  const existingSchool = await oneRow("SELECT id, is_peebee_school FROM edu_schools WHERE id = ? LIMIT 1", [schoolId]);
  if (!existingSchool) return c.json({ error: "not_found", message: "School not found." }, 404);
  if (Number(existingSchool.is_peebee_school ?? 0) !== 1) {
    return c.json({ error: "school_forbidden", message: "Cannot modify plans for another educator's school." }, 403);
  }

  const parsed = patchPlanSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "invalid_body", message: parsed.error.issues[0]?.message ?? "Invalid plan update." }, 400);
  }
  const d = parsed.data;

  const res = await db.execute({
    sql: `UPDATE edu_plans
          SET title = COALESCE(?, title),
              summary = COALESCE(?, summary),
              price_ugx = COALESCE(?, price_ugx),
              days = COALESCE(?, days),
              status = COALESCE(?, status)
          WHERE id = ? AND school_id = ?`,
    args: [d.title ?? null, d.summary ?? null, d.priceUgx ?? null, d.days ?? null, d.status ?? null, planId, schoolId],
  });
  if ((res.rowsAffected ?? 0) === 0) {
    return c.json({ error: "not_found", message: "School pass plan not found." }, 404);
  }

  const detail = await loadPeebeeSchoolDetail(schoolId);
  return c.json({ ok: true, school: detail });
});

// ---------------------------------------------------------------------------
// Slice C: Recurring Scheduled Generation Jobs
// ---------------------------------------------------------------------------

async function loadScheduledJobDetail(jobId: string) {
  const j = await oneRow(
    `SELECT j.*, s.name AS school_name, s.slug AS school_slug
     FROM learn_studio_scheduled_jobs j
     LEFT JOIN edu_schools s ON s.id = j.school_id
     WHERE j.id = ?
     LIMIT 1`,
    [jobId],
  );
  if (!j) return null;

  const [topicsRes, runsRes] = await Promise.all([
    db.execute({
      sql: `SELECT t.*, c.title AS course_title, c.slug AS course_slug, c.status AS course_status
            FROM learn_studio_scheduled_topics t
            LEFT JOIN learn_courses c ON c.id = t.course_id
            WHERE t.job_id = ?
            ORDER BY t.position ASC`,
      args: [jobId],
    }),
    db.execute({
      sql: `SELECT * FROM learn_studio_scheduled_runs
            WHERE job_id = ?
            ORDER BY started_at DESC
            LIMIT 20`,
      args: [jobId],
    }),
  ]);

  const topics = (topicsRes.rows as Row[]).map((t) => ({
    id: String(t.id),
    position: Number(t.position ?? 0),
    topic: String(t.topic),
    status: String(t.status) as "pending" | "running" | "completed" | "failed",
    courseId: t.course_id ? String(t.course_id) : null,
    courseTitle: t.course_title ? String(t.course_title) : null,
    courseSlug: t.course_slug ? String(t.course_slug) : null,
    courseStatus: t.course_status ? String(t.course_status) : null,
    errorMessage: t.error_message ? String(t.error_message) : null,
    attempts: Number(t.attempts ?? 0),
    updatedAt: String(t.updated_at),
  }));

  const pendingCount = topics.filter((t) => t.status === "pending").length;
  const completedCount = topics.filter((t) => t.status === "completed").length;
  const failedCount = topics.filter((t) => t.status === "failed").length;

  return {
    id: String(j.id),
    name: String(j.name),
    schoolId: j.school_id ? String(j.school_id) : null,
    schoolName: j.school_name ? String(j.school_name) : null,
    schoolSlug: j.school_slug ? String(j.school_slug) : null,
    audience: String(j.audience || ""),
    learningGoal: String(j.learning_goal || ""),
    misconceptions: String(j.misconceptions || ""),
    language: String(j.language || "English"),
    depth: String(j.depth || "standard"),
    category: String(j.category || "General"),
    difficulty: String(j.difficulty || "Beginner"),
    includeImages: Number(j.include_images ?? 1) === 1,
    includeAudio: Number(j.include_audio ?? 0) === 1,
    coursesPerRun: Number(j.courses_per_run ?? 1),
    maxCoursesPerDay: Number(j.max_courses_per_day ?? 5),
    scheduleKind: String(j.schedule_kind || "daily") as ScheduleKind,
    scheduleTime: String(j.schedule_time || "08:00"),
    scheduleWeekday: Number(j.schedule_weekday ?? 1),
    timezone: String(j.timezone || "Africa/Kampala"),
    status: String(j.status) as "active" | "paused" | "exhausted" | "error",
    statusReason: j.status_reason ? String(j.status_reason) : null,
    nextRunAt: j.next_run_at ? String(j.next_run_at) : null,
    lastRunAt: j.last_run_at ? String(j.last_run_at) : null,
    totalTopics: topics.length,
    pendingCount,
    completedCount,
    failedCount,
    topics,
    runs: (runsRes.rows as Row[]).map((r) => ({
      id: String(r.id),
      triggerKind: String(r.trigger_kind),
      status: String(r.status),
      plannedCount: Number(r.planned_count ?? 0),
      completedCount: Number(r.completed_count ?? 0),
      failedCount: Number(r.failed_count ?? 0),
      errorMessage: r.error_message ? String(r.error_message) : null,
      startedAt: String(r.started_at),
      finishedAt: r.finished_at ? String(r.finished_at) : null,
    })),
    createdAt: String(j.created_at),
    updatedAt: String(j.updated_at),
  };
}

function parseScheduledTopics(topics?: string[], topicsText?: string): string[] {
  const raw: string[] = [];
  if (Array.isArray(topics)) {
    for (const t of topics) if (t.trim().length >= 2) raw.push(t.trim().slice(0, 400));
  }
  if (topicsText?.trim()) {
    for (const line of topicsText.split(/\r?\n/)) {
      const cleaned = line.replace(/^[-*•\d.)\s]+/, "").trim();
      if (cleaned.length >= 2) raw.push(cleaned.slice(0, 400));
    }
  }
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const t of raw) {
    const key = normalizeTopicKey(t);
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(t);
    }
  }
  return unique.slice(0, 200);
}

peebeeCourseStudioAdminRoutes.get("/admin/course-studio/jobs", async (c) => {
  if (!(await scheduledJobsReady())) {
    return c.json({
      ready: false,
      migrationPending: "0209_peebee_course_studio_jobs.sql",
      jobs: [],
    });
  }
  const res = await db.execute({
    sql: `SELECT id FROM learn_studio_scheduled_jobs ORDER BY created_at DESC LIMIT 50`,
    args: [],
  });
  const jobs = (
    await Promise.all((res.rows as Row[]).map((r) => loadScheduledJobDetail(String(r.id))))
  ).filter((x): x is NonNullable<typeof x> => Boolean(x));
  return c.json({ ready: true, jobs });
});

const createScheduledJobSchema = z.object({
  name: z.string().trim().min(2).max(140),
  schoolId: z.string().trim().max(120).nullable().optional(),
  topics: z.array(z.string().trim().min(2).max(400)).max(200).optional(),
  topicsText: z.string().max(80_000).optional(),
  audience: z.string().trim().max(200).default("Curious adult reading for themselves"),
  learningGoal: z.string().trim().max(500).default(""),
  misconceptions: z.string().trim().max(500).default(""),
  language: z.string().trim().min(1).max(60).default("English"),
  depth: z.enum(["short", "standard", "deep"]).default("standard"),
  category: z.string().trim().max(80).default("General"),
  difficulty: z.string().trim().max(40).default("Beginner"),
  includeImages: z.boolean().default(true),
  includeAudio: z.boolean().default(false),
  coursesPerRun: z.number().int().min(1).max(20).default(1),
  maxCoursesPerDay: z.number().int().min(1).max(50).default(5),
  scheduleKind: z.enum(["daily", "weekdays", "weekly"]).default("daily"),
  scheduleTime: z.string().regex(/^\d{2}:\d{2}$/, "Use HH:MM format").default("08:00"),
  scheduleWeekday: z.number().int().min(1).max(7).default(1),
  timezone: z.string().trim().min(2).max(60).default("Africa/Kampala"),
});

peebeeCourseStudioAdminRoutes.post("/admin/course-studio/jobs", async (c) => {
  if (!(await scheduledJobsReady())) {
    return c.json(
      { error: "migration_pending", message: "Scheduled jobs require migration 0209_peebee_course_studio_jobs.sql." },
      503,
    );
  }
  const parsed = createScheduledJobSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json(
      { error: "invalid_body", message: parsed.error.issues[0]?.message ?? "Invalid scheduled job payload." },
      400,
    );
  }
  const d = parsed.data;
  const topics = parseScheduledTopics(d.topics, d.topicsText);
  if (topics.length === 0) {
    return c.json({ error: "no_topics", message: "Provide at least one course topic for the scheduled job." }, 400);
  }

  const dest = await validatePeebeeDestinationSchool(d.schoolId);
  const user = c.get("user");
  const jobId = newId("lsjob");
  const nextRunAt = computeNextRunAt({
    scheduleKind: d.scheduleKind,
    scheduleTime: d.scheduleTime,
    scheduleWeekday: d.scheduleWeekday,
    timezone: d.timezone,
  });

  await db.execute({
    sql: `INSERT INTO learn_studio_scheduled_jobs
          (id, name, created_by_admin_id, school_id, audience, learning_goal, misconceptions, language, depth, category, difficulty,
           include_images, include_audio, courses_per_run, max_courses_per_day, schedule_kind, schedule_time, schedule_weekday,
           timezone, status, next_run_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
    args: [
      jobId,
      d.name,
      user.sub,
      dest?.id ?? null,
      d.audience,
      d.learningGoal,
      d.misconceptions,
      d.language,
      d.depth,
      d.category,
      d.difficulty,
      d.includeImages ? 1 : 0,
      d.includeAudio ? 1 : 0,
      d.coursesPerRun,
      d.maxCoursesPerDay,
      d.scheduleKind,
      d.scheduleTime,
      d.scheduleWeekday,
      d.timezone,
      nextRunAt,
    ],
  });

  for (let i = 0; i < topics.length; i += 1) {
    await db.execute({
      sql: `INSERT OR IGNORE INTO learn_studio_scheduled_topics (id, job_id, position, topic, normalized_topic, status)
            VALUES (?, ?, ?, ?, ?, 'pending')`,
      args: [newId("lstop"), jobId, i, topics[i], normalizeTopicKey(topics[i])],
    });
  }

  await logActivity({
    actor: user,
    action: "course_studio.scheduled_job_created",
    entityType: "learn_studio_scheduled_job",
    entityId: jobId,
    summary: `Created scheduled job "${d.name}" (${topics.length} topics, ${d.coursesPerRun}/run, ${d.scheduleKind} at ${d.scheduleTime} ${d.timezone})`,
    ip: clientIp(c),
  });

  const job = await loadScheduledJobDetail(jobId);
  return c.json({ ok: true, job }, 201);
});

const patchScheduledJobSchema = z.object({
  name: z.string().trim().min(2).max(140).optional(),
  schoolId: z.string().trim().max(120).nullable().optional(),
  coursesPerRun: z.number().int().min(1).max(20).optional(),
  maxCoursesPerDay: z.number().int().min(1).max(50).optional(),
  scheduleKind: z.enum(["daily", "weekdays", "weekly"]).optional(),
  scheduleTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  scheduleWeekday: z.number().int().min(1).max(7).optional(),
  timezone: z.string().trim().min(2).max(60).optional(),
  addTopics: z.array(z.string().trim().min(2).max(400)).max(200).optional(),
  addTopicsText: z.string().max(80_000).optional(),
});

peebeeCourseStudioAdminRoutes.patch("/admin/course-studio/jobs/:id", async (c) => {
  if (!(await scheduledJobsReady())) {
    return c.json({ error: "migration_pending", message: "Scheduled jobs migration 0209 pending." }, 503);
  }
  const jobId = c.req.param("id");
  const existing = await oneRow("SELECT * FROM learn_studio_scheduled_jobs WHERE id = ? LIMIT 1", [jobId]);
  if (!existing) return c.json({ error: "not_found", message: "Scheduled job not found." }, 404);

  const parsed = patchScheduledJobSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "invalid_body", message: parsed.error.issues[0]?.message ?? "Invalid job update." }, 400);
  }
  const d = parsed.data;

  let nextSchoolId: string | null = existing.school_id ? String(existing.school_id) : null;
  if (d.schoolId !== undefined) {
    const dest = await validatePeebeeDestinationSchool(d.schoolId);
    nextSchoolId = dest?.id ?? null;
  }

  const nextScheduleKind = (d.scheduleKind ?? existing.schedule_kind) as ScheduleKind;
  const nextScheduleTime = d.scheduleTime ?? String(existing.schedule_time || "08:00");
  const nextWeekday = d.scheduleWeekday ?? Number(existing.schedule_weekday ?? 1);
  const nextTz = d.timezone ?? String(existing.timezone || "Africa/Kampala");
  const nextRunAt =
    String(existing.status) === "active"
      ? computeNextRunAt({
          scheduleKind: nextScheduleKind,
          scheduleTime: nextScheduleTime,
          scheduleWeekday: nextWeekday,
          timezone: nextTz,
        })
      : existing.next_run_at
        ? String(existing.next_run_at)
        : null;

  await db.execute({
    sql: `UPDATE learn_studio_scheduled_jobs
          SET name = COALESCE(?, name),
              school_id = ?,
              courses_per_run = COALESCE(?, courses_per_run),
              max_courses_per_day = COALESCE(?, max_courses_per_day),
              schedule_kind = ?,
              schedule_time = ?,
              schedule_weekday = ?,
              timezone = ?,
              next_run_at = ?,
              updated_at = datetime('now')
          WHERE id = ?`,
    args: [
      d.name ?? null,
      nextSchoolId,
      d.coursesPerRun ?? null,
      d.maxCoursesPerDay ?? null,
      nextScheduleKind,
      nextScheduleTime,
      nextWeekday,
      nextTz,
      nextRunAt,
      jobId,
    ],
  });

  const extraTopics = parseScheduledTopics(d.addTopics, d.addTopicsText);
  if (extraTopics.length > 0) {
    const maxPosRow = await oneRow(
      "SELECT COALESCE(MAX(position), -1) AS max_pos FROM learn_studio_scheduled_topics WHERE job_id = ?",
      [jobId],
    );
    let pos = Number(maxPosRow?.max_pos ?? -1) + 1;
    for (const t of extraTopics) {
      await db.execute({
        sql: `INSERT OR IGNORE INTO learn_studio_scheduled_topics (id, job_id, position, topic, normalized_topic, status)
              VALUES (?, ?, ?, ?, ?, 'pending')`,
        args: [newId("lstop"), jobId, pos++, t, normalizeTopicKey(t)],
      });
    }
  }

  const job = await loadScheduledJobDetail(jobId);
  return c.json({ ok: true, job });
});

peebeeCourseStudioAdminRoutes.post("/admin/course-studio/jobs/:id/pause", async (c) => {
  if (!(await scheduledJobsReady())) {
    return c.json({ error: "migration_pending", message: "Scheduled jobs migration 0209 pending." }, 503);
  }
  const jobId = c.req.param("id");
  const existing = await oneRow("SELECT id, name FROM learn_studio_scheduled_jobs WHERE id = ? LIMIT 1", [jobId]);
  if (!existing) return c.json({ error: "not_found", message: "Scheduled job not found." }, 404);

  await db.execute({
    sql: `UPDATE learn_studio_scheduled_jobs
          SET status = 'paused', status_reason = 'Paused by admin.', next_run_at = NULL, updated_at = datetime('now')
          WHERE id = ?`,
    args: [jobId],
  });

  await logActivity({
    actor: c.get("user"),
    action: "course_studio.scheduled_job_paused",
    entityType: "learn_studio_scheduled_job",
    entityId: jobId,
    summary: `Paused scheduled job "${String(existing.name)}"`,
    ip: clientIp(c),
  });

  return c.json({ ok: true, job: await loadScheduledJobDetail(jobId) });
});

peebeeCourseStudioAdminRoutes.post("/admin/course-studio/jobs/:id/resume", async (c) => {
  if (!(await scheduledJobsReady())) {
    return c.json({ error: "migration_pending", message: "Scheduled jobs migration 0209 pending." }, 503);
  }
  const jobId = c.req.param("id");
  const existing = await oneRow("SELECT * FROM learn_studio_scheduled_jobs WHERE id = ? LIMIT 1", [jobId]);
  if (!existing) return c.json({ error: "not_found", message: "Scheduled job not found." }, 404);

  // Validate destination school before resuming
  await validatePeebeeDestinationSchool(existing.school_id ? String(existing.school_id) : null);

  const pendingRow = await oneRow(
    "SELECT COUNT(*) AS cnt FROM learn_studio_scheduled_topics WHERE job_id = ? AND status = 'pending'",
    [jobId],
  );
  if (Number(pendingRow?.cnt ?? 0) === 0) {
    return c.json(
      { error: "topic_list_exhausted", message: "No pending topics left to schedule. Add new topics or retry failed items." },
      409,
    );
  }

  const nextRunAt = computeNextRunAt({
    scheduleKind: (existing.schedule_kind as ScheduleKind) || "daily",
    scheduleTime: String(existing.schedule_time || "08:00"),
    scheduleWeekday: Number(existing.schedule_weekday ?? 1),
    timezone: String(existing.timezone || "Africa/Kampala"),
  });

  await db.execute({
    sql: `UPDATE learn_studio_scheduled_jobs
          SET status = 'active', status_reason = NULL, next_run_at = ?, updated_at = datetime('now')
          WHERE id = ?`,
    args: [nextRunAt, jobId],
  });

  await logActivity({
    actor: c.get("user"),
    action: "course_studio.scheduled_job_resumed",
    entityType: "learn_studio_scheduled_job",
    entityId: jobId,
    summary: `Resumed scheduled job "${String(existing.name)}"`,
    ip: clientIp(c),
  });

  return c.json({ ok: true, job: await loadScheduledJobDetail(jobId) });
});

peebeeCourseStudioAdminRoutes.post("/admin/course-studio/jobs/:id/run-now", async (c) => {
  if (!(await scheduledJobsReady())) {
    return c.json({ error: "migration_pending", message: "Scheduled jobs migration 0209 pending." }, 503);
  }
  const jobId = c.req.param("id");
  const existing = await oneRow("SELECT id, name FROM learn_studio_scheduled_jobs WHERE id = ? LIMIT 1", [jobId]);
  if (!existing) return c.json({ error: "not_found", message: "Scheduled job not found." }, 404);

  const user = c.get("user");
  const result = await executeScheduledJob({
    jobId,
    triggerKind: "manual",
    adminUserId: user.sub,
  });

  await logActivity({
    actor: user,
    action: "course_studio.scheduled_job_run_now",
    entityType: "learn_studio_scheduled_job",
    entityId: jobId,
    summary: `Ran scheduled job "${String(existing.name)}" now (${result.completedCount} completed, ${result.failedCount} failed)`,
    ip: clientIp(c),
  });

  return c.json({ ok: result.ok, result, job: await loadScheduledJobDetail(jobId) });
});

peebeeCourseStudioAdminRoutes.post("/admin/course-studio/jobs/:id/retry-failed", async (c) => {
  if (!(await scheduledJobsReady())) {
    return c.json({ error: "migration_pending", message: "Scheduled jobs migration 0209 pending." }, 503);
  }
  const jobId = c.req.param("id");
  const existing = await oneRow("SELECT id, name FROM learn_studio_scheduled_jobs WHERE id = ? LIMIT 1", [jobId]);
  if (!existing) return c.json({ error: "not_found", message: "Scheduled job not found." }, 404);

  const user = c.get("user");
  const result = await executeScheduledJob({
    jobId,
    triggerKind: "retry",
    adminUserId: user.sub,
  });

  await logActivity({
    actor: user,
    action: "course_studio.scheduled_job_retry_failed",
    entityType: "learn_studio_scheduled_job",
    entityId: jobId,
    summary: `Retried failed topics in scheduled job "${String(existing.name)}" (${result.completedCount} completed, ${result.failedCount} failed)`,
    ip: clientIp(c),
  });

  return c.json({ ok: result.ok, result, job: await loadScheduledJobDetail(jobId) });
});
