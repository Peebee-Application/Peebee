import { Hono, type Context } from "hono";
import { z } from "zod";
import { requireAuth } from "../auth/middleware.js";
import { db } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { consume, tooManyRequests } from "../lib/ratelimit.js";
import {
  hasCourseEntitlement,
  isCourseStaff,
  recordOutcomeEvent,
} from "./entitlements.js";
import { LearnStudioError, ensureLearnUser, oneRow } from "./service.js";

type Row = Record<string, unknown>;

export const learnCommunityRoutes = new Hono();

learnCommunityRoutes.onError((err, c) => {
  if (err instanceof LearnStudioError) {
    return c.json({ error: err.code, message: err.message }, err.status);
  }
  if (err instanceof z.ZodError) {
    return c.json(
      { error: "invalid_body", message: err.issues[0]?.message ?? "Invalid request payload." },
      400,
    );
  }
  console.error("Learn Community error:", err);
  return c.json({ error: "learn_community_error", message: "Something went wrong." }, 500);
});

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

// Publicly readable verified reviews list (NEVER exposes private feedback!)
learnCommunityRoutes.get("/courses/:id/reviews", async (c) => {
  const courseId = c.req.param("id");
  const res = await db.execute({
    sql: `SELECT r.id, r.stars, r.comment, r.course_version, r.verified_buyer, r.created_at, r.updated_at,
                 u.name AS reviewer_name
          FROM learn_course_ratings r
          JOIN learn_users u ON u.id = r.user_id
          WHERE r.course_id = ? AND COALESCE(r.moderation_status, 'visible') = 'visible'
          ORDER BY r.updated_at DESC
          LIMIT 50`,
    args: [courseId],
  });

  return c.json({
    reviews: (res.rows as Row[]).map((r) => ({
      id: String(r.id),
      reviewerName: String(r.reviewer_name || "Peebee Learner"),
      stars: Number(r.stars),
      comment: String(r.comment || ""),
      courseVersion: Number(r.course_version ?? 1),
      verifiedBuyer: Boolean(Number(r.verified_buyer ?? 0) === 1),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at || r.created_at),
    })),
  });
});

// All remaining community/feedback/Q&A/chat/reporting routes require auth
const authed = new Hono();
authed.use("*", requireAuth);

// ---------------------------------------------------------------------------
// 1. Practical Final Task Submission & Educator Review
// ---------------------------------------------------------------------------
authed.post("/courses/:id/practical-task/submit", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");

  const ent = await hasCourseEntitlement(course, user.sub, user.role === "admin");
  if (!ent.hasAccess) {
    throw new LearnStudioError(403, "access_required", "Enroll or purchase this course before submitting the practical task.");
  }

  const task = await oneRow("SELECT * FROM learn_practical_tasks WHERE course_id = ? LIMIT 1", [courseId]);
  if (!task) throw new LearnStudioError(404, "task_not_found", "This course does not have a practical task configured.");

  const body = await readJson(
    c,
    z.object({
      submissionText: z.string().trim().min(5).max(8000),
      artifactUrl: z.string().trim().url().max(500).optional(),
      checkedRubricIds: z.array(z.string()).default([]),
    }),
  );
  if (!body.ok) return body.res;

  const rubric: Array<{ id: string; criterion: string; required: boolean }> = JSON.parse(String(task.rubric_json || "[]"));
  const requiredIds = rubric.filter((r) => r.required).map((r) => r.id);
  const allRequiredChecked = requiredIds.every((id) => body.data.checkedRubricIds.includes(id));

  const feedbackMode = String(task.feedback_mode || "self_check");
  let status: "submitted" | "passed" | "needs_revision" = "submitted";
  let rubricPassed = 0;

  if (feedbackMode === "self_check" || feedbackMode === "automated") {
    rubricPassed = allRequiredChecked ? 1 : 0;
    status = rubricPassed === 1 ? "passed" : "needs_revision";
  }

  const subId = newId("lpsub");
  const courseVersion = Number(course.published_revision || course.current_revision || 1);

  await db.execute({
    sql: `INSERT INTO learn_practical_submissions
          (id, task_id, course_id, user_id, course_version, submission_text, artifact_url, self_check_json, status, rubric_passed)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(task_id, user_id) DO UPDATE SET
            course_version = excluded.course_version,
            submission_text = excluded.submission_text,
            artifact_url = excluded.artifact_url,
            self_check_json = excluded.self_check_json,
            status = excluded.status,
            rubric_passed = excluded.rubric_passed,
            updated_at = datetime('now')`,
    args: [
      subId,
      String(task.id),
      courseId,
      user.sub,
      courseVersion,
      body.data.submissionText,
      body.data.artifactUrl ?? null,
      JSON.stringify(body.data.checkedRubricIds),
      status,
      rubricPassed,
    ],
  });

  // Record privacy-safe outcome events (strictly NO submission text or user details!)
  void recordOutcomeEvent({
    eventType: "practical_task_completed",
    courseId,
    originMode: (course.origin_mode as "explorer" | "provider" | "admin") || "provider",
    topicSlug: String(course.slug || ""),
    courseVersion,
    rubricPassed: rubricPassed === 1,
  });
  if (rubricPassed === 1) {
    void recordOutcomeEvent({
      eventType: "rubric_passed",
      courseId,
      originMode: (course.origin_mode as "explorer" | "provider" | "admin") || "provider",
      topicSlug: String(course.slug || ""),
      courseVersion,
      rubricPassed: true,
    });
  }

  return c.json({
    ok: true,
    feedbackMode,
    status,
    rubricPassed: rubricPassed === 1,
    note:
      feedbackMode === "educator_reviewed"
        ? "Submitted for educator review."
        : feedbackMode === "automated"
          ? "Checked against the automated rubric criteria."
          : "Self-check recorded against the published rubric.",
  });
});

