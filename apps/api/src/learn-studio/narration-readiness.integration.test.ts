import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createClient, type InArgs } from "@libsql/client/node";
import { setD1Binding, type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";
import { addAdmin, addUser, app, freshDatabase } from "../test-support/db.js";
import { setLearnAiTestOverrides } from "./ai/index.js";
import { clearMemoryMediaForTests, extractMediaAssetId } from "./ai/media-store.js";
import { sweepLearnNarrationJobs } from "./narration.js";

const json = async (r: Response) => (await r.json()) as any;

const req = (
  token: string | null,
  path: string,
  method = "GET",
  body?: unknown,
  headers?: Record<string, string>,
) =>
  app.request(path, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(headers ?? {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

const syntheticAudio = (tag: number) =>
  new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, tag, tag + 1, tag + 2, tag + 3]);

function makeSyntheticCourse(lang: string, lessonScripts: [string, string, string]) {
  return {
    title: `Synthetic ${lang} Community Health`,
    description: `Structured synthetic ${lang} course for narration readiness verification.`,
    category: "Health",
    difficulty: "Beginner",
    safetyDisclaimer: "Educational guidance only.",
    modules: [
      {
        title: "Module 1: Core Foundations",
        summary: "Foundational concepts and daily practice.",
        lessons: lessonScripts.map((script, idx) => ({
          title: `Lesson ${idx + 1}: Core Step ${idx + 1}`,
          lessonType: "slides" as const,
          estimatedMinutes: 5,
          slides: [
            {
              heading: `Core Step ${idx + 1}`,
              bullets: [`Key point ${idx + 1}A`, `Key point ${idx + 1}B`],
              takeaway: `Apply step ${idx + 1} consistently.`,
              visualPrompt: `Clean diagram for step ${idx + 1}`,
            },
          ],
          studyNotes: `Detailed study notes for lesson ${idx + 1}.`,
          audioScript: script,
          visualPrompt: `Diagram ${idx + 1}`,
          questions: [
            {
              topicTag: "Core",
              prompt: `Which step matches lesson ${idx + 1}?`,
              options: [`Step ${idx + 1}`, "Other"],
              correctIndex: 0,
              explanation: `Lesson ${idx + 1} covers step ${idx + 1}.`,
            },
          ],
        })),
      },
    ],
    finalExam: [
      {
        topicTag: "Core",
        prompt: "What completes the course?",
        options: ["All three steps", "None"],
        correctIndex: 0,
        explanation: "All three steps work together.",
      },
      {
        topicTag: "Core",
        prompt: "Which lesson comes first?",
        options: ["Step 1", "Step 3"],
        correctIndex: 0,
        explanation: "Step 1 starts the sequence.",
      },
      {
        topicTag: "Core",
        prompt: "Why practice daily?",
        options: ["Consistent protection", "No reason"],
        correctIndex: 0,
        explanation: "Consistent practice prevents illness.",
      },
    ],
  };
}

async function waitUntil(
  fn: () => Promise<boolean>,
  timeoutMs = 5000,
  intervalMs = 30,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error("Timed out waiting for condition");
}

test("Admin switch defaults ON, validates & logs changes, and never locks already-published legacy courses", async (t) => {
  const db = await freshDatabase();
  const admin = await addAdmin(db);
  const creator = await addUser(db, "legacy_creator", "customer");
  clearMemoryMediaForTests();
  t.after(() => {
    setLearnAiTestOverrides(null);
    clearMemoryMediaForTests();
  });

  // 1) Default ON in Admin -> Learn settings and /v1/learn/config
  const settingsRes = await req(admin.token, "/v1/admin/learn-settings");
  assert.equal(settingsRes.status, 200);
  assert.equal((await json(settingsRes)).learn.requireCompleteNarration, true);

  const cfgRes = await req(null, "/v1/learn/config");
  assert.equal(cfgRes.status, 200);
  assert.equal((await json(cfgRes)).requireCompleteNarration, true);

  // 2) Invalid value rejected by Zod
  const badPatch = await req(admin.token, "/v1/admin/learn-settings", "PATCH", {
    requireCompleteNarration: "yes",
  });
  assert.equal(badPatch.status, 400);

  // 3) Valid toggle OFF -> ON is persisted and logged in admin_activity_log
  const offRes = await req(admin.token, "/v1/admin/learn-settings", "PATCH", {
    requireCompleteNarration: false,
  });
  assert.equal(offRes.status, 200);
  assert.equal((await json(offRes)).learn.requireCompleteNarration, false);

  const onRes = await req(admin.token, "/v1/admin/learn-settings", "PATCH", {
    requireCompleteNarration: true,
  });
  assert.equal(onRes.status, 200);
  assert.equal((await json(onRes)).learn.requireCompleteNarration, true);

  const logRes = await db.execute({
    sql: "SELECT action, summary FROM admin_activity_log WHERE action = 'settings.update' ORDER BY created_at DESC LIMIT 2",
    args: [],
  });
  assert.ok(logRes.rows.length >= 2, "Expected settings.update entries in admin_activity_log");

  // 4) Already-published legacy course (require_complete_narration IS NULL) stays open even with switch ON
  await db.execute({
    sql: `INSERT INTO learn_users (id, name, email, phone, role) VALUES ('legacy_creator', 'Legacy', 'l@test.ug', '', 'creator')`,
    args: [],
  });
  await db.execute({
    sql: `INSERT INTO learn_courses
          (id, creator_id, title, slug, prompt_topic, status, visibility, monetization_type, price_amount, require_complete_narration)
          VALUES ('lcrs_legacy_1', 'legacy_creator', 'Legacy Published Course', 'legacy-published-course', 'Legacy topic', 'published', 'public', 'free', 0, NULL)`,
    args: [],
  });
  await db.execute({
    sql: `INSERT INTO learn_modules (id, course_id, title, summary, order_index) VALUES ('lmod_leg_1', 'lcrs_legacy_1', 'Mod 1', 'Sum', 0)`,
    args: [],
  });
  await db.execute({
    sql: `INSERT INTO learn_lessons (id, module_id, course_id, title, order_index, audio_script, audio_url, narration_required, narration_status)
          VALUES ('lles_leg_1', 'lmod_leg_1', 'lcrs_legacy_1', 'Legacy Lesson', 0, 'Old script', NULL, 0, 'not_required')`,
    args: [],
  });

  const legacyOpen = await req(creator, "/v1/learn/courses/lcrs_legacy_1");
  assert.equal(legacyOpen.status, 200);
  const legacyData = await json(legacyOpen);
  assert.equal(legacyData.course.narration.requireCompleteNarration, false);
  assert.equal(legacyData.course.narration.canOpenCourse, true);
});

test("Switch ON: prompt async job, blocks open/direct links when last audio is delayed or failed, retries only missing lesson with zero duplicates, and plays saved audio with zero AI calls", async (t) => {
  const db = await freshDatabase();
  const creator = await addUser(db, "on_creator", "customer");
  clearMemoryMediaForTests();

  const savedTts = process.env.AI_TTS_PRIMARY;
  process.env.AI_TTS_PRIMARY = "kokoro-onnx";
  t.after(() => {
    setLearnAiTestOverrides(null);
    clearMemoryMediaForTests();
    if (savedTts === undefined) delete process.env.AI_TTS_PRIMARY;
    else process.env.AI_TTS_PRIMARY = savedTts;
  });

  const scripts: [string, string, string] = [
    "Lesson one full narrator script covering hygiene and clean water storage.",
    "Lesson two full narrator script covering mosquito nets and evening protection.",
    "Lesson three full narrator script covering early clinic referral and recovery.",
  ];

  let failLesson3 = true;
  let releaseLesson3!: () => void;
  const lesson3Gate = new Promise<void>((resolve) => {
    releaseLesson3 = resolve;
  });
  const synthesisCalls: Array<{ tier: string; text: string }> = [];

  setLearnAiTestOverrides({
    text: async () => makeSyntheticCourse("English", scripts),
    image: async () => ({ url: "/v1/learn/media/stub-img", providerUsed: "svg-diagram" }),
    tts: async ({ tier, text }) => {
      if (tier !== "kokoro-onnx") return null;
      synthesisCalls.push({ tier, text });
      if (text.includes("Lesson three")) {
        await lesson3Gate;
        if (failLesson3) return null; // simulate failure on last lesson
        return { bytes: syntheticAudio(3), mimeType: "audio/mpeg" };
      }
      if (text.includes("Lesson two")) return { bytes: syntheticAudio(2), mimeType: "audio/mpeg" };
      return { bytes: syntheticAudio(1), mimeType: "audio/mpeg" };
    },
  });

  // 1) Tapping Generate Course returns promptly (202) with durable jobId & courseId
  const genRes = await req(creator, "/v1/learn/courses/generate", "POST", {
    topic: "Community health narration readiness",
    language: "English",
    depth: "short",
    includeImages: false,
    includeAudio: true,
    wait: false,
  });
  assert.equal(genRes.status, 202);
  const genData = await json(genRes);
  assert.ok(genData.jobId);
  assert.ok(genData.courseId);
  const courseId = genData.courseId as string;
  const courseSlug = genData.course.slug as string;

  // Wait until 2 of 3 lessons are rendered and Lesson 3 is delayed at the gate
  await waitUntil(async () => {
    const st = await json(await req(creator, `/v1/learn/courses/${courseId}/status`));
    return st.narration?.readyLessons === 2 && st.narration?.totalLessons === 3;
  });

  // 2) While Lesson 3 is delayed, direct access is blocked with 409 narration_incomplete
  const blockedById = await req(creator, `/v1/learn/courses/${courseId}`);
  assert.equal(blockedById.status, 409);
  const blockedBody = await json(blockedById);
  assert.equal(blockedBody.error, "narration_incomplete");
  assert.equal(blockedBody.narration.readyLessons, 2);
  assert.equal(blockedBody.narration.totalLessons, 3);
  assert.equal(blockedBody.narration.canOpenCourse, false);

  const blockedBySlug = await req(creator, `/v1/learn/courses/by-slug/${encodeURIComponent(courseSlug)}`);
  assert.equal(blockedBySlug.status, 409);

  const blockedPreview = await req(creator, `/v1/learn/preview/${courseId}`);
  assert.equal(blockedPreview.status, 409);

  const blockedOffline = await req(creator, `/v1/learn/courses/${courseId}/offline-bundle`);
  assert.equal(blockedOffline.status, 409);

  // Concurrent retry while job is actively running does not duplicate synthesis
  const concurrentRetry = await req(creator, `/v1/learn/courses/${courseId}/narration/retry`, "POST", {
    wait: true,
  });
  assert.equal(concurrentRetry.status, 202);
  assert.equal((await json(concurrentRetry)).alreadyRunning, true);

  // 3) Release Lesson 3 so it fails -> course stays blocked with needs_attention, Lessons 1 & 2 preserved
  releaseLesson3();
  await waitUntil(async () => {
    const st = await json(await req(creator, `/v1/learn/courses/${courseId}/status`));
    return st.narration?.phase === "needs_attention" && st.narration?.failedLessons === 1;
  });

  const statusAfterFail = await json(await req(creator, `/v1/learn/courses/${courseId}/status`));
  assert.equal(statusAfterFail.narration.readyLessons, 2);
  assert.equal(statusAfterFail.narration.failedLessons, 1);
  assert.equal(statusAfterFail.narration.canOpenCourse, false);
  const failedLessonId = statusAfterFail.narration.failedLessonIds[0] as string;
  assert.ok(failedLessonId);

  // Direct link STILL blocked after Lesson 3 fails
  assert.equal((await req(creator, `/v1/learn/courses/${courseId}`)).status, 409);

  // 4) Retry ONLY the failed lesson -> Lessons 1 & 2 MUST NOT be re-synthesized!
  const callsBeforeRetry = synthesisCalls.length;
  failLesson3 = false;
  const retryRes = await req(creator, `/v1/learn/courses/${courseId}/narration/retry`, "POST", {
    lessonId: failedLessonId,
    wait: true,
  });
  assert.equal(retryRes.status, 200);
  const retryData = await json(retryRes);
  assert.equal(retryData.narration.readyLessons, 3);
  assert.equal(retryData.narration.failedLessons, 0);
  assert.equal(retryData.narration.canOpenCourse, true);
  assert.equal(retryData.narration.phase, "ready_to_play");

  const newCalls = synthesisCalls.slice(callsBeforeRetry);
  assert.equal(newCalls.length, 1, "Expected ONLY the single failed lesson to be synthesized on retry");
  assert.ok(newCalls[0].text.includes("Lesson three"));

  // 5) Opening course, fetching saved audio (including Range streaming), and offline bundle trigger ZERO AI calls
  const callsBeforePlayback = synthesisCalls.length;
  const openRes = await req(creator, `/v1/learn/courses/${courseId}`);
  assert.equal(openRes.status, 200);
  const openCourse = (await json(openRes)).course;
  assert.equal(openCourse.narration.canOpenCourse, true);
  const lessons = openCourse.modules[0].lessons;
  assert.equal(lessons.length, 3);
  for (const les of lessons) {
    assert.equal(les.narrationStatus, "ready");
    assert.equal(les.narrationPlayable, true);
    assert.ok(les.audioUrl);
  }

  // Stream saved audio with HTTP Range header (phone-width / slow connection seekable streaming)
  const privateRaw = await req(null,lessons[0].audioUrl);
  assert.equal(privateRaw.status,404,"canonical recording bytes must not be public by guessed asset ID");
  const grantRes=await req(creator,lessons[0].audioUrl+`/access?courseId=${encodeURIComponent(courseId)}`);
  assert.equal(grantRes.status,200);
  const {url:grantedUrl}=await json(grantRes);
  const other=await addUser(db,"on_other","customer");
  assert.equal((await req(other,lessons[0].audioUrl+`/access?courseId=${encodeURIComponent(courseId)}`)).status,404);
  assert.equal((await req(other,grantedUrl)).status,404,"a different authenticated viewer cannot borrow a grant");
  assert.equal((await req(null,grantedUrl.replace(/scope=[^&]+/,"scope=unrelated-course"))).status,404);
  const audioStreamRes = await req(null, grantedUrl, "GET", undefined, { Range: "bytes=0-3" });
  assert.equal(audioStreamRes.status, 206);
  assert.equal(audioStreamRes.headers.get("accept-ranges"), "bytes");
  assert.equal((await audioStreamRes.arrayBuffer()).byteLength, 4);

  // Legitimate canonical cache reuse may reference a first-course recording
  // from a different private course. Validate its exact visible lesson reference.
  await db.execute("INSERT INTO learn_users (id,name,email,phone,role) VALUES ('on_other','Other','','','learner')");
  await db.execute("INSERT INTO learn_courses (id,creator_id,title,slug,prompt_topic,status,visibility,monetization_type,price_amount,require_complete_narration) VALUES ('reuse-course','on_other','Reuse','reuse-course','Reuse','ready','private','free',0,NULL)");
  await db.execute("INSERT INTO learn_modules (id,course_id,title,summary,order_index) VALUES ('reuse-module','reuse-course','Module','',0)");
  const reusedId=extractMediaAssetId(lessons[0].audioUrl);
  await db.execute({sql:"INSERT INTO learn_lessons (id,module_id,course_id,title,order_index,audio_script,audio_url,audio_provider,narration_required,narration_status,narration_asset_id,narration_revision) VALUES ('reuse-lesson','reuse-module','reuse-course','Lesson',0,?,?,?,1,'ready',?,1)",args:[scripts[0],lessons[0].audioUrl,lessons[0].audioProvider,reusedId]});
  const reused=await req(other,lessons[0].audioUrl+"/access?courseId=reuse-course");
  assert.equal(reused.status,200,await reused.clone().text());
  assert.equal((await req(null,(await json(reused)).url)).status,200);
  // Offline bundle lists all 3 required audio URLs
  const offlineRes = await req(creator, `/v1/learn/courses/${courseId}/offline-bundle`);
  assert.equal(offlineRes.status, 200);
  const bundle = await json(offlineRes);
  assert.equal(bundle.requiredAudioUrls.length, 3);

  // Preview TTS call must NOT overwrite canonical lesson audio_url
  const originalLesson0Audio = lessons[0].audioUrl;
  const previewRes = await req(creator, "/v1/learn/tts/synthesize", "POST", {
    text: "Short caption clip preview",
    lang: "English",
    lessonId: lessons[0].id,
  });
  assert.equal(previewRes.status, 200);
  const afterPreviewCourse = (await json(await req(creator, `/v1/learn/courses/${courseId}`))).course;
  assert.equal(
    afterPreviewCourse.modules[0].lessons[0].audioUrl,
    originalLesson0Audio,
    "Preview clip must never overwrite canonical full-lesson audio",
  );

  // Playback + offline bundle triggered ZERO extra canonical synthesis calls
  // (only the explicit /tts/synthesize preview call above added 1 preview call)
  assert.equal(synthesisCalls.length, callsBeforePlayback + 1);
});

test("Switch OFF: course text opens immediately while narration continues in background and enables Play per completed lesson", async (t) => {
  const db = await freshDatabase();
  const admin = await addAdmin(db);
  const creator = await addUser(db, "off_creator", "customer");
  clearMemoryMediaForTests();

  const savedTts = process.env.AI_TTS_PRIMARY;
  process.env.AI_TTS_PRIMARY = "kokoro-onnx";
  t.after(() => {
    setLearnAiTestOverrides(null);
    clearMemoryMediaForTests();
    if (savedTts === undefined) delete process.env.AI_TTS_PRIMARY;
    else process.env.AI_TTS_PRIMARY = savedTts;
  });

  // Switch Admin setting OFF
  const patchRes = await req(admin.token, "/v1/admin/learn-settings", "PATCH", {
    requireCompleteNarration: false,
  });
  assert.equal(patchRes.status, 200);

  let releaseLesson2!: () => void;
  const lesson2Gate = new Promise<void>((resolve) => {
    releaseLesson2 = resolve;
  });

  setLearnAiTestOverrides({
    text: async () =>
      makeSyntheticCourse("English", [
        "First lesson script ready quickly.",
        "Second lesson script delayed in background.",
        "Third lesson script finishes after second.",
      ]),
    image: async () => ({ url: "/v1/learn/media/stub-img", providerUsed: "svg-diagram" }),
    tts: async ({ tier, text }) => {
      if (tier !== "kokoro-onnx") return null;
      if (text.includes("Second lesson")) {
        await lesson2Gate;
        return { bytes: syntheticAudio(12), mimeType: "audio/mpeg" };
      }
      if (text.includes("Third lesson")) return { bytes: syntheticAudio(13), mimeType: "audio/mpeg" };
      return { bytes: syntheticAudio(11), mimeType: "audio/mpeg" };
    },
  });

  const genRes = await req(creator, "/v1/learn/courses/generate", "POST", {
    topic: "Switch OFF progressive playback test",
    language: "English",
    depth: "short",
    includeImages: false,
    includeAudio: true,
    wait: false,
  });
  assert.equal(genRes.status, 202);
  const { courseId } = await json(genRes);

  // Wait until Lesson 1 is ready while Lesson 2 is still blocked
  await waitUntil(async () => {
    const res = await req(creator, `/v1/learn/courses/${courseId}`);
    if (res.status !== 200) return false;
    const data = await json(res);
    return data.course.narration.readyLessons === 1;
  });

  // Course opens immediately (200) with text for all 3 lessons; Lesson 1 playable, Lessons 2 & 3 preparing!
  const midCourse = (await json(await req(creator, `/v1/learn/courses/${courseId}`))).course;
  assert.equal(midCourse.narration.requireCompleteNarration, false);
  assert.equal(midCourse.narration.canOpenCourse, true);
  assert.equal(midCourse.modules[0].lessons[0].narrationPlayable, true);
  assert.ok(midCourse.modules[0].lessons[0].audioUrl);
  assert.equal(midCourse.modules[0].lessons[1].narrationPlayable, false);
  assert.equal(midCourse.modules[0].lessons[1].audioUrl, null);
  assert.ok(
    midCourse.modules[0].lessons[1].narrationStatus === "rendering" ||
      midCourse.modules[0].lessons[1].narrationStatus === "pending",
  );

  // Release Lesson 2 -> background finishes Lessons 2 & 3 -> all 3 lessons become playable
  releaseLesson2();
  await waitUntil(async () => {
    const data = await json(await req(creator, `/v1/learn/courses/${courseId}`));
    return data.course.narration.readyLessons === 3;
  });

  const doneCourse = (await json(await req(creator, `/v1/learn/courses/${courseId}`))).course;
  assert.equal(doneCourse.narration.phase, "ready_to_play");
  for (const les of doneCourse.modules[0].lessons) {
    assert.equal(les.narrationPlayable, true);
    assert.ok(les.audioUrl);
  }
});

test("Provider timeout & strict same-language fallback across English, Luganda, and Swahili (never falls back to wrong language or browser voice)", async (t) => {
  const db = await freshDatabase();
  const admin = await addAdmin(db);
  const creator = await addUser(db, "lang_creator", "customer");
  clearMemoryMediaForTests();

  // Admin explicitly enables Luganda and Swahili (off by default for Customer Learn)
  const enableLangs = await req(admin.token, "/v1/admin/learning-ai", "PUT", {
    activeLanguages: ["English", "Luganda", "Swahili"],
  });
  assert.equal(enableLangs.status, 200);

  const savedTts = process.env.AI_TTS_PRIMARY;
  process.env.AI_TTS_PRIMARY = "kokoro-onnx";
  t.after(() => {
    setLearnAiTestOverrides(null);
    clearMemoryMediaForTests();
    if (savedTts === undefined) delete process.env.AI_TTS_PRIMARY;
    else process.env.AI_TTS_PRIMARY = savedTts;
  });

  // 1) English: kokoro-onnx hangs past deadline -> times out cleanly -> falls back to deepgram-aura-cf
  const enAttempts: string[] = [];
  setLearnAiTestOverrides({
    ttsTimeoutMs: 60,
    text: async () =>
      makeSyntheticCourse("English", [
        "English timeout fallback lesson one.",
        "English timeout fallback lesson two.",
        "English timeout fallback lesson three.",
      ]),
    image: async () => ({ url: "/v1/learn/media/stub-img", providerUsed: "svg-diagram" }),
    tts: async ({ tier }) => {
      enAttempts.push(tier);
      if (tier === "kokoro-onnx") {
        // Hang longer than timeoutMs
        await new Promise((r) => setTimeout(r, 400));
        return { bytes: syntheticAudio(99), mimeType: "audio/mpeg" };
      }
      if (tier === "deepgram-aura-cf") {
        return { bytes: syntheticAudio(21), mimeType: "audio/mpeg" };
      }
      return null;
    },
  });

  const enGen = await req(creator, "/v1/learn/courses/generate", "POST", {
    topic: "English timeout test",
    language: "English",
    depth: "short",
    includeImages: false,
    includeAudio: true,
    wait: true,
  });
  assert.equal(enGen.status, 201);
  const enCourse = (await json(await req(creator, `/v1/learn/courses/${(await json(enGen)).courseId}`))).course;
  assert.equal(enCourse.narration.readyLessons, 3);
  assert.ok(enAttempts.includes("kokoro-onnx"));
  assert.equal(enCourse.modules[0].lessons[0].audioProvider, "deepgram-aura-cf");

  // 2) Luganda: sunbird-ug times out -> falls back ONLY to mms-tts (NEVER kokoro-onnx or deepgram-aura-cf!)
  const lugAttempts: string[] = [];
  setLearnAiTestOverrides({
    ttsTimeoutMs: 60,
    text: async () =>
      makeSyntheticCourse("Luganda", [
        "Essomo erisooka ku bulamu obulungi n'okukuuma amazzi amayonjo.",
        "Essomo eryokubiri ku ngeri y'okwewala omusujja gw'ensiri.",
        "Essomo eryokusatu ku kugenda mu ddwaliro amangu.",
      ]),
    image: async () => ({ url: "/v1/learn/media/stub-img", providerUsed: "svg-diagram" }),
    tts: async ({ tier }) => {
      lugAttempts.push(tier);
      if (tier === "sunbird-ug") {
        await new Promise((r) => setTimeout(r, 400));
        return null;
      }
      if (tier === "mms-tts") {
        return { bytes: syntheticAudio(31), mimeType: "audio/wav" };
      }
      return { bytes: syntheticAudio(99), mimeType: "audio/mpeg" };
    },
  });

  const lugGen = await req(creator, "/v1/learn/courses/generate", "POST", {
    topic: "Obulamu obulungi mu Luganda",
    language: "Luganda",
    depth: "short",
    includeImages: false,
    includeAudio: true,
    wait: true,
  });
  assert.equal(lugGen.status, 201);
  const lugId = (await json(lugGen)).courseId;
  const lugCourse = (await json(await req(creator, `/v1/learn/courses/${lugId}`))).course;
  assert.equal(lugCourse.narration.readyLessons, 3);
  assert.equal(lugCourse.modules[0].lessons[0].audioProvider, "mms-tts");
  assert.equal(lugCourse.modules[0].lessons[0].narrationLanguage, "lug");
  assert.ok(!lugAttempts.includes("kokoro-onnx"), "Luganda must never fall back to English-only kokoro-onnx");
  assert.ok(!lugAttempts.includes("deepgram-aura-cf"), "Luganda must never fall back to English-only deepgram-aura-cf");

  // 3) Swahili: sunbird-ug fails -> mms-tts succeeds; NEVER touches English-only voices
  const swAttempts: string[] = [];
  setLearnAiTestOverrides({
    ttsTimeoutMs: 60,
    text: async () =>
      makeSyntheticCourse("Swahili", [
        "Somo la kwanza kuhusu usafi wa maji na afya ya jamii.",
        "Somo la pili kuhusu matumizi ya chandarua dhidi ya malaria.",
        "Somo la tatu kuhusu kupata matibabu mapema hospitalini.",
      ]),
    image: async () => ({ url: "/v1/learn/media/stub-img", providerUsed: "svg-diagram" }),
    tts: async ({ tier }) => {
      swAttempts.push(tier);
      if (tier === "sunbird-ug") return null;
      if (tier === "mms-tts") return { bytes: syntheticAudio(41), mimeType: "audio/wav" };
      return null;
    },
  });

  const swGen = await req(creator, "/v1/learn/courses/generate", "POST", {
    topic: "Afya ya jamii kwa Kiswahili",
    language: "Swahili",
    depth: "short",
    includeImages: false,
    includeAudio: true,
    wait: true,
  });
  assert.equal(swGen.status, 201);
  const swId = (await json(swGen)).courseId;
  const swCourse = (await json(await req(creator, `/v1/learn/courses/${swId}`))).course;
  assert.equal(swCourse.narration.readyLessons, 3);
  assert.equal(swCourse.modules[0].lessons[0].audioProvider, "mms-tts");
  assert.equal(swCourse.modules[0].lessons[0].narrationLanguage, "sw");
  assert.ok(!swAttempts.includes("kokoro-onnx"), "Swahili must never fall back to English-only kokoro-onnx");
  assert.ok(!swAttempts.includes("deepgram-aura-cf"), "Swahili must never fall back to English-only deepgram-aura-cf");
});

test("Server-side recovery sweep resumes interrupted narration without duplicating completed lessons, and missing file or revision mismatch never counts as ready", async (t) => {
  const db = await freshDatabase();
  const creator = await addUser(db, "recovery_creator", "customer");
  clearMemoryMediaForTests();

  const savedTts = process.env.AI_TTS_PRIMARY;
  process.env.AI_TTS_PRIMARY = "kokoro-onnx";
  t.after(() => {
    setLearnAiTestOverrides(null);
    clearMemoryMediaForTests();
    if (savedTts === undefined) delete process.env.AI_TTS_PRIMARY;
    else process.env.AI_TTS_PRIMARY = savedTts;
  });

  const calls: string[] = [];
  setLearnAiTestOverrides({
    text: async () =>
      makeSyntheticCourse("English", [
        "Recovery lesson one script.",
        "Recovery lesson two script.",
        "Recovery lesson three script.",
      ]),
    image: async () => ({ url: "/v1/learn/media/stub-img", providerUsed: "svg-diagram" }),
    tts: async ({ tier, text }) => {
      if (tier !== "kokoro-onnx") return null;
      calls.push(text);
      return { bytes: syntheticAudio(55), mimeType: "audio/mpeg" };
    },
  });

  const genRes = await req(creator, "/v1/learn/courses/generate", "POST", {
    topic: "Durable recovery course",
    language: "English",
    depth: "short",
    includeImages: false,
    includeAudio: true,
    wait: true,
  });
  assert.equal(genRes.status, 201);
  const { courseId, jobId } = await json(genRes);

  // Simulate an interrupted job where Lesson 3 was left 'pending' and lease expired
  const lessonsRes = await db.execute({
    sql: "SELECT id, audio_url FROM learn_lessons WHERE course_id = ? ORDER BY order_index ASC",
    args: [courseId],
  });
  const lesson3Id = String(lessonsRes.rows[2].id);
  const lesson3Audio = String(lessonsRes.rows[2].audio_url);
  const lesson1Audio = String(lessonsRes.rows[0].audio_url);

  const asset3Id = extractMediaAssetId(lesson3Audio);
  if (asset3Id) {
    await db.execute({ sql: "DELETE FROM learn_media_assets WHERE id = ?", args: [asset3Id] });
  }
  await db.execute({
    sql: "UPDATE learn_lessons SET narration_status = 'pending', audio_url = NULL, narration_asset_id = NULL WHERE id = ?",
    args: [lesson3Id],
  });
  await db.execute({
    sql: "UPDATE learn_courses SET status = 'generating', narration_status = 'rendering', narration_ready_lessons = 2 WHERE id = ?",
    args: [courseId],
  });
  await db.execute({
    sql: "UPDATE learn_generation_jobs SET status = 'running', stage = 'audio', running_lock_until = datetime('now', '-2 minutes') WHERE id = ?",
    args: [jobId],
  });

  // Blocked while Lesson 3 is pending
  assert.equal((await req(creator, `/v1/learn/courses/${courseId}`)).status, 409);

  // Run cron recovery sweep -> only Lesson 3 is synthesized!
  const callsBeforeSweep = calls.length;
  const sweep = await sweepLearnNarrationJobs();
  assert.equal(sweep.resumed, 1);
  assert.equal(calls.length - callsBeforeSweep, 1, "Sweep must only render the unfinished lesson");
  assert.ok(calls[calls.length - 1].includes("Recovery lesson three"));

  // Course is now openable again
  const openAfterSweep = await req(creator, `/v1/learn/courses/${courseId}`);
  assert.equal(openAfterSweep.status, 200);

  // Missing media asset must NOT count as completed narration
  const asset1Id = extractMediaAssetId(lesson1Audio);
  assert.ok(asset1Id);
  await db.execute({ sql: "DELETE FROM learn_media_assets WHERE id = ?", args: [asset1Id!] });
  const blockedMissingAsset = await req(creator, `/v1/learn/courses/${courseId}`);
  assert.equal(blockedMissingAsset.status, 409);
  assert.equal((await json(blockedMissingAsset)).error, "narration_incomplete");
});

for (const partial of [false, true]) test(`0212 ${partial ? "partly applied" : "absent"}: reports setup_pending instead of false Ready/100% when the voice provider returns no audio`, async (t) => {
  process.env.JWT_SECRET ||= "narration-premig-test-secret";
  resetSchemaCache();
  const client = createClient({ url: "file::memory:" });
  const dir = join(process.cwd(), "src/db/migrations");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
    if (f.startsWith("0212_")) continue;
    for (const sql of splitSqlStatements(readFileSync(join(dir, f), "utf8"))) {
      await client.execute(sql);
    }
  }
  if (partial) {
    // Every old sentinel exists, but the migration stopped before its dependent columns.
    await client.execute("ALTER TABLE learn_courses ADD COLUMN require_complete_narration INTEGER");
    await client.execute("ALTER TABLE learn_courses ADD COLUMN narration_status TEXT NOT NULL DEFAULT 'not_required'");
    await client.execute("ALTER TABLE learn_lessons ADD COLUMN narration_required INTEGER NOT NULL DEFAULT 0");
    await client.execute("ALTER TABLE learn_lessons ADD COLUMN narration_status TEXT NOT NULL DEFAULT 'not_required'");
    await client.execute("ALTER TABLE learn_generation_jobs ADD COLUMN running_lock_until TEXT");
  }
  const prepare = (sql: string) => ({
    sql,
    args: [] as unknown[],
    bind(...args: unknown[]) {
      this.args = args;
      return this;
    },
    async all() {
      const r = await client.execute({ sql: this.sql, args: this.args as InArgs });
      return {
        results: r.rows,
        success: true,
        meta: { changes: r.rowsAffected, last_row_id: Number(r.lastInsertRowid ?? 0) },
      };
    },
  });
  setD1Binding({
    prepare,
    async batch(st: { all(): Promise<unknown> }[]) {
      const o = [];
      for (const s of st) o.push(await s.all());
      return o;
    },
  } as unknown as D1Database);

  const admin = await addAdmin(client);
  const creator = await addUser(client, "premig_creator", "customer");
  const learner = await addUser(client, "premig_learner", "customer");

  t.after(() => {
    setLearnAiTestOverrides(null);
    clearMemoryMediaForTests();
    resetSchemaCache();
  });

  // Seven-lesson English course (4 + 3 across 2 modules) with mock voice provider returning no audio
  const sevenLessons = Array.from({ length: 7 }, (_, idx) => ({
    title: `Lesson ${idx + 1}: Core English Step ${idx + 1}`,
    lessonType: "slides" as const,
    estimatedMinutes: 5,
    slides: [
      {
        heading: `Step ${idx + 1}`,
        bullets: [`Point ${idx + 1}A`, `Point ${idx + 1}B`],
        takeaway: `Apply step ${idx + 1}.`,
      },
    ],
    studyNotes: `Notes for lesson ${idx + 1}.`,
    audioScript: `Spoken English narration for lesson ${idx + 1}.`,
    questions: [
      {
        topicTag: "Core",
        prompt: `Which step is lesson ${idx + 1}?`,
        options: [`Step ${idx + 1}`, "Other"],
        correctIndex: 0,
        explanation: `Lesson ${idx + 1} is step ${idx + 1}.`,
      },
    ],
  }));

  setLearnAiTestOverrides({
    text: async () => ({
      title: "Seven-Lesson English Pre-Migration Course",
      description: "Verifies pre-0212 narration readiness never falsely reports Ready.",
      category: "Health",
      difficulty: "Beginner",
      safetyDisclaimer: "Educational guidance only.",
      modules: [
        {
          title: "Module 1: Foundations",
          summary: "Core lessons 1-4.",
          lessons: sevenLessons.slice(0, 4),
        },
        {
          title: "Module 2: Practice",
          summary: "Core lessons 5-7.",
          lessons: sevenLessons.slice(4, 7),
        },
      ],
      finalExam: [
        {
          topicTag: "Core",
          prompt: "How many lessons?",
          options: ["Seven", "Zero"],
          correctIndex: 0,
          explanation: "There are seven lessons.",
        },
        {
          topicTag: "Core",
          prompt: "Which lesson starts the course?",
          options: ["Lesson 1", "Lesson 7"],
          correctIndex: 0,
          explanation: "Lesson 1 starts the course.",
        },
        {
          topicTag: "Core",
          prompt: "What language is this course in?",
          options: ["English", "None"],
          correctIndex: 0,
          explanation: "This course is in English.",
        },
      ],
    }),
    image: async () => ({ url: "/v1/learn/media/stub-img", providerUsed: "fixture" }),
    tts: async () => null, // Mock voice provider returns no audio
  });

  // Admin switch is ON by default, even for a client requesting text-only generation.
  const genRes = await req(creator, "/v1/learn/courses/generate", "POST", {
    topic: "English hygiene basics",
    language: "English",
    depth: "standard",
    includeImages: false,
    includeAudio: false,
    wait: true,
  });
  assert.equal(genRes.status, 201);
  const genData = await json(genRes);
  const courseId = String(genData.courseId);

  // Must NOT falsely report Ready / 100% / completed when 0 audio files exist
  assert.notEqual(genData.job.status, "completed");
  assert.notEqual(genData.job.stage, "ready");
  assert.ok(
    genData.job.progressPct < 100,
    `Expected progressPct < 100, got ${genData.job.progressPct} (stage=${genData.job.stage}, error=${genData.job.errorMessage})`,
  );
  assert.equal(genData.narration.status, "setup_pending");
  assert.equal(genData.narration.phase, "setup_pending");
  assert.equal(genData.narration.setupPending, true);
  assert.equal(genData.narration.totalLessons, 7);
  assert.equal(genData.narration.readyLessons, 0);
  assert.equal(genData.narration.canOpenCourse, false);

  // Status endpoint also reports setup_pending
  const statusRes = await req(creator, `/v1/learn/courses/${courseId}/status`);
  assert.equal(statusRes.status, 200);
  const statusData = await json(statusRes);
  assert.equal(statusData.narration.phase, "setup_pending");
  assert.equal(statusData.narration.canOpenCourse, false);

  // Direct link is blocked with 409 narration_incomplete + setup_pending
  const directRes = await req(creator, `/v1/learn/courses/${courseId}`);
  assert.equal(directRes.status, 409);
  const directData = await json(directRes);
  assert.equal(directData.error, "narration_incomplete");
  assert.equal(directData.narration.phase, "setup_pending");
  assert.equal(directData.narration.setupPending, true);

  // My Courses list does not falsely report ready_to_play
  const listRes = await req(creator, "/v1/learn/courses");
  assert.equal(listRes.status, 200);
  const listData = await json(listRes);
  const listed = (listData.created as any[]).find((c) => c.id === courseId);
  assert.ok(listed);
  assert.equal(listed.narration.phase, "setup_pending");
  assert.equal(listed.narration.canOpenCourse, false);

  // Retry endpoint must not crash with missing job_payload_json column
  const retryRes = await req(creator, `/v1/learn/courses/${courseId}/narration/retry`, "POST", { wait: true });
  assert.equal(retryRes.status, 200);
  const retryData = await json(retryRes);
  assert.equal(retryData.narration.phase, "setup_pending");
  assert.equal(retryData.narration.readyLessons, 0);

  // Already-published legacy course in pre-0212 DB must remain openable
  await client.execute({
    sql: `INSERT INTO learn_courses (id, creator_id, title, slug, prompt_topic, status, visibility)
          VALUES ('crs_premig_pub', 'premig_creator', 'Legacy Published Course', 'legacy-pub-premig', 'Legacy', 'published', 'public')`,
    args: [],
  });
  await client.execute({
    sql: `INSERT INTO learn_modules (id, course_id, title, summary, order_index)
          VALUES ('mod_premig_pub', 'crs_premig_pub', 'Mod 1', 'Summary', 0)`,
    args: [],
  });
  await client.execute({
    sql: `INSERT INTO learn_lessons (id, module_id, course_id, title, order_index, lesson_type, content_json, audio_script)
          VALUES ('les_premig_pub', 'mod_premig_pub', 'crs_premig_pub', 'Lesson 1', 0, 'slides', '{"slides":[],"studyNotes":"Notes","poll":null}', 'Legacy script')`,
    args: [],
  });
  const pubRes = await req(learner, "/v1/learn/courses/crs_premig_pub");
  assert.equal(pubRes.status, 200);
  const pubData = await json(pubRes);
  assert.equal(pubData.course.narration.canOpenCourse, true);

  // Turning Admin switch OFF lets text open while still reporting setup_pending (not falsely Ready)
  const offToggle = await req(admin.token, "/v1/admin/learn-settings", "PATCH", {
    requireCompleteNarration: false,
  });
  assert.equal(offToggle.status, 200);
  const offRes = await req(creator, `/v1/learn/courses/${courseId}`);
  assert.equal(offRes.status, 200);
  const offData = await json(offRes);
  assert.equal(offData.course.narration.phase, "setup_pending");
  assert.equal(offData.course.narration.canOpenCourse, true);
  assert.equal(offData.course.narration.readyLessons, 0);
});

test("Customer Learn defaults to English-only (text, quizzes, captions, narration) while Admin controls non-English and existing paid access stays intact", async (t) => {
  const db = await freshDatabase();
  const creator = await addUser(db, "en_creator", "customer");
  const buyer = await addUser(db, "en_buyer", "customer");
  clearMemoryMediaForTests();

  const observedTtsLangs: string[] = [];
  const observedPromptEnvelopes: string[] = [];
  process.env.AI_TTS_PRIMARY = "kokoro-onnx";
  setLearnAiTestOverrides({
    text: async (prompt) => {
      observedPromptEnvelopes.push(prompt);
      return makeSyntheticCourse("English", [
        "English spoken narration one.",
        "English spoken narration two.",
        "English spoken narration three.",
      ]);
    },
    image: async () => ({ url: "https://fixtures.peebee.test/learn/english.jpg", providerUsed: "fixture" }),
    tts: async ({ tier, lang }) => {
      observedTtsLangs.push(lang);
      return tier === "kokoro-onnx" ? { bytes: syntheticAudio(55), mimeType: "audio/mpeg" } : null;
    },
  });
  t.after(() => {
    setLearnAiTestOverrides(null);
    clearMemoryMediaForTests();
    delete process.env.AI_TTS_PRIMARY;
  });

  // 1) Public config exposes only English by default
  const cfgRes = await req(creator, "/v1/learn/config");
  assert.equal(cfgRes.status, 200);
  const cfgData = await json(cfgRes);
  assert.deepEqual(cfgData.supportedLanguages, ["English"]);

  // 2) Customer requesting Luganda (or writing Luganda keywords) still gets strictly English
  const genRes = await req(creator, "/v1/learn/courses/generate", "POST", {
    topic: "Okuyiga obusuubuzi mu Luganda",
    language: "Luganda",
    depth: "short",
    includeImages: false,
    includeAudio: true,
    wait: true,
  });
  assert.equal(genRes.status, 201);
  const { courseId } = await json(genRes);

  const courseRes = await req(creator, `/v1/learn/courses/${courseId}`);
  assert.equal(courseRes.status, 200);
  const course = (await json(courseRes)).course;
  assert.equal(course.language, "English");
  assert.ok(observedPromptEnvelopes.some((p) => p.includes('"language":"English"')));
  assert.ok(observedTtsLangs.length > 0 && observedTtsLangs.every((l) => l === "en"));
  for (const les of course.modules[0].lessons) {
    assert.equal(les.narrationLanguage, "en");
    assert.ok(les.transcriptText.includes("English spoken narration"));
    assert.ok(les.quiz.questions.length > 0);
  }

  // 3) Customer cannot PATCH course language to a disabled non-English language
  const patchLug = await req(creator, `/v1/learn/courses/${courseId}`, "PATCH", { language: "Luganda" });
  assert.equal(patchLug.status, 400);
  assert.equal((await json(patchLug)).error, "language_not_enabled");

  // 4) Previously paid non-English course remains accessible to its paying learner
  await db.execute({
    sql: `INSERT INTO learn_courses (id, creator_id, title, slug, prompt_topic, language, status, visibility, monetization_type, price_amount, origin_mode, review_status)
          VALUES ('crs_paid_lug', 'en_creator', 'Paid Luganda Course', 'paid-luganda-course', 'Luganda', 'Luganda', 'published', 'public', 'paid', 15000, 'provider', 'approved')`,
    args: [],
  });
  await db.execute({
    sql: `INSERT INTO learn_modules (id, course_id, title, summary, order_index)
          VALUES ('mod_paid_lug', 'crs_paid_lug', 'Module 1', 'Summary', 0)`,
    args: [],
  });
  await db.execute({
    sql: `INSERT INTO learn_lessons (id, module_id, course_id, title, order_index, lesson_type, content_json, audio_script)
          VALUES ('les_paid_lug', 'mod_paid_lug', 'crs_paid_lug', 'Essomo 1', 0, 'slides', '{"slides":[],"studyNotes":"Notes","poll":null}', 'Essomo')`,
    args: [],
  });
  await db.execute({
    sql: `INSERT OR IGNORE INTO learn_users (id, name, email, phone, role)
          VALUES ('en_buyer', 'English Buyer', 'buyer@test.local', '+256700000099', 'learner')`,
    args: [],
  });
  await db.execute({
    sql: `INSERT INTO learn_enrollments (id, user_id, course_id, progress_pct, has_paid_course, has_paid_certificate)
          VALUES ('enr_paid_lug', 'en_buyer', 'crs_paid_lug', 40, 1, 0)`,
    args: [],
  });

  const paidAccessRes = await req(buyer, "/v1/learn/courses/crs_paid_lug");
  assert.equal(paidAccessRes.status, 200);
  const paidCourse = (await json(paidAccessRes)).course;
  assert.equal(paidCourse.hasAccess, true);
  assert.equal(paidCourse.language, "Luganda");
});
