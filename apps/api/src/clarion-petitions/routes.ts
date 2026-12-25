import { petitionResultLines } from "@peebee/shared";
import { generateResultsPdf } from "./pdf.js";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { logActivity } from "../admin/activity.js";
import { requirePermission,hasPermission } from "../admin/permissions.js";
import { requireAuth, requireRole, resolveOptionalAuth,type RequestUser } from "../auth/middleware.js";
import { db } from "../db/client.js";
import { makeChallenge, newCode, phoneChallengeIdentity, proofIsValid, redeemChallenge } from "../lib/phone-proof.js";
import { clientIp, consume, hashKey } from "../lib/ratelimit.js";
import { sendSms, smsIsReal } from "../lib/sms-gateway.js";
import { normalizePhone } from "../lib/validation.js";
import {
  addPetitionEvidence,
  amendPetitionVersion,
  appealSignerReceipt,
  correctSignerReceipt,
  createPetitionDraft,
  createPetitionPackage,
  decideAdminReview,
  getAdminPetitionsStats,
  getPetitionBySlugOrId,
  getRestrictedRegister,
  getUserSavedAddress,
  isPetitionsSchemaReady,
  listAdminReviews,
  listAuditLog,
  LIVE_PETITION_OPERATIONS_APPROVED,
  listPetitionNotices, markPetitionNoticeRead, listPetitionRetention,setPetitionRetentionHold,purgeDuePetitionRegister,
  listMyPetitions,
  listMySignedPetitions,
  listPetitionPackages,
  listPetitions,
  lookupSignerReceipt,
  moderateEvidence,
  PetitionError,
  publishPetition,
  reconsentSignerReceipt,
  recordPetitionSubmission,
  recordSubmissionAcknowledgment,
  recordSubmissionOutcome,
  recordSubmissionRedirection,
  renderPackagePdfByToken,
  respondBackupInvitation,
  saveUserAddress,
  setBackupRegisterApproval,
  setPetitionLifecycleStatus,
  signPetition,
  updatePetitionDraft,
  withdrawSignerReceipt,
} from "./service.js";
import { getClarionPetitionsConfig, saveClarionPetitionsConfig } from "./settings.js";
import {
  assertNotEmergencyStopped,
  createAuthorityAdditionRequest,
  createPetitionReport,
  decideAuthorityAdditionRequest,
  decidePetitionReport,
  decideRestrictedExportRequest,
  issueApprovedExportDownloadLink,
  listAdminEvidence,
  listAdminExportRequests,
  listAdminReports,
  listAuthorityAdditionRequests,
  listExportRequestsForPetition,
  listPostSubmissionRequests,
  requestRestrictedRegisterExport,
  revokeRestrictedExportRequest,
  setPetitionsEmergencyStop,
  updatePostSubmissionRequest,
} from "./governance.js";

export const clarionPetitionsRoutes = new Hono();
function permissionScopedRole(user:RequestUser){return user.role==="admin"&&!hasPermission(user.adminRole,"settings.manage")?"restricted_staff":user.role;}

function handleError(c: Context, err: unknown) {
  if (err instanceof PetitionError) {
    return c.json({ error: err.code, message: err.message }, err.status);
  }
  throw err;
}

const addressSchema = z.object({
  districtCode: z.string().trim().min(2).max(40),
  districtName: z.string().trim().min(2).max(80),
  municipalityCode: z.string().trim().max(40).optional().nullable(),
  municipalityName: z.string().trim().max(100).optional().nullable(),
  ward: z.string().trim().max(100).optional().nullable(),
  village: z.string().trim().max(100).optional().nullable(),
  landmark: z.string().trim().max(160).optional().nullable(),
  streetAddress: z.string().trim().max(160).optional().nullable(),
});

const createPetitionSchema = z.object({
  environment: z.enum(["practice", "live"]).optional(),
  category: z.string().trim().min(2).max(80),
  title: z.string().trim().min(4).max(160),
  summary: z.string().trim().min(10).max(2000),
  requestedAction: z.string().trim().min(10).max(2000),
  authorityId: z.string().trim().max(80).optional().nullable(),
  authorityName: z.string().trim().max(160).optional().nullable(),
  authorityOffice: z.string().trim().max(160).optional().nullable(),
  affectedAreaCode: z.string().trim().max(40).optional().nullable(),
  affectedAreaLabel: z.string().trim().min(2).max(140),
  eligibilityMode: z.enum(["open", "area_restricted"]).default("open"),
  eligibilityAreaCode: z.string().trim().max(40).optional().nullable(),
  eligibilityAreaLabel: z.string().trim().max(140).optional().nullable(),
  requiredFields: z
    .array(z.enum(["legal_name", "district", "municipality", "ward", "village", "landmark", "phone"]))
    .max(10)
    .optional(),
  legalFormatProfileId: z.string().trim().max(80).optional(),
  targetSignatures: z.number().int().min(1).max(1000000).optional().nullable(),
  deadlineAt: z.string().trim().max(64).optional().nullable(),
  plannedSubmissionAt: z.string().trim().max(64).optional().nullable(),
  backupOrganizerName: z.string().trim().max(120).optional().nullable(),
  backupOrganizerUserId: z.string().trim().max(120).optional().nullable(),
  coverUrl: z.string().trim().max(300).optional().nullable(),
});

const signPetitionSchema = z.object({
  idempotencyKey: z.string().uuid(),
  versionId: z.string().min(1).max(120),
  versionHash: z.string().regex(/^[a-f0-9]{64}$/),
  legalName: z.string().trim().min(2).max(120),
  address: addressSchema,
  phone: z.string().trim().min(6).max(30),
  phoneProofToken: z.string().trim().max(2000).optional().nullable(),
  practiceOtpCode: z.string().trim().max(12).optional().nullable(),
  assistedVerification: z.boolean().optional(),
  assistedNote: z.string().trim().max(400).optional().nullable(),
  consentAssent: z.boolean(),
  consentDisclosure: z.boolean(),
  saveToProfile: z.boolean().optional(),
  signerRelationship: z.enum(["resident", "commuter", "business_operator", "other_stakeholder"]).optional(),
});