// ---------------------------------------------------------------------------
// 2. Private Learner Feedback (Separate from Public Reviews, Editable in My Learning)
// ---------------------------------------------------------------------------
authed.get("/courses/:id/feedback/me", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const row = await oneRow(
    "SELECT * FROM learn_private_feedback WHERE course_id = ? AND user_id = ? LIMIT 1",
    [courseId, user.sub],
  );
  return c.json({
    feedback: row
      ? {
          id: String(row.id),
          courseId,
          courseVersion: Number(row.course_version ?? 1),
          whatLearned: String(row.what_learned || ""),
          whatCanDoNow: String(row.what_can_do_now || ""),
          whatWasUnclear: String(row.what_was_unclear || ""),
          isPrivate: true,
          updatedAt: String(row.updated_at),
        }
      : null,
  });
});

authed.put("/courses/:id/feedback/me", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");

  const ent = await hasCourseEntitlement(course, user.sub, user.role === "admin");
  if (!ent.hasAccess) {
    throw new LearnStudioError(403, "access_required", "Only enrolled learners can submit course feedback.");
  }

  const body = await readJson(
    c,
    z.object({
      whatLearned: z.string().trim().max(2000).default(""),
      whatCanDoNow: z.string().trim().max(2000).default(""),
      whatWasUnclear: z.string().trim().max(2000).default(""),
    }),
  );
  if (!body.ok) return body.res;

  const courseVersion = Number(course.published_revision || course.current_revision || 1);
  const fbId = newId("lpfb");

  await db.execute({
    sql: `INSERT INTO learn_private_feedback
          (id, course_id, user_id, course_version, what_learned, what_can_do_now, what_was_unclear, public_permission_granted)
          VALUES (?, ?, ?, ?, ?, ?, ?, 0)
          ON CONFLICT(course_id, user_id) DO UPDATE SET
            course_version = excluded.course_version,
            what_learned = excluded.what_learned,
            what_can_do_now = excluded.what_can_do_now,
            what_was_unclear = excluded.what_was_unclear,
            updated_at = datetime('now')`,
    args: [fbId, courseId, user.sub, courseVersion, body.data.whatLearned, body.data.whatCanDoNow, body.data.whatWasUnclear],
  });

  return c.json({
    ok: true,
    isPrivate: true,
    courseVersion,
    message: "Your private feedback was saved for authorized course staff. It will never be published as a public review.",
  });
});

// Staff-only private feedback viewer
authed.get("/courses/:id/feedback", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");
  if (!(await isCourseStaff(course, user.sub, user.role === "admin"))) {
    throw new LearnStudioError(403, "forbidden", "Private course feedback is restricted to authorized course staff.");
  }

  const res = await db.execute({
    sql: `SELECT f.*, u.name AS learner_name
          FROM learn_private_feedback f
          LEFT JOIN learn_users u ON u.id = f.user_id
          WHERE f.course_id = ?
          ORDER BY f.updated_at DESC
          LIMIT 100`,
    args: [courseId],
  });

  return c.json({
    feedback: (res.rows as Row[]).map((r) => ({
      id: String(r.id),
      learnerName: String(r.learner_name || "Learner"),
      courseVersion: Number(r.course_version ?? 1),
      whatLearned: String(r.what_learned || ""),
      whatCanDoNow: String(r.what_can_do_now || ""),
      whatWasUnclear: String(r.what_was_unclear || ""),
      updatedAt: String(r.updated_at),
    })),
  });
});

