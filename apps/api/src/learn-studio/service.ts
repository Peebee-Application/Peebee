import {preContentLifecycle} from "./generation-lifecycle.js";
import {
  PEEBEE_PUBLIC_AUTHOR_LABEL,
  detectMobileMoneyNetwork,
  mobileMoneyNetworkLabel,
  normalizeUgandaMsisdn,
  type AssessmentPlacement,
  type AssessmentRating,
  type CourseAboutMetadata,
  type CourseBlueprint,
  type CourseDepth,
  type CourseOriginMode,
  type CourseReviewStatus,
  type CourseStatus,
  type CourseVisibility,
  type CourseWithdrawalState,
  type GenerationProfile,
  type LearnStudioAssessment,
  type LearnStudioCertificate,
  type LearnStudioCourseDetail,
  type LearnStudioCourseSummary,
  type LearnStudioEarnings,
  type LearnStudioJobStatus,
  type LearnStudioLesson,
  type LearnStudioModule,
  type LearnStudioPayoutRequest,
  type LearnStudioQuestionType,
  type LessonAttachment,
  type LessonContentPayload,
  type MonetizationType,
  type PracticalFeedbackMode,
  type PracticalRubricItem,
  type PracticalTask,
  type ProfessionalTeachingBrief,
} from "@peebee/shared";
import type { InArgs } from "@libsql/client/web";
import { db, executeBatch, requireChangedRow, type DbStatement } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { hasColumn, hasTable, tablesExist } from "../lib/schema.js";
import {personalWalletIsActive} from "../wallet/personal-wallet.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { activeSubscription } from "../education/sales.js";
import { getLearnStudioOptions, type LearnStudioResolvedConfig } from "./ai/config.js";
import { hasCourseEntitlement, recordOutcomeEvent } from "./entitlements.js";
import {
  computeCourseNarrationReadiness,
  mapCourseRowNarrationSummary,
} from "./narration.js";

type Row = Record<string, unknown>;

export const LEARN_STUDIO_TABLES = [
  "learn_users",
  "learn_courses",
  "learn_modules",
  "learn_lessons",
  "learn_assessments",
  "learn_questions",
  "learn_enrollments",
  "learn_lesson_progress",
  "learn_assessment_attempts",
  "learn_certificates",
  "learn_transactions",
  "learn_creator_wallets",
  "learn_generation_jobs",
  "learn_payout_requests",
  "learn_course_ratings",
  "learn_media_assets",
] as const;