// ── Public Config & Discovery ───────────────────────────────────────────────

clarionPetitionsRoutes.get("/clarion/petitions/config", async (c) => {
  try {
    const config = await getClarionPetitionsConfig();
    c.header("Cache-Control", "public, max-age=30");
    return c.json({
      practiceEnabled: config.practiceEnabled,
      liveEnabled: config.liveEnabled,
      liveCreationEnabled: config.liveCreationEnabled,
      livePublicationEnabled: LIVE_PETITION_OPERATIONS_APPROVED && config.liveEnabled && config.liveCreationEnabled,
      liveSigningEnabled: LIVE_PETITION_OPERATIONS_APPROVED && config.liveSigningEnabled,
      guestSigningEnabled: config.guestSigningEnabled,
      assistedVerificationEnabled: config.assistedVerificationEnabled,
      allowedEligibilityModes: config.allowedEligibilityModes,
      allowedRequiredFields: config.allowedRequiredFields,
      authoritiesDirectory: config.authoritiesDirectory,
      legalFormatProfiles: config.legalFormatProfiles,
      retentionDays: config.retentionDays,
      emergencyStopActive: config.emergencyStopActive,
      emergencyStopReason: config.emergencyStopReason,
    });
  } catch (err) {
    return handleError(c, err);
  }
});

clarionPetitionsRoutes.get("/clarion/petitions", async (c) => {
  try {
    const user = await resolveOptionalAuth(c);
    const envRaw = c.req.query("environment");
    const environment = envRaw === "practice" || envRaw === "live" ? envRaw : undefined;
    const petitions = await listPetitions({
      environment,
      q: c.req.query("q") || undefined,
      category: c.req.query("category") || undefined,
      status: (c.req.query("status") as never) || undefined,
      viewer: user ? { userId: user.sub, role: permissionScopedRole(user) } : null,
    });
    c.header("Cache-Control", "no-store");
    return c.json({ petitions });
  } catch (err) {
    return handleError(c, err);
  }
});

// ── Signed-In User's Own Petitions & Opt-In Address ─────────────────────────

clarionPetitionsRoutes.get("/clarion/petitions/notices",requireAuth,async c=>{
 try {const notices=await listPetitionNotices(c.get("user").sub);c.header("Cache-Control","private, no-store");return c.json({notices});}catch(e){return handleError(c,e);}
});
clarionPetitionsRoutes.post("/clarion/petitions/notices/:id/read",requireAuth,async c=>{
 try{await markPetitionNoticeRead(c.get("user").sub,c.req.param("id")!);c.header("Cache-Control","private, no-store");return c.json({ok:true});}catch(e){return handleError(c,e);}
});
clarionPetitionsRoutes.get("/clarion/petitions/mine", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const petitions = await listMyPetitions({ userId: user.sub, role: permissionScopedRole(user) });
    return c.json({ petitions });
  } catch (err) {
    return handleError(c, err);
  }
});

clarionPetitionsRoutes.get("/clarion/petitions/signed", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const receipts = await listMySignedPetitions(user.sub);
    c.header("Cache-Control", "private, no-store");
    return c.json({ receipts });
  } catch (err) {
    return handleError(c, err);
  }
});

clarionPetitionsRoutes.get("/clarion/petitions/me/address", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const address = await getUserSavedAddress(user.sub);
    return c.json({ address });
  } catch (err) {
    return handleError(c, err);
  }
});

clarionPetitionsRoutes.put("/clarion/petitions/me/address", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const parsed = addressSchema.extend({ legalName: z.string().trim().min(2).max(120) }).safeParse(
      await c.req.json().catch(() => null),
    );
    if (!parsed.success) return c.json({ error: "invalid_body", message: "Provide a valid legal name and structured Ugandan address." }, 400);
    const address = await saveUserAddress(user.sub, parsed.data);
    return c.json({ address });
  } catch (err) {
    return handleError(c, err);
  }
});

// ── Private Signer Receipt Self-Service (Cross-Session / Cross-Device) ──────

clarionPetitionsRoutes.post("/clarion/petitions/receipts/lookup", async (c) => {
  try {
    const parsed = z.object({ signerRef: z.string().trim().min(4).max(40), receiptCode: z.string().trim().min(4).max(40) }).safeParse(
      await c.req.json().catch(() => null),
    );
    if (!parsed.success) return c.json({ error: "invalid_body", message: "Enter your signer reference and receipt code." }, 400);
    const receipt = await lookupSignerReceipt(parsed.data.signerRef, parsed.data.receiptCode);
    c.header("Cache-Control", "no-store");
    return c.json({ receipt });
  } catch (err) {
    return handleError(c, err);
  }
});

