import test from "node:test";
import assert from "node:assert/strict";
import { addAdmin, addUser, anonymous, app, freshDatabase } from "../test-support/db.js";
import { resetSchemaCache } from "../lib/schema.js";
import { setLearnAiTestOverrides } from "./ai/index.js";
import { clearMemoryMediaForTests } from "./ai/media-store.js";

const json = async (r: Response) => (await r.json()) as any;

const req = (prefix: "/v1/learn" | "/api/learn", token: string | null, path: string, method = "GET", body?: unknown) =>
  app.request(`${prefix}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

test("Learn Studio returns 503 migration_pending when learn_* tables are missing", async (t) => {
  const db = await freshDatabase();
  t.after(() => {
    resetSchemaCache();
  });
  await db.execute("DROP TABLE learn_courses");
  resetSchemaCache();

  const cfgRes = await anonymous("/learn/config");
  assert.equal(cfgRes.status, 200);
  const cfg = await json(cfgRes);
  assert.equal(cfg.ready, false);

  const mktRes = await app.request("/api/learn/marketplace/courses");
  assert.equal(mktRes.status, 503);
  assert.equal((await json(mktRes)).error, "migration_pending");
});

test("Env vars swap AI providers cleanly and 4-tier TTS fallback + R2/cache + Luganda branch work", async (t) => {
  const db = await freshDatabase();
  const user = await addUser(db, "tts_creator", "customer", { phone: "+256772111222" });
  clearMemoryMediaForTests();

  const savedEnv = {
    AI_TEXT_PROVIDER: process.env.AI_TEXT_PROVIDER,
    AI_IMAGE_PROVIDER: process.env.AI_IMAGE_PROVIDER,
    AI_VIDEO_PROVIDER: process.env.AI_VIDEO_PROVIDER,
    AI_TTS_PRIMARY: process.env.AI_TTS_PRIMARY,
    AI_STT_PROVIDER: process.env.AI_STT_PROVIDER,
  };
  t.after(() => {
    setLearnAiTestOverrides(null);
    clearMemoryMediaForTests();
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  process.env.AI_TEXT_PROVIDER = "claude-sonnet";
  process.env.AI_IMAGE_PROVIDER = "openai-gpt-image";
  process.env.AI_VIDEO_PROVIDER = "wan-2.1";
  process.env.AI_TTS_PRIMARY = "kokoro-onnx";
  process.env.AI_STT_PROVIDER = "deepgram";

  const cfg = await json(await app.request("/api/learn/config"));
  assert.equal(cfg.providers.text, "claude-sonnet");
  assert.equal(cfg.providers.image, "openai-gpt-image");
  assert.equal(cfg.providers.video, "wan-2.1");
  assert.equal(cfg.providers.tts, "kokoro-onnx");
  assert.equal(cfg.providers.stt, "deepgram");

  // 1) Tier 1 Kokoro succeeds, second identical call hits cache
  let attempts: string[] = [];
  setLearnAiTestOverrides({
    tts: async ({ tier }) => {
      attempts.push(tier);
      if (tier === "kokoro-onnx") return { bytes: new Uint8Array([1, 2, 3, 4]), mimeType: "audio/wav" };
      return null;
    },
  });
  const t1 = await json(await req("/api/learn", user, "/tts/synthesize", "POST", { text: "Hello malaria learners", lang: "English" }));
  assert.equal(t1.providerUsed, "kokoro-onnx");
  assert.equal(t1.cached, false);
  assert.ok(t1.audioUrl);

  attempts = [];
  const t1Cached = await json(await req("/api/learn", user, "/tts/synthesize", "POST", { text: "Hello malaria learners", lang: "English" }));
  assert.equal(t1Cached.providerUsed, "kokoro-onnx");
  assert.equal(t1Cached.cached, true);
  assert.deepEqual(attempts, []);

  // Verify media URL serves cached bytes
  const mediaRes = await app.request(t1.audioUrl);
  assert.equal(mediaRes.status, 200);
  assert.equal((await mediaRes.arrayBuffer()).byteLength, 4);

  // 2) Tier 1 fails -> Tier 2 Kyutai Pocket TTS succeeds when voiceId provided
  attempts = [];
  setLearnAiTestOverrides({
    tts: async ({ tier }) => {
      attempts.push(tier);
      if (tier === "kyutai-pocket") return { bytes: new Uint8Array([5, 6, 7]), mimeType: "audio/wav" };
      return null;
    },
  });
  const t2 = await json(
    await req("/api/learn", user, "/tts/synthesize", "POST", {
      text: "Custom voice narration",
      lang: "English",
      voiceId: "/v1/learn/media/sample1",
    }),
  );
  assert.equal(t2.providerUsed, "kyutai-pocket");
  assert.equal(attempts[0], "kyutai-pocket");

  // 3) Tier 1 & Tier 2 fail -> Tier 3 Deepgram Aura-2 CF succeeds
  attempts = [];
  setLearnAiTestOverrides({
    tts: async ({ tier }) => {
      attempts.push(tier);
      if (tier === "deepgram-aura-cf") return { bytes: new Uint8Array([9, 8, 7]), mimeType: "audio/mpeg" };
      return null;
    },
  });
  const t3 = await json(await req("/api/learn", user, "/tts/synthesize", "POST", { text: "Cloud fallback narration", lang: "English" }));
  assert.equal(t3.providerUsed, "deepgram-aura-cf");
  assert.deepEqual(attempts, ["kokoro-onnx", "deepgram-aura-cf"]);

  // 4) All server tiers fail -> Tier 4 Browser Web Speech fallback
  attempts = [];
  setLearnAiTestOverrides({ tts: async ({ tier }) => { attempts.push(tier); return null; } });
  const t4 = await json(await req("/api/learn", user, "/tts/synthesize", "POST", { text: "Offline fallback", lang: "English" }));
  assert.equal(t4.providerUsed, "web-speech");
  assert.equal(t4.fallbackToBrowser, true);
  assert.equal(t4.audioUrl, null);

  // 5) Ugandan local language branch routes to Sunbird / MMS-TTS first
  attempts = [];
  setLearnAiTestOverrides({
    tts: async ({ tier }) => {
      attempts.push(tier);
      if (tier === "sunbird-ug") return { bytes: new Uint8Array([4, 4, 4]), mimeType: "audio/wav" };
      return null;
    },
  });
  const lug = await json(await req("/api/learn", user, "/tts/synthesize", "POST", { text: "Oli otya", lang: "Luganda" }));
  assert.equal(lug.providerUsed, "sunbird-ug");
  assert.equal(attempts[0], "sunbird-ug");
});

test("2-tier STT validates audio MIME types and supports Whisper + voice samples", async (t) => {
  const db = await freshDatabase();
  const user = await addUser(db, "stt_user");
  clearMemoryMediaForTests();
  t.after(() => {
    setLearnAiTestOverrides(null);
    clearMemoryMediaForTests();
  });

  setLearnAiTestOverrides({
    stt: async ({ provider }) => ({
      text: "Malaria prevention for community health workers",
      providerUsed: provider === "deepgram" ? "deepgram" : "whisper-cf",
      language: "English",
    }),
  });

  // Valid audio upload
  const goodForm = new FormData();
  goodForm.append("audio", new File([new Uint8Array([1, 2, 3, 4])], "note.webm", { type: "audio/webm" }));
  goodForm.append("lang", "English");
  const sttRes = await app.request("/api/learn/stt/transcribe", {
    method: "POST",
    headers: { Authorization: `Bearer ${user}` },
    body: goodForm,
  });
  assert.equal(sttRes.status, 200);
  const sttData = await json(sttRes);
  assert.equal(sttData.providerUsed, "whisper-cf");
  assert.match(sttData.text, /Malaria prevention/i);

  // Invalid MIME rejected
  const badForm = new FormData();
  badForm.append("audio", new File([new Uint8Array([1, 2])], "bad.txt", { type: "text/plain" }));
  const badRes = await app.request("/api/learn/stt/transcribe", {
    method: "POST",
    headers: { Authorization: `Bearer ${user}` },
    body: badForm,
  });
  assert.equal(badRes.status, 400);
  assert.equal((await json(badRes)).error, "unsupported_audio_type");

  // Voice sample upload + captioning
  const sampleForm = new FormData();
  sampleForm.append("audio", new File([new Uint8Array([7, 8, 9, 10])], "clone.wav", { type: "audio/wav" }));
  const sampleRes = await app.request("/v1/learn/users/me/voice-sample", {
    method: "POST",
    headers: { Authorization: `Bearer ${user}` },
    body: sampleForm,
  });
  assert.equal(sampleRes.status, 200);
  const sampleData = await json(sampleRes);
  assert.ok(sampleData.voiceSampleUrl.startsWith("/v1/learn/media/"));
  assert.match(sampleData.transcript, /Malaria/i);
  assert.equal((await app.request(sampleData.voiceSampleUrl)).status, 404);
  const ownerMedia = await app.request(sampleData.voiceSampleUrl, { headers: { Authorization: `Bearer ${user}` } });
  assert.equal(ownerMedia.status, 200);
  assert.equal(ownerMedia.headers.get("Cache-Control"), "private, no-store");
});

test("Full Malaria course flow: generate -> edit -> publish (no phone leak) -> checkout (85/15) -> play -> exam -> certificate -> payout", async (t) => {
  const db = await freshDatabase();
  const admin = await addAdmin(db);
  const creatorPhone = "+256772999888";
  const creatorToken = await addUser(db, "creator_1", "customer", { phone: creatorPhone });
  const buyerToken = await addUser(db, "buyer_1", "customer", { phone: "+256701888777" });
  clearMemoryMediaForTests();
  t.after(() => {
    setLearnAiTestOverrides(null);
    clearMemoryMediaForTests();
  });

  // Ensure admin controls fee % and pass threshold
  await admin.setOptions({
    learn_studio_platform_fee_pct: 15,
    learn_studio_pass_score_pct: 60,
    learn_studio_merit_score_pct: 75,
    learn_studio_distinction_score_pct: 90,
  });

  // Force deterministic local fallback + known image fixture + mocked server TTS
  const FIXTURE_IMAGE_URL = "https://fixtures.peebee.test/learn/malaria-prevention.jpg";
  process.env.AI_TEXT_PROVIDER = "mock";
  process.env.AI_TTS_PRIMARY = "kokoro-onnx";
  setLearnAiTestOverrides({
    image: async () => ({ url: FIXTURE_IMAGE_URL, providerUsed: "fixture-photo" }),
    tts: async ({ tier }) =>
      tier === "kokoro-onnx" ? { bytes: new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00, 0x00]), mimeType: "audio/mpeg" } : null,
  });
  t.after(() => {
    delete process.env.AI_TEXT_PROVIDER;
    delete process.env.AI_TTS_PRIMARY;
  });

  // 1) Activate Learn Provider role on the existing account and generate Malaria course via Provider Studio
  await db.execute({
    sql: `INSERT OR IGNORE INTO edu_schools (id, owner_id, name, slug, kind, streams, status)
          VALUES ('sch_malaria_1', 'creator_1', 'Community Health Academy', 'community-health-academy', 'academy', 'skills', 'active')`,
    args: [],
  });
  const bpRes = await req("/api/learn", creatorToken, "/studio/blueprint", "POST", {
    topic: "Malaria: causes, prevention, symptoms, and treatment",
    outcome: "Recognize malaria symptoms, apply prevention steps, and follow safe referral guidelines",
    audience: "Community health workers",
    language: "English",
    pace: "standard",
  });
  assert.equal(bpRes.status, 201);
  const courseId = (await json(bpRes)).courseId as string;

  const expRes = await req("/api/learn", creatorToken, `/studio/courses/${courseId}/expand`, "POST", {
    includeImages: true,
    includeAudio: true,
  });
  assert.equal(expRes.status, 200);

  // Check status endpoint on /v1/learn
  const statusRes = await json(await req("/v1/learn", creatorToken, `/courses/${courseId}/status`));
  assert.equal(statusRes.job.status, "completed");

  // Creator fetches full course (sees answer keys & safety disclaimer & clean audioScript)
  const ownerCourseRes = await json(await req("/api/learn", creatorToken, `/courses/${courseId}`));
  const ownerCourse = ownerCourseRes.course;
  assert.ok(ownerCourse.modules.length >= 3);
  assert.match(ownerCourse.safetyDisclaimer, /qualified medical professional/i);
  assert.ok(ownerCourse.finalExam.questions.length >= 10);
  const firstLesson = ownerCourse.modules[0].lessons[0];
  assert.ok(!/[#*`]/.test(firstLesson.audioScript), "audioScript must not contain markdown symbols");
  assert.equal(firstLesson.mediaUrl, FIXTURE_IMAGE_URL);
  assert.equal(ownerCourse.coverImageUrl, FIXTURE_IMAGE_URL);
  assert.ok(typeof firstLesson.quiz.questions[0].correctIndex === "number", "owner sees answer key");

  // 2) Edit title, confirm rights, review & publish as paid course (UGX 20,000) to marketplace
  await req("/api/learn", creatorToken, `/courses/${courseId}`, "PATCH", {
    title: "Malaria Prevention & Safe Treatment Mastery",
  });
  await req("/api/learn", creatorToken, `/studio/courses/${courseId}/about`, "PUT", {
    intendedOutcome: "Recognize malaria symptoms and apply safe prevention & referral protocols",
    rightsConfirmed: true,
  });
  await req("/api/learn", creatorToken, `/studio/courses/${courseId}/submit-review`, "POST", {});
  await req("/api/learn", admin.token, `/studio/courses/${courseId}/review`, "POST", {
    decision: "approved",
    reviewerName: "Dr. Reviewer",
  });
  const pubRes = await req("/api/learn", creatorToken, `/studio/courses/${courseId}/publish`, "POST", {
    visibility: "public",
    monetizationType: "paid",
    priceAmount: 20000,
  });
  assert.equal(pubRes.status, 200);
  const publishedCourse = (await json(pubRes)).course;
  assert.equal(publishedCourse.status, "published");
  assert.equal(publishedCourse.visibility, "public");

  // 3) Public marketplace search & anonymous slug landing must NEVER leak creator phone/email
  const mktRes = await app.request("/api/learn/marketplace/courses?q=Malaria&price=paid");
  assert.equal(mktRes.status, 200);
  const mktRaw = await mktRes.text();
  assert.ok(!mktRaw.includes(creatorPhone), "creator phone must never appear in marketplace payload");
  const mkt = JSON.parse(mktRaw);
  assert.equal(mkt.courses.length, 1);

  const slugRes = await app.request(`/api/learn/courses/by-slug/${encodeURIComponent(publishedCourse.slug)}`);
  assert.equal(slugRes.status, 200);
  const slugRaw = await slugRes.text();
  assert.ok(!slugRaw.includes(creatorPhone), "creator phone must never appear in public slug payload");

  // Unpaid buyer cannot access lesson or quiz answers
  const unpaidDetail = await json(await req("/api/learn", buyerToken, `/courses/${courseId}`));
  assert.equal(unpaidDetail.course.hasAccess, false);
  assert.equal(unpaidDetail.course.finalExam.questions.length, 0);

  // 4) External client references cannot settle payments; use a funded wallet.
  const forged = await req("/api/learn", buyerToken, "/checkout", "POST", {
    courseId, purchaseKind: "course", paymentMethod: "mobile_money", phoneNumber: "0772123456", paymentRef: "unverified_malaria",
  });
  assert.equal(forged.status, 409);
  assert.equal((await json(forged)).error, "verified_checkout_required");
  await db.execute("UPDATE users SET wallet_balance = 40000 WHERE id = 'buyer_1'");
  const payRes = await req("/api/learn", buyerToken, "/checkout", "POST", {
    courseId,
    purchaseKind: "course",
    paymentMethod: "wallet",
    paymentRef: "pay_malaria_001",
  });
  assert.equal(payRes.status, 200);
  const payData = await json(payRes);
  assert.equal(payData.grossAmount, 20000);
  assert.equal(payData.platformFee, 3000);
  assert.equal(payData.creatorNet, 17000);
  assert.equal(payData.mobileNetwork, null);
  const outsider = await addUser(db, "payment_replay_outsider");
  const stolen = await req("/api/learn", outsider, "/checkout", "POST", {
    courseId, purchaseKind: "course", paymentMethod: "wallet", paymentRef: "pay_malaria_001",
  });
  assert.equal(stolen.status, 409);
  assert.equal((await json(stolen)).error, "payment_reference_conflict");

  // Idempotent replay does not double-credit
  const payReplay = await json(
    await req("/api/learn", buyerToken, "/checkout", "POST", {
      courseId,
      purchaseKind: "course",
      paymentMethod: "wallet",
      paymentRef: "pay_malaria_001",
    }),
  );
  assert.equal(payReplay.transactionId, payData.transactionId);

  // Duplicate purchase with a NEW paymentRef is blocked (409 already_purchased) — no double charge or credit
  const dupPayRes = await req("/api/learn", buyerToken, "/checkout", "POST", {
    courseId,
    purchaseKind: "course",
    paymentMethod: "wallet",
    paymentRef: "pay_malaria_002_dup",
  });
  assert.equal(dupPayRes.status, 409);
  assert.equal((await json(dupPayRes)).error, "already_purchased");

  // Exactly one entitlement in My Courses for the buyer
  const myCourses = await json(await req("/api/learn", buyerToken, "/courses"));
  const matchingEnrolled = (myCourses.enrolled as any[]).filter((c) => c.id === courseId);
  assert.equal(matchingEnrolled.length, 1);

  // Enrolled buyer sees lessons & questions, WITHOUT correctIndex and WITHOUT creator phone
  const buyerCourseRes = await req("/api/learn", buyerToken, `/courses/${courseId}`);
  assert.equal(buyerCourseRes.status, 200);
  const buyerCourseRaw = await buyerCourseRes.text();
  assert.ok(!buyerCourseRaw.includes(creatorPhone), "creator phone must never appear in enrolled course payload");
  const buyerCourse = JSON.parse(buyerCourseRaw).course;
  assert.equal(buyerCourse.hasAccess, true);
  assert.equal(buyerCourse.finalExam.questions[0].correctIndex, undefined, "answer key must be stripped for learners");
  for (const module of buyerCourse.modules) for (const lesson of module.lessons) for (const q of lesson.quiz?.questions ?? []) {
    assert.equal(q.correctIndex, undefined, "approved lesson snapshot must not leak answer keys");
    assert.equal(q.explanation, undefined);
  }

  // 5) Buyer completes all lessons & votes in poll
  for (const mod of buyerCourse.modules) {
    for (const les of mod.lessons) {
      const cRes = await req("/api/learn", buyerToken, `/lessons/${les.id}/complete`, "POST", {
        pollResponse: les.content.poll?.options?.[0],
        reflectionResponse: "I will drain stagnant puddles weekly.",
      });
      assert.equal(cRes.status, 200);
    }
  }

  // 6) Buyer submits failing final exam first -> Fail + weakAreas + no certificate
  const wrongAnswers: Record<string, number> = {};
  for (const q of ownerCourse.finalExam.questions) {
    wrongAnswers[q.id] = (q.correctIndex + 1) % q.options.length;
  }
  const failRes = await json(
    await req("/api/learn", buyerToken, `/assessments/${ownerCourse.finalExam.id}/submit`, "POST", {
      answers: wrongAnswers,
    }),
  );
  assert.equal(failRes.rating, "Fail");
  assert.equal(failRes.passed, false);
  assert.equal(failRes.certificate, null);
  assert.ok(failRes.weakAreas.length > 0);
  assert.ok(failRes.feedback.every((q: any) => q.correctIndex === -1), "formal failure feedback must not reveal answers");
  const firstReviewedQuestion = ownerCourse.finalExam.questions[0];
  // A draft-side edit must not change grading against the immutable published exam.
  await db.execute({ sql: "UPDATE learn_questions SET correct_index=? WHERE id=?", args: [(firstReviewedQuestion.correctIndex + 1) % firstReviewedQuestion.options.length, firstReviewedQuestion.id] });

  // 7) Buyer submits all correct answers -> Distinction + Certificate issued!
  const rightAnswers: Record<string, number> = {};
  for (const q of ownerCourse.finalExam.questions) {
    rightAnswers[q.id] = q.correctIndex;
  }
  const passRes = await json(
    await req("/api/learn", buyerToken, `/assessments/${ownerCourse.finalExam.id}/submit`, "POST", {
      answers: rightAnswers,
    }),
  );
  assert.equal(passRes.scorePct, 100);
  assert.equal(passRes.rating, "Distinction");
  assert.equal(passRes.passed, true);
  assert.ok(passRes.certificate);
  const code = passRes.certificate.verificationCode as string;
  assert.match(code, /^PB-LRN-/);

  // Public certificate verification (signed out)
  const verifyRes = await app.request(`/api/learn/certificates/${encodeURIComponent(code)}`);
  assert.equal(verifyRes.status, 200);
  const verifyJson = await json(verifyRes);
  assert.equal(verifyJson.certificate.rating, "Distinction");
  assert.equal(verifyJson.certificate.scorePct, 100);

  const svgRes = await app.request(`/api/learn/certificates/${encodeURIComponent(code)}/svg`);
  assert.equal(svgRes.status, 200);
  assert.match(svgRes.headers.get("content-type") || "", /image\/svg\+xml/);
  const svgText = await svgRes.text();
  assert.ok(svgText.includes(code));

  // 8) Creator earnings dashboard & payout request
  const earnings = await json(await req("/api/learn", creatorToken, "/creator/earnings"));
  assert.equal(earnings.wallet.availableBalance, 17000);
  assert.equal(earnings.wallet.totalEarned, 17000);
  assert.equal(earnings.transactions.length, 1);

  const payoutRes = await req("/api/learn", creatorToken, "/creator/payouts", "POST", {
    amount: 12000,
    destinationType: "mobile_money",
    destinationAccount: "0772999888",
  });
  assert.equal(payoutRes.status, 201);
  const payoutData = await json(payoutRes);
  assert.equal(payoutData.wallet.availableBalance, 5000);
  assert.equal(payoutData.wallet.pendingBalance, 12000);
});

