import test from "node:test";
import assert from "node:assert/strict";
import { createClient, type InArgs } from "@libsql/client";
import { generateKeyPair, exportJWK } from "jose";
import { readdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import app from "../app.js";
import { setD1Binding } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";
import { invalidateSettingsCache, setPlatformEnvironment } from "../lib/settings.js";
import { signToken } from "../auth/jwt.js";
import { adaptSchoolSql } from "./live-authorization.js";

process.env.JWT_SECRET = "schools-live-operations-test-secret";

const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), "../db/migrations");

function bind(client: ReturnType<typeof createClient>) {
  setD1Binding({
    prepare(sql: string) {
      let args: InArgs = [];
      const stmt = {
        statement: () => ({sql,args}),
        bind(...v: unknown[]) {
          args = v as InArgs;
          return stmt;
        },
        async all() {
          const r = await client.execute({ sql, args });
          return { results: r.rows, success: true, meta: { changes: r.rowsAffected } };
        },
        async run() {
          const r = await client.execute({ sql, args });
          return { results: r.rows, success: true, meta: { changes: r.rowsAffected } };
        },
        async first() {
          const r = await client.execute({ sql, args });
          return r.rows[0] ?? null;
        },
      };
      return stmt;
    },
    async batch(stmts: Array<{ statement: () => {sql:string;args:InArgs} }>) {
      // D1's production batch is atomic. Use a real SQLite write transaction,
      // not a sequential mock that could satisfy tests while leaking debits.
      const results = await client.batch(stmts.map(s=>s.statement()),"write");
      return results.map(r=>({results:r.rows,success:true,meta:{changes:r.rowsAffected}}));
    },
  } as unknown as Parameters<typeof setD1Binding>[0]);
}