// Opt-in public review (only for learners who studied the course; verifiedBuyer computed server-side)
authed.put("/courses/:id/reviews/me", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");

  await ensureLearnUser(user.sub);
  const enrollment = await oneRow(
    "SELECT id, progress_pct FROM learn_enrollments WHERE user_id = ? AND course_id = ? LIMIT 1",
    [user.sub, courseId],
  );
  if (!enrollment || Number(enrollment.progress_pct ?? 0) <= 0) {
    throw new LearnStudioError(
      403,
      "study_required_to_review",
      "Study at least one lesson in this course before leaving a public review.",
    );
  }

  const body = await readJson(
    c,
    z.object({
      stars: z.number().int().min(1).max(5),
      comment: z.string().trim().max(1500).default(""),
    }),
  );
  if (!body.ok) return body.res;

  const ent = await hasCourseEntitlement(course, user.sub, user.role === "admin");
  const verifiedBuyer = ent.isVerifiedBuyer ? 1 : 0;
  const courseVersion = Number(course.published_revision || course.current_revision || 1);

  await db.execute({
    sql: `INSERT INTO learn_course_ratings (id, course_id, user_id, stars, comment, course_version, verified_buyer, moderation_status)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'visible')
          ON CONFLICT(course_id, user_id) DO UPDATE SET
            stars = excluded.stars,
            comment = excluded.comment,
            course_version = excluded.course_version,
            verified_buyer = excluded.verified_buyer,
            updated_at = datetime('now')`,
    args: [newId("lrat"), courseId, user.sub, body.data.stars, body.data.comment, courseVersion, verifiedBuyer],
  });

  const agg = await oneRow(
    "SELECT AVG(stars) AS avg_stars, COUNT(*) AS cnt FROM learn_course_ratings WHERE course_id = ? AND COALESCE(moderation_status, 'visible') = 'visible'",
    [courseId],
  );
  const ratingAvg = Math.round(Number(agg?.avg_stars ?? body.data.stars) * 10) / 10;
  const ratingCount = Number(agg?.cnt ?? 1);
  await db.execute({
    sql: "UPDATE learn_courses SET rating_avg = ?, rating_count = ? WHERE id = ?",
    args: [ratingAvg, ratingCount, courseId],
  });

  return c.json({ ok: true, verifiedBuyer: verifiedBuyer === 1, ratingAvg, ratingCount });
});

authed.delete("/courses/:id/reviews/me", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  await db.execute({
    sql: "DELETE FROM learn_course_ratings WHERE course_id = ? AND user_id = ?",
    args: [courseId, user.sub],
  });
  const agg = await oneRow(
    "SELECT AVG(stars) AS avg_stars, COUNT(*) AS cnt FROM learn_course_ratings WHERE course_id = ? AND COALESCE(moderation_status, 'visible') = 'visible'",
    [courseId],
  );
  await db.execute({
    sql: "UPDATE learn_courses SET rating_avg = ?, rating_count = ? WHERE id = ?",
    args: [agg?.avg_stars ? Math.round(Number(agg.avg_stars) * 10) / 10 : 0, Number(agg?.cnt ?? 0), courseId],
  });
  return c.json({ ok: true, deleted: true });
});