test("Pay-per-certificate course stays free to study and issues certificate after checkout", async (t) => {
  const db = await freshDatabase();
  const creatorToken = await addUser(db, "cert_creator");
  const learnerToken = await addUser(db, "cert_learner");
  clearMemoryMediaForTests();
  process.env.AI_TEXT_PROVIDER = "mock";
  process.env.AI_IMAGE_PROVIDER = "disabled";
  process.env.AI_TTS_PRIMARY = "web-speech";
  t.after(() => {
    clearMemoryMediaForTests();
    delete process.env.AI_TEXT_PROVIDER;
    delete process.env.AI_IMAGE_PROVIDER;
    delete process.env.AI_TTS_PRIMARY;
  });

  const admin = await addAdmin(db, "cert_admin");
  await db.execute({
    sql: `INSERT OR IGNORE INTO edu_schools (id, owner_id, name, slug, kind, streams, status)
          VALUES ('sch_cert_1', 'cert_creator', 'Bookkeeping Academy', 'bookkeeping-academy', 'academy', 'skills', 'active')`,
    args: [],
  });
  const bpData = await json(
    await req("/v1/learn", creatorToken, "/studio/blueprint", "POST", {
      topic: "Small shop bookkeeping",
      outcome: "Maintain an accurate daily cash book and reconcile shop balances",
      pace: "short",
    }),
  );
  const courseId = bpData.courseId as string;
  await req("/v1/learn", creatorToken, `/studio/courses/${courseId}/expand`, "POST", {
    includeImages: false,
    includeAudio: false,
  });
  await req("/v1/learn", creatorToken, `/studio/courses/${courseId}/about`, "PUT", {
    intendedOutcome: "Maintain an accurate daily cash book and reconcile shop balances",
    rightsConfirmed: true,
  });
  await req("/v1/learn", creatorToken, `/studio/courses/${courseId}/submit-review`, "POST", {});
  await req("/v1/learn", admin.token, `/studio/courses/${courseId}/review`, "POST", {
    decision: "approved",
    reviewerName: "Bookkeeping Reviewer",
  });
  await req("/v1/learn", creatorToken, `/studio/courses/${courseId}/publish`, "POST", {
    visibility: "public",
    monetizationType: "certificate_paid",
    certificatePriceAmount: 10000,
  });

  const ownerCourse = (await json(await req("/v1/learn", creatorToken, `/courses/${courseId}`))).course;
  const enrollRes = await req("/v1/learn", learnerToken, `/courses/${courseId}/enroll`, "POST", {});
  assert.equal(enrollRes.status, 200);

  const answers: Record<string, number> = {};
  for (const q of ownerCourse.finalExam.questions) answers[q.id] = q.correctIndex;

  const examRes = await json(
    await req("/v1/learn", learnerToken, `/assessments/${ownerCourse.finalExam.id}/submit`, "POST", { answers }),
  );
  assert.equal(examRes.passed, true);
  assert.equal(examRes.certificate, null);
  assert.equal(examRes.requiresCertificateCheckout, true);
  assert.equal(examRes.certificatePriceAmount, 10000);

  await db.execute("UPDATE users SET wallet_balance = 20000 WHERE id = 'cert_learner'");
  const payCert = await json(
    await req("/v1/learn", learnerToken, "/checkout", "POST", {
      courseId,
      purchaseKind: "certificate",
      paymentMethod: "wallet",
      paymentRef: "pay_cert_001",
    }),
  );
  assert.equal(payCert.ok, true);
  assert.equal(payCert.creatorNet, 8500);
  assert.ok(payCert.certificate?.verificationCode);
});