clarionPetitionsRoutes.post("/clarion/petitions/receipts/:signerRef/correct", async (c) => {
  try {
    const parsed = z
      .object({
        receiptCode: z.string().trim().min(4).max(40),
        legalName: z.string().trim().min(2).max(120).optional(),
        address: addressSchema.optional(),
        reason: z.string().trim().max(300).optional(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", message: "Provide valid correction details." }, 400);
    const receipt = await correctSignerReceipt(c.req.param("signerRef")!, parsed.data);
    return c.json({ receipt });
  } catch (err) {
    return handleError(c, err);
  }
});

clarionPetitionsRoutes.post("/clarion/petitions/receipts/:signerRef/withdraw", async (c) => {
  try {
    const parsed = z
      .object({ receiptCode: z.string().trim().min(4).max(40), reason: z.string().trim().max(300).optional() })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", message: "Provide your receipt code." }, 400);
    const receipt = await withdrawSignerReceipt(c.req.param("signerRef")!, parsed.data);
    return c.json({ receipt });
  } catch (err) {
    return handleError(c, err);
  }
});

clarionPetitionsRoutes.post("/clarion/petitions/receipts/:signerRef/reconsent", async (c) => {
  try {
    const parsed = z.object({receiptCode:z.string().trim().min(4).max(40),versionId:z.string().min(1).max(120),versionHash:z.string().regex(/^[a-f0-9]{64}$/),consentAssent:z.literal(true),consentDisclosure:z.literal(true)}).safeParse(
      await c.req.json().catch(() => null),
    );
    if (!parsed.success) return c.json({ error: "invalid_body", message: "Provide your receipt code." }, 400);
    const receipt = await reconsentSignerReceipt(c.req.param("signerRef")!, parsed.data);
    return c.json({ receipt });
  } catch (err) {
    return handleError(c, err);
  }
});

clarionPetitionsRoutes.post("/clarion/petitions/receipts/:signerRef/appeal", async (c) => {
  try {
    const parsed = z
      .object({ receiptCode: z.string().trim().min(4).max(40), reason: z.string().trim().min(5).max(500) })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", message: "Explain why your signature should be reviewed." }, 400);
    const result = await appealSignerReceipt(c.req.param("signerRef")!, parsed.data);
    return c.json(result);
  } catch (err) {
    return handleError(c, err);
  }
});

// ── Time-Limited Signed PDF Package Downloads ───────────────────────────────

clarionPetitionsRoutes.get("/clarion/petitions/packages/:packageId/download", async (c) => {
  try {
    const token = c.req.query("token") || "";
    const ipHash = await hashKey(clientIp(c));
    const { bytes, filename, packageKind } = await renderPackagePdfByToken(c.req.param("packageId")!, token, ipHash, await resolveOptionalAuth(c).then(u=>u?{userId:u.sub,role:permissionScopedRole(u)}:null));
    return new Response(Buffer.from(bytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": packageKind === "restricted_register" ? "private, no-store, max-age=0" : "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return handleError(c, err);
  }
});

// ── Petition Create, Read, Update, Publish, Versions, Evidence ──────────────

clarionPetitionsRoutes.post("/clarion/petitions", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const parsed = createPetitionSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: "invalid_body", message: "Check the required petition fields and try again." }, 400);
    }
    const uRes = await db.execute({ sql: "SELECT name FROM users WHERE id = ? LIMIT 1", args: [user.sub] });
    const displayName = String(uRes.rows[0]?.name || "Peebee Organizer");
    const petition = await createPetitionDraft({ userId: user.sub, role: permissionScopedRole(user), displayName }, parsed.data);
    return c.json({ petition }, 201);
  } catch (err) {
    return handleError(c, err);
  }
});

clarionPetitionsRoutes.get("/clarion/petitions/:slugOrId", async (c) => {
  try {
    const user = await resolveOptionalAuth(c);
    const petition = await getPetitionBySlugOrId(
      c.req.param("slugOrId")!,
      user ? { userId: user.sub, role: permissionScopedRole(user) } : null,
    );
    c.header("Cache-Control", "no-store");
    return c.json({ petition });
  } catch (err) {
    return handleError(c, err);
  }
});

clarionPetitionsRoutes.patch("/clarion/petitions/:id", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const parsed = createPetitionSchema.partial().safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", message: "Invalid draft update." }, 400);
    const petition = await updatePetitionDraft(c.req.param("id")!, { userId: user.sub, role: permissionScopedRole(user) }, parsed.data);
    return c.json({ petition });
  } catch (err) {
    return handleError(c, err);
  }
});

clarionPetitionsRoutes.post("/clarion/petitions/:id/publish", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const petition = await publishPetition(c.req.param("id")!, { userId: user.sub, role: permissionScopedRole(user) });
    return c.json({ petition });
  } catch (err) {
    return handleError(c, err);
  }
});

clarionPetitionsRoutes.post("/clarion/petitions/:id/versions", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const parsed = z
      .object({
        title: z.string().trim().min(4).max(160).optional(),
        summary: z.string().trim().min(10).max(2000).optional(),
        requestedAction: z.string().trim().min(10).max(2000).optional(),
        authorityName: z.string().trim().max(160).optional().nullable(),
        authorityOffice: z.string().trim().max(160).optional().nullable(),
        changeReason: z.string().trim().min(4).max(400),
        requiresReconsent: z.boolean().optional(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", message: "Provide a clear reason for the petition wording change." }, 400);
    const result = await amendPetitionVersion(c.req.param("id")!, { userId: user.sub, role: permissionScopedRole(user) }, parsed.data);
    return c.json(result);
  } catch (err) {
    return handleError(c, err);
  }
});

clarionPetitionsRoutes.post("/clarion/petitions/:id/backup/respond", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const parsed = z.object({ accept: z.boolean() }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
    const petition = await respondBackupInvitation(c.req.param("id")!, { userId: user.sub, role: permissionScopedRole(user) }, parsed.data.accept);
    return c.json({ petition });
  } catch (err) {
    return handleError(c, err);
  }
});