// ---------------------------------------------------------------------------
// 3. Course & Lesson Q&A + Instructor Q&A Inbox (Strictly Entitlement-Gated)
// ---------------------------------------------------------------------------
authed.get("/courses/:id/qa", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const lessonId = c.req.query("lessonId")?.trim() || null;

  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");

  const ent = await hasCourseEntitlement(course, user.sub, user.role === "admin");
  if (!ent.hasAccess) {
    throw new LearnStudioError(403, "access_required", "Course Q&A is restricted to enrolled learners and authorized staff.");
  }

  const qRes = await db.execute({
    sql: lessonId
      ? `SELECT q.*, u.name AS author_name
         FROM learn_qa_questions q
         LEFT JOIN learn_users u ON u.id = q.user_id
         WHERE q.course_id = ? AND q.lesson_id = ?
         ORDER BY q.is_pinned_to_lesson DESC, q.created_at DESC`
      : `SELECT q.*, u.name AS author_name
         FROM learn_qa_questions q
         LEFT JOIN learn_users u ON u.id = q.user_id
         WHERE q.course_id = ?
         ORDER BY q.is_pinned_to_lesson DESC, q.created_at DESC`,
    args: lessonId ? [courseId, lessonId] : [courseId],
  });

  const aRes = await db.execute({
    sql: `SELECT a.*, u.name AS author_name
          FROM learn_qa_answers a
          LEFT JOIN learn_users u ON u.id = a.user_id
          WHERE a.course_id = ?
          ORDER BY a.is_accepted DESC, a.created_at ASC`,
    args: [courseId],
  });

  const answersByQ = new Map<string, Array<Record<string, unknown>>>();
  for (const a of aRes.rows as Row[]) {
    const qid = String(a.question_id);
    answersByQ.set(qid, [
      ...(answersByQ.get(qid) ?? []),
      {
        id: String(a.id),
        authorName: String(a.author_name || "Learner"),
        body: String(a.body),
        isStaffReply: Boolean(Number(a.is_staff_reply ?? 0) === 1),
        isAccepted: Boolean(Number(a.is_accepted ?? 0) === 1),
        createdAt: String(a.created_at),
      },
    ]);
  }

  return c.json({
    questions: (qRes.rows as Row[]).map((q) => ({
      id: String(q.id),
      courseId,
      lessonId: q.lesson_id ? String(q.lesson_id) : null,
      authorName: String(q.author_name || "Learner"),
      title: String(q.title),
      body: String(q.body),
      status: String(q.status),
      acceptedAnswerId: q.accepted_answer_id ? String(q.accepted_answer_id) : null,
      isPinnedToLesson: Boolean(Number(q.is_pinned_to_lesson ?? 0) === 1),
      createdAt: String(q.created_at),
      answers: answersByQ.get(String(q.id)) ?? [],
    })),
  });
});

authed.post("/courses/:id/qa/questions", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");

  const ent = await hasCourseEntitlement(course, user.sub, user.role === "admin");
  if (!ent.hasAccess) {
    throw new LearnStudioError(403, "access_required", "Enroll in this course to ask questions.");
  }

  const body = await readJson(
    c,
    z.object({
      lessonId: z.string().trim().min(1).nullable().optional(),
      title: z.string().trim().min(3).max(200),
      body: z.string().trim().min(5).max(4000),
    }),
  );
  if (!body.ok) return body.res;

  await ensureLearnUser(user.sub);
  const qId = newId("lqaq");
  await db.execute({
    sql: `INSERT INTO learn_qa_questions (id, course_id, lesson_id, user_id, title, body, status)
          VALUES (?, ?, ?, ?, ?, ?, 'open')`,
    args: [qId, courseId, body.data.lessonId ?? null, user.sub, body.data.title, body.data.body],
  });

  return c.json({ ok: true, questionId: qId }, 201);
});

authed.post("/courses/:id/qa/questions/:questionId/answers", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const questionId = c.req.param("questionId");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");

  const ent = await hasCourseEntitlement(course, user.sub, user.role === "admin");
  if (!ent.hasAccess) {
    throw new LearnStudioError(403, "access_required", "Enroll in this course to reply in Q&A.");
  }

  const q = await oneRow("SELECT id FROM learn_qa_questions WHERE id = ? AND course_id = ? LIMIT 1", [questionId, courseId]);
  if (!q) throw new LearnStudioError(404, "question_not_found", "Question not found.");

  const body = await readJson(c, z.object({ body: z.string().trim().min(2).max(4000) }));
  if (!body.ok) return body.res;

  await ensureLearnUser(user.sub);
  const ansId = newId("lqaa");
  await db.execute({
    sql: `INSERT INTO learn_qa_answers (id, question_id, course_id, user_id, body, is_staff_reply)
          VALUES (?, ?, ?, ?, ?, ?)`,
    args: [ansId, questionId, courseId, user.sub, body.data.body, ent.isStaff ? 1 : 0],
  });

  return c.json({ ok: true, answerId: ansId, isStaffReply: ent.isStaff }, 201);
});