test("Course generation handles no-photo case deterministically without failing or injecting retired SVG placeholders", async (t) => {
  const db = await freshDatabase();
  const creatorToken = await addUser(db, "nophoto_creator");
  clearMemoryMediaForTests();
  process.env.AI_TEXT_PROVIDER = "mock";
  process.env.AI_IMAGE_PROVIDER = "disabled";
  process.env.AI_TTS_PRIMARY = "kokoro-onnx";
  setLearnAiTestOverrides({
    tts: async ({ tier }) =>
      tier === "kokoro-onnx" ? { bytes: new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00, 0x00]), mimeType: "audio/mpeg" } : null,
  });
  t.after(() => {
    setLearnAiTestOverrides(null);
    clearMemoryMediaForTests();
    delete process.env.AI_TEXT_PROVIDER;
    delete process.env.AI_IMAGE_PROVIDER;
    delete process.env.AI_TTS_PRIMARY;
  });

  const genRes = await req("/v1/learn", creatorToken, "/courses/generate", "POST", {
    topic: "Clean drinking water habits",
    language: "English",
    depth: "short",
    includeImages: true,
    includeAudio: true,
    wait: true,
  });
  assert.equal(genRes.status, 201);
  const genData = await json(genRes);
  assert.equal(genData.job.status, "completed");

  const detailRes = await req("/v1/learn", creatorToken, `/courses/${genData.courseId}`);
  assert.equal(detailRes.status, 200);
  const course = (await json(detailRes)).course;
  assert.equal(course.coverImageUrl, null);
  assert.ok(course.modules.length >= 1);
  assert.equal(course.modules[0].lessons[0].mediaUrl, null);
  assert.equal(course.narration.phase, "ready_to_play");
  assert.equal(course.narration.canOpenCourse, true);
});

