import test from "node:test";
import assert from "node:assert/strict";
import { PEEBEE_PUBLIC_AUTHOR_LABEL } from "@peebee/shared";
import { addAdmin, addUser, app, freshDatabase } from "../test-support/db.js";
import { setLearnAiTestOverrides } from "./ai/index.js";
import { clearMemoryMediaForTests } from "./ai/media-store.js";
import { buildFallbackCourse } from "./ai/curriculum-fallback.js";
import { sweepPeebeeCourseStudioJobs } from "./scheduled-jobs.js";

const json = async (r: Response) => (await r.json()) as any;

const apiReq = (token: string | null, path: string, method = "GET", body?: unknown) =>
  app.request(`/v1${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

test("Slice A: mixed-result batch retries only failed items without duplicating completed courses", async (t) => {
  const db = await freshDatabase();
  const adminToken = (await addAdmin(db, "staff_jane")).token;
  await db.execute({
    sql: "UPDATE users SET name = 'Jane Secret Staff' WHERE id = 'staff_jane'",
    args: [],
  });
  clearMemoryMediaForTests();

  let failSecondTopic = true;
  const generatedTopics: string[] = [];

  setLearnAiTestOverrides({
    text: async (prompt) => {
      const env = JSON.parse(prompt) as { topic: string };
      generatedTopics.push(env.topic);
      if (failSecondTopic && env.topic.includes("Failing Topic")) {
        throw new Error("Simulated transient AI provider error");
      }
      return buildFallbackCourse({
        topic: env.topic,
        audience: "Curious adult reading for themselves",
        language: "English",
        depth: "short",
        maxModules: 3,
      });
    },
    image: async () => ({ url: "/v1/learn/media/test-img", providerUsed: "mock" }),
  });

  t.after(() => {
    setLearnAiTestOverrides(null);
    clearMemoryMediaForTests();
  });

  // Run a 3-course batch where item #2 fails
  const createRes = await apiReq(adminToken, "/admin/course-studio/batches", "POST", {
    title: "Mixed Result Batch",
    topics: ["Shop Bookkeeping Basics", "Failing Topic Example", "Customer Care Essentials"],
    depth: "short",
    language: "English",
    includeImages: false,
    includeAudio: false,
    runNow: true,
  });
  assert.equal(createRes.status, 201);
  const created = await json(createRes);
  assert.equal(created.batch.status, "partial");
  assert.equal(created.batch.totalItems, 3);
  assert.equal(created.batch.completedItems, 2);
  assert.equal(created.batch.failedItems, 1);

  const item0 = created.batch.items[0];
  const item1 = created.batch.items[1];
  const item2 = created.batch.items[2];
  assert.equal(item0.status, "completed");
  assert.equal(item1.status, "failed");
  assert.equal(item2.status, "completed");
  assert.ok(item0.courseId);
  assert.ok(item2.courseId);
  assert.match(item1.errorMessage, /Course generation did not finish/);
  assert.doesNotMatch(item1.errorMessage, /Simulated transient AI provider error/, "raw provider failures must not escape the service");

  // Now allow item #2 to succeed and retry ONLY failed items
  failSecondTopic = false;
  generatedTopics.length = 0;

  const retryRes = await apiReq(
    adminToken,
    `/admin/course-studio/batches/${encodeURIComponent(created.batch.id)}/retry-failed`,
    "POST",
  );
  assert.equal(retryRes.status, 200);
  const retried = await json(retryRes);
  assert.equal(retried.retriedCount, 1);
  assert.equal(retried.batch.status, "completed");
  assert.equal(retried.batch.completedItems, 3);
  assert.equal(retried.batch.failedItems, 0);

  // Only the failed topic was generated on retry — completed items were NOT re-run or duplicated
  assert.deepEqual(generatedTopics, ["Failing Topic Example"]);
  assert.equal(retried.batch.items[0].courseId, item0.courseId);
  assert.equal(retried.batch.items[2].courseId, item2.courseId);

  const countRes = await db.execute("SELECT COUNT(*) AS cnt FROM learn_courses WHERE is_peebee_authored = 1");
  assert.equal(Number((countRes.rows[0] as Record<string, unknown>).cnt), 3);
});

test("Slice A: drafts stay private, admin previews/edits/publishes, and public byline is strictly 'Course by Peebee'", async (t) => {
  const db = await freshDatabase();
  const adminToken = (await addAdmin(db, "staff_alex")).token;
  const editorToken = (await addAdmin(db, "staff_maya")).token;
  const learnerToken = await addUser(db, "learner_sam", "customer");

  await db.execute("UPDATE users SET name = 'Alex Internal Admin' WHERE id = 'staff_alex'");
  await db.execute("UPDATE users SET name = 'Maya Internal Editor' WHERE id = 'staff_maya'");

  setLearnAiTestOverrides({
    text: async (prompt) => {
      const env = JSON.parse(prompt) as { topic: string };
      return buildFallbackCourse({
        topic: env.topic,
        audience: "Curious adult reading for themselves",
        language: "English",
        depth: "short",
        maxModules: 3,
      });
    },
    image: async () => ({ url: "/v1/learn/media/test-img", providerUsed: "mock" }),
  });

  t.after(() => {
    setLearnAiTestOverrides(null);
    clearMemoryMediaForTests();
  });

  // Also insert a legacy seed-* course to verify it is preserved and attributed as "Course by Peebee"
  await db.execute({
    sql: `INSERT INTO learn_users (id, name, email, phone, role) VALUES ('staff_alex', 'Peebee Admin', 'a@peebee.test', '+256700000001', 'admin')`,
    args: [],
  });
  await db.execute({
    sql: `INSERT INTO learn_courses (id, creator_id, title, slug, prompt_topic, description, category, difficulty, language, audience, module_length, status, visibility, is_peebee_authored)
          VALUES ('lcrs_legacy_seed', 'staff_alex', 'Legacy Seeded Course', 'seed-legacy-demo', 'Legacy demo', 'Preserved course', 'General', 'Beginner', 'English', 'Everyday learners', 'short', 'published', 'public', 1)`,
    args: [],
  });

  // 1) Generate a single course via Course Studio
  const genRes = await apiReq(adminToken, "/admin/course-studio/batches", "POST", {
    topic: "Practical Cash Flow Management",
    depth: "short",
    language: "English",
    includeImages: false,
    includeAudio: false,
    runNow: true,
  });
  assert.equal(genRes.status, 201);
  const { batch } = await json(genRes);
  const courseId = batch.items[0].courseId as string;
  const courseSlug = batch.items[0].courseSlug as string;
  assert.ok(courseId);

  // 2) Draft stays strictly out of the public marketplace
  const pubBefore = await json(await apiReq(null, "/learn/marketplace/courses"));
  assert.equal(
    pubBefore.courses.some((c: any) => c.id === courseId),
    false,
    "Draft must not appear in public marketplace",
  );
  // Preserved legacy seed course IS in public marketplace with exact "Course by Peebee" byline
  const legacyCard = pubBefore.courses.find((c: any) => c.id === "lcrs_legacy_seed");
  assert.ok(legacyCard, "Legacy seed course must be preserved");
  assert.equal(legacyCard.creatorName, PEEBEE_PUBLIC_AUTHOR_LABEL);

  // Non-admin learner cannot open private draft by id or slug
  assert.equal((await apiReq(learnerToken, `/learn/courses/${courseId}`)).status, 404);
  assert.equal((await apiReq(learnerToken, `/learn/courses/by-slug/${courseSlug}`)).status, 404);

  // 3) Admin CAN preview private draft in the real player endpoint
  const previewRes = await apiReq(adminToken, `/learn/courses/${courseId}`);
  assert.equal(previewRes.status, 200);
  const preview = await json(previewRes);
  assert.equal(preview.course.creatorName, PEEBEE_PUBLIC_AUTHOR_LABEL);
  assert.equal(preview.course.status, "draft");
  assert.equal(preview.course.visibility, "private");

  // 4) Second staff member edits, approves, and publishes explicitly
  const editRes = await apiReq(editorToken, `/admin/course-studio/courses/${courseId}`, "PATCH", {
    title: "Cash Flow Mastery for Small Shops",
    description: "Edited and reviewed by curriculum team.",
  });
  assert.equal(editRes.status, 200);

  const approveRes = await apiReq(editorToken, `/admin/course-studio/courses/${courseId}/approve`, "POST");
  assert.equal(approveRes.status, 200);

  // Still private after approve until explicit publish!
  const pubAfterApprove = await json(await apiReq(null, "/learn/marketplace/courses"));
  assert.equal(
    pubAfterApprove.courses.some((c: any) => c.id === courseId),
    false,
    "Approving alone must not publish",
  );

  const publishRes = await apiReq(editorToken, `/admin/course-studio/courses/${courseId}/publish`, "POST");
  assert.equal(publishRes.status, 200);

  // 5) Now visible in public catalogue with exact byline "Course by Peebee" (never staff name or Peebee Admin)
  const pubAfter = await json(await apiReq(null, "/learn/marketplace/courses"));
  const publishedCard = pubAfter.courses.find((c: any) => c.id === courseId);
  assert.ok(publishedCard, "Published course must appear in public marketplace");
  assert.equal(publishedCard.title, "Cash Flow Mastery for Small Shops");
  assert.equal(publishedCard.creatorName, PEEBEE_PUBLIC_AUTHOR_LABEL);
  assert.ok(!JSON.stringify(publishedCard).includes("Alex Internal Admin"));
  assert.ok(!JSON.stringify(publishedCard).includes("Maya Internal Editor"));
  assert.ok(!JSON.stringify(publishedCard).includes("Peebee Admin"));

  // Public landing page & player detail also show "Course by Peebee"
  const slugRes = await apiReq(learnerToken, `/learn/courses/by-slug/${courseSlug}`);
  assert.equal(slugRes.status, 200);
  const slugBody = await json(slugRes);
  assert.equal(slugBody.course.creatorName, PEEBEE_PUBLIC_AUTHOR_LABEL);
  assert.ok(!JSON.stringify(slugBody).includes("Alex Internal Admin"));

  // 6) Internal Admin audit trail preserves who created, edited, approved, and published
  const adminCourseRes = await apiReq(adminToken, `/admin/course-studio/courses/${courseId}`);
  assert.equal(adminCourseRes.status, 200);
  const adminCourse = await json(adminCourseRes);
  assert.equal(adminCourse.audit.createdBy?.name, "Alex Internal Admin");
  assert.equal(adminCourse.audit.editedBy?.name, "Maya Internal Editor");
  assert.equal(adminCourse.audit.approvedBy?.name, "Maya Internal Editor");
  assert.equal(adminCourse.audit.publishedBy?.name, "Maya Internal Editor");
});

test("Slice A: unavailable or non-Peebee school destination fails clearly without silently creating standalone courses", async (t) => {
  const db = await freshDatabase();
  const adminToken = (await addAdmin(db, "staff_dest")).token;
  await addUser(db, "ext_educator", "customer");

  // Create a third-party educator school (is_peebee_school = 0)
  await db.execute({
    sql: `INSERT INTO edu_schools (id, owner_id, name, slug, kind, streams, status, is_peebee_school)
          VALUES ('sch_third_party', 'ext_educator', 'External Educator Academy', 'external-educator-academy', 'business', 'business', 'active', 0)`,
    args: [],
  });

  // Attempting to target another educator's school is forbidden
  const badOwnerRes = await apiReq(adminToken, "/admin/course-studio/batches", "POST", {
    topic: "Should Not Generate",
    schoolId: "sch_third_party",
  });
  assert.equal(badOwnerRes.status, 403);
  assert.equal((await json(badOwnerRes)).error, "school_forbidden");

  // Attempting to target a missing school fails with 409 school_unavailable
  const missingSchoolRes = await apiReq(adminToken, "/admin/course-studio/batches", "POST", {
    topic: "Should Not Generate Standalone",
    schoolId: "sch_does_not_exist",
  });
  assert.equal(missingSchoolRes.status, 409);
  assert.equal((await json(missingSchoolRes)).error, "school_unavailable");

  // Verify zero standalone courses were silently created
  const countRes = await db.execute("SELECT COUNT(*) AS cnt FROM learn_courses");
  assert.equal(Number((countRes.rows[0] as Record<string, unknown>).cnt), 0);

  // Verify learner self-generation still works unchanged
  setLearnAiTestOverrides({
    text: async (prompt) => {
      const env = JSON.parse(prompt) as { topic: string };
      return buildFallbackCourse({
        topic: env.topic,
        audience: "Curious adult reading for themselves",
        language: "English",
        depth: "short",
        maxModules: 3,
      });
    },
    image: async () => ({ url: "/v1/learn/media/test-img", providerUsed: "mock" }),
  });
  t.after(() => {
    setLearnAiTestOverrides(null);
    clearMemoryMediaForTests();
  });

  const learnerToken = await addUser(db, "self_learner_1", "customer");
  const selfRes = await apiReq(learnerToken, "/learn/courses/generate", "POST", {
    topic: "Learner Self-Generated Topic",
    depth: "short",
    includeImages: false,
    includeAudio: false,
  });
  assert.equal(selfRes.status, 201);
  const selfBody = await json(selfRes);
  assert.equal(selfBody.course.isPeebeeAuthored, false);
});

test("Slice B: Peebee Schools, shared checkout subscription, newly published course access, cross-school isolation, and expiry preserving individual purchase", async (t) => {
  const db = await freshDatabase();
  const admin = await addAdmin(db, "staff_schools");
  const adminToken = admin.token;
  const learnerToken = await addUser(db, "learner_biz", "customer");
  await addUser(db, "third_party_teacher", "customer");

  // Fund learner's sandbox & live wallet balances (personal_wallets row already created by addUser)
  await db.execute("UPDATE users SET wallet_balance = 200000, wallet_balance_sandbox = 200000 WHERE id = 'learner_biz'");

  // Insert a third-party educator school to prove strict isolation
  await db.execute({
    sql: `INSERT INTO edu_schools (id, owner_id, name, slug, kind, streams, status, is_peebee_school)
          VALUES ('sch_other_edu', 'third_party_teacher', 'Other Educator School', 'other-educator-school', 'academy', 'skills', 'active', 0)`,
    args: [],
  });

  setLearnAiTestOverrides({
    text: async (prompt) => {
      const env = JSON.parse(prompt) as { topic: string };
      return buildFallbackCourse({
        topic: env.topic,
        audience: "Business or professional team",
        language: "English",
        depth: "short",
        maxModules: 3,
      });
    },
    image: async () => ({ url: "/v1/learn/media/test-img", providerUsed: "mock" }),
  });
  t.after(() => {
    setLearnAiTestOverrides(null);
    clearMemoryMediaForTests();
  });

  // 1) Create Peebee Business School & Peebee Tech School
  const bizRes = await apiReq(adminToken, "/admin/course-studio/schools", "POST", {
    name: "Peebee Business School",
    tagline: "Practical business mastery for East African founders",
  });
  assert.equal(bizRes.status, 201);
  const bizSchool = (await json(bizRes)).school;
  assert.equal(bizSchool.slug, "peebee-business-school");

  const techRes = await apiReq(adminToken, "/admin/course-studio/schools", "POST", {
    name: "Peebee Tech School",
    tagline: "Software and digital operations",
  });
  assert.equal(techRes.status, 201);
  const techSchool = (await json(techRes)).school;

  // Third-party school must NOT appear in Peebee Course Studio schools list and cannot be edited
  const schoolsList = await json(await apiReq(adminToken, "/admin/course-studio/schools"));
  assert.equal(schoolsList.schools.some((s: any) => s.id === "sch_other_edu"), false);
  const badPatch = await apiReq(adminToken, "/admin/course-studio/schools/sch_other_edu", "PATCH", { name: "Hacked" });
  assert.equal(badPatch.status, 403);

  // Create a published fixed-term pass plan for Peebee Business School
  const planRes = await apiReq(adminToken, `/admin/course-studio/schools/${bizSchool.id}/plans`, "POST", {
    title: "Monthly Business Pass",
    priceUgx: 30000,
    days: 30,
    status: "published",
  });
  assert.equal(planRes.status, 201);
  const planId = (await json(planRes)).planId as string;

  // 2) Generate 3 courses directly for Peebee Business School (linked from draft creation)
  const batchRes = await apiReq(adminToken, "/admin/course-studio/batches", "POST", {
    schoolId: bizSchool.id,
    topics: ["Course One Individual", "Course Two Subscribed", "Course Draft Private"],
    depth: "short",
    includeImages: false,
    includeAudio: false,
    runNow: true,
  });
  assert.equal(batchRes.status, 201);
  const batchItems = (await json(batchRes)).batch.items;
  const course1Id = batchItems[0].courseId as string;
  const course2Id = batchItems[1].courseId as string;
  const draftId = batchItems[2].courseId as string;

  // Verify draft is already linked to school_id before publication
  assert.equal(batchItems[0].courseSchoolId, bizSchool.id);
  assert.equal(batchItems[2].courseSchoolId, bizSchool.id);

  // Generate 1 course for Peebee Tech School & publish it as paid
  const techBatch = await json(
    await apiReq(adminToken, "/admin/course-studio/batches", "POST", {
      schoolId: techSchool.id,
      topic: "Tech School Paid Course",
      depth: "short",
      includeImages: false,
      includeAudio: false,
      runNow: true,
    }),
  );
  const techCourseId = techBatch.batch.items[0].courseId as string;

  // Price courses 1, 2, and techCourse as paid, and publish ONLY 1, 2, and techCourse (leave draftId private!)
  for (const cid of [course1Id, course2Id, techCourseId]) {
    await apiReq(adminToken, `/admin/course-studio/courses/${cid}`, "PATCH", {
      monetizationType: "paid",
      priceAmount: 15000,
    });
    assert.equal((await apiReq(adminToken, `/admin/course-studio/courses/${cid}/publish`, "POST")).status, 200);
  }

  // Public school page exposes ONLY published courses (draft stays private) and marks plans autoRenew: false
  const pubSchool = await json(await apiReq(null, `/learn/schools/${bizSchool.slug}`));
  assert.equal(pubSchool.courses.length, 2);
  assert.equal(pubSchool.courses.some((c: any) => c.id === draftId), false);
  assert.equal(pubSchool.plans[0].autoRenew, false);
  assert.equal(pubSchool.courses[0].creatorName, PEEBEE_PUBLIC_AUTHOR_LABEL);

  // 3) Learner buys Course 1 individually via existing Learn checkout (sandbox wallet)
  const buy1 = await apiReq(learnerToken, "/learn/checkout", "POST", {
    courseId: course1Id,
    purchaseKind: "course",
    paymentMethod: "wallet",
  });
  assert.equal(buy1.status, 200);

  // Before subscribing, learner has access to Course 1, NOT Course 2
  assert.equal((await json(await apiReq(learnerToken, `/learn/courses/${course1Id}`))).course.hasAccess, true);
  assert.equal((await json(await apiReq(learnerToken, `/learn/courses/${course2Id}`))).course.hasAccess, false);

  // 4) Learner subscribes to Peebee Business School via Peebee's existing shared checkout (/v1/education/learn/plans/:id/subscribe)
  const subRes = await apiReq(learnerToken, `/education/learn/plans/${planId}/subscribe`, "POST", {});
  assert.equal(subRes.status, 200);

  // Subscriber now gets Course 2 on the server (and can enroll via school pass)
  const c2WhileSub = await json(await apiReq(learnerToken, `/learn/courses/${course2Id}`));
  assert.equal(c2WhileSub.course.hasAccess, true);
  assert.equal(c2WhileSub.course.accessViaSchoolPass, true);
  const enrollViaPass = await apiReq(learnerToken, `/learn/courses/${course2Id}/enroll`, "POST");
  assert.equal(enrollViaPass.status, 200);

  // Subscriber does NOT unlock private draft in Business School OR paid course in Tech School!
  assert.equal((await apiReq(learnerToken, `/learn/courses/${draftId}`)).status, 404);
  assert.equal((await json(await apiReq(learnerToken, `/learn/courses/${techCourseId}`))).course.hasAccess, false);

  // 5) Publish a NEW paid course in Peebee Business School AFTER the subscription started -> subscriber gets access automatically!
  const newCourseBatch = await json(
    await apiReq(adminToken, "/admin/course-studio/batches", "POST", {
      schoolId: bizSchool.id,
      topic: "Newly Published Business Course",
      depth: "short",
      includeImages: false,
      includeAudio: false,
      runNow: true,
    }),
  );
  const newCourseId = newCourseBatch.batch.items[0].courseId as string;
  await apiReq(adminToken, `/admin/course-studio/courses/${newCourseId}`, "PATCH", {
    monetizationType: "paid",
    priceAmount: 20000,
  });
  await apiReq(adminToken, `/admin/course-studio/courses/${newCourseId}/publish`, "POST");

  const newCourseDetail = await json(await apiReq(learnerToken, `/learn/courses/${newCourseId}`));
  assert.equal(newCourseDetail.course.hasAccess, true, "Active subscriber must unlock newly published school course without repurchasing");
  assert.equal(newCourseDetail.course.accessViaSchoolPass, true);
  // Direct assessment submission (without explicit enrollment) must not persist paid-course access.
  const assessment = newCourseDetail.course.finalExam;
  assert.ok(assessment?.id);
  const directAttempt = await apiReq(learnerToken, `/learn/assessments/${assessment.id}/submit`, "POST", { answers: {} });
  assert.equal(directAttempt.status, 200);
  const passEnrollment = (await db.execute({ sql: "SELECT has_paid_course FROM learn_enrollments WHERE user_id = 'learner_biz' AND course_id = ?", args: [newCourseId] })).rows[0];
  assert.equal(passEnrollment.has_paid_course, 0);

  // 6) Expire the school subscription -> school-pass courses lock, individually purchased Course 1 stays accessible!
  await db.execute({
    sql: "UPDATE edu_subscriptions SET expires_at = datetime('now', '-1 day') WHERE user_id = 'learner_biz' AND school_id = ?",
    args: [bizSchool.id],
  });

  const c1AfterExpiry = await json(await apiReq(learnerToken, `/learn/courses/${course1Id}`));
  const c2AfterExpiry = await json(await apiReq(learnerToken, `/learn/courses/${course2Id}`));
  const newAfterExpiry = await json(await apiReq(learnerToken, `/learn/courses/${newCourseId}`));

  assert.equal(c1AfterExpiry.course.hasAccess, true, "Individually purchased course must remain accessible after pass expires");
  assert.equal(c2AfterExpiry.course.hasAccess, false, "School-pass-only course must lose access after pass expires");
  assert.equal(newAfterExpiry.course.hasAccess, false, "Newly published school course must lose access after pass expires");
});

test("Slice C: recurring scheduled jobs preserve school link, retry failed without duplicating, enforce limits, stop on exhaustion, and pause if school unavailable", async (t) => {
  const db = await freshDatabase();
  const adminToken = (await addAdmin(db, "staff_sched")).token;

  let failTopicTwo = true;
  const generatedTopics: string[] = [];

  setLearnAiTestOverrides({
    text: async (prompt) => {
      const env = JSON.parse(prompt) as { topic: string };
      generatedTopics.push(env.topic);
      if (failTopicTwo && env.topic.includes("Scheduled Fail Topic")) {
        throw new Error("Transient model timeout");
      }
      return buildFallbackCourse({
        topic: env.topic,
        audience: "Curious adult reading for themselves",
        language: "English",
        depth: "short",
        maxModules: 3,
      });
    },
    image: async () => ({ url: "/v1/learn/media/test-img", providerUsed: "mock" }),
  });
  t.after(() => {
    setLearnAiTestOverrides(null);
    clearMemoryMediaForTests();
  });

  // Create a Peebee school destination
  const school = (
    await json(
      await apiReq(adminToken, "/admin/course-studio/schools", "POST", {
        name: "Peebee Finance School",
      }),
    )
  ).school;

  // 1) Create scheduled job with 3 topics, 2 per run, max 3/day, Africa/Kampala timezone
  const jobRes = await apiReq(adminToken, "/admin/course-studio/jobs", "POST", {
    name: "Daily Finance Drafts",
    schoolId: school.id,
    topics: ["Scheduled Topic One", "Scheduled Fail Topic Two", "Scheduled Topic Three"],
    coursesPerRun: 2,
    maxCoursesPerDay: 3,
    scheduleKind: "daily",
    scheduleTime: "08:00",
    timezone: "Africa/Kampala",
    depth: "short",
    includeImages: false,
    includeAudio: false,
  });
  assert.equal(jobRes.status, 201);
  const job = (await json(jobRes)).job;
  assert.equal(job.timezone, "Africa/Kampala");
  assert.equal(job.schoolId, school.id);
  assert.ok(job.nextRunAt);

  // 2) Run via durable cron sweep by setting next_run_at in the past
  await db.execute({
    sql: "UPDATE learn_studio_scheduled_jobs SET next_run_at = datetime('now', '-5 minutes') WHERE id = ?",
    args: [job.id],
  });
  const sweep1 = await sweepPeebeeCourseStudioJobs();
  assert.equal(sweep1.ran, 1);
  assert.equal(sweep1.completed, 1);
  assert.equal(sweep1.failed, 1);

  // Verify Topic 1 saved as PRIVATE DRAFT linked to school (never auto-published!)
  const jobsAfter1 = (await json(await apiReq(adminToken, "/admin/course-studio/jobs"))).jobs;
  const j1 = jobsAfter1.find((x: any) => x.id === job.id);
  assert.equal(j1.completedCount, 1);
  assert.equal(j1.failedCount, 1);
  assert.equal(j1.pendingCount, 1);
  const topic1CourseId = j1.topics[0].courseId as string;
  assert.ok(topic1CourseId);
  const c1Row = (await db.execute({ sql: "SELECT status, visibility, school_id FROM learn_courses WHERE id = ?", args: [topic1CourseId] })).rows[0] as Record<string, unknown>;
  assert.equal(c1Row.status, "draft");
  assert.equal(c1Row.visibility, "private");
  assert.equal(c1Row.school_id, school.id);

  // 3) Retry failed topic ONLY — must NOT re-run Topic 1 or duplicate courses, and must preserve school_id
  failTopicTwo = false;
  generatedTopics.length = 0;
  const retryRes = await apiReq(adminToken, `/admin/course-studio/jobs/${job.id}/retry-failed`, "POST");
  assert.equal(retryRes.status, 200);
  assert.deepEqual(generatedTopics, ["Scheduled Fail Topic Two"]);
  const j2 = (await json(retryRes)).job;
  assert.equal(j2.completedCount, 2);
  assert.equal(j2.failedCount, 0);
  assert.equal(j2.topics[0].courseId, topic1CourseId);

  // 4) Run remaining topic #3 -> job becomes 'exhausted' and stops rather than silently recycling
  const run3Res = await apiReq(adminToken, `/admin/course-studio/jobs/${job.id}/run-now`, "POST");
  assert.equal(run3Res.status, 200);
  const j3 = (await json(run3Res)).job;
  assert.equal(j3.completedCount, 3);
  assert.equal(j3.pendingCount, 0);
  assert.equal(j3.status, "exhausted");
  assert.equal(j3.nextRunAt, null);
  assert.match(j3.statusReason, /exhausted/i);

  // Verify exact total of 3 courses (zero duplicates) all linked to the school
  const schoolCourses = await db.execute({
    sql: "SELECT COUNT(*) AS cnt FROM learn_courses WHERE school_id = ?",
    args: [school.id],
  });
  assert.equal(Number((schoolCourses.rows[0] as Record<string, unknown>).cnt), 3);

  // 5) Create another job targeting the school, then SUSPEND the school -> running it pauses the job and NEVER creates a standalone course
  const job2 = (
    await json(
      await apiReq(adminToken, "/admin/course-studio/jobs", "POST", {
        name: "Suspended School Safety Test",
        schoolId: school.id,
        topics: ["Should Not Become Standalone"],
        coursesPerRun: 1,
        depth: "short",
        includeImages: false,
        includeAudio: false,
      }),
    )
  ).job;

  await apiReq(adminToken, `/admin/course-studio/schools/${school.id}`, "PATCH", { status: "suspended" });
  const suspendedRun = await json(await apiReq(adminToken, `/admin/course-studio/jobs/${job2.id}/run-now`, "POST"));
  assert.equal(suspendedRun.ok, false);
  assert.equal(suspendedRun.job.status, "paused");
  assert.match(suspendedRun.job.statusReason, /suspended/i);

  const standaloneCount = await db.execute("SELECT COUNT(*) AS cnt FROM learn_courses WHERE school_id IS NULL");
  assert.equal(Number((standaloneCount.rows[0] as Record<string, unknown>).cnt), 0);
});