clarionPetitionsRoutes.post("/clarion/petitions/:id/evidence", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const parsed = z
      .object({
        title: z.string().trim().min(2).max(160),
        description: z.string().trim().max(500).optional().nullable(),
        kind: z.enum(["photo", "document"]).default("photo"),
        publicUrl: z.string().trim().max(300).optional().nullable(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", message: "Provide evidence title and type." }, 400);
    const evidence = await addPetitionEvidence(c.req.param("id")!, { userId: user.sub, role: permissionScopedRole(user) }, parsed.data);
    return c.json({ evidence }, 201);
  } catch (err) {
    return handleError(c, err);
  }
});

clarionPetitionsRoutes.post("/clarion/petitions/:id/status", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const parsed = z
      .object({
        status: z.enum(["closed", "ready", "not_submitted"]),
        plannedSubmissionAt: z.string().trim().max(64).optional().nullable(),
        note: z.string().trim().max(400).optional().nullable(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
    const petition = await setPetitionLifecycleStatus(c.req.param("id")!, { userId: user.sub, role: permissionScopedRole(user) }, parsed.data);
    return c.json({ petition });
  } catch (err) {
    return handleError(c, err);
  }
});

// ── Phone Control Verification & Signing ────────────────────────────────────

clarionPetitionsRoutes.post("/clarion/petitions/:slugOrId/phone-code", async (c) => {
  try {
    await assertNotEmergencyStopped();
    const parsed = z.object({ phone: z.string().trim().min(6).max(30) }).safeParse(
      await c.req.json().catch(() => null),
    );
    const phone = parsed.success ? normalizePhone(parsed.data.phone) : null;
    if (!parsed.success || !phone) return c.json({ error: "invalid_phone", message: "Enter a valid phone number." }, 400);

    const config = await getClarionPetitionsConfig();
    const petition = await getPetitionBySlugOrId(c.req.param("slugOrId")!, null);
    if (!["collecting","target_reached"].includes(petition.status)) return c.json({error:"not_collecting"},409);
    if (petition.environment === "live" && !(LIVE_PETITION_OPERATIONS_APPROVED && config.liveEnabled && config.liveSigningEnabled && petition.authorityStatus==="verified" && petition.legalFormatProfile.confirmationStatus==="confirmed" && petition.legalFormatProfile.acceptsDigitalAssent)) return c.json({error:"live_signing_disabled"},403);
    if (petition.environment==="practice" && !/^\+256700910\d{3}$/.test(phone)) return c.json({error:"synthetic_phone_required",message:"Use a fictional Practice phone +256700910000–999."},400);
    const ipLimit = await consume(`pet:otp-ip:${await hashKey(clientIp(c))}`, Math.max(config.rateLimitOtpPerHour * 2, 10), 3600);
    if (!ipLimit.allowed) {
      c.header("Retry-After", String(ipLimit.retryAfterSeconds));
      return c.json({ error: "rate_limited", message: "Too many verification code requests from this network. Try again later." }, 429);
    }
    const limit = await consume(`pet:otp:${await hashKey(phone)}`, config.rateLimitOtpPerHour, 3600);
    if (!limit.allowed) {
      c.header("Retry-After", String(limit.retryAfterSeconds));
      return c.json({ error: "rate_limited", message: "Too many verification code requests. Try again later." }, 429);
    }

    const code = newCode();
    const challengeObj = await makeChallenge(phone, petition.environment === "practice" ? "clarion_petition_practice" : "clarion_petition", code);

    if (petition.environment === "practice") {
      // Practice never sends real SMS; return simulated code so the full OTP flow can be tested safely.
      return c.json({ ...challengeObj, practiceCode: code, mode: "practice_simulated" as const });
    }

    if (!(await smsIsReal())) {
      return c.json({ error: "sms_not_configured", message: "SMS codes are unavailable right now. Use Assisted Verification." }, 503);
    }
    const sent = await sendSms(phone, `Your Clarion Petition verification code is ${code}. Expires in 10 minutes.`);
    if (sent.status !== "sent") {
      return c.json({ error: "sms_failed", message: "Could not send code right now. Try again or use Assisted Verification." }, 502);
    }
    return c.json({ ...challengeObj, mode: "sms" as const });
  } catch (err) {
    return handleError(c, err);
  }
});

clarionPetitionsRoutes.post("/clarion/petitions/:slugOrId/phone-verify", async (c) => {
  try {
    await assertNotEmergencyStopped();
    const parsed = z
      .object({ challenge: z.string().min(10).max(2000), code: z.string().regex(/^\d{6}$/) })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", message: "Enter the 6-digit code." }, 400);

    const identity = phoneChallengeIdentity(parsed.data.challenge);
    const petition = await getPetitionBySlugOrId(c.req.param("slugOrId")!, null);
    if (!identity || JSON.parse(identity).u !== (petition.environment === "practice" ? "clarion_petition_practice" : "clarion_petition")) return c.json({ error: "wrong_code", message: "Invalid verification challenge." }, 400);
    const attempts = await consume(`pet:otp-verify:${await hashKey(identity)}`, 5, 600);
    if (!attempts.allowed) {
      c.header("Retry-After", String(attempts.retryAfterSeconds));
      return c.json({ error: "rate_limited", message: "Too many code attempts. Request a new code." }, 429);
    }

    const res = await redeemChallenge(parsed.data.challenge, parsed.data.code);
    if (!res.ok) {
      return c.json(
        {
          error: res.reason === "expired" ? "code_expired" : "wrong_code",
          message: res.reason === "expired" ? "That code expired. Request a new one." : "That code is not right.",
        },
        400,
      );
    }
    return c.json({ proof: res.proof, phone: res.phone, expiresInSeconds: res.expiresInSeconds });
  } catch (err) {
    return handleError(c, err);
  }
});

clarionPetitionsRoutes.post("/clarion/petitions/:slugOrId/sign", async (c) => {
  try {
    const user = await resolveOptionalAuth(c);
    const parsed = signPetitionSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: "invalid_body", message: "Complete all required signing and consent fields." }, 400);
    }
    const config = await getClarionPetitionsConfig();
    const limit = await consume(`pet:sign:${await hashKey(clientIp(c))}`, config.rateLimitSignPerHour, 3600);
    if (!limit.allowed) {
      c.header("Retry-After", String(limit.retryAfterSeconds));
      return c.json({ error: "rate_limited", message: "Too many signing attempts. Please wait before trying again." }, 429);
    }

    const petition=await getPetitionBySlugOrId(c.req.param("slugOrId")!,user?{userId:user.sub,role:permissionScopedRole(user)}:null);
    let verifiedPhone: string | null = null;
    if (parsed.data.phoneProofToken && (await proofIsValid(parsed.data.phoneProofToken, parsed.data.phone, petition.environment === "practice" ? "clarion_petition_practice" : "clarion_petition"))) {
      verifiedPhone = normalizePhone(parsed.data.phone);
    } else if (user && petition.environment === "live") {
      // Reuse Peebee account's verified phone if it matches the submitted phone
      const uRes = await db.execute({ sql: "SELECT phone, phone_verified_at FROM users WHERE id = ? LIMIT 1", args: [user.sub] });
      const uPhone = uRes.rows[0]?.phone ? normalizePhone(String(uRes.rows[0].phone)) : null;
      const uVerified = Boolean(uRes.rows[0]?.phone_verified_at);
      if (uPhone && uVerified && uPhone === normalizePhone(parsed.data.phone)) {
        verifiedPhone = uPhone;
      }
    }

    const result = await signPetition({
      slugOrId: c.req.param("slugOrId")!,
      viewer: user ? { userId: user.sub, role: permissionScopedRole(user) } : null,
      verifiedPhoneFromProof: verifiedPhone,
      input: parsed.data,
    });
    c.header("Cache-Control", "no-store");
    return c.json(result, result.idempotentReplay ? 200 : 201);
  } catch (err) {
    return handleError(c, err);
  }
});