test("Free AI courses never award or sell certificates; deep_paid AI courses do", async (t) => {
  const db = await freshDatabase();
  const creatorToken = await addUser(db, "freecert_creator");
  const learnerToken = await addUser(db, "freecert_learner");
  clearMemoryMediaForTests();
  process.env.AI_TEXT_PROVIDER = "mock";
  process.env.AI_IMAGE_PROVIDER = "disabled";
  process.env.AI_TTS_PRIMARY = "kokoro-onnx";
  setLearnAiTestOverrides({
    tts: async ({ tier }) =>
      tier === "kokoro-onnx" ? { bytes: new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00, 0x00]), mimeType: "audio/mpeg" } : null,
  });
  t.after(() => {
    setLearnAiTestOverrides(null);
    clearMemoryMediaForTests();
    delete process.env.AI_TEXT_PROVIDER;
    delete process.env.AI_IMAGE_PROVIDER;
    delete process.env.AI_TTS_PRIMARY;
  });

  // 1. Free/quick AI course
  const freeGen = await json(
    await req("/v1/learn", creatorToken, "/courses/generate", "POST", {
      topic: "Solar lantern maintenance basics",
      language: "English",
      depth: "short",
      learnerMode: "quick",
      includeImages: false,
      includeAudio: false,
      wait: true,
    }),
  );
  const freeCourseId = freeGen.courseId as string;
  const freeCourse = (await json(await req("/v1/learn", creatorToken, `/courses/${freeCourseId}`))).course;
  assert.equal(freeCourse.certificateEligible, false);
  assert.equal(freeCourse.canClaimCertificate, false);
  assert.equal(freeCourse.certificate, null);

  // Even the owner passing the final check gets no certificate
  if (freeCourse.finalExam) {
    const qRows = await db.execute({
      sql: "SELECT id, correct_index FROM learn_questions WHERE assessment_id = ?",
      args: [freeCourse.finalExam.id],
    });
    const freeAnswers: Record<string, number> = {};
    for (const r of qRows.rows) freeAnswers[String(r.id)] = Number(r.correct_index);
    const freeExamRes = await json(
      await req("/v1/learn", creatorToken, `/assessments/${freeCourse.finalExam.id}/submit`, "POST", {
        answers: freeAnswers,
      }),
    );
    assert.equal(freeExamRes.passed, true);
    assert.equal(freeExamRes.certificateEligible, false);
    assert.equal(freeExamRes.certificate, null);
    assert.equal(freeExamRes.requiresCertificateCheckout, false);
  }
  const certRows = await db.execute({
    sql: "SELECT COUNT(*) AS cnt FROM learn_certificates WHERE course_id = ?",
    args: [freeCourseId],
  });
  assert.equal(Number(certRows.rows[0]?.cnt ?? 0), 0);

  // 2. Attempting to buy a certificate on a free course returns 400 certificate_not_available
  await db.execute({
    sql: "UPDATE learn_courses SET status = 'published', visibility = 'public' WHERE id = ?",
    args: [freeCourseId],
  });
  await db.execute("UPDATE users SET wallet_balance = 50000 WHERE id = 'freecert_learner'");
  const buyFreeCertRes = await req("/v1/learn", learnerToken, "/checkout", "POST", {
    courseId: freeCourseId,
    purchaseKind: "certificate",
    paymentMethod: "wallet",
    paymentRef: "pay_free_cert_reject",
  });
  assert.equal(buyFreeCertRes.status, 400);
  const buyFreeCertBody = await json(buyFreeCertRes);
  assert.equal(buyFreeCertBody.error, "certificate_not_available");

  // 3. A course generated under a paid Deep Learn pass (learnerMode: "deep_paid") IS certificate-eligible
  await db.execute({
    sql: "UPDATE learn_generation_jobs SET job_payload_json = ? WHERE course_id = ?",
    args: [JSON.stringify({ learnerMode: "deep_paid", paidViaDeepPass: true, awardCertificate: true }), freeCourseId],
  });
  const paidAiCourse = (await json(await req("/v1/learn", creatorToken, `/courses/${freeCourseId}`))).course;
  assert.equal(paidAiCourse.certificateEligible, true);
  if (paidAiCourse.finalExam) {
    const qRows = await db.execute({
      sql: "SELECT id, correct_index FROM learn_questions WHERE assessment_id = ?",
      args: [paidAiCourse.finalExam.id],
    });
    const paidAnswers: Record<string, number> = {};
    for (const r of qRows.rows) paidAnswers[String(r.id)] = Number(r.correct_index);
    const paidExamRes = await json(
      await req("/v1/learn", creatorToken, `/assessments/${paidAiCourse.finalExam.id}/submit`, "POST", {
        answers: paidAnswers,
      }),
    );
    assert.equal(paidExamRes.passed, true);
    assert.equal(paidExamRes.certificateEligible, true);
    assert.ok(paidExamRes.certificate?.verificationCode);
  }
});