export class LearnStudioError extends Error {
  constructor(
    public readonly status: 400 | 402 | 403 | 404 | 409 | 429 | 503,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export async function learnStudioReady(): Promise<boolean> {
  return tablesExist(LEARN_STUDIO_TABLES);
}

export async function oneRow(sql: string, args: InArgs = []): Promise<Row | null> {
  const res = await db.execute({ sql, args });
  return (res.rows[0] as Row | undefined) ?? null;
}

export function slugifyCourseTopic(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const suffix = crypto.randomUUID().replace(/-/g, "").slice(0, 6);
  return `${base || "course"}-${suffix}`;
}

export function computeAssessmentRating(
  scorePct: number,
  config: Pick<LearnStudioResolvedConfig, "passScorePct" | "meritScorePct" | "distinctionScorePct">,
): AssessmentRating {
  if (scorePct >= config.distinctionScorePct) return "Distinction";
  if (scorePct >= config.meritScorePct) return "Merit";
  if (scorePct >= config.passScorePct) return "Pass";
  return "Fail";
}

function generateVerificationCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const suffix = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
  return `PB-LRN-${suffix}`;
}

export async function ensureLearnUser(userId: string): Promise<{
  id: string;
  name: string;
  role: string;
  voiceSampleUrl: string | null;
  voiceSampleTranscript: string | null;
}> {
  const existing = await oneRow(
    "SELECT id, name, role, voice_sample_url, voice_sample_transcript FROM learn_users WHERE id = ?",
    [userId],
  );
  if (existing) {
    return {
      id: String(existing.id),
      name: String(existing.name),
      role: String(existing.role),
      voiceSampleUrl: existing.voice_sample_url ? String(existing.voice_sample_url) : null,
      voiceSampleTranscript: existing.voice_sample_transcript ? String(existing.voice_sample_transcript) : null,
    };
  }

  const user = await oneRow("SELECT id, name, email, phone, role FROM users WHERE id = ?", [userId]);
  if (!user) {
    throw new LearnStudioError(404, "user_not_found", "Account not found.");
  }
  const role = user.role === "admin" ? "admin" : "learner";
  await db.execute({
    sql: `INSERT OR IGNORE INTO learn_users (id, name, email, phone, role)
          VALUES (?, ?, ?, ?, ?)`,
    args: [
      userId,
      String(user.name || "Peebee Learner"),
      String(user.email || ""),
      String(user.phone || ""),
      role,
    ],
  });
  await db.execute({
    sql: "INSERT OR IGNORE INTO learn_creator_wallets (user_id, available_balance, pending_balance, total_earned, currency) VALUES (?, 0, 0, 0, 'UGX')",
    args: [userId],
  });

  return {
    id: userId,
    name: String(user.name || "Peebee Learner"),
    role,
    voiceSampleUrl: null,
    voiceSampleTranscript: null,
  };
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string" || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function isPeebeeAuthoredCourseRow(row: Row): boolean {
  if (Number(row.is_peebee_authored ?? 0) === 1) return true;
  if (typeof row.slug === "string" && row.slug.startsWith("seed-")) return true;
  return false;
}

export function resolvePublicCreatorName(row: Row): string {
  if (isPeebeeAuthoredCourseRow(row)) return PEEBEE_PUBLIC_AUTHOR_LABEL;
  return String(row.creator_name || "Peebee Creator");
}

export function mapCourseSummary(row: Row): LearnStudioCourseSummary {
  const isPeebee = isPeebeeAuthoredCourseRow(row);
  return {
    id: String(row.id),
    creatorId: isPeebee ? "peebee" : String(row.creator_id),
    creatorName: resolvePublicCreatorName(row),
    isPeebeeAuthored: isPeebee,
    schoolId: row.school_id ? String(row.school_id) : null,
    ...(row.school_name !== undefined ? { schoolName: row.school_name ? String(row.school_name) : null } : {}),
    ...(row.school_slug !== undefined ? { schoolSlug: row.school_slug ? String(row.school_slug) : null } : {}),
    creatorHasVoiceClone: isPeebee ? false : Boolean(row.creator_voice_sample_url),
    title: String(row.title),
    slug: String(row.slug),
    promptTopic: String(row.prompt_topic),
    description: String(row.description || ""),
    category: String(row.category || "General"),
    difficulty: String(row.difficulty || "Beginner"),
    language: String(row.language || "English"),
    audience: String(row.audience || "Everyday learners"),
    moduleLength: (row.module_length as CourseDepth) || "standard",
    coverImageUrl: row.cover_image_url ? String(row.cover_image_url) : null,
    coverProvider: row.cover_provider ? String(row.cover_provider) : null,
    coverAttribution: row.cover_attribution_json
      ? safeJsonParse(row.cover_attribution_json, null)
      : null,
    safetyDisclaimer: String(row.safety_disclaimer || ""),
    status: (row.status as CourseStatus) || "draft",
    visibility: (row.visibility as CourseVisibility) || "private",
    priceAmount: Number(row.price_amount ?? 0),
    certificatePriceAmount: Number(row.certificate_price_amount ?? 0),
    currency: String(row.currency || "UGX"),
    monetizationType: (row.monetization_type as MonetizationType) || "free",
    platformFeePct: Number(row.platform_fee_pct ?? 15),
    llmProviderUsed: String(row.llm_provider_used || "mock"),
    ratingAvg: Number(row.rating_avg ?? 0),
    ratingCount: Number(row.rating_count ?? 0),
    enrollCount: Number(row.enroll_count ?? 0),
    moduleCount: Number(row.module_count ?? 0),
    lessonCount: Number(row.lesson_count ?? 0),
    ...(row.progress_pct !== undefined && row.progress_pct !== null ? { progressPct: Number(row.progress_pct) } : {}),
    ...(row.enrolled !== undefined ? { enrolled: Boolean(row.enrolled) } : {}),
    ...(row.has_paid_course !== undefined ? { hasPaidCourse: Boolean(row.has_paid_course) } : {}),
    ...(row.has_paid_certificate !== undefined ? { hasPaidCertificate: Boolean(row.has_paid_certificate) } : {}),
    ...(row.certificate_code !== undefined
      ? { certificateCode: row.certificate_code ? String(row.certificate_code) : null }
      : {}),
    originMode: (row.origin_mode as CourseOriginMode) || "explorer",
    generationProfile: (row.generation_profile as GenerationProfile) || "explorer",
    destinationSchoolId: row.destination_school_id ? String(row.destination_school_id) : null,
    sourceExplorationId: row.source_exploration_id ? String(row.source_exploration_id) : null,
    authorByline: row.author_byline
      ? String(row.author_byline)
      : isPeebeeAuthoredCourseRow(row) || String(row.origin_mode || "") === "admin"
        ? "Course by Peebee"
        : String(row.creator_name || "Peebee Creator"),
    reviewStatus: (row.review_status as CourseReviewStatus) || "not_required",
    reviewedBy: row.reviewed_by ? String(row.reviewed_by) : null,
    reviewerName: row.reviewer_name ? String(row.reviewer_name) : null,
    reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
    reviewerIsIndependent: Boolean(Number(row.reviewer_is_independent ?? 0) === 1),
    publishedRevision: Number(row.published_revision ?? 0),
    currentRevision: Number(row.current_revision ?? 1),
    rightsConfirmedAt: row.rights_confirmed_at ? String(row.rights_confirmed_at) : null,
    withdrawalState: (row.withdrawal_state as CourseWithdrawalState) || "active",
    withdrawalReason: row.withdrawal_reason ? String(row.withdrawal_reason) : null,
    refundGuidance: row.refund_guidance ? String(row.refund_guidance) : null,
    allowsMinors: Boolean(Number(row.allows_minors ?? 0) === 1),
    minorSafeguardsVerified: Boolean(Number(row.minor_safeguards_verified ?? 0) === 1),
    chatRoomEnabled: Boolean(Number(row.chat_room_enabled ?? 0) === 1),
    about: safeJsonParse<CourseAboutMetadata | null>(row.about_json, null),
    narration: mapCourseRowNarrationSummary(row),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapCertificate(row: Row): LearnStudioCertificate {
  const code = String(row.verification_code);
  return {
    id: String(row.id),
    verificationCode: code,
    courseId: String(row.course_id),
    learnerName: String(row.learner_name),
    courseTitle: String(row.course_title),
    creatorName: String(row.creator_name || "Peebee Learn Creator"),
    scorePct: Number(row.score_pct),
    rating: row.rating as LearnStudioCertificate["rating"],
    issuedAt: String(row.issued_at),
    pdfUrl: row.pdf_url ? String(row.pdf_url) : `/v1/learn/certificates/${encodeURIComponent(code)}/svg`,
    svgUrl: `/v1/learn/certificates/${encodeURIComponent(code)}/svg`,
  };
}

/** Public/catalogue and other-learner views must not reveal private learning input or identity. */
export function publicLearnSummary(summary: LearnStudioCourseSummary): LearnStudioCourseSummary {
  if(summary.originMode==="explorer"&&!summary.isPeebeeAuthored)return {
    ...summary,creatorId:"shared-learner",creatorName:"Shared learning course",authorByline:"Shared learning course",
    creatorHasVoiceClone:false,promptTopic:summary.title,audience:"Self-paced learner",sourceExplorationId:null,
  };
  return {...summary,promptTopic:summary.title,sourceExplorationId:null};
}
export function mapPublicLearnCourseRow(row:Row):LearnStudioCourseSummary{
  const snapshot=safeJsonParse<Record<string,unknown>|null>(row.live_snapshot_json,null);
  return publicLearnSummary(mapCourseSummary(snapshot?{
    ...row,title:typeof snapshot.title==="string"?snapshot.title:row.title,
    description:typeof snapshot.description==="string"?snapshot.description:row.description,
    cover_image_url:typeof snapshot.coverImageUrl==="string"?snapshot.coverImageUrl:null,
    cover_provider:typeof snapshot.coverProvider==="string"?snapshot.coverProvider:null,
  }:row));
}

export async function getActiveSchoolPassForCourse(
  userId: string | null,
  schoolId: string | null,
): Promise<{ id: string; startedAt: string; expiresAt: string } | null> {
  if (!userId || !schoolId) return null;
  const school = await oneRow("SELECT id, status FROM edu_schools WHERE id = ? LIMIT 1", [schoolId]).catch(() => null);
  if (!school || String(school.status) !== "active") return null;
  return activeSubscription(userId, schoolId);
}

export async function getCourseDetail(
  courseIdOrSlug: string,
  viewerUserId: string | null,
  bySlug = false,
  viewerRole: string | null = null,
  opts?: { allowIncompleteForEditor?: boolean; skipPreviewAnalytics?:boolean },
): Promise<LearnStudioCourseDetail> {
  const where = bySlug ? "c.slug = ?" : "c.id = ?";
  const hasSchoolCol = await hasColumn("learn_courses", "school_id");
  const courseRow = await oneRow(
    hasSchoolCol
      ? `SELECT c.*, u.name AS creator_name, u.voice_sample_url AS creator_voice_sample_url,
          s.name AS school_name, s.slug AS school_slug,
          (SELECT COUNT(*) FROM learn_modules m WHERE m.course_id = c.id) AS module_count,
          (SELECT COUNT(*) FROM learn_lessons l WHERE l.course_id = c.id) AS lesson_count
         FROM learn_courses c
         JOIN learn_users u ON u.id = c.creator_id
         LEFT JOIN edu_schools s ON s.id = c.school_id
         WHERE ${where}
         LIMIT 1`
      : `SELECT c.*, u.name AS creator_name, u.voice_sample_url AS creator_voice_sample_url,
          (SELECT COUNT(*) FROM learn_modules m WHERE m.course_id = c.id) AS module_count,
          (SELECT COUNT(*) FROM learn_lessons l WHERE l.course_id = c.id) AS lesson_count
         FROM learn_courses c
         JOIN learn_users u ON u.id = c.creator_id
         WHERE ${where}
         LIMIT 1`,
    [courseIdOrSlug],
  );
  if (!courseRow) {
    throw new LearnStudioError(404, "course_not_found", "That course could not be found.");
  }

  const courseId = String(courseRow.id);
  const isAdmin = viewerRole === "admin";
  const isPeebee = isPeebeeAuthoredCourseRow(courseRow);
  const isAdminPreview = isAdmin && isPeebee;
  const isOwner = Boolean(viewerUserId && viewerUserId === String(courseRow.creator_id)) || isAdmin || isAdminPreview;
  // Ownership of a generated learner course is not an educator/assessment-author role.
  const canInspectAnswers=isOwner&&(isAdmin||String(courseRow.origin_mode||"explorer")!=="explorer");

  if (String(courseRow.visibility) === "private" && !isOwner) {
    throw new LearnStudioError(404, "course_not_found", "This course is private.");
  }
  if (String(courseRow.status) !== "published" && !isOwner && String(courseRow.visibility) !== "unlisted") {
    throw new LearnStudioError(404, "course_not_found", "This course has not been published yet.");
  }

  const enrollment = viewerUserId
    ? await oneRow("SELECT * FROM learn_enrollments WHERE user_id = ? AND course_id = ?", [viewerUserId, courseId])
    : null;

  const isPublishedPublic = String(courseRow.status) === "published" && String(courseRow.visibility) === "public";
  const courseSchoolId = courseRow.school_id ? String(courseRow.school_id) : null;
  const schoolPass =
    viewerUserId && courseSchoolId && isPublishedPublic
      ? await getActiveSchoolPassForCourse(viewerUserId, courseSchoolId)
      : null;

  const entitlement = await hasCourseEntitlement(courseRow, viewerUserId, isAdmin);
  const isFreeCourse =
    (!isPeebee && String(courseRow.origin_mode || "explorer") === "explorer") ||
    String(courseRow.monetization_type) === "free" ||
    String(courseRow.monetization_type) === "certificate_paid" ||
    Number(courseRow.price_amount) <= 0;
  const hasIndividuallyPurchased = Boolean(enrollment && Number(enrollment.has_paid_course) === 1);
  const accessViaSchoolPass = Boolean(schoolPass) || entitlement.viaSchoolSubscription;
  const hasPaidCourse = isOwner || isFreeCourse || hasIndividuallyPurchased || accessViaSchoolPass;
  const hasAccess =
    isOwner ||
    (String(courseRow.withdrawal_state || "active") !== "access_revoked" &&
      (accessViaSchoolPass || entitlement.hasAccess || (Boolean(enrollment) && (isFreeCourse || hasIndividuallyPurchased))));
  const hasPaidCertificate =
    isOwner ||
    Number(courseRow.certificate_price_amount) <= 0 ||
    Boolean(enrollment && Number(enrollment.has_paid_certificate) === 1);

  // If a published course has an approved immutable live snapshot and the viewer is not staff/owner,
  // serve the approved live edition so unapproved draft edits stay strictly private.
  const liveSnapshot = !isOwner ? safeJsonParse<Record<string, unknown> | null>(courseRow.live_snapshot_json, null) : null;

  const [modRows, lessonRows, assessRows, questionRows, progressRows, attemptRows, certRow, pollRows, practicalTaskRow] =
    await Promise.all([
      db.execute({ sql: "SELECT * FROM learn_modules WHERE course_id = ? ORDER BY order_index ASC", args: [courseId] }),
      db.execute({ sql: "SELECT * FROM learn_lessons WHERE course_id = ? ORDER BY order_index ASC", args: [courseId] }),
      db.execute({ sql: "SELECT * FROM learn_assessments WHERE course_id = ?", args: [courseId] }),
      db.execute({
        sql: `SELECT q.* FROM learn_questions q
              JOIN learn_assessments a ON a.id = q.assessment_id
              WHERE a.course_id = ?
              ORDER BY q.order_index ASC`,
        args: [courseId],
      }),
      enrollment
        ? db.execute({ sql: "SELECT * FROM learn_lesson_progress WHERE enrollment_id = ?", args: [String(enrollment.id)] })
        : Promise.resolve({ rows: [] as Row[] }),
      enrollment
        ? db.execute({
            sql: "SELECT * FROM learn_assessment_attempts WHERE enrollment_id = ? ORDER BY submitted_at DESC",
            args: [String(enrollment.id)],
          })
        : Promise.resolve({ rows: [] as Row[] }),
      enrollment
        ? oneRow("SELECT * FROM learn_certificates WHERE enrollment_id = ? LIMIT 1", [String(enrollment.id)])
        : Promise.resolve(null),
      db.execute({
        sql: `SELECT p.lesson_id, p.poll_response, COUNT(*) AS cnt
              FROM learn_lesson_progress p
              JOIN learn_lessons l ON l.id = p.lesson_id
              WHERE l.course_id = ? AND p.poll_response IS NOT NULL AND p.poll_response != ''
              GROUP BY p.lesson_id, p.poll_response`,
        args: [courseId],
      }),
      oneRow("SELECT * FROM learn_practical_tasks WHERE course_id = ? LIMIT 1", [courseId]).catch(() => null),
    ]);

  const workingNarration = await computeCourseNarrationReadiness(courseRow, lessonRows.rows as Row[], {
    verifyAssets: true,
    includeLessons: true,
  });
  const snapNarration=liveSnapshot?.narration as typeof workingNarration|undefined;
  const narration=snapNarration&&typeof snapNarration.canOpenCourse==="boolean"?snapNarration:workingNarration;

  // Enforce Admin "Require complete narration before opening AI-generated courses" gate uniformly
  // across direct links, Customer, standalone Learn, and Provider-hosted Learn.
  if (
    narration.requireCompleteNarration &&
    !narration.canOpenCourse &&
    !(opts?.allowIncompleteForEditor && isOwner)
  ) {
    const blockedMessage =
      narration.phase === "setup_pending"
        ? narration.setupMessage ||
          "Narration setup is pending. Complete lesson audio cannot be verified until setup finishes."
        : narration.failedLessons > 0 && narration.pendingLessons === 0
          ? "Some lesson narration failed to prepare and needs attention before opening this course."
          : `Preparing narration (${narration.readyLessons} of ${narration.totalLessons} lessons). This course will open as soon as all lesson audio is ready.`;
    throw new LearnStudioError(409, "narration_incomplete", blockedMessage, {
      courseId,
      title: String(courseRow.title || ""),
      status: String(courseRow.status || "generating"),
      isOwner,
      narration,
    });
  }

  const lessonNarrationById = new Map((narration.lessons ?? []).map((entry) => [entry.lessonId, entry]));

  const progressMap = new Map<string, Row>();
  for (const r of progressRows.rows as Row[]) progressMap.set(String(r.lesson_id), r);

  const latestAttemptByAssess = new Map<string, Row>();
  for (const a of attemptRows.rows as Row[]) {
    const aid = String(a.assessment_id);
    if (!latestAttemptByAssess.has(aid)) latestAttemptByAssess.set(aid, a);
  }

  const questionsByAssess = new Map<string, Row[]>();
  for (const q of questionRows.rows as Row[]) {
    const aid = String(q.assessment_id);
    questionsByAssess.set(aid, [...(questionsByAssess.get(aid) ?? []), q]);
  }

  const buildAssessment = (a: Row): LearnStudioAssessment => {
    const aid = String(a.id);
    const att = latestAttemptByAssess.get(aid);
    const qs = (questionsByAssess.get(aid) ?? []).map((q) => ({
      id: String(q.id),
      assessmentId: aid,
      topicTag: String(q.topic_tag || "Core concept"),
      prompt: String(q.prompt),
      options: safeJsonParse<string[]>(q.options_json, []),
      orderIndex: Number(q.order_index ?? 0),
      questionType: (q.question_type as LearnStudioQuestionType) || "single",
      placement: (q.placement as AssessmentPlacement) || "end_of_lesson",
      difficulty: (q.difficulty as "easy" | "medium" | "hard") || "medium",
      aim: String(q.aim || "recall"),
      gradingMode: (q.grading_mode as "auto" | "manual") || "auto",
      ...(q.items_json ? { items: safeJsonParse<string[]>(q.items_json, []) } : {}),
      ...(q.pairs_json ? { pairs: safeJsonParse<Array<{ left: string; right: string }>>(q.pairs_json, []) } : {}),
      // Security: never expose correctIndex, acceptedAnswers, or explanation to learners before grading!
      ...(canInspectAnswers
        ? {
            correctIndex: Number(q.correct_index),
            explanation: String(q.explanation || ""),
            ...(q.accepted_answers_json ? { acceptedAnswers: safeJsonParse<string[]>(q.accepted_answers_json, []) } : {}),
          }
        : {}),
    }));
    return {
      id: aid,
      courseId,
      lessonId: a.lesson_id ? String(a.lesson_id) : null,
      type: a.type as "lesson_quiz" | "final_exam",
      title: String(a.title || (a.type === "final_exam" ? "Final Comprehensive Exam" : "Lesson Check")),
      timeLimitMinutes: Number(a.time_limit_minutes ?? 0),
      passScorePct: Number(a.pass_score_pct ?? 60),
      questions: hasAccess || isOwner ? qs : [],
      latestAttempt: att
        ? {
            id: String(att.id),
            scorePct: Number(att.score_pct),
            rating: att.rating as AssessmentRating,
            weakAreas: safeJsonParse<string[]>(att.weak_areas_json, []),
            submittedAt: String(att.submitted_at),
          }
        : null,
    };
  };

  const quizByLesson = new Map<string, LearnStudioAssessment>();
  let finalExam: LearnStudioAssessment | null = null;
  for (const a of assessRows.rows as Row[]) {
    const built = buildAssessment(a);
    if (built.type === "lesson_quiz" && built.lessonId) quizByLesson.set(built.lessonId, built);
    if (built.type === "final_exam") finalExam = built;
  }

  const lessonsByModule = new Map<string, LearnStudioLesson[]>();
  for (const l of lessonRows.rows as Row[]) {
    const lid = String(l.id);
    const mid = String(l.module_id);
    const prog = progressMap.get(lid);
    const isFreePreview = Boolean(Number(l.is_free_preview ?? 0) === 1);
    const canReadLesson = hasAccess || isOwner || isFreePreview;
    const rawContent = safeJsonParse<LessonContentPayload>(l.content_json, {
      slides: [],
      studyNotes: "",
      poll: null,
    });
    const narr = lessonNarrationById.get(lid);
    const verifiedAudioUrl = narr?.playable ? narr.audioUrl : null;
    const item: LearnStudioLesson = {
      id: lid,
      moduleId: mid,
      courseId,
      title: String(l.title),
      orderIndex: Number(l.order_index ?? 0),
      lessonType: (l.lesson_type as LearnStudioLesson["lessonType"]) || "slides",
      content: canReadLesson ? rawContent : { slides: [], studyNotes: "", poll: null },
      audioScript: canReadLesson ? String(l.audio_script || "") : "",
      audioUrl: canReadLesson ? verifiedAudioUrl : null,
      audioProvider: verifiedAudioUrl ? (narr?.provider ?? (l.audio_provider ? String(l.audio_provider) : null)) : null,
      narrationRequired: narr?.required ?? false,
      narrationStatus: narr?.status ?? "not_required",
      narrationPlayable: Boolean(canReadLesson && narr?.playable),
      narrationError: narr?.error ?? null,
      narrationLanguage: narr?.language ?? null,
      narrationRevision: narr?.revision ?? narration.revision,
      narrationAssetId: l.narration_asset_id ? String(l.narration_asset_id) : null,
      transcriptText: canReadLesson ? String(l.transcript_text || "") : "",
      transcriptProvider: l.transcript_provider ? String(l.transcript_provider) : null,
      mediaUrl: canReadLesson && l.media_url ? String(l.media_url) : null,
      mediaProvider: canReadLesson && l.media_provider ? String(l.media_provider) : null,
      mediaAttribution: canReadLesson && l.media_attribution_json
        ? safeJsonParse(l.media_attribution_json, null)
        : null,
      videoUrl: canReadLesson ? (l.video_url ? String(l.video_url) : null) : null,
      videoProvider: l.video_provider ? String(l.video_provider) : null,
      sourceAssetId: canReadLesson && l.source_asset_id ? String(l.source_asset_id) : null,
      startSeconds: canReadLesson && l.start_seconds !== null && l.start_seconds !== undefined ? Number(l.start_seconds) : null,
      endSeconds: canReadLesson && l.end_seconds !== null && l.end_seconds !== undefined ? Number(l.end_seconds) : null,
      transcriptSlice: canReadLesson && l.transcript_slice_json ? safeJsonParse<Array<{ startSeconds: number; endSeconds: number; text: string }>>(l.transcript_slice_json, []) : [],
      estimatedMinutes: Number(l.estimated_minutes ?? 5),
      isCompleted: Boolean(prog && Number(prog.is_completed) === 1),
      isFreePreview,
      isLocked: !canReadLesson,
      attachments: canReadLesson ? safeJsonParse<LessonAttachment[]>(l.attachments_json, []) : [],
      teachingApproach: l.teaching_approach ? String(l.teaching_approach) : null,
      pollResponse: prog?.poll_response ? String(prog.poll_response) : null,
      reflectionResponse: prog?.reflection_response ? String(prog.reflection_response) : null,
      quiz: canReadLesson ? (quizByLesson.get(lid) ?? null) : null,
    };
    lessonsByModule.set(mid, [...(lessonsByModule.get(mid) ?? []), item]);
  }

  let modules: LearnStudioModule[] = (modRows.rows as Row[]).map((m) => ({
    id: String(m.id),
    courseId,
    title: String(m.title),
    summary: String(m.summary || ""),
    orderIndex: Number(m.order_index ?? 0),
    lessons: lessonsByModule.get(String(m.id)) ?? [],
  }));

  // Apply approved live snapshot overrides for non-owner viewers when draft edits are in progress
  const effectiveRow: Row = liveSnapshot
    ? {
        ...courseRow,
        title: typeof liveSnapshot.title === "string" ? liveSnapshot.title : courseRow.title,
        description: typeof liveSnapshot.description === "string" ? liveSnapshot.description : courseRow.description,
        cover_image_url: typeof liveSnapshot.coverImageUrl==="string"?liveSnapshot.coverImageUrl:null,
        cover_provider: typeof liveSnapshot.coverProvider==="string"?liveSnapshot.coverProvider:null,
        about_json: liveSnapshot.about ? JSON.stringify(liveSnapshot.about) : courseRow.about_json,
      }
    : courseRow;

  const hideAssessmentAnswers = (assessment: LearnStudioAssessment | null | undefined, mayTake: boolean): LearnStudioAssessment | null => {
    if (!assessment) return null;
    const att = latestAttemptByAssess.get(assessment.id);
    return {
      ...assessment,
      questions: mayTake ? assessment.questions.map(({ correctIndex: _correct, explanation: _explanation, acceptedAnswers: _accepted, ...question }) => question) : [],
      latestAttempt: att ? {
        id: String(att.id), scorePct: Number(att.score_pct), rating: att.rating as AssessmentRating,
        weakAreas: safeJsonParse<string[]>(att.weak_areas_json, []), submittedAt: String(att.submitted_at),
      } : null,
    };
  };
  if (liveSnapshot && Array.isArray(liveSnapshot.modules)) {
    if ("finalExam" in liveSnapshot) finalExam = hideAssessmentAnswers(liveSnapshot.finalExam as LearnStudioAssessment|null, hasAccess);
    const snapModules = liveSnapshot.modules as LearnStudioModule[];
    modules = snapModules.map((sm) => ({
      ...sm,
      lessons: (sm.lessons ?? []).map((sl) => {
        const prog = progressMap.get(sl.id);
        const canRead = hasAccess || Boolean(sl.isFreePreview);
        return {
          ...sl,
          content: canRead ? sl.content : { slides: [], studyNotes: "", poll: null },
          audioScript: canRead ? sl.audioScript : "",
          audioUrl: canRead ? sl.audioUrl : null,
          transcriptText: canRead ? sl.transcriptText : "",
          videoUrl: canRead ? sl.videoUrl : null,
          mediaUrl: canRead ? sl.mediaUrl : null,
          attachments: canRead ? sl.attachments : [],
          quiz: hideAssessmentAnswers(sl.quiz, hasAccess),
          isLocked: !canRead,
          isCompleted: Boolean(prog && Number(prog.is_completed) === 1),
          pollResponse: prog?.poll_response ? String(prog.poll_response) : null,
          reflectionResponse: prog?.reflection_response ? String(prog.reflection_response) : null,
        };
      }),
    }));
  }

  // Legacy Studio saves the entire stage tree inside the first lesson. It is
  // not a single lesson's preview. Never send that tree to an unentitled viewer.
  // For learner playback, formal questions are served by the server assessment
  // endpoints; full stage snapshots must not disclose their local answer keys.
  if(!canInspectAnswers){
    modules=modules.map(m=>({...m,lessons:m.lessons.map(l=>{
      const {stageData,...rest}=l.content;
      if(!hasAccess||!Array.isArray(stageData))return {...l,content:rest};
      const filtered=stageData.flatMap(stage=>{
        if(!stage||typeof stage!=="object"||Number(stage.assessmentWeight??0)>0||Number(stage.hardFloorPercent??0)>0||!Array.isArray(stage.slides))return [];
        const slides=stage.slides.filter(slide=>slide&&slide.template!=="scenario_quiz"&&!slide.quiz).map(({quiz:_quiz,...sl})=>sl);
        if(!slides.length)return [];
        const {lessons:_nested,...stageFields}=stage;
        return [{...stageFields,slides}];
      });
      return {...l,content:{...rest,...(filtered.length>=2?{stageData:filtered}:{})}};
    })}));
  }

  // Caption/transcript text is itself protected media content. A rights
  // takedown must hide it even in an earlier approved published snapshot.
  const accessibilityIds=[...new Set(modules.flatMap(m=>m.lessons.flatMap(l=>(l.attachments??[]).filter(a=>a?.accessibility&&a.assetId).map(a=>a.assetId!))))];
  if(accessibilityIds.length){
    const accessible=new Set<string>();
    try{
      for(let i=0;i<accessibilityIds.length;i+=50){
        const chunk=accessibilityIds.slice(i,i+50);
        const rows=await db.execute({sql:`SELECT id FROM learn_media_assets WHERE course_id=? AND provider_used='creator-upload' AND rights_confirmed=1 AND removed_at IS NULL AND id IN (${chunk.map(()=>"?").join(",")})`,args:[courseId,...chunk]});
        for(const row of rows.rows)accessible.add(String(row.id));
      }
    }catch{accessible.clear();}
    modules=modules.map(m=>({...m,lessons:m.lessons.map(l=>({...l,attachments:l.attachments?.filter(a=>!a.accessibility||!!a.assetId&&accessible.has(a.assetId))??[]}))}));
  }

  const practicalTask: PracticalTask | null = practicalTaskRow
    ? {
        id: String(practicalTaskRow.id),
        courseId,
        title: String(practicalTaskRow.title),
        outcomeStatement: String(practicalTaskRow.outcome_statement),
        instructions: String(practicalTaskRow.instructions),
        rubric: safeJsonParse<PracticalRubricItem[]>(practicalTaskRow.rubric_json, []),
        feedbackMode: (practicalTaskRow.feedback_mode as PracticalFeedbackMode) || "self_check",
        sampleScenario: practicalTaskRow.sample_scenario ? String(practicalTaskRow.sample_scenario) : undefined,
      }
    : null;

  const pollResults: Record<string, Record<string, number>> = {};
  for (const r of pollRows.rows as Row[]) {
    const lid = String(r.lesson_id);
    const resp = String(r.poll_response);
    pollResults[lid] = { ...(pollResults[lid] ?? {}), [resp]: Number(r.cnt ?? 0) };
  }

  const summary = mapCourseSummary({
    ...effectiveRow,
    progress_pct: enrollment ? Number(enrollment.progress_pct) : 0,
    enrolled: Boolean(enrollment) || entitlement.viaSchoolSubscription,
    has_paid_course: hasPaidCourse ? 1 : 0,
    has_paid_certificate: hasPaidCertificate ? 1 : 0,
    certificate_code: certRow ? String(certRow.verification_code) : null,
  });

  // Record privacy-safe preview analytics for non-owner viewing a paid course preview
  if (!opts?.skipPreviewAnalytics && !isOwner && !hasAccess && Number(courseRow.price_amount ?? 0) > 0 && String(courseRow.status) === "published") {
    void recordOutcomeEvent({
      eventType: "paid_preview_viewed",
      courseId,
      originMode: (courseRow.origin_mode as "explorer" | "provider" | "admin") || "provider",
      topicSlug: String(courseRow.slug || ""),
      courseVersion: Number(courseRow.published_revision || 1),
    });
  }

  const certificateEligible = await isCourseCertificateEligible(
    courseId,
    String(effectiveRow.monetization_type ?? "free"),
  );

  return {
    ...(isOwner?summary:publicLearnSummary(summary)),
    viewerId:viewerUserId,
    narration,
    isOwner,
    hasAccess,
    accessViaSchoolPass,
    schoolPassExpiresAt: schoolPass?.expiresAt ?? null,
    canClaimCertificate: certificateEligible && hasPaidCertificate,
    certificateEligible,
    modules,
    finalExam,
    practicalTask:hasAccess?(liveSnapshot&&"practicalTask" in liveSnapshot?liveSnapshot.practicalTask as PracticalTask|null:practicalTask):null,
    ...(isOwner
      ? {
          blueprint: safeJsonParse<CourseBlueprint | null>(courseRow.blueprint_json, null),
          teachingBrief: safeJsonParse<ProfessionalTeachingBrief | null>(courseRow.teaching_brief_json, null),
        }
      : {}),
    certificate: certificateEligible && certRow ? mapCertificate(certRow) : null,
    pollResults,
  };
}

/**
 * Only paid courses (`monetization_type` is "paid" or "certificate_paid") or
 * AI courses generated under a paid Deep Learn pass / Pro entitlement
 * (`learnerMode === "deep_paid"`) are eligible to award or display certificates.
 */
export async function isCourseCertificateEligible(
  courseId: string,
  monetizationType?: string | null,
): Promise<boolean> {
  const effectiveType =
    monetizationType ??
    String(
      (await oneRow("SELECT monetization_type FROM learn_courses WHERE id = ? LIMIT 1", [courseId]))
        ?.monetization_type ?? "free",
    );
  if (effectiveType === "paid" || effectiveType === "certificate_paid") {
    return true;
  }
  if (!(await hasColumn("learn_generation_jobs", "job_payload_json"))) {
    return false;
  }
  const job = await oneRow(
    "SELECT job_payload_json FROM learn_generation_jobs WHERE course_id = ? ORDER BY created_at DESC LIMIT 1",
    [courseId],
  ).catch(() => null);
  if (!job?.job_payload_json) return false;
  try {
    const payload = JSON.parse(String(job.job_payload_json)) as {
      learnerMode?: string;
      awardCertificate?: boolean;
      paidViaDeepPass?: boolean;
    };
    if (payload.learnerMode === "deep_paid") return true;
    if (payload.awardCertificate === true && payload.paidViaDeepPass === true) return true;
    return false;
  } catch {
    return false;
  }
}

export async function issueCertificateForEnrollment(input: {
  enrollmentId: string;
  courseId: string;
  userId: string;
  scorePct: number;
  rating: Exclude<AssessmentRating, "Fail">;
}): Promise<LearnStudioCertificate> {
  const hasPeebeeCol = await hasColumn("learn_courses", "is_peebee_authored");
  const course = await oneRow(
    hasPeebeeCol
      ? "SELECT c.title, c.slug, c.monetization_type, c.is_peebee_authored, u.name AS creator_name FROM learn_courses c JOIN learn_users u ON u.id = c.creator_id WHERE c.id = ?"
      : "SELECT c.title, c.slug, c.monetization_type, u.name AS creator_name FROM learn_courses c JOIN learn_users u ON u.id = c.creator_id WHERE c.id = ?",
    [input.courseId],
  );
  const eligible = await isCourseCertificateEligible(
    input.courseId,
    course ? String(course.monetization_type ?? "free") : undefined,
  );
  if (!eligible) {
    throw new LearnStudioError(
      400,
      "certificate_not_available",
      "Certificates are only available for paid courses or Peebee Learn Pro advanced courses.",
    );
  }

  const existing = await oneRow("SELECT * FROM learn_certificates WHERE enrollment_id = ? LIMIT 1", [input.enrollmentId]);
  if (existing) {
    if (Number(input.scorePct) > Number(existing.score_pct)) {
      await db.execute({
        sql: "UPDATE learn_certificates SET score_pct = ?, rating = ? WHERE id = ?",
        args: [input.scorePct, input.rating, String(existing.id)],
      });
      const updated = await oneRow("SELECT * FROM learn_certificates WHERE id = ?", [String(existing.id)]);
      if (updated) return mapCertificate(updated);
    }
    return mapCertificate(existing);
  }

  const learner = await ensureLearnUser(input.userId);
  const code = generateVerificationCode();
  const id = newId("lcert");
  const svgUrl = `/v1/learn/certificates/${encodeURIComponent(code)}/svg`;
  const publicCreator = course ? resolvePublicCreatorName(course) : "Peebee Learn Creator";

  await db.execute({
    sql: `INSERT INTO learn_certificates
          (id, enrollment_id, course_id, user_id, verification_code, learner_name, course_title, creator_name, score_pct, rating, pdf_url)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      id,
      input.enrollmentId,
      input.courseId,
      input.userId,
      code,
      learner.name,
      String(course?.title || "Peebee Learn Course"),
      publicCreator,
      input.scorePct,
      input.rating,
      svgUrl,
    ],
  });

  const created = await oneRow("SELECT * FROM learn_certificates WHERE id = ?", [id]);
  if (!created) throw new LearnStudioError(503, "cert_failed", "Could not issue certificate.");
  return mapCertificate(created);
}

export async function getGenerationJobStatus(courseId: string, userId: string): Promise<LearnStudioJobStatus> {
  const row = await oneRow(
    `SELECT j.*, c.status AS course_status
     FROM learn_generation_jobs j
     JOIN learn_courses c ON c.id = j.course_id
     WHERE j.course_id = ? AND (j.user_id = ? OR c.creator_id = ?)
     ORDER BY j.created_at DESC
     LIMIT 1`,
    [courseId, userId, userId],
  );
  if (!row) {
    throw new LearnStudioError(404, "job_not_found", "No course generation job found for this course.");
  }
  const [courseRow, lessonsRes] = await Promise.all([
    oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [courseId]),
    db.execute({
      sql: "SELECT * FROM learn_lessons WHERE course_id = ? ORDER BY order_index ASC",
      args: [courseId],
    }),
  ]);
  const narration = courseRow
    ? await computeCourseNarrationReadiness(courseRow, lessonsRes.rows as Row[], {
        verifyAssets: true,
        includeLessons: true,
      })
    : undefined;
  const lifecycle=preContentLifecycle(row,lessonsRes.rows.length);
  return {
    cancelled:lifecycle.cancelled,cancelEligible:lifecycle.cancelEligible,retryEligible:lifecycle.retryEligible,interrupted:lifecycle.stalled,
    id: String(row.id),
    courseId: String(row.course_id),
    stage: row.stage as LearnStudioJobStatus["stage"],
    progressPct: Number(row.progress_pct ?? 0),
    status: row.status as LearnStudioJobStatus["status"],
    stageLog: safeJsonParse(row.stage_log_json, []),
    errorMessage: row.error_message ? String(row.error_message) : null,
    providers: Object.fromEntries(Object.entries(safeJsonParse<Record<string,string>>(row.providers_json,{})).filter(([k])=>k!=="textMetrics")),
    courseStatus: row.course_status as CourseStatus,
    narration:lessonsRes.rows.length===0&&(row.status==="failed"||lifecycle.stalled)?undefined:narration,
    updatedAt: String(row.updated_at),
  };
}

export async function processLearnCheckout(input: {
  buyerId: string;
  courseId: string;
  purchaseKind: "course" | "certificate";
  paymentMethod: "wallet" | "mobile_money" | "card";
  phoneNumber?: string;
  paymentRef?: string;
}): Promise<{ ok: boolean; transactionId: string; purchaseKind: "course" | "certificate"; grossAmount: number; platformFee: number; creatorNet: number; mobileNetwork: string | null; certificate: LearnStudioCertificate | null }> {
  // Client-supplied references are idempotency keys, never payment-provider proof.
  // The external payment-intent/webhook integration must be verified before it can grant access.
  if (input.paymentMethod !== "wallet") {
    throw new LearnStudioError(409, "verified_checkout_required", "Please use your funded Peebee wallet until verified external Learn checkout is available.");
  }
  const environment = await getPlatformEnvironment();
  if (environment !== "live") {
    throw new LearnStudioError(409, "sandbox_checkout_unavailable", "Use the simulated Practice checkout. Live Learn purchases cannot use sandbox funds.");
  }
  const paymentRef = input.paymentRef?.trim() || newId("lref");
  const existingTx = await oneRow("SELECT * FROM learn_transactions WHERE payment_ref = ? LIMIT 1", [paymentRef]);
  if (existingTx) {
    if (String(existingTx.buyer_id) !== input.buyerId ||
        String(existingTx.course_id) !== input.courseId ||
        String(existingTx.purchase_kind) !== input.purchaseKind ||
        String(existingTx.payment_method) !== input.paymentMethod ||
        String(existingTx.status) !== "completed") {
      throw new LearnStudioError(409, "payment_reference_conflict", "The payment reference cannot be used for this purchase.");
    }
    // An old reference is not proof of a wallet debit. Keep legacy access
    // for reconciliation but never confirm an unproved payment as a receipt.
    const proof=await oneRow(`SELECT id FROM wallet_ledger WHERE id=? AND user_id=? AND amount=? AND type='order_payment' AND environment='live'${await hasColumn("wallet_ledger","wallet_id")?" AND wallet_id IS NULL":""}`,
      [`wl_${existingTx.id}`,input.buyerId,-Number(existingTx.gross_amount)]);
    if(!proof)throw new LearnStudioError(409,"legacy_payment_reconciliation_required","This older purchase requires payment reconciliation. No new debit was taken.");
    const cert = await oneRow("SELECT * FROM learn_certificates WHERE user_id = ? AND course_id = ? LIMIT 1", [
      input.buyerId,
      input.courseId,
    ]);
    return {
      ok: true,
      transactionId: String(existingTx.id),
      purchaseKind: existingTx.purchase_kind as "course" | "certificate",
      grossAmount: Number(existingTx.gross_amount),
      platformFee: Number(existingTx.platform_fee),
      creatorNet: Number(existingTx.creator_net),
      mobileNetwork: existingTx.mobile_network ? String(existingTx.mobile_network) : null,
      certificate: cert ? mapCertificate(cert) : null,
    };
  }

  await ensureLearnUser(input.buyerId);
  const config = await getLearnStudioOptions();
  if (!config.enabled) {
    throw new LearnStudioError(503, "learn_studio_disabled", "Learn Studio is currently disabled.");
  }

  const course = await oneRow("SELECT * FROM learn_courses WHERE id = ? LIMIT 1", [input.courseId]);
  if (!course) {
    throw new LearnStudioError(404, "course_not_found", "Course not found.");
  }
  const creatorId = String(course.creator_id);
  if (creatorId === input.buyerId) {
    throw new LearnStudioError(400, "self_purchase", "You are already the creator of this course.");
  }
  const isPeebeeCourse = isPeebeeAuthoredCourseRow(course);
  const effectiveOrigin = isPeebeeCourse ? "admin" : String(course.origin_mode || "explorer");
  if (
    input.purchaseKind === "certificate" &&
    !(await isCourseCertificateEligible(input.courseId, String(course.monetization_type || "free")))
  ) {
    throw new LearnStudioError(
      400,
      "certificate_not_available",
      "Certificates are not available for free courses.",
    );
  }
  if (effectiveOrigin === "explorer") {
    throw new LearnStudioError(
      403,
      "explorer_cannot_monetize",
      "Free Customer Explorer courses can never be priced or sold.",
    );
  }
  if (String(course.withdrawal_state || "active") !== "active") {
    throw new LearnStudioError(
      409,
      "course_withdrawn",
      "This course has been withdrawn from new sales.",
    );
  }
  if (String(course.status)!=="published" || String(course.visibility) === "private") {
    throw new LearnStudioError(403, "course_private", "This course is not available for purchase.");
  }
  const isApproved =
    (Number(course.published_revision??0)>0&&!!course.live_snapshot_json) ||
    String(course.review_status || "draft") === "approved" ||
    Boolean(course.approved_by_admin_id) ||
    Boolean(course.approved_at);
  if (effectiveOrigin !== "explorer" && !isApproved) {
    throw new LearnStudioError(
      403,
      "course_not_approved",
      "This professional course has not completed expert review and approval yet.",
    );
  }

  const grossAmount =
    input.purchaseKind === "certificate"
      ? Number(course.certificate_price_amount ?? 0)
      : Number(course.price_amount ?? 0);

  if (!Number.isSafeInteger(grossAmount) || grossAmount <= 0 || String(course.currency||"UGX")!=="UGX") {
    throw new LearnStudioError(400, "invalid_price", "This item does not require payment.");
  }

  const mobileNetwork: string | null = null;

  const feePct = Number(course.platform_fee_pct ?? config.platformFeePct);
  if(!Number.isFinite(feePct)||feePct<0||feePct>100)throw new LearnStudioError(409,"invalid_fee_configuration","Course settlement configuration requires review. No funds were taken.");
  if(!await personalWalletIsActive(input.buyerId))throw new LearnStudioError(409,"personal_wallet_not_active","Activate your personal wallet before purchasing.");
  const [frozenColumn,personalWalletTable,primaryLedger]=await Promise.all([hasColumn("users","primary_wallet_frozen_at"),hasTable("personal_wallets"),hasColumn("wallet_ledger","wallet_id")]);
  const platformFee = Math.floor((grossAmount * feePct) / 100);
  const creatorNet = grossAmount - platformFee;
  const txId = newId("ltx");

  const existingEnroll = await oneRow("SELECT * FROM learn_enrollments WHERE user_id = ? AND course_id = ?", [
    input.buyerId,
    input.courseId,
  ]);
  if (
    existingEnroll &&
    ((input.purchaseKind === "course" && Number(existingEnroll.has_paid_course) === 1) ||
      (input.purchaseKind === "certificate" && Number(existingEnroll.has_paid_certificate) === 1))
  ) {
    throw new LearnStudioError(
      409,
      "already_purchased",
      input.purchaseKind === "certificate"
        ? "You already own the certificate for this course."
        : "You already own this course.",
    );
  }
  const enrollmentId = existingEnroll ? String(existingEnroll.id) : newId("lenr");

  const statements: DbStatement[] = [];

  {
    const env = environment;
    const col = "wallet_balance";
    const flag = input.purchaseKind === "course" ? "has_paid_course" : "has_paid_certificate";
    statements.push(
      {
        sql: `UPDATE users SET ${col} = ${col} - ?, updated_at = datetime('now')
              WHERE id = ? AND ${col} >= ? AND status='active' ${frozenColumn?"AND primary_wallet_frozen_at IS NULL":""}
              ${personalWalletTable?"AND EXISTS(SELECT 1 FROM personal_wallets p WHERE p.user_id=users.id)":""}
              AND NOT EXISTS (SELECT 1 FROM learn_enrollments WHERE user_id = ? AND course_id = ? AND ${flag} = 1)
              AND EXISTS(SELECT 1 FROM learn_courses WHERE id=? AND status='published' AND visibility<>'private' AND COALESCE(withdrawal_state,'active')='active'
                AND currency='UGX' AND ${input.purchaseKind==="certificate"?"certificate_price_amount":"price_amount"}=? AND COALESCE(platform_fee_pct,?)=?)`,
        args: [grossAmount, input.buyerId, grossAmount, input.buyerId, input.courseId,input.courseId,grossAmount,config.platformFeePct,feePct],
      },
      requireChangedRow,
      {
        sql: `INSERT INTO wallet_ledger (id, user_id, type, amount, balance_after, note, environment${primaryLedger?",wallet_id":""})
              SELECT ?, id, 'order_payment', ?, ${col}, ?, ?${primaryLedger?",NULL":""} FROM users WHERE id = ?`,
        args: [`wl_${txId}`, -grossAmount, `Peebee Learn ${input.purchaseKind} purchase`, env, input.buyerId],
      },
    );
  }

  statements.push(
    {
      sql: `INSERT INTO learn_transactions
            (id, buyer_id, creator_id, course_id, purchase_kind, gross_amount, platform_fee, creator_net, currency, payment_method, payment_rail, mobile_network, status, payment_ref)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?)`,
      args: [
        txId,
        input.buyerId,
        creatorId,
        input.courseId,
        input.purchaseKind,
        grossAmount,
        platformFee,
        creatorNet,
        String(course.currency || "UGX"),
        input.paymentMethod,
        "float",
        mobileNetwork,
        paymentRef,
      ],
    },
    {
      sql: `INSERT INTO learn_creator_wallets (user_id, available_balance, pending_balance, total_earned, currency, updated_at)
            VALUES (?, ?, 0, ?, ?, datetime('now'))
            ON CONFLICT(user_id) DO UPDATE SET
              available_balance = available_balance + excluded.available_balance,
              total_earned = total_earned + excluded.total_earned,
              updated_at = datetime('now')`,
      args: [creatorId, creatorNet, creatorNet, String(course.currency || "UGX")],
    },
  );

  if (existingEnroll) {
    statements.push({
      sql:
        input.purchaseKind === "certificate"
          ? "UPDATE learn_enrollments SET has_paid_certificate = 1 WHERE id = ?"
          : "UPDATE learn_enrollments SET has_paid_course = 1 WHERE id = ?",
      args: [enrollmentId],
    },requireChangedRow);
  } else {
    statements.push(
      {
        sql: `INSERT INTO learn_enrollments (id, user_id, course_id, progress_pct, has_paid_course, has_paid_certificate)
              VALUES (?, ?, ?, 0, ?, ?)`,
        args: [
          enrollmentId,
          input.buyerId,
          input.courseId,
          input.purchaseKind === "course" ? 1 : 0,
          input.purchaseKind === "certificate" ? 1 : 0,
        ],
      },
      {
        sql: "UPDATE learn_courses SET enroll_count = enroll_count + 1 WHERE id = ?",
        args: [input.courseId],
      },
    );
  }

  try {
    await executeBatch(statements);
  } catch (err) {
    const replay = await oneRow("SELECT * FROM learn_transactions WHERE payment_ref = ? LIMIT 1", [paymentRef]);
    if (replay) {
      // A concurrent request may have committed with the same idempotency key.
      return processLearnCheckout({ ...input, paymentRef });
    }
    const purchaseCourse=await oneRow("SELECT * FROM learn_courses WHERE id=?",[input.courseId]);
    if(!purchaseCourse||purchaseCourse.status!=="published"||purchaseCourse.visibility==="private"||String(purchaseCourse.withdrawal_state??"active")!=="active"||Number(purchaseCourse[input.purchaseKind==="course"?"price_amount":"certificate_price_amount"])!==grossAmount||Number(purchaseCourse.platform_fee_pct??config.platformFeePct)!==feePct)throw new LearnStudioError(409,"course_quote_changed","Course availability or pricing changed. Review the current offer before paying.");
    const purchased = await oneRow("SELECT * FROM learn_enrollments WHERE user_id = ? AND course_id = ?", [input.buyerId, input.courseId]);
    if (purchased && Number(purchased[input.purchaseKind === "course" ? "has_paid_course" : "has_paid_certificate"]) === 1) {
      throw new LearnStudioError(409, "already_purchased", "You already own this item.");
    }
    {
      const u = await oneRow(`SELECT wallet_balance AS bal${frozenColumn?",primary_wallet_frozen_at":""},status FROM users WHERE id=?`,[input.buyerId]);
      if(u?.primary_wallet_frozen_at||u?.status!=="active"||!await personalWalletIsActive(input.buyerId))throw new LearnStudioError(409,"wallet_unavailable","The wallet is inactive or frozen. No payment was taken.");
      if (Number(u?.bal ?? 0) < grossAmount) {
        throw new LearnStudioError(402, "insufficient_balance", "Your Peebee wallet balance is too low for this purchase. Use Mobile Money or top up first.");
      }
    }
    throw err;
  }

  if (input.purchaseKind === "course") {
    void recordOutcomeEvent({
      eventType: "course_purchased",
      courseId: input.courseId,
      originMode: (course.origin_mode as "explorer" | "provider" | "admin") || "provider",
      topicSlug: String(course.slug || ""),
      courseVersion: Number(course.published_revision || 1),
    });
  }

  let certificate: LearnStudioCertificate | null = null;
  if (input.purchaseKind === "certificate") {
    const passing = await oneRow(
      `SELECT aa.score_pct, aa.rating
       FROM learn_assessment_attempts aa
       JOIN learn_assessments a ON a.id = aa.assessment_id
       WHERE aa.enrollment_id = ? AND a.type = 'final_exam' AND aa.rating != 'Fail'
       ORDER BY aa.score_pct DESC
       LIMIT 1`,
      [enrollmentId],
    );
    if (passing) {
      certificate = await issueCertificateForEnrollment({
        enrollmentId,
        courseId: input.courseId,
        userId: input.buyerId,
        scorePct: Number(passing.score_pct),
        rating: passing.rating as Exclude<AssessmentRating, "Fail">,
      });
    }
  }

  return {
    ok: true,
    transactionId: txId,
    purchaseKind: input.purchaseKind,
    grossAmount,
    platformFee,
    creatorNet,
    mobileNetwork,
    certificate,
  };
}

export async function getCreatorEarnings(userId: string): Promise<LearnStudioEarnings> {
  await ensureLearnUser(userId);
  const [walletRow, coursesRes, txRes, payoutRes] = await Promise.all([
    oneRow("SELECT * FROM learn_creator_wallets WHERE user_id = ?", [userId]),
    db.execute({
      sql: `SELECT c.id, c.title, c.slug, c.status, c.visibility, c.monetization_type, c.price_amount, c.certificate_price_amount,
              COUNT(DISTINCT e.id) AS enrollments,
              COUNT(DISTINCT CASE WHEN e.completed_at IS NOT NULL THEN e.id END) AS completions,
              COALESCE((SELECT SUM(t.gross_amount) FROM learn_transactions t WHERE t.course_id = c.id AND t.status = 'completed'), 0) AS gross_rev,
              COALESCE((SELECT SUM(t.creator_net) FROM learn_transactions t WHERE t.course_id = c.id AND t.status = 'completed'), 0) AS net_rev
            FROM learn_courses c
            LEFT JOIN learn_enrollments e ON e.course_id = c.id
            WHERE c.creator_id = ?
            GROUP BY c.id
            ORDER BY c.created_at DESC`,
      args: [userId],
    }),
    db.execute({
      sql: `SELECT t.*, c.title AS course_title
            FROM learn_transactions t
            JOIN learn_courses c ON c.id = t.course_id
            WHERE t.creator_id = ?
            ORDER BY t.created_at DESC
            LIMIT 100`,
      args: [userId],
    }),
    db.execute({
      sql: "SELECT * FROM learn_payout_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 50",
      args: [userId],
    }),
  ]);

  const perCourse = (coursesRes.rows as Row[]).map((r) => {
    const enrollments = Number(r.enrollments ?? 0);
    const completions = Number(r.completions ?? 0);
    return {
      courseId: String(r.id),
      title: String(r.title),
      slug: String(r.slug),
      status: r.status as CourseStatus,
      visibility: r.visibility as CourseVisibility,
      monetizationType: r.monetization_type as MonetizationType,
      priceAmount: Number(r.price_amount ?? 0),
      certificatePriceAmount: Number(r.certificate_price_amount ?? 0),
      enrollments,
      completions,
      completionRatePct: enrollments > 0 ? Math.round((completions / enrollments) * 100) : 0,
      grossRevenue: Number(r.gross_rev ?? 0),
      creatorNetRevenue: Number(r.net_rev ?? 0),
    };
  });

  const totalEnrollments = perCourse.reduce((s, c) => s + c.enrollments, 0);
  const totalCompletions = perCourse.reduce((s, c) => s + c.completions, 0);

  return {
    wallet: {
      availableBalance: Number(walletRow?.available_balance ?? 0),
      pendingBalance: Number(walletRow?.pending_balance ?? 0),
      totalEarned: Number(walletRow?.total_earned ?? 0),
      currency: String(walletRow?.currency || "UGX"),
    },
    stats: {
      totalCourses: perCourse.length,
      totalEnrollments,
      totalCompletions,
      completionRatePct: totalEnrollments > 0 ? Math.round((totalCompletions / totalEnrollments) * 100) : 0,
    },
    perCourse,
    transactions: (txRes.rows as Row[]).map((t) => ({
      id: String(t.id),
      courseId: String(t.course_id),
      courseTitle: String(t.course_title),
      purchaseKind: t.purchase_kind as "course" | "certificate",
      grossAmount: Number(t.gross_amount),
      platformFee: Number(t.platform_fee),
      creatorNet: Number(t.creator_net),
      currency: String(t.currency || "UGX"),
      paymentMethod: String(t.payment_method),
      mobileNetwork: t.mobile_network ? String(t.mobile_network) : null,
      status: t.status as "pending" | "completed" | "refunded",
      paymentRef: String(t.payment_ref),
      createdAt: String(t.created_at),
    })),
    payouts: (payoutRes.rows as Row[]).map((p) => ({
      id: String(p.id),
      amount: Number(p.amount),
      currency: String(p.currency || "UGX"),
      destinationType: String(p.destination_type),
      destinationAccount: String(p.destination_account),
      status: p.status as LearnStudioPayoutRequest["status"],
      createdAt: String(p.created_at),
    })),
  };
}

export async function requestCreatorPayout(input: {
  userId: string;
  amount: number;
  destinationType: "mobile_money" | "bank";
  destinationAccount: string;
}) {
  const config = await getLearnStudioOptions();
  if (await getPlatformEnvironment() !== "live") {
    throw new LearnStudioError(409, "sandbox_payout_unavailable", "Sandbox balances cannot request live payouts.");
  }
  await ensureLearnUser(input.userId);
  if (!Number.isSafeInteger(input.amount) || input.amount < config.minPayoutUgx) {
    throw new LearnStudioError(
      400,
      "below_min_payout",
      `Minimum payout request is UGX ${config.minPayoutUgx.toLocaleString("en-UG")}.`,
    );
  }

  let destination = input.destinationAccount.trim();
  if (input.destinationType === "mobile_money") {
    const normalized = normalizeUgandaMsisdn(destination);
    if (!normalized) {
      throw new LearnStudioError(400, "invalid_phone", "Enter a valid MTN or Airtel Uganda mobile money number.");
    }
    const net = detectMobileMoneyNetwork(normalized);
    destination = `${mobileMoneyNetworkLabel(net)} (${normalized})`;
  } else if (destination.length < 4) {
    throw new LearnStudioError(400, "invalid_account", "Enter a valid bank account or destination.");
  }

  const payoutId = newId("lpayout");
  try {
    await executeBatch([
      {
        sql: `UPDATE learn_creator_wallets
              SET available_balance = available_balance - ?,
                  pending_balance = pending_balance + ?,
                  updated_at = datetime('now')
              WHERE user_id = ? AND available_balance >= ?
              AND ? <= COALESCE((
                SELECT SUM(t.creator_net) FROM learn_transactions t JOIN wallet_ledger w
                  ON w.id = 'wl_' || t.id AND w.user_id = t.buyer_id AND w.amount = -t.gross_amount
                  AND w.type = 'order_payment' AND w.environment = 'live'
                WHERE t.creator_id = ? AND t.status = 'completed' AND t.payment_method = 'wallet'
              ), 0) - COALESCE((SELECT SUM(amount) FROM learn_payout_requests
                WHERE user_id = ? AND status IN ('pending', 'processing', 'paid')), 0)`,
        args: [input.amount, input.amount, input.userId, input.amount, input.amount, input.userId, input.userId],
      },
      requireChangedRow,
      {
        sql: `INSERT INTO learn_payout_requests (id, user_id, amount, currency, destination_type, destination_account, status)
              VALUES (?, ?, ?, 'UGX', ?, ?, 'pending')`,
        args: [payoutId, input.userId, input.amount, input.destinationType, destination],
      },
    ]);
  } catch {
    throw new LearnStudioError(400, "insufficient_balance", "Requested payout exceeds verified available earnings. Older unsettled transactions must be reconciled by support.");
  }

  const [payoutRow, walletRow] = await Promise.all([
    oneRow("SELECT * FROM learn_payout_requests WHERE id = ?", [payoutId]),
    oneRow("SELECT * FROM learn_creator_wallets WHERE user_id = ?", [input.userId]),
  ]);

  return {
    payout: {
      id: String(payoutRow?.id ?? payoutId),
      amount: Number(payoutRow?.amount ?? input.amount),
      currency: String(payoutRow?.currency ?? "UGX"),
      destinationType: String(payoutRow?.destination_type ?? input.destinationType),
      destinationAccount: String(payoutRow?.destination_account ?? destination),
      status: (payoutRow?.status ?? "pending") as LearnStudioPayoutRequest["status"],
      createdAt: String(payoutRow?.created_at ?? new Date().toISOString()),
    },
    wallet: {
      availableBalance: Number(walletRow?.available_balance ?? 0),
      pendingBalance: Number(walletRow?.pending_balance ?? 0),
      totalEarned: Number(walletRow?.total_earned ?? 0),
      currency: String(walletRow?.currency ?? "UGX"),
    },
  };
}