authed.post("/courses/:id/qa/questions/:questionId/accept-answer", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const questionId = c.req.param("questionId");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");
  if (!(await isCourseStaff(course, user.sub, user.role === "admin"))) {
    throw new LearnStudioError(403, "forbidden", "Only authorized staff can mark an accepted answer.");
  }

  const body = await readJson(c, z.object({ answerId: z.string().trim().min(1) }));
  if (!body.ok) return body.res;

  await db.execute({ sql: "UPDATE learn_qa_answers SET is_accepted = 0 WHERE question_id = ?", args: [questionId] });
  await db.execute({
    sql: "UPDATE learn_qa_answers SET is_accepted = 1 WHERE id = ? AND question_id = ?",
    args: [body.data.answerId, questionId],
  });
  await db.execute({
    sql: "UPDATE learn_qa_questions SET status = 'answered', accepted_answer_id = ?, updated_at = datetime('now') WHERE id = ? AND course_id = ?",
    args: [body.data.answerId, questionId, courseId],
  });

  return c.json({ ok: true, questionId, acceptedAnswerId: body.data.answerId });
});

authed.post("/courses/:id/qa/questions/:questionId/pin", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const questionId = c.req.param("questionId");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");
  if (!(await isCourseStaff(course, user.sub, user.role === "admin"))) {
    throw new LearnStudioError(403, "forbidden", "Only authorized staff can pin Q&A answers to a lesson.");
  }

  const body = await readJson(c, z.object({ pinned: z.boolean().default(true) }));
  if (!body.ok) return body.res;

  await db.execute({
    sql: `UPDATE learn_qa_questions
          SET is_pinned_to_lesson = ?, pinned_by = ?, pinned_at = CASE WHEN ? = 1 THEN datetime('now') ELSE NULL END
          WHERE id = ? AND course_id = ?`,
    args: [body.data.pinned ? 1 : 0, user.sub, body.data.pinned ? 1 : 0, questionId, courseId],
  });

  return c.json({ ok: true, questionId, isPinnedToLesson: body.data.pinned });
});

// Cross-course Instructor Q&A Inbox
authed.get("/studio/qa/inbox", async (c) => {
  const user = c.get("user");
  const statusFilter = (c.req.query("status") || "open").trim();

  const whereStatus = statusFilter === "all" ? "" : "AND q.status = ?";
  const args = statusFilter === "all" ? [user.sub, user.sub] : [user.sub, user.sub, statusFilter];

  const res = await db.execute({
    sql: `SELECT q.*, c.title AS course_title, u.name AS author_name,
                 (SELECT COUNT(*) FROM learn_qa_answers a WHERE a.question_id = q.id) AS answer_count
          FROM learn_qa_questions q
          JOIN learn_courses c ON c.id = q.course_id
          LEFT JOIN learn_users u ON u.id = q.user_id
          WHERE (c.creator_id = ? OR c.destination_school_id IN (SELECT id FROM edu_schools WHERE owner_id = ?))
            ${whereStatus}
          ORDER BY q.created_at DESC
          LIMIT 100`,
    args,
  });

  return c.json({
    items: (res.rows as Row[]).map((r) => ({
      id: String(r.id),
      courseId: String(r.course_id),
      courseTitle: String(r.course_title),
      lessonId: r.lesson_id ? String(r.lesson_id) : null,
      authorName: String(r.author_name || "Learner"),
      title: String(r.title),
      body: String(r.body),
      status: String(r.status),
      answerCount: Number(r.answer_count ?? 0),
      isPinnedToLesson: Boolean(Number(r.is_pinned_to_lesson ?? 0) === 1),
      createdAt: String(r.created_at),
    })),
  });
});

// ---------------------------------------------------------------------------
// 4. Report a Problem (Available Before Completion, Separate from Feedback/Reviews)
// ---------------------------------------------------------------------------
authed.post("/courses/:id/report-problem", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");

  const body = await readJson(
    c,
    z.object({
      lessonId: z.string().trim().min(1).nullable().optional(),
      category: z.enum(["factual_error", "broken_media", "misleading_claim", "copyright", "safety", "other"]).default("factual_error"),
      description: z.string().trim().min(5).max(3000),
    }),
  );
  if (!body.ok) return body.res;

  const reportId = newId("lprp");
  const courseVersion = Number(course.published_revision || course.current_revision || 1);
  await db.execute({
    sql: `INSERT INTO learn_problem_reports (id, course_id, lesson_id, course_version, reporter_id, category, description, status)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'open')`,
    args: [reportId, courseId, body.data.lessonId ?? null, courseVersion, user.sub, body.data.category, body.data.description],
  });

  return c.json({ ok: true, reportId, status: "open" }, 201);
});

