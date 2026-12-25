import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { createClient, type InArgs } from "@libsql/client/node";
import { Hono } from "hono";
import { signToken } from "../auth/jwt.js";
import { saveClarionPetitionsConfig } from "./settings.js";
import { setD1Binding, type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";
import { invalidateSettingsCache, setPlatformEnvironment } from "../lib/settings.js";
import { clarionPetitionsRoutes } from "./routes.js";
import {
  amendPetitionVersion,
  createPetitionPackage,
  createRestrictedPackageSnapshot,
  signDownloadToken,
  getPetitionBySlugOrId,
  getRestrictedRegister,
  listPetitionNotices,
  listPetitionRetention,
  markPetitionNoticeRead,
  purgeDuePetitionRegister,
  recordPetitionSubmission,
  renderPackagePdfByToken,
  setPetitionLifecycleStatus,
  setPetitionRetentionHold,
  sweepClarionPetitions,
  withdrawSignerReceipt,
} from "./service.js";
import {
  decideRestrictedExportRequest,
  issueApprovedExportDownloadLink,
  listPostSubmissionRequests,
  requestRestrictedRegisterExport,
  revokeRestrictedExportRequest,
  setPetitionsEmergencyStop,
  updatePostSubmissionRequest,
} from "./governance.js";

async function setupMemoryDb(skipGovernance = false) {
  process.env.JWT_SECRET = "synthetic-petition-test-secret";
  const client = createClient({ url: "file::memory:" });
  const folder = new URL("../db/migrations/", import.meta.url);
  for (const file of readdirSync(folder).filter((f) => f.endsWith(".sql")).sort()) {
    if (skipGovernance && file === "0341_clarion_petitions_governance.sql") continue;
    for (const sql of splitSqlStatements(readFileSync(new URL(file, folder), "utf8"))) {
      await client.execute(sql);
    }
  }
  setD1Binding({
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          return {
            sql,
            args,
            async all() {
              const r = await client.execute({ sql, args: args as InArgs });
              return { results: r.rows, success: true, meta: { changes: r.rowsAffected, last_row_id: 0 } };
            },
          };
        },
      };
    },
    async batch(statements: { sql: string; args: InArgs }[]) {
      return (await client.batch(statements, "write")).map((r) => ({
        results: r.rows,
        success: true,
        meta: { changes: r.rowsAffected, last_row_id: 0 },
      }));
    },
  } as unknown as D1Database);
  resetSchemaCache();
  invalidateSettingsCache();
  const app = new Hono().route("/v1", clarionPetitionsRoutes);
  return { client, app };
}