// ── Restricted Register & Packages ──────────────────────────────────────────

clarionPetitionsRoutes.get("/clarion/petitions/:id/register", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const purpose = c.req.query("purpose") || "Authorized organizer review";
    const ipHash = await hashKey(clientIp(c));
    const data = await getRestrictedRegister(c.req.param("id")!, { userId: user.sub, role: permissionScopedRole(user) }, purpose, ipHash);
    c.header("Cache-Control", "private, no-store, max-age=0");
    return c.json(data);
  } catch (err) {
    return handleError(c, err);
  }
});

clarionPetitionsRoutes.post("/clarion/petitions/:id/packages", async (c) => {
  try {
    const user = await resolveOptionalAuth(c);
    const parsed = z
      .object({
        packageKind: z.enum(["public_summary", "restricted_register"]),
        purpose: z.string().trim().max(300).optional(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
    const ipHash = await hashKey(clientIp(c));
    const result = await createPetitionPackage(
      c.req.param("id")!,
      user ? { userId: user.sub, role: permissionScopedRole(user) } : null,
      parsed.data,
      ipHash,
    );
    c.header("Cache-Control", "private, no-store");
    return c.json(result, 201);
  } catch (err) {
    return handleError(c, err);
  }
});

clarionPetitionsRoutes.get("/clarion/petitions/:id/packages", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const packages = await listPetitionPackages(c.req.param("id")!, { userId: user.sub, role: permissionScopedRole(user) });
    return c.json({ packages });
  } catch (err) {
    return handleError(c, err);
  }
});

// ── Two-Person Restricted Export Requests, Authority Requests & Reports ─────

clarionPetitionsRoutes.post("/clarion/petitions/authority-requests", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const parsed = z
      .object({
        petitionId: z.string().trim().max(80).optional().nullable(),
        environment: z.enum(["practice", "live"]).default("practice"),
        authorityName: z.string().trim().min(3).max(140),
        office: z.string().trim().max(140).optional().nullable(),
        areaCode: z.string().trim().max(32).optional().nullable(),
        areaLabel: z.string().trim().min(2).max(120),
        level: z.enum(["municipal", "district", "ministry", "parliament", "agency"]).default("municipal"),
        notes: z.string().trim().max(500).optional().nullable(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", message: "Provide authority name and area." }, 400);
    const authorityRequest = await createAuthorityAdditionRequest(
      { userId: user.sub, role: permissionScopedRole(user) },
      parsed.data,
    );
    return c.json({ authorityRequest }, 201);
  } catch (err) {
    return handleError(c, err);
  }
});

clarionPetitionsRoutes.post("/clarion/petitions/:id/export-requests", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const parsed = z
      .object({
        purpose: z.string().trim().min(5).max(300),
        recipientAuthorityName: z.string().trim().max(160).optional(),
        recipientOffice: z.string().trim().max(160).optional().nullable(),
        fieldScope: z
          .array(z.enum(["legal_name", "district", "municipality", "ward", "village", "landmark", "phone"]))
          .max(10)
          .optional(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", message: "Provide a clear purpose for restricted register export." }, 400);
    const ipHash = await hashKey(clientIp(c));
    const result = await requestRestrictedRegisterExport(
      c.req.param("id")!,
      { userId: user.sub, role: permissionScopedRole(user) },
      parsed.data,
      ipHash,
    );
    c.header("Cache-Control", "private, no-store");
    return c.json(result, 201);
  } catch (err) {
    return handleError(c, err);
  }
});

clarionPetitionsRoutes.get("/clarion/petitions/:id/export-requests", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const exportRequests = await listExportRequestsForPetition(c.req.param("id")!, {
      userId: user.sub,
      role: permissionScopedRole(user),
    });
    c.header("Cache-Control", "private, no-store");
    return c.json({ exportRequests });
  } catch (err) {
    return handleError(c, err);
  }
});

clarionPetitionsRoutes.post("/clarion/petitions/:id/export-requests/:reqId/download-link", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const ipHash = await hashKey(clientIp(c));
    const result = await issueApprovedExportDownloadLink(
      c.req.param("id")!,
      c.req.param("reqId")!,
      { userId: user.sub, role: permissionScopedRole(user) },
      ipHash,
    );
    c.header("Cache-Control", "private, no-store");
    return c.json(result);
  } catch (err) {
    return handleError(c, err);
  }
});