async function call(path: string, userId: string, body?: unknown, method?: string, role: "customer" | "admin" = "customer", adminRole?: string) {
  const token = await signToken({ sub: userId, role, ...(adminRole ? { adminRole } : {}) } as Parameters<typeof signToken>[0]);
  const res = await app.request(path, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

const VALID_EVIDENCE = {
  institutionRegistrationRef: "MOES-UG-2026-4410",
  leadershipVerificationRef: "NIN-LEAD-99210",
  safeguardingPolicyRef: "SG-POL-2026-01",
  staffVettingRef: "VET-STAFF-2026-88",
  dataProtectionRef: "PDPO-UG-2026-12",
  incidentRecoveryRef: "IRP-SCHOOL-2026-04",
};

test("live-school authorization, all-stage live operations, billing, tuition, private media, and Classroom Connect", async (t) => {
  const client = createClient({ url: ":memory:" });
  const files = readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort();
  for (const f of files) {
    for (const stmt of splitSqlStatements(readFileSync(join(migrationsDir, f), "utf8"))) {
      await client.execute(stmt);
    }
  }
  const fkErrors = (await client.execute("PRAGMA foreign_key_check")).rows;
  assert.equal(fkErrors.length, 0, "migration upgrade must have zero foreign key errors");

  bind(client);
  resetSchemaCache();
  invalidateSettingsCache();
  await setPlatformEnvironment("live");

  // Seed users: 2 superadmins, 2 school owners, 1 bursar, 1 teacher, 1 student, 1 installer
  for (const [id, role, adminRole, phone] of [
    ["adm1", "admin", "super_admin", "+256700000001"],
    ["adm2", "admin", "super_admin", "+256700000002"],
    ["ownerA", "customer", null, "+256700000010"],
    ["ownerB", "customer", null, "+256700000011"],
    ["bursarA", "customer", null, "+256700000012"],
    ["teacherA", "customer", null, "+256700000013"],
    ["studentA", "customer", null, "+256700000014"],
    ["installerA", "customer", null, "+256700000015"],
  ] as const) {
    await client.execute({
      sql: `INSERT INTO users(id, phone, name, password_hash, role, status, admin_role, phone_verified_at, wallet_balance, wallet_balance_sandbox)
            VALUES(?, ?, ?, 'test-hash', ?, 'active', ?, datetime('now'), 500000, 500000)`,
      args: [id, phone, id, role, adminRole],
    });
    if (role === "customer") {
      await client.execute({
        sql: "INSERT INTO personal_wallets(user_id, activated_at) VALUES(?, datetime('now'))",
        args: [id],
      });
    }
  }

  // Seed 2 academic schools
  for (const [sid, oid, name] of [
    ["schoolA", "ownerA", "Kampala Horizon School"],
    ["schoolB", "ownerB", "Entebbe Lake Academy"],
  ] as const) {
    await client.execute({
      sql: `INSERT INTO edu_schools(id, owner_id, name, slug, kind, streams, status)
            VALUES(?, ?, ?, ?, 'school', 'sprouts,foundations,academy,compass', 'active')`,
      args: [sid, oid, name, sid],
    });
  }

  // 1. DEFAULT-OFF IN LIVE MODE: unapproved school cannot configure live readiness, offers, billing, or Classroom Connect
  const denyReadiness = await call(
    "/v1/admin/school-admissions/schoolA/readiness",
    "adm1",
    {
      revision: 0,
      countryCode: "UG",
      campusLabel: "Main Campus",
      stages: ["foundations", "academy", "compass"],
      deliveryModels: ["physical", "virtual", "rotating_hybrid"],
      enrolmentLimit: 200,
      status: "pilot_approved",
    },
    "PUT",
    "admin",
    "super_admin",
  );
  assert.equal(denyReadiness.status, 409, "live readiness must fail closed without live authorization");

  const denyConnect = await call("/v1/schools/schoolA/classroom-connect", "ownerA", {
    siteRef: "CAMPUS-BLOCK-A",
    pathway: "targeted_upgrade",
    customerFundedOnly: true,
    equipmentCompatibility: {
      powerVerified: true,
      internetUplinkKbps: 15000,
      audioCaptureReady: true,
      cameraMountReady: true,
      lightingChecked: true,
      notes: "Checked",
    },
    serviceQuoteUgx: 450000,
    equipmentBudgetEstimateUgx: 1200000,
    supportTier: "standard",
  });
  assert.equal(denyConnect.status, 403, "Classroom Connect must fail closed without live authorization");

  // 2. LIVE AUTHORIZATION: reject DEMO- evidence, reject self-approval, accept independent two-person approval
  const demoRejected = await call(
    "/v1/admin/schools/live-authorizations",
    "adm1",
    {
      schoolId: "schoolA",
      scope: "foundations",
      institutionVerificationRef: "DEMO-INST-1",
      safeguardingReadinessRef: "SG-2026-01",
      staffVerificationRef: "STF-2026-01",
      evidence: VALID_EVIDENCE,
      validDays: 90,
    },
    "POST",
    "admin",
    "super_admin",
  );
  assert.equal(demoRejected.status, 400, "synthetic DEMO- references must be rejected in live authorizations");

  const scopesToApprove = [
    "sprouts",
    "foundations",
    "academy",
    "campus",
    "subscription_billing",
    "tuition_billing",
    "private_classroom",
    "classroom_recording",
    "classroom_connect",
  ] as const;

  const authIds: Record<string, string> = {};
  for (const scope of scopesToApprove) {
    const prop = await call(
      "/v1/admin/schools/live-authorizations",
      "adm1",
      {
        schoolId: "schoolA",
        scope,
        institutionVerificationRef: `MOES-REG-${scope.toUpperCase()}`,
        safeguardingReadinessRef: `SG-READY-${scope.toUpperCase()}`,
        staffVerificationRef: `STAFF-VET-${scope.toUpperCase()}`,
        evidence: VALID_EVIDENCE,
        validDays: 180,
      },
      "POST",
      "admin",
      "super_admin",
    );
    assert.equal(prop.status, 201, `propose ${scope}: ${JSON.stringify(prop.json)}`);
    authIds[scope] = prop.json.id;

    // Self-approval by proposer MUST fail
    const selfApprove = await call(
      `/v1/admin/schools/live-authorizations/${prop.json.id}/approve`,
      "adm1",
      { revision: 1, reason: "Self attempt", confirmed: true },
      "POST",
      "admin",
      "super_admin",
    );
    assert.equal(selfApprove.status, 409, "proposer must not self-approve live authorization");

    // Independent second super_admin approval succeeds
    const indepApprove = await call(
      `/v1/admin/schools/live-authorizations/${prop.json.id}/approve`,
      "adm2",
      { revision: 1, reason: "Independently verified documents", confirmed: true },
      "POST",
      "admin",
      "super_admin",
    );
    assert.equal(indepApprove.status, 200, `approve ${scope}: ${JSON.stringify(indepApprove.json)}`);
  }

  // Owner can inspect their own live authorizations, but School B cannot inspect School A
  const ownerAuthView = await call("/v1/schools/schoolA/live-authorizations", "ownerA");
  assert.equal(ownerAuthView.status, 200);
  assert.equal(ownerAuthView.json.authorizations.length, scopesToApprove.length);
  assert.equal((await call("/v1/schools/schoolA/live-authorizations", "ownerB")).status, 404);

  // 3. LIVE POLICY, READINESS, SUBSCRIPTION OFFER, ENROLMENT & SYNTHETIC DEMO- REJECTION
  const livePlan = {
    id: "live-campus-plan",
    name: "Live School Plan",
    stages: ["sprouts", "foundations", "academy", "compass"],
    deliveryModels: ["physical", "virtual", "rotating_hybrid"],
    mode: "hybrid",
    periodDays: 30,
    trialDays: 0,
    graceDays: 7,
    baseUgx: 50000,
    perStudentUgx: 5000,
    includedStudents: 1,
    minimumUgx: 50000,
    maximumUgx: 500000,
    maxStudents: 500,
    enabled: true,
    classroomProvider: "private_cloudflare",
    classroomRecordingRetentionDays: 30,
  };
  const savePolicy = await call(
    "/v1/admin/school-subscriptions/policy",
    "adm1",
    {
      revision: 0,
      enabled: true,
      allowSchoolOverrides: false,
      allowSandboxSettlement: true,
      allowStaffDesks: true,
      allowSchoolLessonWorkspace: true,
      allowSchoolProgression: true,
      allowSchoolAcademicStatements: true,
      allowSchoolTuition: true,
      allowSchoolTuitionSettlement: true,
      allowCampusProgrammes: true,
      allowCampusResearch: true,
      allowSchoolGuardianAccess: true,
      allowSproutsCarePlans: true,
      allowSproutsLearning: true,
      allowSproutsTransport: true,
      allowSproutsHomeTransport: true,
      allowPrivateSchoolClassroom: true,
      requireSchoolClassroomCommissioning: true,
      plans: [livePlan],
    },
    "PUT",
    "admin",
    "super_admin",
  );
  assert.equal(savePolicy.status, 200, JSON.stringify(savePolicy.json));

  const saveReadiness = await call(
    "/v1/admin/school-admissions/schoolA/readiness",
    "adm1",
    {
      revision: 0,
      countryCode: "UG",
      campusLabel: "Kampala Main Campus",
      stages: ["sprouts", "foundations", "academy", "compass"],
      deliveryModels: ["physical", "virtual", "rotating_hybrid"],
      enrolmentLimit: 200,
      status: "pilot_approved",
    },
    "PUT",
    "admin",
    "super_admin",
  );
  assert.equal(saveReadiness.status, 200, JSON.stringify(saveReadiness.json));
  // Two pilot predicates must both be scoped; a different active stage
  // cannot keep access to a suspended stage in a shared legacy route.
  const schoolScoped = adaptSchoolSql("SELECT p.school_id FROM school_pilot_profiles p JOIN school_pilot_profiles pp ON pp.school_id=p.school_id AND pp.status='pilot_approved' WHERE p.school_id='schoolA' AND p.status='pilot_approved'", "live", ["foundations","academy"]);
  assert.equal((await client.execute(schoolScoped)).rows.length,1);
  await client.execute("UPDATE school_live_authorizations SET status='suspended' WHERE school_id='schoolA' AND scope='academy'");
  assert.equal((await client.execute(schoolScoped)).rows.length,0);
  await client.execute("UPDATE school_live_authorizations SET status='approved' WHERE school_id='schoolA' AND scope='academy'");


  const propOffer = await call(
    "/v1/admin/school-subscriptions/offers",
    "adm1",
    {
      schoolId: "schoolA",
      policyRevision: 1,
      expectedOfferRevision: 0,
      planId: "live-campus-plan",
      stage: "compass",
      deliveryModel: "rotating_hybrid",
      estimatedStudents: 1,
      countBasis: "planned",
    },
    "POST",
    "admin",
    "super_admin",
  );
  assert.equal(propOffer.status, 201, JSON.stringify(propOffer.json));
  assert.equal(propOffer.json.offer.environment, "live");

  // School B (unapproved) cannot receive a live offer
  const propOfferB = await call(
    "/v1/admin/school-subscriptions/offers",
    "adm1",
    {
      schoolId: "schoolB",
      policyRevision: 1,
      expectedOfferRevision: 0,
      planId: "live-campus-plan",
      stage: "compass",
      deliveryModel: "rotating_hybrid",
      estimatedStudents: 1,
      countBasis: "planned",
    },
    "POST",
    "admin",
    "super_admin",
  );
  assert.equal(propOfferB.status, 409, "unapproved School B must not receive live offer");

  const acceptOffer = await call(`/v1/schools/schoolA/subscription/${propOffer.json.offer.id}/accept`, "ownerA", {});
  assert.equal(acceptOffer.status, 200);

  // Reject DEMO- learner ref in live mode; accept real institutional learner ref
  const badLearner = await call("/v1/schools/schoolA/admissions", "ownerA", {
    learnerRef: "DEMO-LEARNER-1",
    stage: "compass",
    deliveryModel: "rotating_hybrid",
    termLabel: "2026-T1",
  });
  assert.equal(badLearner.status, 400, "live admissions must reject synthetic DEMO- learnerRef");

  const realAdmission = await call("/v1/schools/schoolA/admissions", "ownerA", {
    learnerRef: "KHS-2026-0001",
    stage: "compass",
    deliveryModel: "rotating_hybrid",
    termLabel: "2026-T1",
  });
  assert.equal(realAdmission.status, 201, JSON.stringify(realAdmission.json));
  const admId = realAdmission.json.admission.id;

  const enroll = await call(`/v1/schools/schoolA/admissions/${admId}/transition`, "ownerA", {
    revision: 1,
    status: "enrolled",
  });
  assert.equal(enroll.status, 200, JSON.stringify(enroll.json));

  // 4. LIVE INSTITUTIONAL SUBSCRIPTION BILLING & ENTITLEMENT
  const startContract = await call("/v1/schools/schoolA/subscription/cycles/start", "ownerA", {
    offerId: propOffer.json.offer.id,
    offerRevision: 1,
    previewOnly: true,
  });
  assert.equal(startContract.status, 201, JSON.stringify(startContract.json));
  const contractId = startContract.json.id;

  const quoteCycle = await call(`/v1/schools/schoolA/subscription/cycles/${contractId}/quote`, "ownerA", {
    revision: 1,
    cycleNumber: 1,
    expectedRoster: 1,
  });
  assert.equal(quoteCycle.status, 201, JSON.stringify(quoteCycle.json));
  const cycleId = quoteCycle.json.id;

  const ackCycle = await call(`/v1/schools/schoolA/subscription/cycles/${contractId}/acknowledge`, "ownerA", {
    cycleId,
    cycleRevision: 1,
    contractRevision: 1,
    previewOnly: true,
  });
  assert.equal(ackCycle.status, 200);

  // Forecast acknowledgement NEVER grants entitlement
  const entBefore = await call("/v1/schools/schoolA/subscription/entitlement", "ownerA");
  assert.equal(entBefore.json.entitlement, null, "acknowledgement must not grant entitlement");

  // The synthetic settlement endpoint must never debit a live wallet.
  const legacySub=await call(`/v1/schools/schoolA/subscription/cycles/${contractId}/settle`,"ownerA",{cycleId,cycleRevision:2,expectedAmountUgx:50000,confirmSandboxWallet:true});
  assert.equal(legacySub.status,409);
  assert.equal(Number((await client.execute("SELECT count(*) AS n FROM school_subscription_sandbox_settlements")).rows[0].n),0);

  // Pay cycle atomically via live wallet (idempotent replay verified)
  const subReqId = "11111111-1111-4111-8111-111111111111";
  const paySub = await call(`/v1/schools/schoolA/subscription/cycles/${contractId}/pay-intent`, "ownerA", {
    cycleId,
    cycleRevision: 2,
    expectedAmountUgx: 50000,
    method: "wallet",
    fundingPolicy: "owner_wallet",
    requestId: subReqId,
    confirmed: true,
  });
  assert.equal(paySub.status, 201, JSON.stringify(paySub.json));
  assert.equal(paySub.json.intent.status, "verified");

  const paySubReplay = await call(`/v1/schools/schoolA/subscription/cycles/${contractId}/pay-intent`, "ownerA", {
    cycleId,
    cycleRevision: 2,
    expectedAmountUgx: 50000,
    method: "wallet",
    fundingPolicy: "owner_wallet",
    requestId: subReqId,
    confirmed: true,
  });
  assert.equal(paySubReplay.status, 200);
  assert.equal(paySubReplay.json.replayed, true);

  const entAfter = await call("/v1/schools/schoolA/subscription/entitlement", "ownerA");
  assert.equal(entAfter.json.entitlement.status, "active");

  // 5. LIVE TUITION: BURSAR PROPOSES -> OWNER ISSUES -> STUDENT PAYS PARTIALLY -> REVERSAL WORKS EVEN WHEN SUSPENDED
  await client.execute({
    sql: `INSERT INTO school_staff_appointments(id, school_id, environment, owner_id, account_id, role, status, changed_by)
          VALUES('sta1', 'schoolA', 'live', 'ownerA', 'bursarA', 'bursar', 'invited', 'ownerA')`,
    args: [],
  });
  await client.execute("UPDATE school_staff_appointments SET status='accepted', revision=2, changed_by='bursarA' WHERE id='sta1'");
  await client.execute("UPDATE school_staff_appointments SET status='verified', revision=3, changed_by='ownerA' WHERE id='sta1'");
  await client.execute({
    sql: `INSERT INTO school_academic_account_roles(id, school_id, environment, owner_id, account_id, role, admission_id, status, changed_by)
          VALUES('sar1', 'schoolA', 'live', 'ownerA', 'studentA', 'student', ?, 'invited', 'ownerA')`,
    args: [admId],
  });
  await client.execute("UPDATE school_academic_account_roles SET status='accepted', revision=2, changed_by='studentA' WHERE id='sar1'");
  await client.execute("UPDATE school_academic_account_roles SET status='verified', revision=3, changed_by='ownerA' WHERE id='sar1'");

  const propTuition = await call("/v1/schools/schoolA/tuition-obligations", "bursarA", {
    admissionId: admId,
    payerKind: "student",
    payerLinkId: "sar1",
    category: "tuition",
    label: "Term 1 Tuition",
    grossUgx: 200000,
    waiverUgx: 20000,
    waiverReason: "Merit scholarship",
    dueDay: "2030-01-15",
    confirmed: true,
  });
  assert.equal(propTuition.status, 201, JSON.stringify(propTuition.json));
  const obId = propTuition.json.id;

  const issueTuition = await call(`/v1/schools/schoolA/tuition-obligations/${obId}/review`, "ownerA", {
    revision: 1,
    decision: "issue",
    reason: "Approved term fee",
    confirmed: true,
  });
  assert.equal(issueTuition.status, 200, JSON.stringify(issueTuition.json));

  const paymentBody={revision:2,amountUgx:80000,expectedBalanceUgx:180000,method:"wallet",requestId:"77777777-7777-4777-8777-777777777777",confirmed:true};
  // Legacy sandbox wallet transactions cannot be repurposed for a live obligation.
  assert.equal((await call(`/v1/academic/me/tuition-obligations/${obId}/pay`,"studentA",{revision:2,amountUgx:80000,expectedBalanceUgx:180000,requestId:paymentBody.requestId,confirmSandboxWallet:true})).status,409);
  // A previously verified role is not permanent authority.
  await client.execute("UPDATE users SET phone_verified_at=NULL WHERE id='studentA'");
  assert.equal((await call(`/v1/academic/me/tuition-obligations/${obId}/pay-intent`,"studentA",paymentBody)).status,409);
  await client.execute("UPDATE users SET phone_verified_at=datetime('now') WHERE id='studentA'");
  // Simulate a stranded external intent. An admin-entered reference is
  // not provider proof, must not create a receipt, and prevents recharging.
  await client.execute({sql:`INSERT INTO school_tuition_payment_intents(id,obligation_id,school_id,environment,owner_id,payer_id,obligation_revision,amount_ugx,expected_balance_ugx,method,provider,provider_ref,request_id,ledger_key,status)
    VALUES('stranded',?,'schoolA','live','ownerA','studentA',2,80000,180000,'mtn_momo','mtn_mock','TEST-ORIGINAL','88888888-8888-4888-8888-888888888888','test-stranded','pending')`,args:[obId]});
  const forged=await call("/v1/admin/schools/schoolA/tuition/payment-intents/stranded/reconcile","adm2",
    {revision:1,outcome:"verified",providerRef:"FAKE-REFERENCE",confirmed:true},"POST","admin","super_admin");
  assert.equal(forged.status,409);
  assert.equal(String((await client.execute("SELECT status FROM school_tuition_payment_intents WHERE id='stranded'")).rows[0].status),"pending");
  assert.equal(Number((await client.execute("SELECT count(*) AS n FROM school_tuition_live_receipts")).rows[0].n),0);
  assert.equal((await call(`/v1/academic/me/tuition-obligations/${obId}/pay-intent`,"studentA",paymentBody)).status,409);
  // Controlled fixture only: remove the deliberately stranded intent.
  await client.execute("DELETE FROM school_tuition_payment_intents WHERE id='stranded'");

  const tuiReqId = "22222222-2222-4222-8222-222222222222";
  const payTuition = await call(`/v1/academic/me/tuition-obligations/${obId}/pay-intent`, "studentA", {
    revision: 2,
    amountUgx: 80000,
    expectedBalanceUgx: 180000,
    method: "wallet",
    requestId: tuiReqId,
    confirmed: true,
  });
  assert.equal(payTuition.status, 201, JSON.stringify(payTuition.json));
  const receiptId = payTuition.json.receiptId;
  assert.ok(receiptId);
  const tuitionView=await call("/v1/academic/me/tuition-obligations","studentA");
  assert.equal(tuitionView.json.records.find((r:any)=>r.id===obId).balanceUgx,100000);
  assert.equal(tuitionView.json.records.find((r:any)=>r.id===obId).receipts[0].reconciled,true);
  const attempts=await Promise.all(["99999999-9999-4999-8999-999999999999","aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"].map(requestId=>
    call(`/v1/academic/me/tuition-obligations/${obId}/pay-intent`,"studentA",{revision:2,amountUgx:60000,expectedBalanceUgx:100000,method:"wallet",requestId,confirmed:true})));
  assert.deepEqual(attempts.map(a=>a.status).sort(),[201,409]);
  const paid=await client.execute({sql:"SELECT sum(amount_ugx) AS paid FROM school_tuition_live_receipts WHERE obligation_id=?",args:[obId]});
  assert.equal(Number(paid.rows[0].paid),140000);
  assert.equal(Number((await client.execute("SELECT wallet_balance FROM users WHERE id='studentA'")).rows[0].wallet_balance),360000);


  // Suspend tuition_billing live authorization -> new payments MUST fail closed, but safe refund closure MUST still work!
  const suspendTuition = await call(
    `/v1/admin/schools/live-authorizations/${authIds.tuition_billing}/suspend`,
    "adm2",
    { revision: 2, reason: "Routine financial audit pause", confirmed: true },
    "POST",
    "admin",
    "super_admin",
  );
  assert.equal(suspendTuition.status, 200);
  const closureDesk = await call("/v1/schools/schoolA/tuition-obligations","bursarA");
  assert.equal(closureDesk.status,200);
  assert.equal(closureDesk.json.enabled,false);
  assert.equal(closureDesk.json.records.find((r:any)=>r.id===obId).receipts.length,2);
  assert.equal(closureDesk.json.candidates.length,0);


  const payWhileSuspended = await call(`/v1/academic/me/tuition-obligations/${obId}/pay-intent`, "studentA", {
    revision: 2,
    amountUgx: 50000,
    expectedBalanceUgx: 100000,
    method: "wallet",
    requestId: "33333333-3333-4333-8333-333333333333",
    confirmed: true,
  });
  assert.equal(payWhileSuspended.status, 409, "new tuition payments must fail closed while authorization is suspended");

  // Bursar proposes reversal & owner approves even while suspended (safe closure!)
  const propRefund = await call("/v1/schools/schoolA/tuition-live-refunds", "bursarA", {
    receiptId,
    reason: "Overpayment adjustment",
    confirmed: true,
  });
  assert.equal(propRefund.status, 201, JSON.stringify(propRefund.json));

  const approveRefund = await call(`/v1/schools/schoolA/tuition-live-refunds/${propRefund.json.id}/review`, "ownerA", {
    revision: 1,
    approve: true,
    reason: "Verified refund approved",
    confirmed: true,
  });
  assert.equal(approveRefund.status, 200, JSON.stringify(approveRefund.json));

  // 6. CLASSROOM CONNECT & PRIVATE CLASSROOM MEDIA PROVISIONING + SCOPED TOKEN + EMERGENCY STOP
  const commChecks = {
    powerBackup: true,
    networkAccess: true,
    audioIntelligible: true,
    teacherBoardFraming: true,
    privacySafeguarding: true,
    staffTraining: true,
    remoteLearnerSupport: true,
    offlineContinuity: true,
    dataBudgetReviewed: true,
  };
  const propComm = await call("/v1/schools/schoolA/classroom-commissioning", "ownerA", {
    pathway: "targeted_upgrade",
    serviceRef: "CC-SVC-2026-01",
    siteRef: "KHS-ROOM-101",
    captureModes: ["fixed_indoor"],
    checks: commChecks,
    confirmed: true,
  });
  assert.equal(propComm.status, 201, JSON.stringify(propComm.json));
  const commId = propComm.json.id;

  const approveComm = await call(
    `/v1/admin/schools/schoolA/classroom-commissioning/${commId}/review`,
    "adm1",
    { revision: 1, decision: "approve", confirmed: true },
    "POST",
    "admin",
    "super_admin",
  );
  assert.equal(approveComm.status, 200);

  // Classroom Connect commercial order (customer-funded only!)
  const connectOrder = await call("/v1/schools/schoolA/classroom-connect", "ownerA", {
    siteRef: "KHS-ROOM-101",
    pathway: "targeted_upgrade",
    customerFundedOnly: true,
    equipmentCompatibility: {
      powerVerified: true,
      internetUplinkKbps: 20000,
      audioCaptureReady: true,
      cameraMountReady: true,
      lightingChecked: true,
      notes: "Dual mic + inverter verified",
    },
    serviceQuoteUgx: 350000,
    equipmentBudgetEstimateUgx: 1800000,
    supportTier: "priority",
  });
  assert.equal(connectOrder.status, 201, JSON.stringify(connectOrder.json));
  const orderId = connectOrder.json.id;

  const approveOrder = await call(
    `/v1/admin/schools/schoolA/classroom-connect/${orderId}/transition`,
    "adm1",
    { revision: 1, status: "approved", note: "Customer-funded quote verified", confirmed: true },
    "POST",
    "admin",
    "super_admin",
  );
  assert.equal(approveOrder.status, 200);

  const assignInstaller = await call(
    `/v1/admin/schools/schoolA/classroom-connect/${orderId}/transition`,
    "adm1",
    { revision: 2, status: "installing", installerAccountId: "installerA", note: "Installer assigned", confirmed: true },
    "POST",
    "admin",
    "super_admin",
  );
  assert.equal(assignInstaller.status, 200);

  const markCommissioned = await call(
    `/v1/admin/schools/schoolA/classroom-connect/${orderId}/transition`,
    "adm1",
    { revision: 3, status: "commissioned", commissioningId: commId, trainingCompleted: true, note: "Commissioning linked", confirmed: true },
    "POST",
    "admin",
    "super_admin",
  );
  assert.equal(markCommissioned.status, 200);

  // Admin media provider two-person approval + live viewer token + emergency stop
  const keyId = "0123456789abcdef0123456789abcdef";
  const inputId = "fedcba9876543210fedcba9876543210";
  const propProvider = await call(
    "/v1/admin/schools/media-providers",
    "adm1",
    {
      provider: "private_cloudflare",
      customerDomain: "customer-peebee123.cloudflarestream.com",
      signingKeyId: keyId,
      allowedOrigins: ["learn.peebee.online", "app.peebee.online"],
      maxBitrateKbps: 1500,
      lowBandwidthAudioOnly: true,
      budgetMinutesCap: 5000,
      tokenTtlSeconds: 120,
    },
    "POST",
    "admin",
    "super_admin",
  );
  assert.equal(propProvider.status, 201, JSON.stringify(propProvider.json));

  const approveProvider = await call(
    `/v1/admin/schools/media-providers/${propProvider.json.id}/approve`,
    "adm2",
    { revision: 1, confirmed: true },
    "POST",
    "admin",
    "super_admin",
  );
  assert.equal(approveProvider.status, 200);

  // Seed a live open classroom session + room + joined online student
  await client.execute({
    sql: "INSERT INTO edu_classes(id, school_id, name, stream, kind) VALUES('cls1', 'schoolA', 'Physics 101', 'compass', 'class')",
    args: [],
  });
  await client.execute({
    sql: `INSERT INTO school_academic_account_roles(id, school_id, environment, owner_id, account_id, role, class_id, status, changed_by)
          VALUES('tr1', 'schoolA', 'live', 'ownerA', 'teacherA', 'teacher', 'cls1', 'invited', 'ownerA')`,
    args: [],
  });
  await client.execute("UPDATE school_academic_account_roles SET status='accepted', revision=2, changed_by='teacherA' WHERE id='tr1'");
  await client.execute("UPDATE school_academic_account_roles SET status='verified', revision=3, changed_by='ownerA' WHERE id='tr1'");
  await client.execute("INSERT INTO school_academic_cohorts(id,school_id,class_id,environment,stage,delivery_model,cohort_ref,created_by) VALUES('coh1','schoolA','cls1','live','compass','rotating_hybrid','C-001','ownerA')");
  await client.execute({sql:"INSERT INTO school_academic_cohort_members(id,cohort_id,school_id,class_id,environment,admission_id,learner_ref,status,changed_by) VALUES('cm1','coh1','schoolA','cls1','live',?,'KHS-2026-0001','active','ownerA')",args:[admId]});
  await client.execute({
    sql: `INSERT INTO school_academic_sessions(id, school_id, class_id, environment, stage, session_ref, kind, starts_at, ends_at, onsite_seats, online_seats, cohort_json, roster_json, status, changed_by)
          VALUES('sess1', 'schoolA', 'cls1', 'live', 'compass', 'PHY-101-L1', 'lesson', datetime('now','-5 minutes'), datetime('now','+55 minutes'), 0, 50, '["coh1"]', ?, 'scheduled', 'ownerA')`,
    args: [JSON.stringify([{admissionId:admId,cohortId:'coh1',attendance:'online'}])],
  });
  await client.execute("INSERT INTO school_classroom_readiness(session_id,school_id,environment,owner_id,teacher_role_id,teacher_role_revision,session_revision,status,capture_mode,audio_checked,video_checked,backup_checked,safeguarding_checked,changed_by) VALUES('sess1','schoolA','live','ownerA','tr1',3,1,'approved','fixed_indoor',1,1,1,1,'ownerA')");
  await client.execute({
    sql: `INSERT INTO school_private_classrooms(id, session_id, school_id, environment, owner_id, teacher_role_id, teacher_role_revision, session_revision, readiness_revision, offer_id, delivery_provider, recording_retention_days, commissioning_id, online_capacity, question_limit, poll_limit, status, opened_by)
          VALUES('room1', 'sess1', 'schoolA', 'live', 'ownerA', 'tr1', 3, 1, 1, ?, 'private_cloudflare', 30, ?, 50, 5, 10, 'open', 'teacherA')`,
    args: [propOffer.json.offer.id, commId],
  });
  await client.execute({
    sql: `INSERT INTO school_private_classroom_participants(id, room_id, school_id, environment, student_role_id, student_role_revision, admission_id, account_id)
          VALUES('part1', 'room1', 'schoolA', 'live', 'sar1', 3, ?, 'studentA')`,
    args: [admId],
  });

  // All upstream calls are intercepted; no real credentials or recordings.
  const accountKey='SCHOOL_CLOUDFLARE_STREAM_ACCOUNT_ID',tokenKey='SCHOOL_CLOUDFLARE_STREAM_API_TOKEN';
  const prevAccount=process.env[accountKey],prevToken=process.env[tokenKey];
  delete process.env[accountKey];delete process.env[tokenKey];
  t.after(()=>{for(const [k,v] of [[accountKey,prevAccount],[tokenKey,prevToken]] as const){if(v===undefined)delete process.env[k];else process.env[k]=v;}});
  let providerEnabled=true,providerSigned=false,providerUnavailable=false,stopRequests=0;
  t.mock.method(globalThis,'fetch',async (url:unknown,init?:RequestInit)=>{
    assert.equal(String(url),`https://api.cloudflare.com/client/v4/accounts/${'a'.repeat(32)}/stream/live_inputs/${inputId}`);
    if(providerUnavailable)return new Response(null,{status:503});
    if(init?.method==='PUT'){assert.deepEqual(JSON.parse(String(init.body)),{enabled:false});stopRequests++;providerEnabled=false;}
    return Response.json({success:true,result:{uid:inputId,enabled:providerEnabled,meta:{name:'School classroom room1'},playback:{hls:`https://customer-peebee123.cloudflarestream.com/${inputId}/manifest/video.m3u8`},recording:{mode:'automatic',requireSignedURLs:providerSigned,allowedOrigins:['learn.peebee.online','app.peebee.online'],hideLiveViewerCount:true},deleteRecordingAfterDays:30}});
  });
  const mediaPath="/v1/academic/sessions/sess1/private-classroom/room1/media/provision";
  const provisionBody = {
    providerInputId: inputId,
    recordingEnabled: true,
    recordingConsentVerified: true,
    lowBandwidthMode: "adaptive",
    confirmed: true,
  };
  assert.equal((await call(mediaPath,'teacherA',provisionBody)).status,503);
  process.env[accountKey]='a'.repeat(32);process.env[tokenKey]='fictional-test-token';
  assert.equal((await call(mediaPath,'teacherA',provisionBody)).status,503);
  providerSigned=true;
  const provMedia=await call(mediaPath,'teacherA',provisionBody);
  assert.equal(provMedia.status, 201, JSON.stringify(provMedia.json));
  const studentRoom=await call("/v1/academic/sessions/sess1/private-classroom","studentA");
  assert.equal(studentRoom.status,200,JSON.stringify(studentRoom.json));
  assert.equal(studentRoom.json.environment,"live");
  assert.equal(studentRoom.json.room?.hasJoined,true,JSON.stringify(studentRoom.json));
  assert.equal(studentRoom.json.media.available,true,JSON.stringify(studentRoom.json));
  assert.equal((await call("/v1/academic/sessions/sess1/private-classroom","ownerB")).status,404);
  assert.equal((await call("/v1/academic/sessions/sess1/private-classroom","ownerA")).json.media.available,false);

  assert.equal((await call(mediaPath,"teacherA",provisionBody)).status,409);

  // Mint scoped expiring viewer token with ephemeral runtime RS256 JWK (never stored in DB)
  const { privateKey } = await generateKeyPair("RS256");
  const prevJwk = process.env.CLOUDFLARE_STREAM_SIGNING_KEY_JWK;
  process.env.CLOUDFLARE_STREAM_SIGNING_KEY_JWK = JSON.stringify(await exportJWK(privateKey));
  try {
    const tokenRes = await call("/v1/academic/sessions/sess1/private-classroom/room1/media/viewer-token", "studentA", {});
    assert.equal(tokenRes.status, 200, JSON.stringify(tokenRes.json));
    assert.equal(tokenRes.json.media.provider, "private_cloudflare");
    assert.ok(String(tokenRes.json.media.hlsUrl).includes("customer-peebee123.cloudflarestream.com"));

    // A frozen roster row cannot restore access after current user verification is withdrawn.
    await client.execute("UPDATE users SET phone_verified_at=NULL WHERE id='studentA'");
    assert.equal((await call("/v1/academic/sessions/sess1/private-classroom/room1/media/viewer-token","studentA",{})).status,403);
    await client.execute("UPDATE users SET phone_verified_at=datetime('now') WHERE id='studentA'");
    providerSigned=false;
    assert.equal((await call("/v1/academic/sessions/sess1/private-classroom/room1/media/viewer-token","studentA",{})).status,403);
    providerSigned=true;
    // Unenrolled user (ownerB) MUST be denied viewer token
    const deniedToken = await call("/v1/academic/sessions/sess1/private-classroom/room1/media/viewer-token", "ownerB", {});
    assert.equal(deniedToken.status, 403);

    // Grant recording access, then trigger emergency stop -> must halt broadcast AND revoke recording grant
    const recGrant = await call("/v1/academic/sessions/sess1/private-classroom/room1/media/recording-grants", "ownerA", {
      accountId: "studentA",
      role: "student",
      validHours: 24,
    });
    assert.equal(recGrant.status, 201);

    providerUnavailable=true;
    const unconfirmed=await call("/v1/academic/sessions/sess1/private-classroom/room1/media/emergency-stop","ownerA",{reason:"Safeguarding precaution",confirmed:true});
    assert.equal(unconfirmed.status,503);
    assert.equal((await call("/v1/academic/sessions/sess1/private-classroom/room1/media/viewer-token","studentA",{})).status,403);
    providerUnavailable=false;
    const stopRes = await call("/v1/academic/sessions/sess1/private-classroom/room1/media/emergency-stop", "ownerA", {
      reason: "Safeguarding precaution",
      confirmed: true,
    });
    assert.equal(stopRes.status, 200);
    assert.equal(stopRequests,1);assert.equal(providerEnabled,false);

    // After emergency stop, viewer token MUST be denied and recording grant MUST be revoked
    const afterStopToken = await call("/v1/academic/sessions/sess1/private-classroom/room1/media/viewer-token", "studentA", {});
    assert.equal(afterStopToken.status, 403);
    const stoppedRoom=await call("/v1/academic/sessions/sess1/private-classroom","studentA");
    assert.equal(stoppedRoom.status,200,JSON.stringify(stoppedRoom.json));
    assert.equal(stoppedRoom.json.media.available,false);

    const grantRow = (await client.execute({ sql: "SELECT status FROM school_classroom_recording_grants WHERE id=?", args: [recGrant.json.id] })).rows[0];
    assert.equal(grantRow.status, "revoked");
  } finally {
    if (prevJwk === undefined) delete process.env.CLOUDFLARE_STREAM_SIGNING_KEY_JWK;
    else process.env.CLOUDFLARE_STREAM_SIGNING_KEY_JWK = prevJwk;
  }

  // Other stages use the same real authorization boundary, not sandbox data.
  for (const [stage, deliveryModel] of [["sprouts","physical"],["foundations","virtual"],["academy","rotating_hybrid"]] as const) {
    const created=await call("/v1/schools/schoolA/admissions","ownerA",{
      learnerRef:"KHS-TEST-"+stage,stage,deliveryModel,termLabel:"2026-T1"
    });
    assert.equal(created.status,201,stage+": "+JSON.stringify(created.json));
    assert.equal((await call("/v1/schools/schoolA/admissions/"+created.json.admission.id+"/transition","ownerA",{revision:1,status:"enrolled"})).status,200);
    assert.ok([403,404].includes((await call("/v1/schools/schoolB/admissions","ownerB",{learnerRef:"KHS-TEST-"+stage,stage,deliveryModel,termLabel:"2026-T1"})).status));
    await client.execute({sql:"UPDATE school_live_authorizations SET status='suspended' WHERE school_id='schoolA' AND scope=?",args:[stage]});
    assert.equal((await call("/v1/schools/schoolA/admissions","ownerA",{learnerRef:"KHS-TEST-DENIED-"+stage,stage,deliveryModel,termLabel:"2026-T1"})).status,403);
    await client.execute({sql:"UPDATE school_live_authorizations SET status='approved' WHERE school_id='schoolA' AND scope=?",args:[stage]});
  }
  client.close();
  resetSchemaCache();
  invalidateSettingsCache();
  setD1Binding(undefined);
});