test("Uganda synthetic pilot: isolated OTP, consent, idempotent receipt, two-person restricted export & retention", async () => {
  const { client, app } = await setupMemoryDb();
  const path = "/v1/clarion/petitions/streetlights-for-nakiwogo";
  const call = (suffix = "", body?: unknown) =>
    app.request(path + suffix, {
      method: body === undefined ? "GET" : "POST",
      headers: { "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  try {
    await setPlatformEnvironment("live");
    assert.equal((await call()).status, 403);
    assert.equal(Number((await client.execute("SELECT COUNT(*) AS n FROM clarion_petitions")).rows[0].n), 0);

    await client.execute(
      "INSERT INTO users(id,phone,name,password_hash,role) VALUES ('draft-owner','+256700000191','Synthetic Owner','h','customer'),('draft-other','+256700000192','Synthetic Other','h','customer')",
    );
    const ownerToken = await signToken({ sub: "draft-owner", role: "customer" });
    const otherToken = await signToken({ sub: "draft-other", role: "customer" });
    const root = "/v1/clarion/petitions";
    const liveCall = (suffix: string, method = "GET", body?: unknown, token?: string) =>
      app.request(root + suffix, {
        method,
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });

    const draftInput = {
      environment: "live",
      category: "Infrastructure",
      title: "Synthetic private draft",
      summary: "Synthetic issue only",
      requestedAction: "Synthetic public action only",
      affectedAreaLabel: "Synthetic location",
      eligibilityMode: "open",
    };
    assert.equal((await liveCall("", "POST", draftInput, ownerToken)).status, 403);
    await saveClarionPetitionsConfig({ liveEnabled: true, liveCreationEnabled: true, liveSigningEnabled: true });
    invalidateSettingsCache();

    const settings = await (await liveCall("/config")).json();
    assert.equal(settings.livePublicationEnabled, false);
    assert.equal(settings.liveSigningEnabled, false);
    assert.equal((await liveCall("", "POST", { ...draftInput, backupOrganizerUserId: "draft-other" }, ownerToken)).status, 403);

    const draftRes = await liveCall("", "POST", draftInput, ownerToken);
    assert.equal(draftRes.status, 201, await draftRes.clone().text());
    const draft = (await draftRes.json()).petition;
    assert.equal(draft.status, "draft");
    assert.equal((await liveCall("/" + draft.id)).status, 404);
    assert.equal((await liveCall("/" + draft.id, "GET", undefined, otherToken)).status, 404);
    assert.equal((await liveCall("/" + draft.id, "GET", undefined, ownerToken)).status, 200);

    const reportPath = "/" + draft.id + "/results.pdf";
    assert.equal((await liveCall(reportPath)).status, 401);
    assert.equal((await liveCall(reportPath, "GET", undefined, otherToken)).status, 404);
    const preview = await liveCall(reportPath, "GET", undefined, ownerToken);
    assert.equal(preview.status, 200);
    assert.equal(preview.headers.get("Content-Type"), "application/pdf");
    assert.match(preview.headers.get("Cache-Control") ?? "", /private, no-store/);
    const previewText = await preview.text();
    assert.match(previewText, /^%PDF-1.4/);
    assert.match(previewText, /PRIVATE DRAFT/);
    assert.match(previewText, /Eligible signatures: 0/);
    assert.doesNotMatch(previewText, /Synthetic Owner|256700000191|Synthetic issue only/);

    const { petitionResultsMailto } = await import("@peebee/shared");
    const recipient = "review+test@example.org";
    assert.equal(petitionResultsMailto(draft, recipient), null);
    const closed = { ...draft, status: "closed" };
    for (const invalid of ["bad", "a@a.org,b@b.org", "a@a.org?bcc=b@b.org", "a@a.org\r\nBcc:b@b.org", "a%0d@a.org"]) {
      assert.equal(petitionResultsMailto(closed, invalid), null);
    }
    assert.equal(petitionResultsMailto({ ...closed, environment: "practice" }, recipient), null);
    assert.equal(petitionResultsMailto({ ...closed, viewerCanManage: false }, recipient), null);
    const message = new URL(petitionResultsMailto({ ...closed, title: "Roads & lights?bcc=ignore" }, recipient)!);
    assert.equal(message.pathname, recipient);
    assert.equal(message.searchParams.has("bcc"), false);
    assert.match(message.searchParams.get("body")!, /Eligible signatures: 0/);
    assert.doesNotMatch(message.searchParams.get("body")!, /Synthetic Owner|256700000191|Synthetic issue only/);

    assert.equal((await liveCall("/" + draft.id, "PATCH", { summary: "Synthetic edited summary" }, ownerToken)).status, 200);
    assert.equal((await liveCall("/" + draft.id, "PATCH", { backupOrganizerUserId: "draft-other" }, ownerToken)).status, 403);
    for (const [action, body] of [
      ["publish", {}],
      ["status", { status: "ready" }],
      ["backup/respond", { accept: true }],
      ["evidence", { title: "Synthetic document", kind: "document" }],
      ["packages", { packageKind: "public_summary" }],
    ] as const) {
      assert.equal((await liveCall("/" + draft.id + "/" + action, "POST", body, ownerToken)).status, 403, action);
    }
    assert.equal((await (await liveCall("")).json()).petitions.length, 0);
    assert.equal((await (await liveCall("/mine", "GET", undefined, ownerToken)).json()).petitions.length, 1);
    assert.equal((await (await liveCall("/mine", "GET", undefined, otherToken)).json()).petitions.length, 0);
    assert.equal(Number((await client.execute("SELECT COUNT(*) AS n FROM clarion_petition_notices")).rows[0].n), 0);
    assert.equal(Number((await client.execute("SELECT COUNT(*) AS n FROM clarion_petition_signatures")).rows[0].n), 0);
    assert.equal((await liveCall("/me/address", "PUT", { legalName: "Synthetic name", districtCode: "UG-WKS", districtName: "Wakiso" }, ownerToken)).status, 403);
    assert.equal(Number((await client.execute("SELECT COUNT(*) AS n FROM clarion_user_addresses")).rows[0].n), 0);

    // Sandbox Practice Pilot
    await setPlatformEnvironment("sandbox");
    assert.equal((await liveCall("/" + draft.id, "GET", undefined, ownerToken)).status, 403);
    const opened = await call();
    assert.equal(opened.status, 200, await opened.clone().text());
    const petition = (await opened.json()).petition;

    const phone = "+256700910098";
    assert.equal((await call("/phone-code", { phone: "+256700000123" })).status, 400);
    const codeRes = await call("/phone-code", { phone });
    assert.equal(codeRes.status, 200, await codeRes.clone().text());
    const challenge = await codeRes.json();
    const proofRes = await call("/phone-verify", { challenge: challenge.challenge, code: challenge.practiceCode });
    assert.equal(proofRes.status, 200, await proofRes.clone().text());
    const proof = await proofRes.json();

    const signing = {
      idempotencyKey: randomUUID(),
      versionId: petition.currentVersionId,
      versionHash: petition.currentVersionHash,
      legalName: "Synthetic Resident Ninety Eight",
      address: {
        districtCode: "UG-WKS",
        districtName: "Wakiso",
        municipalityCode: "UG-WKS-ENT",
        municipalityName: "Entebbe Municipality",
        ward: "Nakiwogo",
        village: "Synthetic Village",
      },
      phone,
      phoneProofToken: proof.proof,
      consentAssent: true,
      consentDisclosure: true,
      signerRelationship: "resident",
    };
    assert.equal((await call("/sign", { ...signing, versionHash: "0".repeat(64) })).status, 409);
    assert.equal((await call("/sign", { ...signing, consentDisclosure: false })).status, 400);
    const first = await call("/sign", signing);
    assert.equal(first.status, 201, await first.clone().text());
    const { receipt } = await first.json();
    assert.equal(receipt.signatureState, "eligible");
    const retry = await call("/sign", signing);
    assert.equal(retry.status, 200, await retry.clone().text());
    assert.equal((await retry.json()).receipt.receiptCode, receipt.receiptCode);
    assert.equal((await call("/sign", { ...signing, legalName: "Synthetic Different" })).status, 409);
    const share = await call("/sign", { ...signing, idempotencyKey: randomUUID(), legalName: "Synthetic Household Member" });
    assert.equal(share.status, 201, await share.clone().text());
    assert.equal((await share.json()).receipt.signatureState, "pending_review");
    assert.equal((await call("/sign", { ...signing, idempotencyKey: randomUUID(), address: { ...signing.address, municipalityCode: "UG-WKS-FAKE" } })).status, 400);
    assert.equal((await call("/register")).status, 401);

    // Mandatory two-person restricted export control
    const adminRequester = { userId: "synthetic-admin", role: "admin" };
    const independentReviewer = { userId: "synthetic-reviewer-2", role: "admin" };

    // Direct single-person restricted_register package fails closed
    await assert.rejects(
      createPetitionPackage(petition.id, adminRequester, { packageKind: "restricted_register" }),
      /two-person approval/i,
    );

    // Public summary PDF works without personal data
    const pubPkg = await createPetitionPackage(petition.id, null, { packageKind: "public_summary" });
    const pubPdf = await renderPackagePdfByToken(pubPkg.pkg.id, pubPkg.pkg.downloadToken!, null, null);
    const pubPdfText = Buffer.from(pubPdf.bytes).toString("latin1");
    assert.match(pubPdfText, /^%PDF-1.4/);
    assert.doesNotMatch(pubPdfText, /Synthetic Resident Ninety Eight|700910098/);

    // Changing the receiver or claiming a partial scope must not prepare a full private register.
    const packageCount = Number((await client.execute("SELECT COUNT(*) AS n FROM clarion_petition_packages")).rows[0].n);
    await assert.rejects(requestRestrictedRegisterExport(petition.id, adminRequester, {
      purpose: "Wrong receiver", recipientAuthorityName: "Different authority",
    }), /consented authority and office/i);
    await assert.rejects(requestRestrictedRegisterExport(petition.id, adminRequester, {
      purpose: "Wrong office", recipientOffice: "Unconsented office",
    }), /consented authority and office/i);
    await assert.rejects(requestRestrictedRegisterExport(petition.id, adminRequester, {
      purpose: "Misleading scope", fieldScope: ["legal_name"],
    }), /exact consented field scope/i);
    assert.equal(Number((await client.execute("SELECT COUNT(*) AS n FROM clarion_petition_packages")).rows[0].n), packageCount);

    // Request restricted export -> self-approval blocked -> independent approval succeeds
    const expReq = await requestRestrictedRegisterExport(petition.id, adminRequester, {
      purpose: "Synthetic submission package verification",
    });
    await assert.rejects(
      decideRestrictedExportRequest(expReq.exportRequest.id, adminRequester, {
        decision: "approved",
        note: "Self approval attempt",
      }),
      /requester cannot approve/i,
    );
    const approved = await decideRestrictedExportRequest(expReq.exportRequest.id, independentReviewer, {
      decision: "approved",
      note: "Independently verified package hash and recipient",
    });
    assert.equal(approved.status, "approved");

    const link = await issueApprovedExportDownloadLink(petition.id, expReq.exportRequest.id, adminRequester);
    const token = new URL("http://localhost" + link.downloadPath).searchParams.get("token")!;
    // Unauthenticated or wrong user fails closed
    await assert.rejects(renderPackagePdfByToken(expReq.pkg.id, token, null, null), /Sign in/);
    await assert.rejects(renderPackagePdfByToken(expReq.pkg.id, token, null, independentReviewer), /authorized exporting account/);
    const pdf = await renderPackagePdfByToken(expReq.pkg.id, token, null, adminRequester);
    assert.equal(Buffer.from(pdf.bytes).subarray(0, 4).toString(), "%PDF");

    // Pre-submission withdrawal invalidates the export approval and blocks stale download & stale submission
    await withdrawSignerReceipt(receipt.signerRef, { receiptCode: receipt.receiptCode });
    await assert.rejects(renderPackagePdfByToken(expReq.pkg.id, token, null, adminRequester), /invalidated|changed/i);
    await setPetitionLifecycleStatus(petition.id, adminRequester, { status: "closed" });
    await assert.rejects(
      recordPetitionSubmission(petition.id, adminRequester, {
        packageId: expReq.pkg.id,
        recipientAuthorityName: petition.authorityName,
        recipientOffice: petition.authorityOffice,
        channel: "practice_simulation",
      }),
      /Signer details or eligibility changed/,
    );

    const renewed = await amendPetitionVersion(petition.id, adminRequester, {
      summary: "Synthetic revised summary",
      changeReason: "Synthetic change",
      requiresReconsent: false,
    });
    assert.ok(renewed.invalidatedConsents > 0);
    assert.notEqual(renewed.petition.currentVersionHash, petition.currentVersionHash);
    assert.equal((await getPetitionBySlugOrId(petition.id)).counts.eligible, 0);

    await client.execute({ sql: "UPDATE clarion_petitions SET planned_submission_at='2000-01-01 00:00:00' WHERE id=?", args: [petition.id] });
    await sweepClarionPetitions();
    await sweepClarionPetitions();
    const ownerNotices = await listPetitionNotices("practice_org_nakiwogo");
    assert.equal(ownerNotices.filter((n) => n.kind === "handover_overdue").length, 1);
    assert.equal((await listPetitionNotices("practice_backup_nakiwogo")).filter((n) => n.kind === "handover_overdue").length, 1);
    assert.equal((await listPetitionNotices("synthetic-other")).length, 0);
    await assert.rejects(markPetitionNoticeRead("synthetic-other", ownerNotices[0].id), /not found/i);
    await markPetitionNoticeRead("practice_org_nakiwogo", ownerNotices[0].id);
    assert.ok((await listPetitionNotices("practice_org_nakiwogo"))[0].readAt);

    await setPetitionLifecycleStatus(petition.id, adminRequester, { status: "not_submitted" });
    const retention = (await listPetitionRetention()).find((r) => r.petitionId === petition.id);
    assert.ok(retention);
    assert.equal(retention!.purgedAt, null);
    await assert.rejects(purgeDuePetitionRegister(petition.id, adminRequester.userId), /Retention is not due/);
    await client.execute({ sql: "UPDATE clarion_petition_retention SET due_at='2000-01-01 00:00:00' WHERE petition_id=?", args: [petition.id] });
    await setPetitionRetentionHold(petition.id, adminRequester.userId, "Synthetic hold");
    await assert.rejects(purgeDuePetitionRegister(petition.id, adminRequester.userId), /on hold/);
    await setPetitionRetentionHold(petition.id, adminRequester.userId, null);
    const priorCounts = (await getPetitionBySlugOrId(petition.id)).counts;
    const disposed = await purgeDuePetitionRegister(petition.id, adminRequester.userId);
    assert.deepEqual(disposed, priorCounts);
    assert.equal(Number((await client.execute("SELECT COUNT(*) AS n FROM clarion_petition_signatures")).rows[0].n), 0);
    assert.deepEqual((await getPetitionBySlugOrId(petition.id)).counts, priorCounts);
    await assert.rejects(getRestrictedRegister(petition.id, adminRequester, "expired"), /disposed/);
    await assert.rejects(renderPackagePdfByToken(expReq.pkg.id, token, null, adminRequester), /disposed/);
  } finally {
    setD1Binding(undefined);
    client.close();
  }
});

test("Post-submission withdrawal, authority correction tracking, and Emergency Stop rehearsal", async () => {
  const { client, app } = await setupMemoryDb();
  const path = "/v1/clarion/petitions/streetlights-for-nakiwogo";
  const call = (suffix = "", method = "GET", body?: unknown, token?: string) =>
    app.request(path + suffix, {
      method,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

  try {
    await setPlatformEnvironment("sandbox");
    await client.execute(
      "INSERT INTO users(id,phone,name,password_hash,role) VALUES ('admin-1','+256700000201','Synthetic Admin One','h','admin'),('admin-2','+256700000202','Synthetic Admin Two','h','admin')",
    );
    const admin1 = { userId: "admin-1", role: "admin" };
    const admin2 = { userId: "admin-2", role: "admin" };

    const opened = await call();
    assert.equal(opened.status, 200);
    const petition = (await opened.json()).petition;

    // Sign with synthetic phone
    const phone = "+256700910055";
    const codeRes = await call("/phone-code", "POST", { phone });
    const ch = await codeRes.json();
    const proofRes = await call("/phone-verify", "POST", { challenge: ch.challenge, code: ch.practiceCode });
    const proof = await proofRes.json();
    const signRes = await call("/sign", "POST", {
      idempotencyKey: randomUUID(),
      versionId: petition.currentVersionId,
      versionHash: petition.currentVersionHash,
      legalName: "Synthetic Commuter Fifty Five",
      address: {
        districtCode: "UG-WKS",
        districtName: "Wakiso",
        municipalityCode: "UG-WKS-ENT",
        municipalityName: "Entebbe Municipality",
        ward: "Nakiwogo",
      },
      phone,
      phoneProofToken: proof.proof,
      consentAssent: true,
      consentDisclosure: true,
      signerRelationship: "commuter",
    });
    assert.equal(signRes.status, 201);
    const { receipt } = await signRes.json();

    // Two-person approved export + formal Practice submission handover
    const exp = await requestRestrictedRegisterExport(petition.id, admin1, { purpose: "Formal Practice handover" });
    await setPetitionLifecycleStatus(petition.id, admin1, { status: "closed" });
    const submission = {
      packageId: exp.pkg.id,
      recipientAuthorityName: petition.authorityName,
      recipientOffice: petition.authorityOffice,
      channel: "practice_simulation" as const,
    };
    // A generated snapshot is not an approved disclosure authorization.
    await assert.rejects(recordPetitionSubmission(petition.id, admin1, submission), /active independent approval/i);
    await decideRestrictedExportRequest(exp.exportRequest.id, admin2, { decision: "approved", note: "Approved by reviewer 2" });
    // A different account (including the independent reviewer) cannot reuse the requester's approval.
    await assert.rejects(recordPetitionSubmission(petition.id, admin2, submission), /active independent approval/i);
    const dl = await issueApprovedExportDownloadLink(petition.id, exp.exportRequest.id, admin1);
    const dlToken = new URL("http://localhost" + dl.downloadPath).searchParams.get("token")!;
    await recordPetitionSubmission(petition.id, admin1, {
      packageId: exp.pkg.id,
      recipientAuthorityName: petition.authorityName,
      recipientOffice: petition.authorityOffice,
      channel: "practice_simulation",
    });

    // Post-submission withdrawal creates documented authority request & honest disclosure summary
    const withdrawn = await withdrawSignerReceipt(receipt.signerRef, {
      receiptCode: receipt.receiptCode,
      reason: "Moved out of area after handover",
    });
    assert.equal(withdrawn.signatureState, "withdrawn");
    assert.equal(withdrawn.canEditOrWithdrawDirectly, false);
    assert.ok(withdrawn.disclosureSummary);
    assert.match(withdrawn.disclosureSummary!.outsidePeebeeControl, /cannot be erased/i);
    assert.equal(withdrawn.postSubmissionRequests?.length, 1);
    assert.equal(withdrawn.postSubmissionRequests![0]!.status, "pending_review");

    // Admin tracks authority request through declined/unresolved disposition
    const psReqs = await listPostSubmissionRequests({ petitionId: petition.id });
    assert.equal(psReqs.length, 1);
    const updatedPs = await updatePostSubmissionRequest(psReqs[0]!.id, admin2, {
      status: "declined_by_authority",
      reviewNote: "Reviewed minimum disclosure",
      dispositionNote: "Authority declined to amend closed docket; recorded honestly.",
    });
    assert.equal(updatedPs.status, "declined_by_authority");

    // Emergency Stop Rehearsal
    const stopRes = await setPetitionsEmergencyStop(admin1, {
      active: true,
      reason: "Rehearsal: suspected unauthorized export token reuse",
    });
    assert.equal(stopRes.emergencyStopActive, true);
    assert.ok(stopRes.restrictedTokenEpoch >= 2);
    invalidateSettingsCache();

    // Server-side enforcement blocks phone-code, sign, register, export request, download
    assert.equal((await call("/phone-code", "POST", { phone: "+256700910056" })).status, 503);
    await assert.rejects(getRestrictedRegister(petition.id, admin1, "test"), /emergency stop/i);
    await assert.rejects(requestRestrictedRegisterExport(petition.id, admin1, { purpose: "test" }), /emergency stop/i);
    await assert.rejects(renderPackagePdfByToken(exp.pkg.id, dlToken, null, admin1), /emergency stop|revoked/i);

    // Safe pathways remain available during emergency stop: receipt lookup & safeguarding report
    const lookupRes = await app.request("/v1/clarion/petitions/receipts/lookup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ signerRef: receipt.signerRef, receiptCode: receipt.receiptCode }),
    });
    assert.equal(lookupRes.status, 200);
    const reportRes = await call("/report", "POST", {
      category: "privacy_leak",
      reason: "Safeguarding report during emergency stop rehearsal",
    });
    assert.equal(reportRes.status, 201);

    // Reactivation requires owner confirmation AND independent approver
    await assert.rejects(
      setPetitionsEmergencyStop(admin2, { active: false, reason: "Incident resolved", ownerConfirmation: "wrong" }),
      /AUTHORIZE PETITION REACTIVATION/,
    );
    await assert.rejects(
      setPetitionsEmergencyStop(admin1, {
        active: false,
        reason: "Self reactivation attempt",
        ownerConfirmation: "AUTHORIZE PETITION REACTIVATION",
      }),
      /independent authorized approver/i,
    );
    const reopened = await setPetitionsEmergencyStop(admin2, {
      active: false,
      reason: "Incident investigated, tokens rotated, owner authorized reactivation",
      ownerConfirmation: "AUTHORIZE PETITION REACTIVATION",
    });
    assert.equal(reopened.emergencyStopActive, false);

    // Revocation check on a fresh export request
    const exp2 = await requestRestrictedRegisterExport(petition.id, admin1, { purpose: "Post-recovery check" });
    await decideRestrictedExportRequest(exp2.exportRequest.id, admin2, { decision: "approved", note: "Approved" });
    const dl2 = await issueApprovedExportDownloadLink(petition.id, exp2.exportRequest.id, admin1);
    const dl2Token = new URL("http://localhost" + dl2.downloadPath).searchParams.get("token")!;
    await revokeRestrictedExportRequest(exp2.exportRequest.id, admin2, "Prompt revocation test");
    await assert.rejects(renderPackagePdfByToken(exp2.pkg.id, dl2Token, null, admin1), /revoked/i);
  } finally {
    setD1Binding(undefined);
    client.close();
  }
});

test("Backup organizer permissions, authority addition request, evidence privacy moderation, and abuse reporting", async () => {
  const { client, app } = await setupMemoryDb();
  try {
    await setPlatformEnvironment("sandbox");
    await client.execute(
      `INSERT INTO users(id,phone,name,password_hash,role,admin_role) VALUES
       ('org-1','+256700000301','Synthetic Organizer','h','customer',NULL),
       ('bak-1','+256700000302','Synthetic Backup','h','customer',NULL),
       ('adm-1','+256700000303','Synthetic SuperAdmin','h','admin','super_admin')`,
    );
    const orgToken = await signToken({ sub: "org-1", role: "customer" });
    const bakToken = await signToken({ sub: "bak-1", role: "customer" });
    const admToken = await signToken({ sub: "adm-1", role: "admin" });

    const req = (url: string, method = "GET", body?: unknown, token?: string) =>
      app.request("/v1" + url, {
        method,
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });

    // 1. Organizer submits staff-reviewed authority addition request
    const authReqRes = await req(
      "/clarion/petitions/authority-requests",
      "POST",
      {
        environment: "practice",
        authorityName: "Synthetic Mukono Municipal Council",
        office: "Town Clerk",
        areaLabel: "Mukono Municipality",
        level: "municipal",
        notes: "Synthetic test request",
      },
      orgToken,
    );
    assert.equal(authReqRes.status, 201, await authReqRes.clone().text());
    const authReqId = (await authReqRes.json()).authorityRequest.id;

    // Admin approves authority request -> added to directory
    const authDecideRes = await req(
      `/admin/clarion/petitions/authority-requests/${authReqId}/decide`,
      "POST",
      { decision: "approved", note: "Verified synthetic jurisdiction", confirmationStatus: "verified" },
      admToken,
    );
    assert.equal(authDecideRes.status, 200, await authDecideRes.clone().text());
    const cfgRes = await (await req("/clarion/petitions/config")).json();
    assert.ok(cfgRes.authoritiesDirectory.some((a: { name: string }) => a.name === "Synthetic Mukono Municipal Council"));

    // 2. Organizer creates Practice petition with backup organizer invitation
    const createRes = await req(
      "/clarion/petitions",
      "POST",
      {
        environment: "practice",
        category: "Roads & Transport",
        title: "Synthetic drainage repair",
        summary: "Synthetic storm drains overflow during rains.",
        requestedAction: "Clear and line the synthetic drainage channel.",
        authorityId: "auth-entebbe-works-practice",
        affectedAreaCode: "UG-WKS-ENT",
        affectedAreaLabel: "Entebbe Municipality, Wakiso",
        eligibilityMode: "area_restricted",
        eligibilityAreaCode: "UG-WKS-ENT",
        eligibilityAreaLabel: "Entebbe Municipality, Wakiso",
        backupOrganizerName: "Synthetic Backup",
        backupOrganizerUserId: "bak-1",
      },
      orgToken,
    );
    assert.equal(createRes.status, 201, await createRes.clone().text());
    const pet = (await createRes.json()).petition;
    assert.equal((await req(`/clarion/petitions/${pet.id}/publish`, "POST", {}, orgToken)).status, 200);

    // Backup accepts invitation, still denied restricted register access until admin explicitly approves
    assert.equal((await req(`/clarion/petitions/${pet.id}/backup/respond`, "POST", { accept: true }, bakToken)).status, 200);
    assert.equal((await req(`/clarion/petitions/${pet.id}/register?purpose=check`, "GET", undefined, bakToken)).status, 403);
    assert.equal(
      (await req(`/admin/clarion/petitions/${pet.id}/backup-access`, "POST", { approved: true, note: "Verified backup" }, admToken)).status,
      200,
    );
    assert.equal((await req(`/clarion/petitions/${pet.id}/register?purpose=check`, "GET", undefined, bakToken)).status, 200);

    // Exercise the actual authenticated export endpoints with owner, independent
    // admin and backup identities; export requests cannot misstate the scope.
    const exportPath = `/clarion/petitions/${pet.id}/export-requests`;
    assert.equal((await req(exportPath, "POST", { purpose: "Wrong recipient", recipientAuthorityName: "Another council" }, orgToken)).status, 409);
    assert.equal((await req(exportPath, "POST", { purpose: "Wrong scope", fieldScope: ["legal_name"] }, orgToken)).status, 400);
    const requested = await req(exportPath, "POST", { purpose: "Synthetic authenticated export" }, orgToken);
    assert.equal(requested.status, 201, await requested.clone().text());
    const { exportRequest } = await requested.json();
    const downloadPath = `${exportPath}/${exportRequest.id}/download-link`;
    assert.equal((await req(downloadPath, "POST", {}, orgToken)).status, 403);
    const decidePath = `/admin/clarion/petitions/export-requests/${exportRequest.id}/decide`;
    const decision = { decision: "approved", note: "Independent synthetic review" };
    assert.equal((await req(decidePath, "POST", decision, orgToken)).status, 403);
    assert.equal((await req(decidePath, "POST", decision, admToken)).status, 200);
    assert.equal((await req(downloadPath, "POST", {}, bakToken)).status, 403);
    const approvedLink = await req(downloadPath, "POST", {}, orgToken);
    assert.equal(approvedLink.status, 200, await approvedLink.clone().text());
    const { downloadPath: privatePath } = await approvedLink.json();
    assert.equal((await req(privatePath.slice(3))).status, 403);
    const privatePdf = await req(privatePath.slice(3), "GET", undefined, orgToken);
    assert.equal(privatePdf.status, 200, await privatePdf.clone().text());
    assert.match(privatePdf.headers.get("Cache-Control") ?? "", /private, no-store/);
    assert.equal(Buffer.from(await privatePdf.arrayBuffer()).subarray(0, 4).toString(), "%PDF");

    // 3. Evidence defaults to pending & hidden from public until admin approves privacy review
    const evRes = await req(
      `/clarion/petitions/${pet.id}/evidence`,
      "POST",
      { title: "Synthetic culvert photo", description: "No private household details", kind: "photo" },
      orgToken,
    );
    assert.equal(evRes.status, 201);
    const ev = (await evRes.json()).evidence;
    assert.equal(ev.moderationStatus, "pending");
    const pubBefore = (await (await req(`/clarion/petitions/${pet.slug}`)).json()).petition;
    assert.equal(pubBefore.evidence.length, 0);

    assert.equal(
      (await req(`/admin/clarion/petitions/evidence/${ev.id}/moderate`, "POST", { moderationStatus: "approved", note: "No PII found" }, admToken)).status,
      200,
    );
    const pubAfter = (await (await req(`/clarion/petitions/${pet.slug}`)).json()).petition;
    assert.equal(pubAfter.evidence.length, 1);

    // 4. Abuse report -> Admin triage
    const rptRes = await req(
      `/clarion/petitions/${pet.id}/report`,
      "POST",
      { category: "misleading_claim", reason: "Synthetic test report for moderation queue" },
    );
    assert.equal(rptRes.status, 201);
    const reportId = (await rptRes.json()).report.id;
    assert.equal(
      (await req(`/admin/clarion/petitions/reports/${reportId}/decide`, "POST", { status: "reviewed", note: "Reviewed and logged" }, admToken)).status,
      200,
    );
  } finally {
    setD1Binding(undefined);
    client.close();
  }
});


test("Restricted registers fail closed before governance migration; public aggregates still work", async () => {
  const { client } = await setupMemoryDb(true);
  const admin = { userId: "practice-pre-migration-admin", role: "admin" };
  try {
    await setPlatformEnvironment("sandbox");
    const petition = await getPetitionBySlugOrId("streetlights-for-nakiwogo");
    await assert.rejects(
      createPetitionPackage(petition.id, admin, { packageKind: "restricted_register" }),
      /governance migration/i,
    );
    // Rehearse an older immutable package and already issued legacy token:
    // absence of the new table must never fall back to a one-person export.
    const legacyPkg = await createRestrictedPackageSnapshot(petition.id, admin, { purpose: "Synthetic legacy package" });
    const legacyToken = signDownloadToken({
      packageId: legacyPkg.id,
      packageKind: "restricted_register",
      actorId: admin.userId,
      exp: Date.now() + 60_000,
    });
    await assert.rejects(renderPackagePdfByToken(legacyPkg.id, legacyToken, null, admin), /governance migration/i);
    const publicPkg = await createPetitionPackage(petition.id, null, { packageKind: "public_summary" });
    const publicPdf = await renderPackagePdfByToken(publicPkg.pkg.id, publicPkg.pkg.downloadToken!, null, null);
    assert.equal(Buffer.from(publicPdf.bytes).subarray(0, 4).toString(), "%PDF");
  } finally {
    setD1Binding(undefined);
    client.close();
  }
});