clarionPetitionsRoutes.post("/clarion/petitions/:id/export-requests/:reqId/revoke", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const body = (await c.req.json().catch(() => ({}))) as { reason?: string };
    const ipHash = await hashKey(clientIp(c));
    const exportRequest = await revokeRestrictedExportRequest(
      c.req.param("reqId")!,
      { userId: user.sub, role: permissionScopedRole(user) },
      typeof body?.reason === "string" ? body.reason : "Revoked by organizer",
      ipHash,
    );
    return c.json({ exportRequest });
  } catch (err) {
    return handleError(c, err);
  }
});

clarionPetitionsRoutes.post("/clarion/petitions/:id/report", async (c) => {
  try {
    const user = await resolveOptionalAuth(c);
    const parsed = z
      .object({
        category: z.enum(["privacy_leak", "impersonation", "misleading_claim", "unsafe_attachment", "abuse", "other"]),
        reason: z.string().trim().min(5).max(600),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", message: "Select a reason category and explain the concern." }, 400);
    const report = await createPetitionReport(
      c.req.param("id")!,
      user ? { userId: user.sub, role: permissionScopedRole(user) } : null,
      parsed.data,
    );
    return c.json({ report }, 201);
  } catch (err) {
    return handleError(c, err);
  }
});

clarionPetitionsRoutes.get("/clarion/petitions/:id/post-submission-requests", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const petition = await getPetitionBySlugOrId(c.req.param("id")!, {
      userId: user.sub,
      role: permissionScopedRole(user),
    });
    if (!petition.viewerCanManage) return c.json({ error: "forbidden" }, 403);
    const requests = await listPostSubmissionRequests({ petitionId: petition.id });
    c.header("Cache-Control", "private, no-store");
    return c.json({ requests });
  } catch (err) {
    return handleError(c, err);
  }
});

// ── Submission, Acknowledgment, Redirection & Outcome ───────────────────────

clarionPetitionsRoutes.post("/clarion/petitions/:id/submissions", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const parsed = z
      .object({
        packageId: z.string().trim().min(4).max(80),
        recipientAuthorityName: z.string().trim().min(2).max(160),
        recipientOffice: z.string().trim().max(160).optional().nullable(),
        channel: z.enum(["in_person", "official_portal", "registered_mail", "email_and_physical", "practice_simulation"]),
        submittedAt: z.string().trim().max(64).optional(),
        provenanceNote: z.string().trim().max(500).optional().nullable(),
        followUpAt: z.string().trim().max(64).optional().nullable(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", message: "Provide package ID, authority, and channel." }, 400);
    const result = await recordPetitionSubmission(c.req.param("id")!, { userId: user.sub, role: permissionScopedRole(user) }, parsed.data);
    return c.json(result, 201);
  } catch (err) {
    return handleError(c, err);
  }
});

clarionPetitionsRoutes.post("/clarion/petitions/:id/submissions/:subId/acknowledge", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const raw = await c.req.json().catch(() => null);
    const parsed = z
      .object({
        proofType: z.enum(["stamped_copy", "case_reference", "official_reply"]),
        reference: z.string().trim().min(3).max(200),
        note: z.string().trim().max(500).optional().nullable(),
        acknowledgedAt: z.string().trim().max(64).optional(),
      })
      .safeParse(raw);
    if (!parsed.success) {
      return c.json(
        {
          error: "invalid_proof",
          message:
            "Acknowledgment requires credible office proof (stamped_copy, case_reference, or official_reply) plus a reference. An email sent alone is not acknowledgment.",
        },
        400,
      );
    }
    const result = await recordSubmissionAcknowledgment(
      c.req.param("id")!,
      c.req.param("subId")!,
      { userId: user.sub, role: permissionScopedRole(user) },
      parsed.data,
    );
    return c.json(result);
  } catch (err) {
    return handleError(c, err);
  }
});

