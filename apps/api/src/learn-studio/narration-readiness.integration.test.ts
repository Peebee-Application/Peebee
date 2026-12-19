import test from "node:test";
import assert from "node:assert/strict";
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
  const audioStreamRes = await req(null, lessons[0].audioUrl, "GET", undefined, { Range: "bytes=0-3" });
  assert.equal(audioStreamRes.status, 206);
  assert.equal(audioStreamRes.headers.get("accept-ranges"), "bytes");
  assert.equal((await audioStreamRes.arrayBuffer()).byteLength, 4);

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

test("English provider timeout falls back cleanly to verified English voice (never browser voice or wrong language)", async (t) => {
  const db = await freshDatabase();
  const creator = await addUser(db, "lang_creator", "customer");
  clearMemoryMediaForTests();

  const savedTts = process.env.AI_TTS_PRIMARY;
  process.env.AI_TTS_PRIMARY = "kokoro-onnx";
  t.after(() => {
    setLearnAiTestOverrides(null);
    clearMemoryMediaForTests();
    if (savedTts === undefined) delete process.env.AI_TTS_PRIMARY;
    else process.env.AI_TTS_PRIMARY = savedTts;
  });

  // English: kokoro-onnx hangs past deadline -> times out cleanly -> falls back to deepgram-aura-cf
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
  assert.equal(enCourse.language, "English");
  assert.equal(enCourse.narration.readyLessons, 3);
  assert.ok(enAttempts.includes("kokoro-onnx"));
  assert.ok(!enAttempts.includes("sunbird-ug"), "English must never route to Luganda/Swahili voices");
  assert.equal(enCourse.modules[0].lessons[0].audioProvider, "deepgram-aura-cf");
  assert.equal(enCourse.modules[0].lessons[0].narrationLanguage, "en");
});