authed.get("/courses/:id/problem-reports", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");
  if (!(await isCourseStaff(course, user.sub, user.role === "admin"))) {
    throw new LearnStudioError(403, "forbidden", "Only authorized staff can view problem reports.");
  }

  const res = await db.execute({
    sql: "SELECT * FROM learn_problem_reports WHERE course_id = ? ORDER BY created_at DESC LIMIT 100",
    args: [courseId],
  });
  return c.json({ reports: res.rows });
});

authed.patch("/courses/:id/problem-reports/:reportId", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const reportId = c.req.param("reportId");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");
  if (!(await isCourseStaff(course, user.sub, user.role === "admin"))) {
    throw new LearnStudioError(403, "forbidden", "Only authorized staff can triage problem reports.");
  }

  const body = await readJson(
    c,
    z.object({
      status: z.enum(["triaged", "resolved", "dismissed"]),
      resolutionNote: z.string().trim().max(1000).optional(),
      resolvedRevision: z.number().int().min(1).optional(),
    }),
  );
  if (!body.ok) return body.res;

  await db.execute({
    sql: `UPDATE learn_problem_reports
          SET status = ?, triaged_by = ?, resolution_note = COALESCE(?, resolution_note),
              resolved_revision = COALESCE(?, resolved_revision), updated_at = datetime('now')
          WHERE id = ? AND course_id = ?`,
    args: [body.data.status, user.sub, body.data.resolutionNote ?? null, body.data.resolvedRevision ?? null, reportId, courseId],
  });

  return c.json({ ok: true, reportId, status: body.data.status });
});

authed.get("/notifications", async (c) => {
  const user = c.get("user");
  const res = await db.execute({
    sql: "SELECT * FROM learn_course_notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50",
    args: [user.sub],
  });
  return c.json({ notifications: res.rows });
});

// ---------------------------------------------------------------------------
// 5. Shared Course Chat Room + Minor Safeguards & Moderation
// ---------------------------------------------------------------------------
const CONTACT_PATTERN = /(\+?\d[\d\s-]{7,}|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}|whatsapp|telegram)/i;

authed.put("/courses/:id/chat/settings", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");
  if (!(await isCourseStaff(course, user.sub, user.role === "admin"))) {
    throw new LearnStudioError(403, "forbidden", "Only authorized staff can configure course chat settings.");
  }

  const body = await readJson(
    c,
    z.object({
      enabled: z.boolean(),
      allowsMinors: z.boolean().optional(),
      minorSafeguardsVerified: z.boolean().optional(),
    }),
  );
  if (!body.ok) return body.res;

  const allowsMinors = body.data.allowsMinors ?? Boolean(Number(course.allows_minors ?? 0) === 1);
  const safeguardsVerified =
    body.data.minorSafeguardsVerified ?? Boolean(Number(course.minor_safeguards_verified ?? 0) === 1);

  // Youth protection gate: keep live room OFF where required safeguards aren't in place!
  if (body.data.enabled && allowsMinors && !safeguardsVerified) {
    throw new LearnStudioError(
      400,
      "minor_safeguards_required",
      "Courses with younger learners cannot enable a live chat room until moderated room and minor safeguards are verified.",
    );
  }

  await db.execute({
    sql: `UPDATE learn_courses
          SET chat_room_enabled = ?, allows_minors = ?, minor_safeguards_verified = ?, updated_at = datetime('now')
          WHERE id = ?`,
    args: [body.data.enabled ? 1 : 0, allowsMinors ? 1 : 0, safeguardsVerified ? 1 : 0, courseId],
  });

  return c.json({ ok: true, chatRoomEnabled: body.data.enabled, allowsMinors, minorSafeguardsVerified: safeguardsVerified });
});