clarionPetitionsRoutes.post("/clarion/petitions/:id/submissions/:subId/redirect", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const parsed = z
      .object({
        redirectedToAuthority: z.string().trim().min(2).max(160),
        redirectedToOffice: z.string().trim().max(160).optional().nullable(),
        note: z.string().trim().max(500).optional().nullable(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", message: "Provide the redirected authority name." }, 400);
    const result = await recordSubmissionRedirection(
      c.req.param("id")!,
      c.req.param("subId")!,
      { userId: user.sub, role: permissionScopedRole(user) },
      parsed.data,
    );
    return c.json(result);
  } catch (err) {
    return handleError(c, err);
  }
});

clarionPetitionsRoutes.post("/clarion/petitions/:id/submissions/:subId/outcome", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const parsed = z
      .object({
        outcomeStatus: z.enum(["resolved", "partly_resolved", "declined"]),
        responseSummary: z.string().trim().min(5).max(1500),
        followUpAt: z.string().trim().max(64).optional().nullable(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", message: "Provide outcome status and response summary." }, 400);
    const result = await recordSubmissionOutcome(
      c.req.param("id")!,
      c.req.param("subId")!,
      { userId: user.sub, role: permissionScopedRole(user) },
      parsed.data,
    );
    return c.json(result);
  } catch (err) {
    return handleError(c, err);
  }
});

// ── Admin Routes (Settings, Queues, Moderation, Backup Access, Audit) ───────

clarionPetitionsRoutes.get("/admin/clarion/petitions/retention",requireAuth,requireRole("admin"),requirePermission("settings.manage"),async c=>{
 try{const cases=await listPetitionRetention();c.header("Cache-Control","private, no-store");return c.json({cases});}catch(e){return handleError(c,e);}
});
clarionPetitionsRoutes.post("/admin/clarion/petitions/retention/:id/hold",requireAuth,requireRole("admin"),requirePermission("settings.manage"),async c=>{
 try{const parsed=z.object({holdReason:z.string().trim().min(3).max(300).nullable()}).safeParse(await c.req.json().catch(()=>null));if(!parsed.success)return c.json({error:"invalid_body"},400);await setPetitionRetentionHold(c.req.param("id")!,c.get("user").sub,parsed.data.holdReason);return c.json({ok:true});}catch(e){return handleError(c,e);}
});
clarionPetitionsRoutes.post("/admin/clarion/petitions/retention/:id/dispose-practice",requireAuth,requireRole("admin"),requirePermission("settings.manage"),async c=>{
 try{const parsed=z.object({confirm:z.literal("DISPOSE SYNTHETIC REGISTER")}).safeParse(await c.req.json().catch(()=>null));if(!parsed.success)return c.json({error:"confirmation_required"},400);const counts=await purgeDuePetitionRegister(c.req.param("id")!,c.get("user").sub);return c.json({counts});}catch(e){return handleError(c,e);}
});

clarionPetitionsRoutes.get(
  "/admin/clarion/petitions/config",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    try {
      const [config, schemaReady, stats] = await Promise.all([
        getClarionPetitionsConfig(),
        isPetitionsSchemaReady(),
        getAdminPetitionsStats(),
      ]);
      return c.json({ config, schemaReady, stats, liveOperationsApproved: LIVE_PETITION_OPERATIONS_APPROVED });
    } catch (err) {
      return handleError(c, err);
    }
  },
);

clarionPetitionsRoutes.put(
  "/admin/clarion/petitions/config",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    try {
      const body = await c.req.json().catch(() => null);
      if (!body || typeof body !== "object") return c.json({ error: "invalid_body" }, 400);
      const { before, after } = await saveClarionPetitionsConfig(body as Record<string, unknown>);
      const admin = c.get("user");
      await logActivity({
        actor: admin,
        action: "settings.clarion_petitions.update",
        entityType: "settings",
        entityId: "clarion_petitions_config",
        summary: `Updated Clarion Petitions policy (practice=${after.practiceEnabled}, live=${after.liveEnabled})`,
        before,
        after,
      });
      return c.json({ config: after });
    } catch (err) {
      return handleError(c, err);
    }
  },
);

clarionPetitionsRoutes.get(
  "/admin/clarion/petitions/reviews",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    try {
      const reviews = await listAdminReviews(c.req.query("status") || undefined);
      return c.json({ reviews });
    } catch (err) {
      return handleError(c, err);
    }
  },
);

clarionPetitionsRoutes.post(
  "/admin/clarion/petitions/reviews/:reviewId/decide",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    try {
      const admin = c.get("user");
      const parsed = z
        .object({ decision: z.enum(["approved", "rejected", "more_info_needed"]), note: z.string().trim().min(3).max(500) })
        .safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: "invalid_body", message: "Provide a decision and audit note." }, 400);
      const review = await decideAdminReview(c.req.param("reviewId")!, admin.sub, parsed.data);
      return c.json({ review });
    } catch (err) {
      return handleError(c, err);
    }
  },
);

clarionPetitionsRoutes.post(
  "/admin/clarion/petitions/evidence/:evidenceId/moderate",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    try {
      const admin = c.get("user");
      const parsed = z
        .object({ moderationStatus: z.enum(["approved", "rejected", "redacted"]), note: z.string().trim().max(400).optional() })
        .safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
      const evidence = await moderateEvidence(c.req.param("evidenceId")!, admin.sub, parsed.data);
      return c.json({ evidence });
    } catch (err) {
      return handleError(c, err);
    }
  },
);

clarionPetitionsRoutes.post(
  "/admin/clarion/petitions/:id/backup-access",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    try {
      const admin = c.get("user");
      const parsed = z.object({ approved: z.boolean(), note: z.string().trim().max(400).optional() }).safeParse(
        await c.req.json().catch(() => null),
      );
      if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
      const petition = await setBackupRegisterApproval(c.req.param("id")!, admin.sub, parsed.data.approved, parsed.data.note);
      return c.json({ petition });
    } catch (err) {
      return handleError(c, err);
    }
  },
);

clarionPetitionsRoutes.get(
  "/admin/clarion/petitions/audit",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    try {
      const entries = await listAuditLog(c.req.query("petitionId") || undefined);
      return c.json({ entries });
    } catch (err) {
      return handleError(c, err);
    }
  },
);

clarionPetitionsRoutes.get(
  "/admin/clarion/petitions/export-requests",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    try {
      const exportRequests = await listAdminExportRequests(c.req.query("status") || undefined);
      c.header("Cache-Control", "private, no-store");
      return c.json({ exportRequests });
    } catch (err) {
      return handleError(c, err);
    }
  },
);

clarionPetitionsRoutes.post(
  "/admin/clarion/petitions/export-requests/:reqId/decide",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    try {
      const admin = c.get("user");
      const parsed = z
        .object({
          decision: z.enum(["approved", "rejected"]),
          note: z.string().trim().min(3).max(400),
          expiresInMinutes: z.number().int().min(2).max(60).optional(),
        })
        .safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: "invalid_body", message: "Provide decision and audit note." }, 400);
      const ipHash = await hashKey(clientIp(c));
      const exportRequest = await decideRestrictedExportRequest(
        c.req.param("reqId")!,
        { userId: admin.sub, role: "admin" },
        parsed.data,
        ipHash,
      );
      return c.json({ exportRequest });
    } catch (err) {
      return handleError(c, err);
    }
  },
);

