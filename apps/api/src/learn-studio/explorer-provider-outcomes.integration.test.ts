import assert from "node:assert/strict";
import test from "node:test";
import {zipSync,strToU8} from "fflate";
import app from "../app.js";
import { addAdmin, addUser, freshDatabase } from "../test-support/db.js";
import { setLearnAiTestOverrides } from "./ai/index.js";
import { clearMemoryMediaForTests } from "./ai/media-store.js";

async function req(
  token: string | null,
  path: string,
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" = "GET",
  body?: unknown,
) {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return app.request(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

async function json(res: Response) {
  return (await res.json()) as Record<string, any>;
}

async function makeLearnProvider(db: Awaited<ReturnType<typeof freshDatabase>>, userId: string, schoolId = "sch_test_1") {
  await db.execute({
    sql: `INSERT OR IGNORE INTO edu_schools (id, owner_id, name, slug, kind, streams, status)
          VALUES (?, ?, 'Peebee Test Academy', ?, 'academy', 'skills', 'active')`,
    args: [schoolId, userId, `academy-${schoolId}`],
  });
  return schoolId;
}

test("Slice A: Customer Explorer is private, free-shareable without checkout, cannot be sold even after Provider upgrade, and surfaces genuinely related paid courses", async (t) => {
  const db = await freshDatabase();
  const customerToken = await addUser(db, "cust_explorer_1", "customer");
  const friendToken = await addUser(db, "cust_friend_1", "customer");
  const providerToken = await addUser(db, "prov_1", "customer");
  const reviewerAdmin = await addAdmin(db, "rev_admin_1");
  const reviewerToken = reviewerAdmin.token;
  await makeLearnProvider(db, "prov_1", "sch_prov_1");

  process.env.AI_TEXT_PROVIDER = "mock";
  process.env.AI_IMAGE_PROVIDER = "svg-diagram";
  process.env.AI_TTS_PRIMARY = "web-speech";
  clearMemoryMediaForTests();
  t.after(() => {
    delete process.env.AI_TEXT_PROVIDER;
    delete process.env.AI_IMAGE_PROVIDER;
    delete process.env.AI_TTS_PRIMARY;
    setLearnAiTestOverrides(null);
    clearMemoryMediaForTests();
  });

  const narrationOff = await req(reviewerToken, "/v1/admin/learn-settings", "PATCH", {
    requireCompleteNarration: false,
  });
  assert.equal(narrationOff.status, 200);
  // 1. Customer generates an Explorer course (private by default, explorer mode)
  const genRes = await req(customerToken, "/v1/learn/courses/generate", "POST", {
    topic: "Small business bookkeeping and ledger reconciliation",
    audience: "Shop owner",
    depth: "short",
    includeImages: false,
    includeAudio: false,
    // Client tries to spoof flags — server must ignore and force explorer!
    originMode: "provider",
    generationProfile: "professional",
  });
  assert.equal(genRes.status, 201);
  const genData = await json(genRes);
  const explorerId = genData.courseId;
  assert.equal(genData.course.originMode, "explorer");
  assert.equal(genData.course.generationProfile, "explorer");
  assert.equal(genData.course.visibility, "private");
  assert.equal(genData.course.priceAmount, 0);

  // 2. Customer CANNOT set a paid price via PATCH API
  const sellAttempt = await req(customerToken, `/v1/learn/courses/${explorerId}`, "PATCH", {
    monetizationType: "paid",
    priceAmount: 45000,
    visibility: "public",
  });
  assert.equal(sellAttempt.status, 403);
  assert.equal((await json(sellAttempt)).error, "explorer_cannot_monetize");

  // 3. Explicit free sharing opens without checkout/payment
  const shareRes = await req(customerToken, `/v1/learn/courses/${explorerId}/share`, "POST", {
    channel: "peebee_friend",
    recipientUserId: "cust_friend_1",
    note: "Check out this free bookkeeping guide!",
  });
  assert.equal(shareRes.status, 200);
  const shareData = await json(shareRes);
  assert.equal(shareData.requiresPayment, false);

  const friendEnroll = await req(friendToken, `/v1/learn/courses/${explorerId}/enroll`, "POST");
  assert.equal(friendEnroll.status, 200);
  assert.equal((await json(friendEnroll)).enrolled, true);

  // 4. Upgrading the SAME customer account to Learn Provider does NOT make past explorations sellable!
  await makeLearnProvider(db, "cust_explorer_1", "sch_upgraded_1");
  const sellAfterUpgrade = await req(customerToken, `/v1/learn/courses/${explorerId}`, "PATCH", {
    monetizationType: "paid",
    priceAmount: 30000,
  });
  assert.equal(sellAfterUpgrade.status, 403);
  assert.equal((await json(sellAfterUpgrade)).error, "explorer_cannot_monetize");

  // 5. Customer (now Provider) CAN start a separate Professional draft from the same topic
  const branchRes = await req(customerToken, `/v1/learn/courses/${explorerId}/start-professional-draft`, "POST");
  assert.equal(branchRes.status, 201);
  const branchData = await json(branchRes);
  assert.notEqual(branchData.course.id, explorerId);
  assert.equal(branchData.course.originMode, "provider");
  assert.equal(branchData.course.generationProfile, "professional");
  assert.equal(branchData.course.sourceExplorationId, explorerId);
  assert.equal(branchData.course.visibility, "private");

  // 6. "Go deeper" discovery: no-match state returns clean empty array (no unrelated filler)
  const noMatchRes = await req(customerToken, `/v1/learn/courses/${explorerId}/related-paid`);
  assert.equal(noMatchRes.status, 200);
  assert.deepEqual((await json(noMatchRes)).recommendations, []);

  // 7. Create & publish an approved paid Provider course on bookkeeping -> appears in "Go deeper"!
  const bpRes = await req(providerToken, "/v1/learn/studio/blueprint", "POST", {
    topic: "Bookkeeping and ledger reconciliation for shops",
    outcome: "Reconcile a monthly cash ledger and explain every discrepancy accurately",
    audience: "Small business owners",
    level: "Intermediate",
    category: "Finance",
  });
  assert.equal(bpRes.status, 201);
  const paidCourseId = (await json(bpRes)).courseId;
  await req(providerToken, `/v1/learn/studio/courses/${paidCourseId}/expand`, "POST", { includeImages: false, includeAudio: false });
  await req(providerToken, `/v1/learn/studio/courses/${paidCourseId}/about`, "PUT", {
    intendedOutcome: "Reconcile a monthly cash ledger and explain every discrepancy accurately",
    rightsConfirmed: true,
  });
  await req(providerToken, `/v1/learn/studio/courses/${paidCourseId}/submit-review`, "POST", {});
  await req(reviewerToken, `/v1/learn/studio/courses/${paidCourseId}/review`, "POST", {
    decision: "approved",
    reviewerName: "CPA Sarah N.",
  });
  const pubRes = await req(providerToken, `/v1/learn/studio/courses/${paidCourseId}/publish`, "POST", {
    monetizationType: "paid",
    priceAmount: 65000,
    visibility: "public",
  });
  assert.equal(pubRes.status, 200);

  const matchRes = await req(customerToken, `/v1/learn/courses/${explorerId}/related-paid`);
  assert.equal(matchRes.status, 200);
  const recs = (await json(matchRes)).recommendations;
  assert.equal(recs.length, 1);
  assert.equal(recs[0].id, paidCourseId);
  assert.equal(recs[0].priceAmount, 65000);
  assert.equal(recs[0].hasFreePreview, true);
});

test("Slice B: Provider Studio subscription switch, Admin Professional parity, school-link integrity, retries, and revision isolation", async (t) => {
  const db = await freshDatabase();
  const admin = await addAdmin(db, "admin_b_1");
  const providerToken = await addUser(db, "prov_b_1", "customer");
  const regularCustomer = await addUser(db, "cust_b_1", "customer");
  const buyerToken = await addUser(db, "buyer_b_1", "customer");
  const schoolId = await makeLearnProvider(db, "prov_b_1", "sch_b_1");

  // Fund provider & buyer wallets
  await db.execute({ sql: "UPDATE users SET wallet_balance = 200000 WHERE id IN ('prov_b_1', 'buyer_b_1')", args: [] });

  process.env.AI_TEXT_PROVIDER = "mock";
  process.env.AI_IMAGE_PROVIDER = "svg-diagram";
  process.env.AI_TTS_PRIMARY = "web-speech";
  t.after(() => {
    delete process.env.AI_TEXT_PROVIDER;
    delete process.env.AI_IMAGE_PROVIDER;
    delete process.env.AI_TTS_PRIMARY;
  });

  // 1. Regular customer CANNOT call Provider Studio or Admin Studio
  const custStudio = await req(regularCustomer, "/v1/learn/studio/blueprint", "POST", {
    topic: "Accounting",
    outcome: "Close monthly books cleanly",
  });
  assert.equal(custStudio.status, 403);
  assert.equal((await json(custStudio)).error, "provider_role_required");

  // 2. With Provider Studio subscription requirement OFF (default), Provider can create blueprint
  const bpFree = await req(providerToken, "/v1/learn/studio/blueprint", "POST", {
    topic: "Cash flow forecasting",
    outcome: "Build a 12-week cash flow forecast for a growing business",
    destinationSchoolId: schoolId,
  });
  assert.equal(bpFree.status, 201);
  const courseId = (await json(bpFree)).courseId;

  // 3. Turn ON Provider Studio subscription requirement in Admin -> Provider gets 402 until subscribed, Admin NEVER gated!
  await req(admin.token, "/v1/admin/learning-ai", "PUT", {
    providerStudioSubscription: { required: true, priceUgx: 40000, durationDays: 30 },
  });

  const blockedRes = await req(providerToken, "/v1/learn/studio/blueprint", "POST", {
    topic: "Inventory control",
    outcome: "Reduce stockouts by 50% using reorder points",
  });
  assert.equal(blockedRes.status, 402);
  assert.equal((await json(blockedRes)).error, "studio_subscription_required");

  // Admin is NEVER gated by Provider Studio subscription and uses the exact same Professional engine!
  const adminGen = await req(admin.token, "/v1/admin/learn-studio/generate", "POST", {
    idempotencyKey: "admin-sched-job-001",
    jobKind: "scheduled",
    scheduleId: "sched_1",
    brief: {
      topic: "Solar installation sizing",
      outcome: "Size a 5kW off-grid solar inverter and battery bank accurately",
      destinationSchoolId: schoolId,
    },
  });
  assert.equal(adminGen.status, 201);
  const adminGenData = await json(adminGen);
  assert.equal(adminGenData.course.originMode, "admin");
  assert.equal(adminGenData.course.generationProfile, "professional");
  assert.equal(adminGenData.course.authorByline, "Course by Peebee");
  assert.equal(adminGenData.course.destinationSchoolId, schoolId);

  // Idempotent retry does NOT duplicate the course and preserves school link!
  const adminRetry = await req(admin.token, "/v1/admin/learn-studio/generate", "POST", {
    idempotencyKey: "admin-sched-job-001",
    jobKind: "scheduled",
    brief: {
      topic: "Solar installation sizing",
      outcome: "Size a 5kW off-grid solar inverter and battery bank accurately",
      destinationSchoolId: schoolId,
    },
  });
  assert.equal(adminRetry.status, 200);
  const retryData = await json(adminRetry);
  assert.equal(retryData.idempotentReplay, true);
  assert.equal(retryData.course.id, adminGenData.course.id);

  // Unavailable school fails/pauses cleanly (409 school_unavailable) instead of silently becoming standalone!
  const missingSchool = await req(admin.token, "/v1/admin/learn-studio/generate", "POST", {
    idempotencyKey: "admin-missing-school-002",
    jobKind: "batch_item",
    brief: {
      topic: "Poultry health",
      outcome: "Implement a biosecurity plan for a 500-bird farm",
      destinationSchoolId: "sch_nonexistent_999",
    },
  });
  assert.equal(missingSchool.status, 409);
  assert.equal((await json(missingSchool)).error, "school_unavailable");

  // 4. Provider subscribes via shared wallet checkout, expands, reviews, and publishes
  const subCheckout = await req(providerToken, "/v1/learn/studio/subscription/checkout", "POST", {
    paymentMethod: "wallet",
  });
  assert.equal(subCheckout.status, 201);

  await req(providerToken, `/v1/learn/studio/courses/${courseId}/expand`, "POST", { includeImages: false, includeAudio: false });
  await req(providerToken, `/v1/learn/studio/courses/${courseId}/about`, "PUT", {
    intendedOutcome: "Build a 12-week cash flow forecast",
    rightsConfirmed: true,
  });
  await req(providerToken, `/v1/learn/studio/courses/${courseId}/submit-review`, "POST", {});
  // Self-review must NEVER claim independent review!
  const selfRev = await req(providerToken, `/v1/learn/studio/courses/${courseId}/review`, "POST", {
    decision: "approved",
    reviewerName: "Provider Self",
  });
  assert.equal((await json(selfRev)).reviewerIsIndependent, false);

  const pub = await req(providerToken, `/v1/learn/studio/courses/${courseId}/publish`, "POST", {
    monetizationType: "paid",
    priceAmount: 50000,
    visibility: "public",
  });
  assert.equal(pub.status, 200);

  // Buyer purchases course
  const buy = await req(buyerToken, "/v1/learn/checkout", "POST", {
    courseId,
    purchaseKind: "course",
    paymentMethod: "wallet",
  });
  assert.equal(buy.status, 200);

  // 5. Editing the published course creates a private revision while buyer STILL sees the approved live edition!
  await req(providerToken, `/v1/learn/courses/${courseId}`, "PATCH", {
    title: "UNAPPROVED DRAFT TITLE v2",
  });
  const buyerView = await req(buyerToken, `/v1/learn/courses/${courseId}`);
  const buyerCourse = (await json(buyerView)).course;
  assert.notEqual(buyerCourse.title, "UNAPPROVED DRAFT TITLE v2");
  assert.equal(buyerCourse.hasAccess, true);

  // 6. Expiring Provider Studio subscription does NOT take published course offline or revoke buyer purchase!
  await db.execute({
    sql: "UPDATE learn_provider_studio_subscriptions SET expires_at = datetime('now', '-1 day') WHERE user_id = 'prov_b_1'",
    args: [],
  });
  const buyerAfterSubExpiry = await req(buyerToken, `/v1/learn/courses/${courseId}`);
  assert.equal(buyerAfterSubExpiry.status, 200);
  assert.equal((await json(buyerAfterSubExpiry)).course.hasAccess, true);
});

test("Slice C & D: Lesson assistant proposals, open-source vs premium image confirmation, rights/takedown, private feedback vs public reviews, Q&A inbox, chat access & minor safeguards", async (t) => {
  const db = await freshDatabase();
  const admin = await addAdmin(db, "admin_cd_1");
  const providerToken = await addUser(db, "prov_cd_1", "customer");
  const buyerToken = await addUser(db, "buyer_cd_1", "customer");
  const outsiderToken = await addUser(db, "outsider_cd_1", "customer");
  await makeLearnProvider(db, "prov_cd_1", "sch_cd_1");
  await db.execute({ sql: "UPDATE users SET wallet_balance = 200000 WHERE id = 'buyer_cd_1'", args: [] });

  process.env.AI_TEXT_PROVIDER = "mock";
  process.env.AI_IMAGE_PROVIDER = "svg-diagram";
  process.env.AI_TTS_PRIMARY = "web-speech";
  clearMemoryMediaForTests();
  t.after(() => {
    delete process.env.AI_TEXT_PROVIDER;
    delete process.env.AI_IMAGE_PROVIDER;
    delete process.env.AI_TTS_PRIMARY;
    clearMemoryMediaForTests();
  });

  // Reset business switches explicitly in this isolated fixture; previous test
  // enables subscription gating and the in-process settings cache may persist.
  const resetStudio=await req(admin.token,"/v1/admin/learning-ai","PUT",{providerStudioSubscription:{required:false,priceUgx:40000,durationDays:30}});
  assert.equal(resetStudio.status,200);
  await req(admin.token,"/v1/admin/learn-settings","PATCH",{requireCompleteNarration:false});
  // Setup published paid Professional course
  const bp = await req(providerToken, "/v1/learn/studio/blueprint", "POST", {
    topic: "Ledger reconciliation",
    outcome: "Reconcile a sample ledger and explain discrepancies",
  });
  const courseId = (await json(bp)).courseId;
  const exp = await req(providerToken, `/v1/learn/studio/courses/${courseId}/expand`, "POST", { includeImages: false, includeAudio: false });
  const expanded=await json(exp);
  assert.equal(exp.status,200,JSON.stringify(expanded));
  const lessonId = expanded.course.modules[0].lessons[0].id;

  // 1. Lesson assistant proposes changes without mutating draft; selective apply returns undoSnapshot
  const assist = await req(providerToken, `/v1/learn/studio/courses/${courseId}/lessons/${lessonId}/assist`, "POST", {
    action: "illustrative_chart",
    prompt: "Compare reconciliation discrepancies by category",
  });
  assert.equal(assist.status, 200);
  const assistData = await json(assist);
  assert.equal(assistData.applied, false);
  assert.equal(assistData.proposal.slide.chart.isIllustrative, true);

  const applyRes = await req(providerToken, `/v1/learn/studio/courses/${courseId}/lessons/${lessonId}/apply-proposal`, "POST", {
    expectedRevision:assistData.revision,appendSlide: assistData.proposal.slide,
  });
  assert.equal(applyRes.status, 200);
  const applied=await json(applyRes);assert.ok(applied.undoSnapshot&&applied.undoGrant);
  const endpoint=`/v1/learn/studio/courses/${courseId}/lessons/${lessonId}/apply-proposal`;
  assert.equal((await req(providerToken,endpoint,"POST",{expectedRevision:assistData.revision,appendSlide:assistData.proposal.slide})).status,409);
  assert.equal((await req(providerToken,endpoint,"POST",{expectedRevision:applied.revision,restoreContent:{...applied.undoSnapshot,studyNotes:"tampered"},undoGrant:applied.undoGrant})).status,409);
  assert.equal((await req(providerToken,endpoint,"POST",{expectedRevision:applied.revision,restoreContent:applied.undoSnapshot,undoGrant:applied.undoGrant})).status,200);
  assert.equal((await req(providerToken,endpoint,"POST",{expectedRevision:applied.revision,restoreContent:applied.undoSnapshot,undoGrant:applied.undoGrant})).status,409);

  // 2. Upload requires rightsConfirmed=true; Admin can remove disputed asset (410)
  const badUpload = await req(providerToken, `/v1/learn/studio/courses/${courseId}/assets`, "POST", {
    lessonId,
    kind: "slide_deck",
    title: "deck.pptx",
    mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    dataBase64: Buffer.from("fake-pptx").toString("base64"),
    rightsConfirmed: false,
  });
  assert.equal(badUpload.status, 400);
  assert.equal((await json(badUpload)).error, "rights_confirmation_required");

  const rejectedType = await req(providerToken, `/v1/learn/studio/courses/${courseId}/assets`, "POST", {
    lessonId,kind:"image",title:"not-a-picture.png",mimeType:"image/png",dataBase64:Buffer.from("<script>alert(1)</script>").toString("base64"),rightsConfirmed:true
  });
  assert.equal(rejectedType.status,400);
  const pptx=zipSync({"[Content_Types].xml":strToU8("<Types/>"),"ppt/presentation.xml":strToU8("<presentation/>")});
  const goodUpload = await req(providerToken, `/v1/learn/studio/courses/${courseId}/assets`, "POST", {
    lessonId,
    kind: "slide_deck",
    title: "deck.pptx",
    mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    dataBase64: Buffer.from(pptx).toString("base64"),
    rightsConfirmed: true,
  });
  assert.equal(goodUpload.status, 201);
  const assetId = (await json(goodUpload)).assetId;
  assert.equal((await req(null,`/v1/learn/media/${assetId}`)).status,404);
  assert.equal((await req(outsiderToken,`/v1/learn/media/${assetId}/access`)).status,404);
  const grant = await req(providerToken,`/v1/learn/media/${assetId}/access`);
  assert.equal(grant.status,200);
  const grantUrl=(await json(grant)).url;
  const served=await req(null,grantUrl);
  assert.equal(served.status,200);
  assert.equal(served.headers.get("cache-control"),"private, no-store");
  assert.match(served.headers.get("content-disposition")??"",/^attachment; filename="deck\.pptx"$/);
  const partial=await app.request(grantUrl,{headers:{Range:"bytes=0-3"}});
  assert.equal(partial.status,206);
  assert.equal((await partial.arrayBuffer()).byteLength,4);
  assert.equal(partial.headers.get("content-range"),`bytes 0-3/${pptx.byteLength}`);
  assert.equal((await app.request(grantUrl,{headers:{Range:"bytes=999999-1000000"}})).status,416);
  assert.equal((await req(null,grantUrl+"x")).status,404);
  await req(admin.token, `/v1/admin/learn-studio/assets/${assetId}/remove`, "POST", { reason: "Copyright dispute" });
  const removedMedia = await req(null, `/v1/learn/media/${assetId}`);
  assert.equal(removedMedia.status, 410);

  // 3. Open-source image works without premium credits; premium image NEVER silently spends credits!
  const openImg = await req(providerToken, `/v1/learn/studio/courses/${courseId}/images/generate`, "POST", {
    prompt: "Accounting ledger diagram",
    providerTier: "open_default",
  });
  assert.equal(openImg.status, 200);
  assert.equal((await json(openImg)).creditsSpent, 0);

  await req(admin.token, "/v1/admin/learning-ai", "PUT", { premiumImageProviders: { enabled: true, creditCost: 2 } });
  await req(admin.token, "/v1/admin/learn-studio/credits/grant", "POST", { userId: "prov_cd_1", credits: 5 });

  const unconfirmedPremium = await req(providerToken, `/v1/learn/studio/courses/${courseId}/images/generate`, "POST", {
    prompt: "Studio hero illustration",
    providerTier: "premium_gemini",
    confirmPremiumSpend: false,
  });
  assert.equal(unconfirmedPremium.status, 402);
  assert.equal((await json(unconfirmedPremium)).error, "premium_confirmation_required");

  const confirmedPremium = await req(providerToken, `/v1/learn/studio/courses/${courseId}/images/generate`, "POST", {
    prompt: "Studio hero illustration",
    providerTier: "premium_gemini",
    confirmPremiumSpend: true,
  });
  assert.equal(confirmedPremium.status,503);
  const confirmedPremiumData=await json(confirmedPremium);
  assert.equal(confirmedPremiumData.error,"premium_provider_not_ready");
  assert.equal(confirmedPremiumData.creditsSpent,0);
  assert.equal(confirmedPremiumData.creditsRemaining,5);
  assert.equal((await db.execute("SELECT credits_balance FROM learn_ai_credit_balances WHERE user_id='prov_cd_1'")).rows[0].credits_balance,5);
  assert.equal((await db.execute("SELECT id FROM learn_ai_credit_ledger WHERE user_id='prov_cd_1' AND reason='premium_image_generation'")).rows.length,0);

  // Attach an approved private resource; outsiders cannot read a locked lesson.
  await db.execute({sql:"UPDATE learn_lessons SET is_free_preview=CASE WHEN id=? THEN 0 ELSE 1 END WHERE course_id=?",args:[lessonId,courseId]});
  const uploadPdf=async(title:string)=>req(providerToken,`/v1/learn/studio/courses/${courseId}/assets`,"POST",{
    lessonId,kind:"document",title,mimeType:"application/pdf",dataBase64:Buffer.from("%PDF-1.7\nfixture").toString("base64"),rightsConfirmed:true
  });
  const original=await uploadPdf("worksheet.pdf");
  assert.equal(original.status,201);
  const reviewedAsset=(await json(original)).assetId;
  assert.equal((await req(buyerToken,`/v1/learn/media/${reviewedAsset}/access`)).status,404);

  // Publish & buy course
  await req(providerToken, `/v1/learn/studio/courses/${courseId}/about`, "PUT", {
    intendedOutcome: "Reconcile a sample ledger and explain discrepancies",
    rightsConfirmed: true,
    allowsMinors: true,
  });
  await req(providerToken, `/v1/learn/studio/courses/${courseId}/submit-review`, "POST", {});
  await req(admin.token, `/v1/learn/studio/courses/${courseId}/review`, "POST", {
    decision: "approved",
    reviewerName: "Independent Auditor",
  });
  const publication=await req(providerToken, `/v1/learn/studio/courses/${courseId}/publish`, "POST", {
    monetizationType: "paid",
    priceAmount: 35000,
    visibility: "public",
  });
  assert.equal(publication.status,200,JSON.stringify(await json(publication)));
  const purchase=await req(buyerToken,"/v1/learn/checkout","POST",{courseId,purchaseKind:"course",paymentMethod:"wallet"});
  assert.equal(purchase.status,200,JSON.stringify(await json(purchase)));

  const buyerGrant=await req(buyerToken,`/v1/learn/media/${reviewedAsset}/access`);
  assert.equal(buyerGrant.status,200);
  const buyerUrl=(await json(buyerGrant)).url;
  assert.equal((await req(null,buyerUrl)).status,200);
  assert.equal((await req(outsiderToken,`/v1/learn/media/${reviewedAsset}/access`)).status,404);
  const newDraft=await uploadPdf("unreviewed.pdf");
  assert.equal(newDraft.status,201);
  const newDraftId=(await json(newDraft)).assetId;
  assert.equal((await req(buyerToken,`/v1/learn/media/${newDraftId}/access`)).status,404);
  assert.equal((await req(null,buyerUrl)).status,200,"approved material remains accessible while new draft awaits review");

  // Complete lesson 1 so buyer has studied
  await req(buyerToken, `/v1/learn/lessons/${lessonId}/complete`, "POST", { completed: true });

  // 4. Practical task submission records analytics WITHOUT storing submission text
  const taskSub = await req(buyerToken, `/v1/learn/courses/${courseId}/practical-task/submit`, "POST", {
    submissionText: "SECRET LEARNER SUBMISSION TEXT: reconciled UGX 12,000 variance.",
    checkedRubricIds: ["rub-1", "rub-2", "rub-3"],
  });
  assert.equal(taskSub.status, 200);
  assert.equal((await json(taskSub)).rubricPassed, true);

  // 5. Private feedback can be revised and NEVER appears in public reviews; outsiders get 403
  await req(buyerToken, `/v1/learn/courses/${courseId}/feedback/me`, "PUT", {
    whatLearned: "Ledger balancing",
    whatCanDoNow: "Spot transposition errors",
    whatWasUnclear: "Private note v1",
  });
  await req(buyerToken, `/v1/learn/courses/${courseId}/feedback/me`, "PUT", {
    whatLearned: "Ledger balancing",
    whatCanDoNow: "Spot transposition errors quickly",
    whatWasUnclear: "Revised private note v2",
  });
  const pubReviewsBefore = await req(null, `/v1/learn/courses/${courseId}/reviews`);
  assert.equal((await json(pubReviewsBefore)).reviews.length, 0);

  const outsiderFb = await req(outsiderToken, `/v1/learn/courses/${courseId}/feedback`);
  assert.equal(outsiderFb.status, 403);

  // Opt-in public review gets verifiedBuyer=true for actual buyer
  const pubRev = await req(buyerToken, `/v1/learn/courses/${courseId}/reviews/me`, "PUT", {
    stars: 5,
    comment: "Clear worked examples!",
  });
  assert.equal(pubRev.status, 200);
  assert.equal((await json(pubRev)).verifiedBuyer, true);

  // 6. Course/lesson Q&A: outsider gets 403; staff can answer, accept, and pin via inbox
  const outsiderQa = await req(outsiderToken, `/v1/learn/courses/${courseId}/qa`);
  assert.equal(outsiderQa.status, 403);

  const ask = await req(buyerToken, `/v1/learn/courses/${courseId}/qa/questions`, "POST", {
    lessonId,
    title: "How do I handle bank fees?",
    body: "Should bank charges be posted before or after subtotal?",
  });
  const qId = (await json(ask)).questionId;

  const inbox = await req(providerToken, "/v1/learn/studio/qa/inbox?status=open");
  assert.equal((await json(inbox)).items.length, 1);

  const ans = await req(providerToken, `/v1/learn/courses/${courseId}/qa/questions/${qId}/answers`, "POST", {
    body: "Post bank charges in the cash book first, then verify the adjusted closing balance.",
  });
  const ansId = (await json(ans)).answerId;
  await req(providerToken, `/v1/learn/courses/${courseId}/qa/questions/${qId}/accept-answer`, "POST", { answerId: ansId });
  await req(providerToken, `/v1/learn/courses/${courseId}/qa/questions/${qId}/pin`, "POST", { pinned: true });

  const qaAfter = await req(buyerToken, `/v1/learn/courses/${courseId}/qa?lessonId=${lessonId}`);
  const qaList = (await json(qaAfter)).questions;
  assert.equal(qaList[0].isPinnedToLesson, true);
  assert.equal(qaList[0].acceptedAnswerId, ansId);

  // 7. Report a problem + significant correction notifies buyer while preserving progress!
  const prob = await req(buyerToken, `/v1/learn/courses/${courseId}/report-problem`, "POST", {
    lessonId,
    category: "factual_error",
    description: "Typo in example 2 total.",
  });
  assert.equal(prob.status, 201);
  await req(providerToken, `/v1/learn/courses/${courseId}`, "PATCH", { description: "Corrected example 2 total." });
  await req(providerToken, `/v1/learn/studio/courses/${courseId}/submit-review`, "POST", {
    correctionSummary: "Fixed example 2 calculation total.",
    isSignificantCorrection: true,
  });
  await req(admin.token, `/v1/learn/studio/courses/${courseId}/review`, "POST", {
    decision: "approved",
    reviewerName: "Independent Auditor",
  });
  const repub = await req(providerToken, `/v1/learn/studio/courses/${courseId}/publish`, "POST", {
    monetizationType: "paid",
    priceAmount: 35000,
    visibility: "public",
  });
  assert.ok((await json(repub)).notifiedCount >= 1);
  const buyerNotes = await req(buyerToken, "/v1/learn/notifications");
  assert.equal((await json(buyerNotes)).notifications.length, 1);

  // Buyer progress is preserved after significant correction!
  const buyerAfterCorr = await req(buyerToken, `/v1/learn/courses/${courseId}`);
  assert.ok((await json(buyerAfterCorr)).course.progressPct > 0);

  // 8. Shared course chat + minor safeguards + expired/revoked access check
  // Cannot enable live chat for course with minors until safeguards verified!
  const badChatEnable = await req(providerToken, `/v1/learn/courses/${courseId}/chat/settings`, "PUT", {
    enabled: true,
    allowsMinors: true,
    minorSafeguardsVerified: false,
  });
  assert.equal(badChatEnable.status, 400);
  assert.equal((await json(badChatEnable)).error, "minor_safeguards_required");

  // Verify minor safeguards -> enable moderated room
  const okChatEnable = await req(providerToken, `/v1/learn/courses/${courseId}/chat/settings`, "PUT", {
    enabled: true,
    allowsMinors: true,
    minorSafeguardsVerified: true,
  });
  assert.equal(okChatEnable.status, 200);

  // Outsider CANNOT read or post in course chat
  assert.equal((await req(outsiderToken, `/v1/learn/courses/${courseId}/chat/messages`)).status, 403);

  // Message containing personal phone number is held for moderation in minor-accessible room!
  const contactMsg = await req(buyerToken, `/v1/learn/courses/${courseId}/chat/messages`, "POST", {
    body: "Call me on +256772111222",
  });
  assert.equal(contactMsg.status, 201);
  assert.equal((await json(contactMsg)).heldForModeration, true);

  // Withdrawal from sale preserves existing buyer access, blocks new sales
  await req(providerToken, `/v1/learn/studio/courses/${courseId}/withdraw`, "POST", {
    mode: "withdrawn_from_sale",
    reason: "Replacing with 2027 edition",
  });
  assert.equal((await req(buyerToken, `/v1/learn/courses/${courseId}/chat/messages`)).status, 200);
  assert.equal(
    (await req(outsiderToken, "/v1/learn/checkout", "POST", { courseId, purchaseKind: "course", paymentMethod: "wallet" })).status,
    409,
  );

  // Revoking access immediately blocks chat even on an already-open tab!
  await req(providerToken, `/v1/learn/studio/courses/${courseId}/withdraw`, "POST", {
    mode: "access_revoked",
    reason: "Regulatory recall",
    refundGuidance: "Contact Peebee support for full automatic refund within 3 business days.",
  });
  assert.equal((await req(buyerToken, `/v1/learn/courses/${courseId}/chat/messages`)).status, 403);

  // 9. Outcomes analytics returns aggregated counts only (zero PII or submission text)
  const analytics = await req(providerToken, "/v1/learn/studio/analytics/outcomes");
  assert.equal(analytics.status, 200);
  const analyticsText = JSON.stringify(await json(analytics));
  assert.ok(!analyticsText.includes("SECRET LEARNER SUBMISSION TEXT"));
});