authed.get("/courses/:id/chat/messages", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");

  // Server-side entitlement check on EVERY history/poll read (even for direct links or after access expires!)
  const ent = await hasCourseEntitlement(course, user.sub, user.role === "admin");
  if (!ent.hasAccess) {
    throw new LearnStudioError(403, "access_required", "You do not have active access to this course chat room.");
  }
  if (Number(course.chat_room_enabled ?? 0) !== 1) {
    throw new LearnStudioError(403, "chat_room_disabled", "The shared chat room is currently turned off for this course.");
  }
  const allowsMinors = Number(course.allows_minors ?? 0) === 1;
  if (allowsMinors && Number(course.minor_safeguards_verified ?? 0) !== 1) {
    throw new LearnStudioError(403, "minor_safeguards_required", "Course chat is disabled pending minor safeguard verification.");
  }

  const [msgRes, muteRow, blocksRes] = await Promise.all([
    db.execute({
      sql: `SELECT id, course_id, sender_id, sender_role, sender_display_name, body, moderation_status, created_at
            FROM learn_course_chat_messages
            WHERE course_id = ?
              AND (moderation_status = 'visible' OR (? = 1 AND moderation_status = 'pending_review'))
            ORDER BY created_at ASC
            LIMIT 100`,
      args: [courseId, ent.isStaff ? 1 : 0],
    }),
    oneRow("SELECT muted FROM learn_course_chat_mutes WHERE course_id = ? AND user_id = ? LIMIT 1", [courseId, user.sub]),
    db.execute({
      sql: "SELECT blocked_user_id FROM learn_course_chat_blocks WHERE course_id = ? AND blocker_id = ?",
      args: [courseId, user.sub],
    }),
  ]);

  const blockedSet = new Set((blocksRes.rows as Row[]).map((r) => String(r.blocked_user_id)));

  return c.json({
    room: {
      courseId,
      isModerated: allowsMinors,
      muted: Boolean(Number(muteRow?.muted ?? 0) === 1),
      privateMessagingDisabled: allowsMinors,
      roomNotice: allowsMinors
        ? "Shared moderated course room for enrolled learners and authorized staff. Do not share personal contact details. Staff reply periodically and are not always online."
        : "Shared course room visible to enrolled learners and authorized course staff. Staff are not guaranteed to be online at all times.",
    },
    messages: (msgRes.rows as Row[])
      .filter((m) => !blockedSet.has(String(m.sender_id)))
      .map((m) => ({
        id: String(m.id),
        senderDisplayName: String(m.sender_display_name || "Learner"),
        senderRole: String(m.sender_role),
        isOwnMessage: String(m.sender_id) === user.sub,
        body: String(m.body),
        moderationStatus: String(m.moderation_status),
        createdAt: String(m.created_at),
      })),
  });
});