clarionPetitionsRoutes.post(
  "/admin/clarion/petitions/export-requests/:reqId/revoke",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    try {
      const admin = c.get("user");
      const parsed = z.object({ reason: z.string().trim().min(3).max(300) }).safeParse(
        await c.req.json().catch(() => null),
      );
      if (!parsed.success) return c.json({ error: "invalid_body", message: "Provide revocation reason." }, 400);
      const ipHash = await hashKey(clientIp(c));
      const exportRequest = await revokeRestrictedExportRequest(
        c.req.param("reqId")!,
        { userId: admin.sub, role: "admin" },
        parsed.data.reason,
        ipHash,
      );
      return c.json({ exportRequest });
    } catch (err) {
      return handleError(c, err);
    }
  },
);

clarionPetitionsRoutes.get(
  "/admin/clarion/petitions/evidence",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    try {
      const evidence = await listAdminEvidence(c.req.query("status") || undefined);
      return c.json({ evidence });
    } catch (err) {
      return handleError(c, err);
    }
  },
);

clarionPetitionsRoutes.get(
  "/admin/clarion/petitions/authority-requests",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    try {
      const authorityRequests = await listAuthorityAdditionRequests(c.req.query("status") || undefined);
      return c.json({ authorityRequests });
    } catch (err) {
      return handleError(c, err);
    }
  },
);

clarionPetitionsRoutes.post(
  "/admin/clarion/petitions/authority-requests/:reqId/decide",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    try {
      const admin = c.get("user");
      const parsed = z
        .object({
          decision: z.enum(["approved", "rejected"]),
          note: z.string().trim().min(3).max(400),
          confirmationStatus: z.enum(["verified", "unconfirmed"]).optional(),
          approvedContactChannel: z.string().trim().max(200).optional(),
          confirmationEvidence: z.string().trim().max(300).optional(),
        })
        .safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: "invalid_body", message: "Provide decision and review note." }, 400);
      const authorityRequest = await decideAuthorityAdditionRequest(c.req.param("reqId")!, admin.sub, parsed.data);
      return c.json({ authorityRequest });
    } catch (err) {
      return handleError(c, err);
    }
  },
);

clarionPetitionsRoutes.get(
  "/admin/clarion/petitions/reports",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    try {
      const reports = await listAdminReports(c.req.query("status") || undefined);
      return c.json({ reports });
    } catch (err) {
      return handleError(c, err);
    }
  },
);

clarionPetitionsRoutes.post(
  "/admin/clarion/petitions/reports/:reportId/decide",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    try {
      const admin = c.get("user");
      const parsed = z
        .object({
          status: z.enum(["reviewed", "dismissed", "action_taken"]),
          note: z.string().trim().min(3).max(400),
        })
        .safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: "invalid_body", message: "Provide status and review note." }, 400);
      const report = await decidePetitionReport(c.req.param("reportId")!, admin.sub, parsed.data);
      return c.json({ report });
    } catch (err) {
      return handleError(c, err);
    }
  },
);

clarionPetitionsRoutes.get(
  "/admin/clarion/petitions/post-submission-requests",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    try {
      const requests = await listPostSubmissionRequests({ status: c.req.query("status") || undefined });
      c.header("Cache-Control", "private, no-store");
      return c.json({ requests });
    } catch (err) {
      return handleError(c, err);
    }
  },
);

clarionPetitionsRoutes.post(
  "/admin/clarion/petitions/post-submission-requests/:reqId",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    try {
      const admin = c.get("user");
      const parsed = z
        .object({
          status: z.enum([
            "pending_review",
            "approved_for_dispatch",
            "dispatched_manually",
            "acknowledged_by_authority",
            "declined_by_authority",
            "unresolved",
          ]),
          reviewNote: z.string().trim().max(400).optional().nullable(),
          authorityReference: z.string().trim().max(160).optional().nullable(),
          dispositionNote: z.string().trim().max(500).optional().nullable(),
        })
        .safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
      const request = await updatePostSubmissionRequest(
        c.req.param("reqId")!,
        { userId: admin.sub, role: "admin" },
        parsed.data,
      );
      return c.json({ request });
    } catch (err) {
      return handleError(c, err);
    }
  },
);

clarionPetitionsRoutes.post(
  "/admin/clarion/petitions/emergency-stop",
  requireAuth,
  requireRole("admin"),
  requirePermission("settings.manage"),
  async (c) => {
    try {
      const admin = c.get("user");
      const parsed = z
        .object({
          active: z.boolean(),
          reason: z.string().trim().min(5).max(400),
          ownerConfirmation: z.string().trim().max(120).optional(),
        })
        .safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: "invalid_body", message: "Provide active state and clear incident reason." }, 400);
      const result = await setPetitionsEmergencyStop({ userId: admin.sub, role: "admin" }, parsed.data);
      await logActivity({
        actor: admin,
        action: parsed.data.active ? "clarion_petitions.emergency_stop.activate" : "clarion_petitions.emergency_stop.reactivate",
        entityType: "settings",
        entityId: "clarion_petitions_config",
        summary: `${parsed.data.active ? "ACTIVATED" : "REACTIVATED after"} Clarion Petitions emergency stop: ${parsed.data.reason}`,
        before: { emergencyStopActive: !parsed.data.active },
        after: result,
      });
      return c.json(result);
    } catch (err) {
      return handleError(c, err);
    }
  },
);

clarionPetitionsRoutes.get("/clarion/petitions/:id/results.pdf", requireAuth, async (c) => {
  try {
    const user = c.get("user");
    const petition = await getPetitionBySlugOrId(c.req.param("id")!, {
      userId: user.sub, role: permissionScopedRole(user),
    });
    if (!petition.viewerCanManage) return c.json({ error: "not_found" }, 404);
    const watermark = petition.environment === "practice" ? "PRACTICE | Simulated results"
      : petition.status === "draft" ? "PRIVATE DRAFT | Preview only" : undefined;
    const bytes = generateResultsPdf(petitionResultLines(petition), watermark);
    return new Response(Buffer.from(bytes), { headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="clarion-results.pdf"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    } });
  } catch (err) {
    return handleError(c, err);
  }
});
