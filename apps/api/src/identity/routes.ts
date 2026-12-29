import { Hono } from "hono";
import { z } from "zod";
import { db, executeBatch } from "../db/client.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { newId } from "../lib/ids.js";
import { requireAuth } from "../auth/middleware.js";
import { policy, ready, status, event, now, type World } from "./policy.js";
import { authentic, configured, documentSession, fingerprint, liveDecision, liveSession } from "./vendors.js";
import { passkeyRoutes } from "./passkeys.js";
import { encryptSecret, isCredentialsEncryptionConfigured } from "../lib/crypto.js";
import { hasTable } from "../lib/schema.js";
import {
  getIdentityPlatformPolicy,
  identityPlatformReady,
  recomputeUserKycTier,
} from "./routing.js";
import {
  routeCheckSimSwap,
  routeStartDocumentSession,
  routeVerifyKyb,
  routeVerifyNin,
  routeVerifyPhoneKyc,
  routeVerifyTin,
} from "./adapters/index.js";
import { verifySmileIdWebhook } from "./adapters/smile-id.js";
export const identityRoutes = new Hono();
identityRoutes.use("*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});
identityRoutes.route("/keys", passkeyRoutes);
export async function cleanIdentity() {
  if (!(await ready())) return;
  const p = await policy(),
    cut = now() - p.retentionDays * 86400;
  await executeBatch([
    {
      sql: "UPDATE provider_checks SET state='expired',decided_at=? WHERE state IN ('starting','pending') AND expires_at<=?",
      args: [now(), now()],
    },
    { sql: "DELETE FROM provider_key_challenges WHERE expires_at<=?", args: [now()] },
    { sql: "DELETE FROM provider_checks WHERE created_at<?", args: [cut] },
    { sql: "DELETE FROM provider_identity_events WHERE created_at<?", args: [cut] },
    { sql: "DELETE FROM provider_identity_flags WHERE created_at<? AND reason!='staff'", args: [cut] },
  ]);
}
async function finish(
  id: string,
  decision: "approved" | "review" | "declined",
  reason: string,
  hash: string | null = null,
  attempt: string | null = null,
) {
  const p = await policy();
  const results = await executeBatch([
    {
      sql: `UPDATE provider_checks SET state=CASE WHEN ?='approved' AND ? IS NOT NULL AND EXISTS
 (SELECT 1 FROM provider_checks prior WHERE prior.environment=provider_checks.environment AND prior.user_id=provider_checks.user_id AND prior.state='approved' AND prior.document_hash<>?) THEN 'review' WHEN ?='approved' AND ?=1 AND ? IS NOT NULL AND EXISTS
 (SELECT 1 FROM provider_checks other WHERE other.environment=provider_checks.environment AND other.user_id<>provider_checks.user_id AND other.document_hash=? AND other.state='approved') THEN 'review' ELSE ? END,
 reason=?,document_hash=?,attempt_id=?,decided_at=? WHERE id=? AND state='pending' AND expires_at>? AND consent_version=?
 AND (reference_id IS NULL OR EXISTS(SELECT 1 FROM provider_checks d WHERE d.id=provider_checks.reference_id AND d.state='approved'))`,
      args: [
        decision,
        hash,
        hash,
        decision,
        p.duplicateCheck ? 1 : 0,
        hash,
        hash,
        decision,
        reason,
        hash,
        attempt,
        now(),
        id,
        now(),
        p.consentVersion,
      ],
    },
    {
      sql: `INSERT INTO provider_identity_events(id,user_id,environment,event,created_at) SELECT ?,user_id,environment,kind||'.'||state,? FROM provider_checks WHERE id=? AND changes()=1`,
      args: [newId("ive"), now(), id],
    },
    {
      sql: `DELETE FROM provider_identity_flags WHERE changes()=1 AND EXISTS (SELECT 1 FROM provider_checks s WHERE s.id=? AND s.user_id=provider_identity_flags.user_id AND s.environment=provider_identity_flags.environment AND s.state='approved' AND s.created_at>=provider_identity_flags.created_at)`,
      args: [id],
    },
    {
      sql: `INSERT OR IGNORE INTO provider_identity_flags(user_id,environment,reason,created_at) SELECT user_id,environment,'retry',? FROM provider_checks WHERE id=? AND state IN ('declined','review') AND decided_at=?`,
      args: [now(), id, now()],
    },
  ]);
  return !!results[0];
}
identityRoutes.post("/veriff", async (c) => {
  const raw = await c.req.text();
  if (!authentic(c.req.header("x-auth-client"), c.req.header("x-hmac-signature"), raw))
    return c.json({ error: "unauthorized" }, 401);
  if (!(await policy()).enabled) return c.json({ received: true });
  const data = z
    .object({
      verification: z.object({
        id: z.string().uuid(),
        attemptId: z.string().uuid().nullish(),
        vendorData: z.string(),
        status: z.string(),
        document: z.object({ country: z.string().nullish(), type: z.string().nullish(), number: z.string().nullish() }).nullish(),
      }),
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!data.success || !(await ready())) return c.json({ error: "bad_decision" }, 400);
  const v = data.data.verification;
  const row = (
    await db.execute({
      sql: "SELECT id FROM provider_checks WHERE id=? AND vendor='veriff' AND external_id=? AND environment='live' AND state='pending'",
      args: [v.vendorData, v.id],
    })
  ).rows[0];
  if (!row) return c.json({ received: true });
  const d = v.document;
  const hash = d?.country && d.type && d.number ? fingerprint(d.country, d.type, d.number) : null;
  const approved = v.status === "approved" && v.attemptId;
  if (!["approved", "declined", "review", "expired", "abandoned", "resubmission_requested"].includes(v.status))
    return c.json({ received: true });
  if (v.status !== "resubmission_requested")
    await finish(
      v.vendorData,
      approved
        ? !hash && (await policy()).duplicateCheck
          ? "review"
          : "approved"
        : v.status === "review"
          ? "review"
          : "declined",
      "veriff_" + v.status,
      hash,
      v.attemptId ?? null,
    );
  return c.json({ received: true });
});
identityRoutes.post("/webhooks/smile-id", async (c) => {
  const sig = c.req.header("x-signature") || c.req.header("signature");
  const ts = c.req.header("x-timestamp") || c.req.header("timestamp");
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  const bodySig = typeof body?.signature === "string" ? body.signature : sig;
  const bodyTs = typeof body?.timestamp === "string" ? body.timestamp : ts;
  if (!(await verifySmileIdWebhook(bodySig, bodyTs))) {
    return c.json({ error: "unauthorized" }, 401);
  }
  if (!(await identityPlatformReady()) || !body) return c.json({ received: true });

  const partnerParams = (body.PartnerParams ?? body.partner_params ?? {}) as Record<string, unknown>;
  const jobId = String(partnerParams.job_id ?? "");
  const resultCode = String(body.ResultCode ?? "");
  if (!jobId) return c.json({ received: true });

  const approved = ["0810", "1012", "1020", "1021"].includes(resultCode);
  const nextState = approved ? "approved" : resultCode ? "declined" : "review";
  const row = (
    await db.execute({
      sql: "SELECT id, user_id, environment, capability, doc_type FROM identity_verifications WHERE id = ? AND vendor = 'smile_id'",
      args: [jobId],
    })
  ).rows[0];
  if (!row) return c.json({ received: true });

  const t = now();
  await db.execute({
    sql: "UPDATE identity_verifications SET state = ?, reason = ?, decided_at = ? WHERE id = ?",
    args: [nextState, `smile_id_${resultCode || "webhook"}`, t, jobId],
  });
  if (approved) {
    const world = String(row.environment) as World;
    const userId = String(row.user_id);
    await db.execute({
      sql: `INSERT INTO user_kyc_profiles(user_id, environment, kyc_tier, liveness_verified_at, updated_at)
            VALUES(?, ?, 0, ?, ?)
            ON CONFLICT(user_id, environment) DO UPDATE SET liveness_verified_at = COALESCE(user_kyc_profiles.liveness_verified_at, excluded.liveness_verified_at), updated_at = excluded.updated_at`,
      args: [userId, world, t, t],
    });
    if (row.doc_type === "driving_permit") {
      await db.execute({
        sql: "UPDATE user_kyc_profiles SET permit_verified_at = ?, updated_at = ? WHERE user_id = ? AND environment = ?",
        args: [t, t, userId, world],
      });
    } else if (row.doc_type === "passport") {
      await db.execute({
        sql: "UPDATE user_kyc_profiles SET passport_verified_at = ?, updated_at = ? WHERE user_id = ? AND environment = ?",
        args: [t, t, userId, world],
      });
    }
    await recomputeUserKycTier(userId, world);
  }
  return c.json({ received: true });
});
identityRoutes.use("*", requireAuth);
identityRoutes.get("/me", async (c) => {
  const world = await getPlatformEnvironment(),
    p = await policy(),
    user = c.get("user").sub;
  if (!(await ready())) return c.json({ enabled: false, available: false });
  const s = await status(user, world, p);
  const keys =
    world === "live"
      ? (await db.execute({ sql: "SELECT id,created_at,last_used FROM provider_passkeys WHERE user_id=?", args: [user] })).rows
      : [];
  return c.json({
    available: true,
    world,
    enabled: world === "sandbox" ? p.sandbox : p.enabled,
    mandatory: world === "sandbox" ? p.sandbox && p.sandboxMandatory : p.enabled && p.mandatory,
    passkeys: p.passkeys && world === "live",
    keys,
    verified: s.verified,
    review: s.pending?.state === "review",
    pending: s.pending?.id,
    reason: s.flag?.reason,
    attemptsLeft: Math.max(0, Math.min(p.sessionLimit - s.starts, p.retryLimit - s.attempts)),
    latest: s.last?.state,
    kind: s.doc && p.vendor === "hybrid" ? "liveness" : "document",
    consent: p.consentText,
    version: p.consentVersion,
    retention: p.retentionDays,
  });
});
identityRoutes.post("/start", async (c) => {
  const world = await getPlatformEnvironment(),
    p = await policy(),
    user = c.get("user").sub;
  if (!(await ready()) || !(world === "sandbox" ? p.sandbox : p.enabled)) return c.json({ error: "disabled" }, 409);
  const data = z
    .object({ consent: z.literal(true), version: z.literal(p.consentVersion) })
    .safeParse(await c.req.json().catch(() => null));
  if (!data.success) return c.json({ error: "consent_required", message: "Review and accept the current consent notice." }, 400);
  await db.execute({
    sql: "UPDATE provider_checks SET state='expired',decided_at=? WHERE user_id=? AND environment=? AND state IN ('starting','pending') AND expires_at<=?",
    args: [now(), user, world, now()],
  });
  const s = await status(user, world, p);
  if (s.pending) return c.json({ error: "already_pending", message: "A check is already in progress." }, 409);
  if (s.starts >= p.sessionLimit || s.attempts >= p.retryLimit)
    return c.json({ error: "retry_limit", message: "Check limit reached. Contact support or wait for the retry window." }, 429);
  const id = newId("idv"),
    live = !!s.doc && p.vendor === "hybrid",
    vendor = world === "sandbox" ? "simulation" : live ? "aws" : "veriff";
  if (world === "live" && (!configured().veriff || (live && !configured().aws)))
    return c.json({ error: "vendor_unavailable" }, 503);
  try {
    await executeBatch([
      {
        sql: `INSERT INTO provider_checks(id,user_id,environment,vendor,kind,state,created_at,expires_at,consent_version,reference_id)
 VALUES(?,?,?,?,?,'starting',?,?,?,?)`,
        args: [
          id,
          user,
          world,
          vendor,
          live ? "liveness" : "document",
          now(),
          now() + (vendor === "aws" ? Math.min(180, p.sessionMinutes * 60) : p.sessionMinutes * 60),
          p.consentVersion,
          live ? String(s.doc!.id) : null,
        ],
      },
      {
        sql: "INSERT INTO provider_identity_events(id,user_id,environment,event,created_at) VALUES(?,?,?,'consent.start',?)",
        args: [newId("ive"), user, world, now()],
      },
    ]);
  } catch {
    return c.json({ error: "session_conflict" }, 409);
  }
  try {
    const session = vendor === "veriff" ? await documentSession(id) : vendor === "aws" ? await liveSession(id) : { id };
    const changed = await db.execute({
      sql: "UPDATE provider_checks SET state='pending',external_id=?,cost_micros=? WHERE id=? AND state='starting' AND expires_at>?",
      args: [session.id, world === "sandbox" ? 0 : Math.round((live ? p.liveCost : p.documentCost) * 1e6), id, now()],
    });
    if (!changed.rowsAffected) return c.json({ error: "expired" }, 409);
    return c.json({ id, vendor, session });
  } catch {
    await db.execute({
      sql: "UPDATE provider_checks SET state='expired',reason='vendor_unavailable',decided_at=? WHERE id=? AND state='starting'",
      args: [now(), id],
    });
    return c.json({ error: "vendor_unavailable", message: "Verification service unavailable. Please try again later." }, 503);
  }
});
identityRoutes.post("/:id/complete", async (c) => {
  const world = await getPlatformEnvironment(),
    p = await policy(),
    id = c.req.param("id")!,
    user = c.get("user").sub;
  if (!(await ready())) return c.json({ error: "disabled" }, 409);
  const check = (
    await db.execute({
      sql: "SELECT s.*,d.attempt_id source FROM provider_checks s LEFT JOIN provider_checks d ON d.id=s.reference_id AND d.user_id=s.user_id AND d.environment=s.environment AND d.state='approved' WHERE s.id=? AND s.user_id=? AND s.environment=? AND s.state='pending' AND s.expires_at>?",
      args: [id, user, world, now()],
    })
  ).rows[0];
  if (!check) return c.json({ error: "session_changed" }, 409);
  let ok = false;
  if (world === "sandbox" && p.sandbox && check.vendor === "simulation") {
    const data = z
      .object({ outcome: z.enum(["approved", "declined", "review", "mismatch", "duplicate"]) })
      .safeParse(await c.req.json().catch(() => null));
    if (!data.success) return c.json({ error: "invalid_simulation" }, 400);
    const result = data.data.outcome;
    ok = await finish(
      id,
      result === "mismatch" || result === "duplicate" ? "review" : result,
      "simulated_" + result,
      null,
      "simulated",
    );
  } else if (world === "live" && p.enabled && check.vendor === "aws" && check.source) {
    try {
      const result = await liveDecision(String(check.external_id), String(check.source), p);
      if (result === "pending") return c.json({ error: "processing", message: "Still processing. Check again shortly." }, 409);
      ok = await finish(id, result, "aws_" + result);
    } catch {
      return c.json({ error: "vendor_unavailable", message: "Check could not be completed. Retry or contact support." }, 503);
    }
  } else return c.json({ error: "forbidden" }, 403);
  if (!ok) return c.json({ error: "session_changed" }, 409);
  return c.json({ ok });
});
identityRoutes.post("/withdraw", async (c) => {
  if (!(await ready())) return c.json({ error: "unavailable" }, 503);
  const world = await getPlatformEnvironment(),
    user = c.get("user").sub;
  await executeBatch([
    {
      sql: "UPDATE provider_checks SET state='revoked',attempt_id=NULL,external_id=NULL,document_hash=NULL,reason='consent_withdrawn' WHERE user_id=? AND environment=?",
      args: [user, world],
    },
    { sql: "DELETE FROM provider_identity_flags WHERE user_id=? AND environment=?", args: [user, world] },
  ]);
  await event(user, world, "consent.withdrawn");
  return c.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Unified Identity Platform v2 (All Users: NIN, Phone KYC, TIN, KYB, Docs)
// ---------------------------------------------------------------------------
async function recordUnifiedVerification(params: {
  id: string;
  userId: string;
  world: World;
  capability: "nin" | "phone_kyc" | "sim_swap" | "tin" | "kyb" | "document" | "liveness" | "face_dedup";
  vendor: "mock" | "laboremus" | "smile_id" | "veriff" | "aws" | "nita_ughub" | "mtn_kyc" | "airtel_kyc";
  docType?: string | null;
  state: "starting" | "pending" | "review" | "approved" | "declined" | "expired";
  externalId?: string | null;
  identifierHash?: string | null;
  maskedIdentifier?: string | null;
  score?: number | null;
  claims?: Record<string, unknown>;
  reason?: string | null;
  consentVersion: string;
}) {
  const t = now();
  const claimsEncrypted =
    params.claims && isCredentialsEncryptionConfigured()
      ? await encryptSecret(JSON.stringify(params.claims))
      : null;

  await db.execute({
    sql: `INSERT INTO identity_verifications(
            id, user_id, environment, capability, vendor, doc_type, state,
            external_id, identifier_hash, masked_identifier, score, claims_encrypted,
            consent_version, reason, cost_micros, created_at, expires_at, decided_at
          ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?,?,?)`,
    args: [
      params.id,
      params.userId,
      params.world,
      params.capability,
      params.vendor,
      params.docType ?? null,
      params.state,
      params.externalId ?? null,
      params.identifierHash ?? null,
      params.maskedIdentifier ?? null,
      params.score ?? null,
      claimsEncrypted,
      params.consentVersion,
      params.reason ?? null,
      t,
      t + 1800,
      ["approved", "declined"].includes(params.state) ? t : null,
    ],
  });

  if (params.state === "approved" && (await hasTable("user_kyc_profiles"))) {
    const colMap: Partial<Record<typeof params.capability, string>> = {
      nin: "nin_verified_at",
      phone_kyc: "phone_kyc_verified_at",
      tin: "tin_verified_at",
      kyb: "kyb_verified_at",
      liveness: "liveness_verified_at",
    };
    const col =
      params.capability === "document"
        ? params.docType === "driving_permit"
          ? "permit_verified_at"
          : params.docType === "passport"
            ? "passport_verified_at"
            : null
        : colMap[params.capability] ?? null;

    await db.execute({
      sql: `INSERT INTO user_kyc_profiles(user_id, environment, kyc_tier, updated_at)
            VALUES(?, ?, 0, ?)
            ON CONFLICT(user_id, environment) DO UPDATE SET updated_at = excluded.updated_at`,
      args: [params.userId, params.world, t],
    });
    if (col) {
      await db.execute({
        sql: `UPDATE user_kyc_profiles SET ${col} = ?, updated_at = ? WHERE user_id = ? AND environment = ?`,
        args: [t, t, params.userId, params.world],
      });
    }
    await recomputeUserKycTier(params.userId, params.world);
  }
}

identityRoutes.get("/kyc/status", requireAuth, async (c) => {
  const [readyV2, world, p] = await Promise.all([
    identityPlatformReady(),
    getPlatformEnvironment(),
    getIdentityPlatformPolicy(),
  ]);
  if (!readyV2) {
    return c.json({ ready: false, enabled: p.enabled, world, kycTier: 0, profile: null });
  }
  const userId = c.get("user").sub;
  const profile =
    (
      await db.execute({
        sql: `SELECT kyc_tier, nin_verified_at, phone_kyc_verified_at, permit_verified_at,
                     passport_verified_at, tin_verified_at, kyb_verified_at,
                     liveness_verified_at, last_sim_swap_at, review_flag, updated_at
              FROM user_kyc_profiles WHERE user_id = ? AND environment = ?`,
        args: [userId, world],
      })
    ).rows[0] ?? null;
  return c.json({
    ready: true,
    enabled: p.enabled,
    world,
    kycTier: Number(profile?.kyc_tier ?? 0),
    profile,
    limits: {
      tier0DailyUgx: p.tier0WalletDailyLimitUgx,
      tier1DailyUgx: p.tier1WalletDailyLimitUgx,
      tier2DailyUgx: p.tier2WalletDailyLimitUgx,
      tier3DailyUgx: p.tier3WalletDailyLimitUgx,
    },
  });
});

identityRoutes.post("/kyc/verify-nin", requireAuth, async (c) => {
  const [readyV2, p, basePolicy, world] = await Promise.all([
    identityPlatformReady(),
    getIdentityPlatformPolicy(),
    policy(),
    getPlatformEnvironment(),
  ]);
  if (!readyV2) return c.json({ error: "migration_pending" }, 503);
  if (!p.enabled) return c.json({ error: "disabled" }, 403);
  const parsed = z
    .object({
      nin: z.string().trim().min(10).max(20),
      cardNumber: z.string().trim().max(20).optional(),
      surname: z.string().trim().max(80).optional(),
      givenNames: z.string().trim().max(80).optional(),
      dateOfBirth: z.string().trim().max(20).optional(),
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid", issues: parsed.error.issues }, 400);

  const checkId = newId("idv");
  const outcome = await routeVerifyNin({ checkId, ...parsed.data });
  const identifierHash = process.env.IDENTITY_HASH_SECRET
    ? fingerprint("UG", "NIN", parsed.data.nin)
    : null;
  await recordUnifiedVerification({
    id: checkId,
    userId: c.get("user").sub,
    world,
    capability: "nin",
    vendor: outcome.vendor,
    docType: "national_id",
    state: outcome.state,
    externalId: outcome.externalId,
    identifierHash,
    maskedIdentifier: outcome.maskedIdentifier,
    score: outcome.score,
    claims: outcome.claims,
    reason: outcome.reason,
    consentVersion: basePolicy.consentVersion,
  });
  return c.json({ id: checkId, state: outcome.state, vendor: outcome.vendor, reason: outcome.reason });
});

identityRoutes.post("/kyc/verify-phone", requireAuth, async (c) => {
  const [readyV2, p, basePolicy, world] = await Promise.all([
    identityPlatformReady(),
    getIdentityPlatformPolicy(),
    policy(),
    getPlatformEnvironment(),
  ]);
  if (!readyV2) return c.json({ error: "migration_pending" }, 503);
  if (!p.enabled) return c.json({ error: "disabled" }, 403);
  const parsed = z
    .object({
      msisdn: z.string().trim().min(9).max(20),
      firstName: z.string().trim().max(80).optional(),
      lastName: z.string().trim().max(80).optional(),
      nin: z.string().trim().max(20).optional(),
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid", issues: parsed.error.issues }, 400);

  const checkId = newId("idv");
  const [phoneOutcome, simSwapOutcome] = await Promise.all([
    routeVerifyPhoneKyc({ checkId, ...parsed.data }),
    routeCheckSimSwap({ checkId: newId("idv"), msisdn: parsed.data.msisdn }),
  ]);

  await recordUnifiedVerification({
    id: checkId,
    userId: c.get("user").sub,
    world,
    capability: "phone_kyc",
    vendor: phoneOutcome.vendor,
    docType: "msisdn",
    state: simSwapOutcome.state === "declined" ? "review" : phoneOutcome.state,
    externalId: phoneOutcome.externalId,
    maskedIdentifier: phoneOutcome.maskedIdentifier,
    score: phoneOutcome.score,
    claims: phoneOutcome.claims,
    reason: simSwapOutcome.state === "declined" ? simSwapOutcome.reason : phoneOutcome.reason,
    consentVersion: basePolicy.consentVersion,
  });

  return c.json({
    id: checkId,
    state: simSwapOutcome.state === "declined" ? "review" : phoneOutcome.state,
    vendor: phoneOutcome.vendor,
    simSwapFlagged: simSwapOutcome.state === "declined",
    reason: simSwapOutcome.state === "declined" ? simSwapOutcome.reason : phoneOutcome.reason,
  });
});

identityRoutes.post("/kyc/verify-tin", requireAuth, async (c) => {
  const [readyV2, p, basePolicy, world] = await Promise.all([
    identityPlatformReady(),
    getIdentityPlatformPolicy(),
    policy(),
    getPlatformEnvironment(),
  ]);
  if (!readyV2) return c.json({ error: "migration_pending" }, 503);
  if (!p.enabled) return c.json({ error: "disabled" }, 403);
  const parsed = z
    .object({ tin: z.string().trim().min(8).max(20), expectedName: z.string().trim().max(120).optional() })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid", issues: parsed.error.issues }, 400);

  const checkId = newId("idv");
  const outcome = await routeVerifyTin({ checkId, ...parsed.data });
  const identifierHash = process.env.IDENTITY_HASH_SECRET
    ? fingerprint("UG", "TIN", parsed.data.tin)
    : null;
  await recordUnifiedVerification({
    id: checkId,
    userId: c.get("user").sub,
    world,
    capability: "tin",
    vendor: outcome.vendor,
    docType: "tin",
    state: outcome.state,
    externalId: outcome.externalId,
    identifierHash,
    maskedIdentifier: outcome.maskedIdentifier,
    score: outcome.score,
    claims: outcome.claims,
    reason: outcome.reason,
    consentVersion: basePolicy.consentVersion,
  });
  return c.json({ id: checkId, state: outcome.state, vendor: outcome.vendor, reason: outcome.reason });
});

identityRoutes.post("/kyc/verify-kyb", requireAuth, async (c) => {
  const [readyV2, p, basePolicy, world] = await Promise.all([
    identityPlatformReady(),
    getIdentityPlatformPolicy(),
    policy(),
    getPlatformEnvironment(),
  ]);
  if (!readyV2) return c.json({ error: "migration_pending" }, 503);
  if (!p.enabled) return c.json({ error: "disabled" }, 403);
  const parsed = z
    .object({
      registrationNumber: z.string().trim().min(3).max(60),
      businessName: z.string().trim().max(160).optional(),
      tin: z.string().trim().max(20).optional(),
      kccaReference: z.string().trim().max(60).optional(),
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid", issues: parsed.error.issues }, 400);

  const checkId = newId("idv");
  const outcome = await routeVerifyKyb({ checkId, ...parsed.data });
  await recordUnifiedVerification({
    id: checkId,
    userId: c.get("user").sub,
    world,
    capability: "kyb",
    vendor: outcome.vendor,
    docType: "ursb",
    state: outcome.state,
    externalId: outcome.externalId,
    maskedIdentifier: outcome.maskedIdentifier,
    score: outcome.score,
    claims: outcome.claims,
    reason: outcome.reason,
    consentVersion: basePolicy.consentVersion,
  });
  return c.json({ id: checkId, state: outcome.state, vendor: outcome.vendor, reason: outcome.reason });
});

identityRoutes.post("/kyc/document-session", requireAuth, async (c) => {
  const [readyV2, p, basePolicy, world] = await Promise.all([
    identityPlatformReady(),
    getIdentityPlatformPolicy(),
    policy(),
    getPlatformEnvironment(),
  ]);
  if (!readyV2) return c.json({ error: "migration_pending" }, 503);
  if (!p.enabled) return c.json({ error: "disabled" }, 403);
  const parsed = z
    .object({
      docType: z.enum(["national_id", "driving_permit", "passport", "refugee_id"]),
      country: z.string().trim().length(2).optional(),
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid", issues: parsed.error.issues }, 400);

  const checkId = newId("idv");
  const session = await routeStartDocumentSession({
    checkId,
    userId: c.get("user").sub,
    docType: parsed.data.docType,
    country: parsed.data.country ?? "UG",
  });
  await recordUnifiedVerification({
    id: checkId,
    userId: c.get("user").sub,
    world,
    capability: "document",
    vendor: session.vendor,
    docType: parsed.data.docType,
    state: "pending",
    externalId: session.externalId,
    reason: `${session.vendor}_session_started`,
    consentVersion: basePolicy.consentVersion,
  });
  return c.json({ id: checkId, ...session });
});