authed.post("/courses/:id/chat/messages", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");

  // Server-side entitlement check on EVERY send (protects already-open tabs after access expires!)
  const ent = await hasCourseEntitlement(course, user.sub, user.role === "admin");
  if (!ent.hasAccess) {
    throw new LearnStudioError(403, "access_required", "Your access to this course chat room is not active.");
  }
  if (Number(course.chat_room_enabled ?? 0) !== 1) {
    throw new LearnStudioError(403, "chat_room_disabled", "The shared chat room is turned off for this course.");
  }
  const allowsMinors = Number(course.allows_minors ?? 0) === 1;
  if (allowsMinors && Number(course.minor_safeguards_verified ?? 0) !== 1) {
    throw new LearnStudioError(403, "minor_safeguards_required", "Course chat is disabled pending minor safeguard verification.");
  }

  const quota = await consume(`learn-chat:${courseId}:${user.sub}`, 20, 60);
  if (!quota.allowed) {
    return tooManyRequests(c, quota, "Slow down — too many chat messages sent.");
  }

  const body = await readJson(c, z.object({ body: z.string().trim().min(1).max(1500) }));
  if (!body.ok) return body.res;

  const learnUser = await ensureLearnUser(user.sub);
  // Protect younger learners: block/hold messages sharing personal contact details in minor-accessible rooms
  const hasContactDetails = allowsMinors && !ent.isStaff && CONTACT_PATTERN.test(body.data.body);
  const moderationStatus = hasContactDetails ? "pending_review" : "visible";
  const senderRole = user.role === "admin" ? "admin" : ent.isStaff ? "instructor" : "learner";
  // Display first name / handle only — never expose email or phone number
  const displayName = learnUser.name.split(/\s+/)[0] || "Learner";

  const msgId = newId("lcmsg");
  await db.execute({
    sql: `INSERT INTO learn_course_chat_messages
          (id, course_id, sender_id, sender_role, sender_display_name, body, moderation_status)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: [msgId, courseId, user.sub, senderRole, displayName, body.data.body, moderationStatus],
  });

  return c.json(
    {
      ok: true,
      messageId: msgId,
      moderationStatus,
      heldForModeration: moderationStatus === "pending_review",
    },
    201,
  );
});

authed.post("/courses/:id/chat/mute", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const body = await readJson(c, z.object({ muted: z.boolean() }));
  if (!body.ok) return body.res;

  await db.execute({
    sql: `INSERT INTO learn_course_chat_mutes (course_id, user_id, muted)
          VALUES (?, ?, ?)
          ON CONFLICT(course_id, user_id) DO UPDATE SET muted = excluded.muted, updated_at = datetime('now')`,
    args: [courseId, user.sub, body.data.muted ? 1 : 0],
  });
  return c.json({ ok: true, muted: body.data.muted });
});

authed.post("/courses/:id/chat/block", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const body = await readJson(c, z.object({ blockedUserId: z.string().trim().min(1) }));
  if (!body.ok) return body.res;

  await db.execute({
    sql: "INSERT OR IGNORE INTO learn_course_chat_blocks (course_id, blocker_id, blocked_user_id) VALUES (?, ?, ?)",
    args: [courseId, user.sub, body.data.blockedUserId],
  });
  return c.json({ ok: true, blockedUserId: body.data.blockedUserId });
});

authed.post("/courses/:id/chat/messages/:msgId/report", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const msgId = c.req.param("msgId");
  const body = await readJson(c, z.object({ reason: z.string().trim().min(3).max(500) }));
  if (!body.ok) return body.res;

  const reportId = newId("lcrep");
  await db.execute({
    sql: "INSERT INTO learn_course_chat_reports (id, course_id, message_id, reporter_id, reason) VALUES (?, ?, ?, ?, ?)",
    args: [reportId, courseId, msgId, user.sub, body.data.reason],
  });
  return c.json({ ok: true, reportId }, 201);
});

authed.post("/courses/:id/chat/messages/:msgId/moderate", async (c) => {
  const user = c.get("user");
  const courseId = c.req.param("id");
  const msgId = c.req.param("msgId");
  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]);
  if (!course) throw new LearnStudioError(404, "course_not_found", "Course not found.");
  if (!(await isCourseStaff(course, user.sub, user.role === "admin"))) {
    throw new LearnStudioError(403, "forbidden", "Only authorized moderators can moderate course chat messages.");
  }

  const body = await readJson(
    c,
    z.object({
      action: z.enum(["remove", "approve"]),
      reason: z.string().trim().max(400).default(""),
    }),
  );
  if (!body.ok) return body.res;

  const nextStatus = body.data.action === "remove" ? "removed" : "visible";
  await db.execute({
    sql: "UPDATE learn_course_chat_messages SET moderation_status = ?, moderated_by = ?, moderation_reason = ? WHERE id = ? AND course_id = ?",
    args: [nextStatus, user.sub, body.data.reason, msgId, courseId],
  });
  await db.execute({
    sql: "UPDATE learn_course_chat_reports SET status = 'actioned', actioned_by = ?, action_note = ? WHERE message_id = ? AND course_id = ?",
    args: [user.sub, body.data.reason || body.data.action, msgId, courseId],
  });

  return c.json({ ok: true, messageId: msgId, moderationStatus: nextStatus });
});

// ---------------------------------------------------------------------------
// 6. Privacy-Safe Outcomes Analytics (Zero PII / Feedback / Submissions / Chat)
// ---------------------------------------------------------------------------
authed.get("/studio/analytics/outcomes", async (c) => {
  const user = c.get("user");
  const topicSlug = c.req.query("topicSlug")?.trim() || null;

  const isAdmin = user.role === "admin";
  const whereOwner = isAdmin ? "1=1" : "c.creator_id = ?";
  const args = isAdmin ? (topicSlug ? [topicSlug] : []) : topicSlug ? [user.sub, topicSlug] : [user.sub];

  const res = await db.execute({
    sql: `SELECT e.origin_mode, e.event_type, COUNT(*) AS cnt
          FROM learn_outcome_events e
          JOIN learn_courses c ON c.id = e.course_id
          WHERE ${whereOwner} ${topicSlug ? "AND e.topic_slug = ?" : ""}
          GROUP BY e.origin_mode, e.event_type`,
    args,
  });

  return c.json({
    privacyGuarantee: "Aggregated counts only — no feedback text, submissions, chat content, or personal details.",
    metrics: (res.rows as Row[]).map((r) => ({
      originMode: String(r.origin_mode),
      eventType: String(r.event_type),
      count: Number(r.cnt ?? 0),
    })),
  });
});

learnCommunityRoutes.route("/", authed);