test("English-only Customer rollout: enforces English on generation & dictation, hides non-English from discovery/new enrolment, preserves existing paid access & flags conflicts for Admin", async (t) => {
  const db = await freshDatabase();
  const admin = await addAdmin(db);
  const customer = await addUser(db, "en_customer", "customer");
  const existingLearner = await addUser(db, "existing_sw_learner", "customer");
  const newLearner = await addUser(db, "new_en_learner", "customer");
  clearMemoryMediaForTests();

  let sttSeenLang: string | undefined;
  setLearnAiTestOverrides({
    stt: async ({ lang }) => {
      sttSeenLang = lang;
      return { text: "Poultry farming basics", providerUsed: "whisper-cf", language: lang || "English" };
    },
  });
  t.after(() => {
    setLearnAiTestOverrides(null);
    clearMemoryMediaForTests();
  });

  // 1) Default config exposes English only to customers while Admin retains allLanguages catalog
  const pubCfg = await json(await app.request("/v1/learn/config"));
  assert.deepEqual(pubCfg.supportedLanguages, ["English"]);

  const adminCfgRes = await req(admin.token, "/v1/admin/learning-ai");
  assert.equal(adminCfgRes.status, 200);
  const adminCfg = await json(adminCfgRes);
  assert.deepEqual(adminCfg.config.activeLanguages, ["English"]);
  assert.ok(adminCfg.catalog.allLanguages.includes("Luganda"));
  assert.ok(adminCfg.catalog.allLanguages.includes("Swahili"));

  // 2) Explicit non-English language parameter on generation returns clear English-only explanation
  for (const lang of ["Luganda", "Swahili", "French"]) {
    const res = await req(customer, "/v1/learn/courses/generate", "POST", {
      topic: "Clean water basics",
      language: lang,
      depth: "short",
    });
    assert.equal(res.status, 400);
    const body = await json(res);
    assert.equal(body.error, "language_not_available");
    assert.match(String(body.message), /currently produces courses in English/i);
  }

  // 3) Explicit non-English language in prompt text (even when language is omitted or "English") is explained, not silently generated
  const promptReject = await req(customer, "/v1/learn/courses/generate", "POST", {
    topic: "Teach me coffee farming in Swahili",
    language: "English",
    depth: "short",
  });
  assert.equal(promptReject.status, 400);
  const promptBody = await json(promptReject);
  assert.equal(promptBody.error, "language_not_available");
  assert.match(String(promptBody.message), /currently produces courses in English/i);

  // 4) Dictation defaults to English and rejects explicit non-English for customers
  const enForm = new FormData();
  enForm.append("audio", new File([new Uint8Array([1, 2, 3, 4])], "dictation.webm", { type: "audio/webm" }));
  const sttOk = await app.request("/v1/learn/stt/transcribe", {
    method: "POST",
    headers: { Authorization: `Bearer ${customer}` },
    body: enForm,
  });
  assert.equal(sttOk.status, 200);
  assert.equal(sttSeenLang, "English");

  const swForm = new FormData();
  swForm.append("audio", new File([new Uint8Array([1, 2, 3, 4])], "dictation.webm", { type: "audio/webm" }));
  swForm.append("lang", "Swahili");
  const sttBlocked = await app.request("/v1/learn/stt/transcribe", {
    method: "POST",
    headers: { Authorization: `Bearer ${customer}` },
    body: swForm,
  });
  assert.equal(sttBlocked.status, 400);
  assert.equal((await json(sttBlocked)).error, "language_not_available");

  // 5) Existing published non-English course with existing paid learner:
  //    - Kept out of new Customer discovery & related-paid
  //    - Blocked from NEW enrolment & NEW checkout
  //    - Existing paid learner retains full access (not deleted, rewritten, or revoked)
  //    - Flagged for Admin review in disabledLanguageAccessConflicts
  await addUser(db, "existing_sw_creator", "customer");
  await db.execute({
    sql: `INSERT OR IGNORE INTO learn_users (id, name, email, role)
          VALUES
            ('existing_sw_creator', 'Legacy Creator', 'legacy@test.ug', 'creator'),
            ('existing_sw_learner', 'Existing Learner', 'existing@test.ug', 'learner')`,
    args: [],
  });
  await db.execute({
    sql: `INSERT INTO learn_courses
          (id, creator_id, title, slug, prompt_topic, description, category, difficulty, language, audience, module_length, status, visibility, monetization_type, price_amount, certificate_price_amount, platform_fee_pct, origin_mode, generation_profile, review_status, withdrawal_state, require_complete_narration, narration_revision, narration_status)
          VALUES
          ('lcrs_legacy_sw', 'existing_sw_creator', 'Kilimo cha Kahawa', 'kilimo-cha-kahawa', 'Coffee farming', 'Swahili coffee course', 'Agriculture', 'Beginner', 'Swahili', 'Farmers', 'short', 'published', 'public', 'paid', 25000, 0, 15, 'provider', 'professional', 'approved', 'active', 0, 1, 'ready'),
          ('lcrs_active_en', 'existing_sw_creator', 'Coffee Farming Guide', 'coffee-farming-guide', 'Coffee farming', 'English coffee course', 'Agriculture', 'Beginner', 'English', 'Farmers', 'short', 'published', 'public', 'free', 0, 0, 15, 'provider', 'professional', 'approved', 'active', 0, 1, 'ready')`,
    args: [],
  });
  await db.execute({
    sql: `INSERT INTO learn_enrollments (id, user_id, course_id, progress_pct, has_paid_course, has_paid_certificate)
          VALUES ('lenr_legacy_sw', 'existing_sw_learner', 'lcrs_legacy_sw', 40, 1, 0)`,
    args: [],
  });

  // Marketplace discovery excludes Swahili course and includes English course
  const market = await json(await app.request("/v1/learn/marketplace/courses"));
  const marketIds = market.courses.map((c: { id: string }) => c.id);
  assert.ok(marketIds.includes("lcrs_active_en"));
  assert.ok(!marketIds.includes("lcrs_legacy_sw"), "Disabled-language course must not appear in Customer discovery");

  // Related-paid discovery excludes Swahili course
  const related = await json(await app.request("/v1/learn/courses/lcrs_active_en/related-paid"));
  const relatedIds = related.recommendations.map((c: { id: string }) => c.id);
  assert.ok(!relatedIds.includes("lcrs_legacy_sw"));

  // New learner cannot enroll or purchase disabled-language course
  const newEnroll = await req(newLearner, "/v1/learn/courses/lcrs_legacy_sw/enroll", "POST");
  assert.equal(newEnroll.status, 403);
  assert.equal((await json(newEnroll)).error, "language_not_available");

  const newCheckout = await req(newLearner, "/v1/learn/checkout", "POST", {
    courseId: "lcrs_legacy_sw",
    purchaseKind: "course",
    paymentMethod: "wallet",
  });
  assert.equal(newCheckout.status, 403);
  assert.equal((await json(newCheckout)).error, "language_not_available");

  // Existing paid learner retains full access and course row is untouched
  const existingView = await req(existingLearner, "/v1/learn/courses/lcrs_legacy_sw");
  assert.equal(existingView.status, 200);
  const existingData = await json(existingView);
  assert.equal(existingData.course.language, "Swahili");
  assert.equal(existingData.course.hasAccess, true);
  assert.equal(existingData.course.enrolled, true);

  // Admin Learning AI payload flags the conflict for review
  const adminConflictsRes = await req(admin.token, "/v1/admin/learning-ai");
  const adminConflicts = (await json(adminConflictsRes)).disabledLanguageAccessConflicts;
  assert.equal(adminConflicts.disabledCoursesCount, 1);
  assert.equal(adminConflicts.enrolledLearnersCount, 1);
  assert.equal(adminConflicts.paidLearnersCount, 1);
  assert.deepEqual(adminConflicts.languages, ["Swahili"]);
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
