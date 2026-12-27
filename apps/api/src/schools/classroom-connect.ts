import { Hono, type Context } from "hono";
import { z } from "zod";
import type { JWK } from "jose";
import {
  SCHOOL_CLASSROOM_PATHWAYS,
  type SchoolClassroomConnectOrder,
  type SchoolClassroomMediaSessionView,
  type SchoolMediaProviderConfig,
} from "@peebee/shared";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { requirePermission, requireSuperAdmin } from "../admin/permissions.js";
import { logActivity } from "../admin/activity.js";
import { clientIp } from "../lib/ratelimit.js";
import { db, executeBatch } from "../db/client.js";
import { hasTable } from "../lib/schema.js";
import { newId } from "../lib/ids.js";
import {
  getSchoolEnvironment,
  isSchoolLiveAuthorized,
  schoolLiveAuthorizedSQL,
  schoolRefSchema,
} from "./live-authorization.js";
import { privateSchoolCloudflareInput, privateSchoolCloudflareViewer } from "./private-classroom-media.js";
import { verifySchoolInput, stopSchoolInput } from "./private-classroom-provider.js";

// A frozen room participant alone is not authority. Require the current staff appointment,
// school leadership, session revision, and active verified account on every read.
const currentTeacher = `EXISTS(SELECT 1 FROM school_academic_account_roles t JOIN users u ON u.id=t.account_id
  WHERE t.id=r.teacher_role_id AND t.revision=r.teacher_role_revision AND t.environment=r.environment
    AND t.school_id=r.school_id AND t.owner_id=r.owner_id AND t.account_id=r.opened_by AND t.class_id=x.class_id
    AND t.role='teacher' AND t.status='verified' AND u.status='active' AND u.role='customer'
    AND (u.email_verified_at IS NOT NULL OR u.phone_verified_at IS NOT NULL))`;
const currentRoom = `r.owner_id=s.owner_id AND x.school_id=r.school_id AND x.revision=r.session_revision
  AND x.kind='lesson' AND x.status='scheduled' AND x.online_seats>0 AND julianday(x.starts_at)<=julianday('now')
  AND julianday(x.ends_at)>julianday('now') AND ${currentTeacher}
  AND EXISTS(SELECT 1 FROM school_classroom_readiness q WHERE q.session_id=x.id AND q.school_id=r.school_id AND q.environment=r.environment
    AND q.owner_id=s.owner_id AND q.teacher_role_id=r.teacher_role_id AND q.teacher_role_revision=r.teacher_role_revision
    AND q.session_revision=r.session_revision AND q.revision=r.readiness_revision AND q.status='approved'
    AND q.audio_checked=1 AND q.video_checked=1 AND q.backup_checked=1 AND q.safeguarding_checked=1)`;
const currentStudent = `EXISTS(SELECT 1 FROM school_private_classroom_participants p
  JOIN school_academic_account_roles m ON m.id=p.student_role_id AND m.revision=p.student_role_revision
  JOIN users u ON u.id=m.account_id
  JOIN school_academic_admissions a ON a.id=m.admission_id AND a.school_id=m.school_id AND a.environment=m.environment
  JOIN json_each(x.roster_json) j ON json_extract(j.value,'$.admissionId')=a.id AND json_extract(j.value,'$.attendance')='online'
  JOIN school_academic_cohort_members cm ON cm.admission_id=a.id AND cm.class_id=x.class_id AND cm.school_id=x.school_id
    AND cm.environment=x.environment AND cm.cohort_id=json_extract(j.value,'$.cohortId') AND cm.status='active'
  WHERE p.room_id=r.id AND p.school_id=r.school_id AND p.environment=r.environment AND p.account_id=?
    AND m.account_id=p.account_id AND m.admission_id=p.admission_id AND m.school_id=r.school_id AND m.owner_id=r.owner_id
    AND m.environment=r.environment AND m.role='student' AND m.status='verified' AND a.status='enrolled' AND a.stage=x.stage
    AND u.role='customer' AND u.status='active' AND (u.phone_verified_at IS NOT NULL OR u.email_verified_at IS NOT NULL))`;
const stageScoped = (schoolId:string,stage:unknown,env:'sandbox'|'live') =>
  stage==='foundations'||stage==='academy'||stage==='compass' ? isSchoolLiveAuthorized(schoolId,stage==='compass'?'campus':stage,env) : Promise.resolve(false);


const idSchema = z.string().min(1).max(160);
const revSchema = z.number().int().min(1);
const ALLOWED_ORIGINS = [
  "peebee.online",
  "www.peebee.online",
  "app.peebee.online",
  "learn.peebee.online",
  "provider.peebee.online",
] as const;

const mediaReady = async () =>
  (
    await Promise.all([
      "school_classroom_media_providers",
      "school_classroom_media_sessions",
      "school_classroom_recording_grants",
      "school_classroom_media_audit",
      "school_private_classrooms",
      "school_classroom_commissioning",
    ].map(hasTable))
  ).every(Boolean);

const connectReady = async () =>
  (await hasTable("school_classroom_connect_orders")) && (await hasTable("school_classroom_connect_audit"));

type Row = Record<string, unknown>;
const fail = (c: Context, status: 400 | 403 | 404 | 409 | 503, error: string, message: string) =>
  c.json({ error, message }, status);

function shapeProvider(r: Row): SchoolMediaProviderConfig {
  return {
    id: String(r.id),
    environment: String(r.environment) as "sandbox" | "live",
    provider: String(r.provider) as SchoolMediaProviderConfig["provider"],
    customerDomain: String(r.customer_domain),
    signingKeyId: String(r.signing_key_id),
    allowedOrigins: JSON.parse(String(r.allowed_origins_json)),
    maxBitrateKbps: Number(r.max_bitrate_kbps),
    lowBandwidthAudioOnly: Number(r.low_bandwidth_audio_only) === 1,
    budgetMinutesCap: Number(r.budget_minutes_cap),
    tokenTtlSeconds: Number(r.token_ttl_seconds),
    status: String(r.status) as SchoolMediaProviderConfig["status"],
    revision: Number(r.revision),
    proposedBy: String(r.proposed_by),
    approvedBy: r.approved_by ? String(r.approved_by) : null,
    approvedAt: r.approved_at ? String(r.approved_at) : null,
  };
}

function shapeMediaSession(r: Row): SchoolClassroomMediaSessionView {
  return {
    id: String(r.id),
    roomId: String(r.room_id),
    provider: String(r.provider) as SchoolClassroomMediaSessionView["provider"],
    providerInputId: String(r.provider_input_id),
    recordingEnabled: Number(r.recording_enabled) === 1,
    recordingConsentVerified: Number(r.recording_consent_verified) === 1,
    recordingRetentionDays: r.recording_retention_days === null ? null : Number(r.recording_retention_days),
    recordingDeleteAfter: r.recording_delete_after ? String(r.recording_delete_after) : null,
    lowBandwidthMode: String(r.low_bandwidth_mode) as SchoolClassroomMediaSessionView["lowBandwidthMode"],
    status: String(r.status) as SchoolClassroomMediaSessionView["status"],
    revision: Number(r.revision),
    emergencyStoppedAt: r.emergency_stopped_at ? String(r.emergency_stopped_at) : null,
    emergencyStopReason: r.emergency_stop_reason ? String(r.emergency_stop_reason) : null,
  };
}

function shapeConnectOrder(r: Row): SchoolClassroomConnectOrder {
  return {
    id: String(r.id),
    schoolId: String(r.school_id),
    environment: String(r.environment) as "sandbox" | "live",
    siteRef: String(r.site_ref),
    pathway: String(r.pathway) as SchoolClassroomConnectOrder["pathway"],
    customerFundedOnly: true,
    equipmentCompatibility: JSON.parse(String(r.equipment_compatibility_json)),
    serviceQuoteUgx: Number(r.service_quote_ugx),
    equipmentBudgetEstimateUgx: Number(r.equipment_budget_estimate_ugx),
    installerAccountId: r.installer_account_id ? String(r.installer_account_id) : null,
    commissioningId: r.commissioning_id ? String(r.commissioning_id) : null,
    trainingCompleted: Number(r.training_completed) === 1,
    supportTier: String(r.support_tier) as SchoolClassroomConnectOrder["supportTier"],
    supportNotes: String(r.support_notes ?? ""),
    status: String(r.status) as SchoolClassroomConnectOrder["status"],
    revision: Number(r.revision),
    proposedBy: String(r.proposed_by),
    approvedBy: r.approved_by ? String(r.approved_by) : null,
    approvedAt: r.approved_at ? String(r.approved_at) : null,
    createdAt: String(r.created_at),
  };
}

/**
 * Reads Cloudflare Stream private signing JWK from runtime environment/secrets only.
 * Secrets are never stored in D1 or returned to clients.
 */
function readCloudflareSigningJwk(): JWK | null {
  const raw = process.env.CLOUDFLARE_STREAM_SIGNING_KEY_JWK;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as JWK) : null;
  } catch {
    return null;
  }
}

export const schoolClassroomConnectRoutes = new Hono();
const routes = schoolClassroomConnectRoutes;

const adminView = [requireAuth, requireRole("admin"), requirePermission("settings.view")] as const;
const adminManage = [requireAuth, requireRole("admin"), requirePermission("settings.manage")] as const;
const superAdmin = [requireAuth, requireRole("admin"), requireSuperAdmin()] as const;

for (const path of [
  "/admin/schools/media-providers",
  "/admin/schools/media-providers/*",
  "/academic/sessions/:sessionId/private-classroom/:roomId/media/*",
  "/schools/:schoolId/classroom-connect",
  "/schools/:schoolId/classroom-connect/*",
  "/admin/schools/:schoolId/classroom-connect",
  "/admin/schools/:schoolId/classroom-connect/*",
]) {
  routes.use(path, async (c, next) => {
    c.header("Cache-Control", "private, no-store");
    await next();
  });
}

// ============================================================================
// PART A: ADMIN MEDIA PROVIDER REGISTRY (NO SECRETS IN DB)
// ============================================================================

routes.get("/admin/schools/media-providers", ...adminView, async (c) => {
  const env = await getSchoolEnvironment();
  if (!env || !(await mediaReady())) {
    return c.json({ ready: false, environment: env, signingKeyConfigured: !!readCloudflareSigningJwk(), providers: [] });
  }
  const rows = (
    await db.execute({
      sql: "SELECT * FROM school_classroom_media_providers WHERE environment=? ORDER BY changed_at DESC LIMIT 50",
      args: [env],
    })
  ).rows;
  return c.json({
    ready: true,
    environment: env,
    signingKeyConfigured: !!readCloudflareSigningJwk(),
    providers: rows.map((r) => shapeProvider(r as Row)),
  });
});

routes.post("/admin/schools/media-providers", ...adminManage, async (c) => {
  const env = await getSchoolEnvironment();
  if (!env || !(await mediaReady())) return fail(c, 503, "migration_required", "Media provider schema unavailable.");
  const parsed = z
    .object({
      provider: z.enum(["private_cloudflare", "licensed_education_player", "private_conference"]),
      customerDomain: z.string().regex(/^customer-[a-z0-9]+\.cloudflarestream\.com$|^[a-z0-9.-]+\.[a-z]{2,}$/),
      signingKeyId: z.string().regex(/^[a-f0-9]{32}$/i),
      allowedOrigins: z.array(z.enum(ALLOWED_ORIGINS)).min(1).max(5),
      maxBitrateKbps: z.number().int().min(128).max(8000).default(1500),
      lowBandwidthAudioOnly: z.boolean().default(true),
      budgetMinutesCap: z.number().int().min(60).max(1_000_000).default(10000),
      tokenTtlSeconds: z.number().int().min(30).max(300).default(180),
    })
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const d = parsed.data;
  const actor = c.get("user");
  const id = newId("smp");
  const w = await db.execute({
    sql: `INSERT OR IGNORE INTO school_classroom_media_providers
          (id, environment, provider, customer_domain, signing_key_id, allowed_origins_json, max_bitrate_kbps, low_bandwidth_audio_only, budget_minutes_cap, token_ttl_seconds, status, proposed_by, changed_by)
          SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'proposed', ?, ?
          WHERE NOT EXISTS(
            SELECT 1 FROM school_classroom_media_providers
            WHERE environment=? AND provider=? AND status IN ('proposed','approved')
          )`,
    args: [
      id,
      env,
      d.provider,
      d.customerDomain,
      d.signingKeyId,
      JSON.stringify([...new Set(d.allowedOrigins)]),
      d.maxBitrateKbps,
      d.lowBandwidthAudioOnly ? 1 : 0,
      d.budgetMinutesCap,
      d.tokenTtlSeconds,
      actor.sub,
      actor.sub,
      env,
      d.provider,
    ],
  });
  if (w.rowsAffected !== 1) return fail(c, 409, "provider_exists", "A proposed or approved config already exists for this provider.");
  await logActivity({
    actor,
    action: "schools.media_provider_proposed",
    entityType: "settings",
    entityId: id,
    summary: `Proposed ${d.provider} media configuration (${env})`,
    after: { id, provider: d.provider, customerDomain: d.customerDomain },
    ip: clientIp(c),
  });
  return c.json({ ok: true, id }, 201);
});

routes.post("/admin/schools/media-providers/:id/:decision", ...superAdmin, async (c) => {
  const env = await getSchoolEnvironment();
  if (!env || !(await mediaReady())) return fail(c, 503, "migration_required", "Media provider schema unavailable.");
  const id = c.req.param("id") ?? "";
  const decision = z.enum(["approve", "suspend", "revoke"]).safeParse(c.req.param("decision"));
  if (!decision.success) return fail(c, 400, "invalid_decision", "Invalid provider decision.");
  const parsed = z.object({ revision: revSchema, confirmed: z.literal(true) }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const actor = c.get("user");

  const d = decision.data;
  const w =
    d === "approve"
      ? await db.execute({
          sql: `UPDATE school_classroom_media_providers
                SET status='approved', approved_by=?, approved_at=datetime('now'), revision=revision+1, changed_by=?, changed_at=datetime('now')
                WHERE id=? AND environment=? AND status='proposed' AND revision=? AND proposed_by<>?`,
          args: [actor.sub, actor.sub, id, env, parsed.data.revision, actor.sub],
        })
      : await db.execute({
          sql: `UPDATE school_classroom_media_providers
                SET status=?, revision=revision+1, changed_by=?, changed_at=datetime('now')
                WHERE id=? AND environment=? AND status IN ('proposed','approved','suspended') AND revision=?`,
          args: [d === "suspend" ? "suspended" : "revoked", actor.sub, id, env, parsed.data.revision],
        });
  if (w.rowsAffected !== 1) return fail(c, 409, "provider_conflict", "Independent approval or current revision required.");
  await logActivity({
    actor,
    action: "schools.media_provider_" + d,
    entityType: "settings",
    entityId: id,
    summary: `Updated school media provider status to ${d}`,
    after: { id, decision: d },
    ip: clientIp(c),
  });
  return c.json({ ok: true });
});

// ============================================================================
// PART B: LIVE PRIVATE CLASSROOM MEDIA PROVISIONING, TOKENS & SAFE RECORDING
// ============================================================================

routes.post("/academic/sessions/:sessionId/private-classroom/:roomId/media/provision", requireAuth, async (c) => {
  const env = await getSchoolEnvironment();
  if (!env || !(await mediaReady())) return fail(c, 503, "media_unavailable", "Private classroom media unavailable.");
  const actor = c.get("user").sub;
  const sessionId = c.req.param("sessionId") ?? "";
  const roomId = c.req.param("roomId") ?? "";
  const parsed = z
    .object({
      providerInputId: z.string().regex(/^[a-f0-9]{32}$/i),
      recordingEnabled: z.boolean().default(false),
      recordingConsentVerified: z.boolean().default(false),
      lowBandwidthMode: z.enum(["adaptive", "audio_only", "interactive_only"]).default("adaptive"),
      confirmed: z.literal(true),
    })
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const f = parsed.data;

  const room = (
    await db.execute({
      sql: `SELECT r.*, c.id AS comm_id, c.expires_at AS comm_expires_at, c.status AS comm_status, s.owner_id, x.stage
            FROM school_private_classrooms r
            JOIN edu_schools s ON s.id = r.school_id
            JOIN school_academic_sessions x ON x.id=r.session_id AND x.environment=r.environment
            LEFT JOIN school_classroom_commissioning c ON c.id = r.commissioning_id AND c.school_id = r.school_id AND c.environment = r.environment
            WHERE r.id = ? AND r.session_id = ? AND r.environment = ? AND r.status = 'open'
              AND (r.opened_by = ? OR s.owner_id = ?) AND ${currentRoom}`,
      args: [roomId, sessionId, env, actor, actor],
    })
  ).rows[0] as Row | undefined;
  if (!room) return fail(c, 404, "not_found", "Open private classroom not found for this authorized teacher/owner.");

  const schoolId = String(room.school_id);
  if (!(await isSchoolLiveAuthorized(schoolId, "private_classroom", env)) || !(await stageScoped(schoolId,room.stage,env))) {
    return fail(c, 403, "live_authorization_required", "Verified live private classroom authorization is required.");
  }
  if (f.recordingEnabled) {
    if (!f.recordingConsentVerified) {
      return fail(c, 400, "recording_consent_required", "Explicit verified recording consent is required before enabling recording.");
    }
    if (!(await isSchoolLiveAuthorized(schoolId, "classroom_recording", env))) {
      return fail(c, 403, "recording_authorization_required", "Separate approved 'classroom_recording' authorization is required.");
    }
  }
  if (!room.comm_id || String(room.comm_status) !== "approved") {
    return fail(c, 409, "commissioning_required", "Current independently approved classroom commissioning is required before provisioning media.");
  }

  const providerName = String(room.delivery_provider);
  if (providerName === "interactive_only") {
    return fail(c, 409, "interactive_only_plan", "This school plan is interactive-only; no external video stream is permitted.");
  }

  const providerCfg = (
    await db.execute({
      sql: "SELECT * FROM school_classroom_media_providers WHERE environment=? AND provider=? AND status='approved' LIMIT 1",
      args: [env, providerName],
    })
  ).rows[0] as Row | undefined;
  if (!providerCfg) {
    return fail(c, 409, "provider_not_approved", "No approved media provider configuration exists for this delivery mode.");
  }

  const commExpiresAt = Math.floor(
    new Date(String(room.comm_expires_at).replace(" ", "T") + "Z").getTime() / 1000,
  );
  const retentionDays = room.recording_retention_days === null ? 30 : Number(room.recording_retention_days);
  if (env === "live" && providerName !== "private_cloudflare") {
    return fail(c, 503, "provider_integration_unavailable", "This live media provider has no verified server integration.");
  }
  if (providerName === "private_cloudflare" && env === "live") {
    // Signed HLS with this provider uses automatic recording; a non-recording room
    // cannot silently become a recorded one. Interactive-only rooms remain available.
    if (!f.recordingEnabled || !f.recordingConsentVerified) return fail(c, 409, "recording_consent_required", "Use the interactive classroom unless approved recording is available.");
    const prior = (await db.execute({sql:"SELECT id FROM school_classroom_media_sessions WHERE environment='live' AND (room_id=? OR provider_input_id=?)",args:[roomId,f.providerInputId]})).rows[0];
    if(prior) return fail(c,409,"media_already_bound","This room or provider input is already bound; cannot replace or restart it.");
    const cfPayload = privateSchoolCloudflareInput({
      roomId,
      environment: "live",
      operationalApproval: true,
      commissioningVerified: true,
      commissioningId: String(room.comm_id),
      commissioningExpiresAt: commExpiresAt,
      recordingConsentVerified: f.recordingConsentVerified,
      retentionDays,
      allowedOrigins: JSON.parse(String(providerCfg.allowed_origins_json)),
    });
    if (!cfPayload) {
      return fail(c, 409, "cloudflare_provisioning_rejected", "Cloudflare Stream live input preconditions failed (commissioning expiry, consent, retention, or origins).");
    }
    if (!(await verifySchoolInput({inputId:f.providerInputId,roomId,customerDomain:String(providerCfg.customer_domain),allowedOrigins:cfPayload.recording.allowedOrigins,retentionDays}))) {
      return fail(c,503,"media_provider_unverified","The dedicated provider did not verify this room, signed URLs, restricted origins and retention.");
    }
    if (!(await isSchoolLiveAuthorized(schoolId,"private_classroom",env)) || !(await isSchoolLiveAuthorized(schoolId,"classroom_recording",env)) || !(await stageScoped(schoolId,room.stage,env))) return fail(c,403,"live_authorization_required","Classroom authority changed during provider verification.");
  }

  const msid = newId("sms");
  const stageScope = room.stage==='compass'?'campus':room.stage==='academy'?'academy':'foundations';
  const liveBindingGuard = `EXISTS(SELECT 1 FROM school_private_classrooms r
    JOIN school_academic_sessions x ON x.id=r.session_id AND x.environment=r.environment
    JOIN edu_schools s ON s.id=r.school_id
    JOIN school_classroom_commissioning c ON c.id=r.commissioning_id AND c.school_id=r.school_id AND c.environment=r.environment AND c.owner_id=s.owner_id
    JOIN school_classroom_media_providers mp ON mp.id=? AND mp.environment=r.environment AND mp.provider=r.delivery_provider
    WHERE r.id=? AND x.id=? AND r.environment='live' AND r.status='open' AND (r.opened_by=? OR s.owner_id=?) AND ${currentRoom}
      AND c.id=? AND c.status='approved' AND c.expires_at>datetime('now') AND mp.status='approved' AND mp.revision=?
      AND ${schoolLiveAuthorizedSQL('live','r.school_id','s.owner_id','private_classroom')}
      AND ${schoolLiveAuthorizedSQL('live','r.school_id','s.owner_id','classroom_recording')}
      AND ${schoolLiveAuthorizedSQL('live','r.school_id','s.owner_id',stageScope)})`;
  const inserted = await db.execute({
    sql: `INSERT INTO school_classroom_media_sessions
          (id, room_id, session_id, school_id, environment, provider_config_id, provider, provider_input_id, commissioning_id, recording_enabled, recording_consent_verified, recording_retention_days, recording_delete_after, low_bandwidth_mode, status, provisioned_by, changed_by)
          SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CASE WHEN ?=1 THEN datetime('now','+'||?||' days') ELSE NULL END, ?, 'broadcasting', ?, ?
          WHERE (?='sandbox' OR (NOT EXISTS(SELECT 1 FROM school_classroom_media_sessions WHERE environment='live' AND provider_input_id=?)
            AND ${liveBindingGuard}))
          ON CONFLICT(room_id, environment) DO UPDATE SET
            provider_input_id=excluded.provider_input_id,
            recording_enabled=excluded.recording_enabled,
            recording_consent_verified=excluded.recording_consent_verified,
            low_bandwidth_mode=excluded.low_bandwidth_mode,
            status='broadcasting',
            revision=revision+1,
            changed_by=excluded.changed_by,
            changed_at=datetime('now') WHERE school_classroom_media_sessions.environment='sandbox'`,
    args: [
      msid,
      roomId,
      sessionId,
      schoolId,
      env,
      String(providerCfg.id),
      providerName,
      f.providerInputId,
      String(room.comm_id),
      f.recordingEnabled ? 1 : 0,
      f.recordingConsentVerified ? 1 : 0,
      f.recordingEnabled ? retentionDays : null,
      f.recordingEnabled ? 1 : 0,
      retentionDays,
      f.lowBandwidthMode,
      actor,
      actor,
      env,
      f.providerInputId,
      String(providerCfg.id),roomId,sessionId,actor,actor,String(room.comm_id),Number(providerCfg.revision),
    ],
  });
  if (inserted.rowsAffected!==1) return fail(c,409,"media_binding_changed","The room, input or approval changed during provisioning.");

  const saved = (await db.execute({ sql: "SELECT * FROM school_classroom_media_sessions WHERE room_id=? AND environment=?", args: [roomId, env] })).rows[0] as Row;
  await db.execute({
    sql: `INSERT INTO school_classroom_media_audit(id, media_session_id, school_id, environment, action, actor_id, detail_json)
          VALUES (?, ?, ?, ?, 'provisioned', ?, ?)`,
    args: [newId("sma"), String(saved.id), schoolId, env, actor, JSON.stringify({ provider: providerName, recordingEnabled: f.recordingEnabled, lowBandwidthMode: f.lowBandwidthMode })],
  });

  return c.json({ ok: true, mediaSession: shapeMediaSession(saved) }, 201);
});

/**
 * Issues a short-lived, scoped viewer token for an enrolled online student or assigned teacher.
 * Never falls back to public video; if bandwidth is constrained, offers low-bandwidth audio/interactive recovery.
 */
routes.post("/academic/sessions/:sessionId/private-classroom/:roomId/media/viewer-token", requireAuth, async (c) => {
  const env = await getSchoolEnvironment();
  if (!env || !(await mediaReady())) return fail(c, 503, "media_unavailable", "Classroom media unavailable.");
  const actor = c.get("user").sub;
  const sessionId = c.req.param("sessionId") ?? "";
  const roomId = c.req.param("roomId") ?? "";

  const loadGrant = async () => {
    const row = (
      await db.execute({
        sql: `SELECT ms.*, mp.customer_domain, mp.signing_key_id, mp.token_ttl_seconds, mp.low_bandwidth_audio_only, mp.status AS mp_status, mp.revision AS mp_revision,
                     r.revision AS room_revision, r.status AS room_status, r.opened_by,
                     x.ends_at AS session_ends_at, c.expires_at AS comm_expires_at, c.status AS comm_status, x.stage, mp.allowed_origins_json,
                     CASE WHEN r.opened_by = ? THEN 'teacher'
                          WHEN ${currentStudent} THEN 'student'
                          ELSE NULL END AS viewer_role
              FROM school_classroom_media_sessions ms
              JOIN school_classroom_media_providers mp ON mp.id = ms.provider_config_id AND mp.environment=ms.environment AND mp.provider=ms.provider
              JOIN school_private_classrooms r ON r.id = ms.room_id AND r.environment = ms.environment AND r.school_id=ms.school_id AND r.commissioning_id=ms.commissioning_id
              JOIN school_academic_sessions x ON x.id = r.session_id AND x.environment = r.environment
              JOIN edu_schools s ON s.id=r.school_id
              JOIN school_classroom_commissioning c ON c.id = ms.commissioning_id AND c.environment = ms.environment AND c.school_id=r.school_id AND c.owner_id=s.owner_id
              WHERE ms.room_id = ? AND ms.session_id = ? AND ms.environment = ? AND ${currentRoom} AND c.expires_at>datetime('now')`,
        args: [actor, actor, roomId, sessionId, env],
      })
    ).rows[0] as Row | undefined;
    if (!row || !row.viewer_role) return null;
    if (String(row.status) !== "broadcasting" || String(row.room_status) !== "open" || String(row.mp_status) !== "approved" || String(row.comm_status) !== "approved") {
      return null;
    }
    const ok = await isSchoolLiveAuthorized(String(row.school_id), "private_classroom", env);
    if (!ok || !(await stageScoped(String(row.school_id),row.stage,env))) return null;
    if (env==='live' && (!(await isSchoolLiveAuthorized(String(row.school_id),'classroom_recording',env)) || Number(row.recording_enabled)!==1)) return null;
    return row;
  };

  const initial = await loadGrant();
  if (!initial) return fail(c, 403, "media_access_denied", "No active private classroom media grant for this account.");

  // Low-bandwidth interactive fallback never returns public video
  if (String(initial.low_bandwidth_mode) === "interactive_only") {
    return c.json({
      ok: true,
      mode: "interactive_only",
      lowBandwidthRecovery: true,
      media: null,
      message: "Low-bandwidth interactive mode active. Questions and polls remain live without video.",
    });
  }

  if (env === "sandbox") {
    return c.json({
      ok: true,
      mode: String(initial.low_bandwidth_mode),
      lowBandwidthAudioOnlyAvailable: Number(initial.low_bandwidth_audio_only) === 1,
      media: null,
      reason: "sandbox_no_live_stream_token",
    });
  }

  const jwk = readCloudflareSigningJwk();
  if (!jwk) {
    return fail(
      c,
      503,
      "media_signing_key_unconfigured",
      "Cloudflare Stream signing key secret is not configured in runtime environment. Low-bandwidth interactive mode remains available.",
    );
  }

  const viewer = await privateSchoolCloudflareViewer(
    async () => {
      const checked = await loadGrant();
      if (!checked) return null;
      if (!(await verifySchoolInput({inputId:String(checked.provider_input_id),roomId,customerDomain:String(checked.customer_domain),allowedOrigins:JSON.parse(String(checked.allowed_origins_json)),retentionDays:Number(checked.recording_retention_days)}))) return null;
      const g=await loadGrant();
      if(!g || ['id','revision','provider_config_id','mp_revision','provider_input_id','room_revision','viewer_role'].some(key=>g[key]!==checked[key])) return null;
      return {
        environment: "live",
        operationalApproval: true,
        commissioningVerified: true,
        commissioningId: String(g.commissioning_id),
        commissioningExpiresAt: Math.floor(new Date(String(g.comm_expires_at).replace(" ", "T") + "Z").getTime() / 1000),
        provider: String(g.provider) as "private_cloudflare",
        role: String(g.viewer_role) as "student" | "teacher",
        roomId,
        roomRevision: Number(g.room_revision),
        accountId: actor,
        inputId: String(g.provider_input_id),
        sessionEndsAt: Math.floor(new Date(String(g.session_ends_at).replace(" ", "T") + "Z").getTime() / 1000),
        providerInputVerified: true,
        requireSignedURLs: true,
        recordingConsentVerified: Number(g.recording_consent_verified) === 1,
        inputDomain: String(g.customer_domain),
      };
    },
    {
      keyId: String(initial.signing_key_id),
      privateJwk: jwk,
      customerDomain: String(initial.customer_domain),
      ttlSeconds: Number(initial.token_ttl_seconds),
    },
  );
  if (!viewer) {
    return fail(c, 403, "media_token_denied", "Unable to mint scoped private classroom token; authority or commissioning may have expired.");
  }
  return c.json({
    ok: true,
    mode: String(initial.low_bandwidth_mode),
    lowBandwidthAudioOnlyAvailable: Number(initial.low_bandwidth_audio_only) === 1,
    media: viewer,
  });
});

/**
 * Emergency provider-side stop: immediately halts broadcasting and revokes all active recording grants for the room.
 * Available to the classroom teacher, school owner, or admin even if authorization was just suspended.
 */
routes.post("/academic/sessions/:sessionId/private-classroom/:roomId/media/emergency-stop", requireAuth, async (c) => {
  const env = await getSchoolEnvironment();
  if (!env || !(await mediaReady())) return fail(c, 503, "media_unavailable", "Media emergency stop unavailable.");
  const actor = c.get("user");
  const sessionId = c.req.param("sessionId") ?? "";
  const roomId = c.req.param("roomId") ?? "";
  const parsed = z
    .object({ reason: z.string().trim().min(3).max(300), confirmed: z.literal(true) })
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  const ms = (
    await db.execute({
      sql: `SELECT ms.*, r.opened_by, s.owner_id, mp.customer_domain
            FROM school_classroom_media_sessions ms
            JOIN school_classroom_media_providers mp ON mp.id=ms.provider_config_id AND mp.environment=ms.environment
            JOIN school_private_classrooms r ON r.id = ms.room_id AND r.environment = ms.environment AND r.school_id=ms.school_id
            JOIN edu_schools s ON s.id = ms.school_id
            WHERE ms.room_id = ? AND ms.session_id = ? AND ms.environment = ?`,
      args: [roomId, sessionId, env],
    })
  ).rows[0] as Row | undefined;
  if (!ms) return fail(c, 404, "not_found", "Media session not found.");
  const allowed = actor.role === "admin" || String(ms.opened_by) === actor.sub || String(ms.owner_id) === actor.sub;
  if (!allowed) return fail(c, 403, "forbidden", "Only the teacher, school owner, or admin can trigger emergency stop.");

  // Local denial and grant revocation must be immediate even if the provider is down.
  await executeBatch([{
    sql: `UPDATE school_classroom_media_sessions
          SET status='stopped', recording_enabled=0, emergency_stopped_by=?, emergency_stopped_at=datetime('now'), emergency_stop_reason=?, revision=revision+1, changed_by=?, changed_at=datetime('now')
          WHERE id=?`,
    args: [actor.sub, parsed.data.reason, actor.sub, String(ms.id)],
  }, {
    sql: `UPDATE school_classroom_recording_grants
          SET status='revoked', revoked_by=?, revoked_at=datetime('now'), revoke_reason=?
          WHERE media_session_id=? AND status='active'`,
    args: [actor.sub, "Emergency stop: " + parsed.data.reason, String(ms.id)],
  }]);
  const confirmed = env==='sandbox' || (ms.provider==='private_cloudflare' && await stopSchoolInput({inputId:String(ms.provider_input_id),roomId,customerDomain:String(ms.customer_domain)}));
  await db.execute({
    sql: `INSERT INTO school_classroom_media_audit(id, media_session_id, school_id, environment, action, actor_id, detail_json)
          VALUES (?, ?, ?, ?, 'emergency_stop', ?, ?)`,
    args: [newId("sma"), String(ms.id), String(ms.school_id), env, actor.sub, JSON.stringify({ reason: parsed.data.reason, providerStopConfirmed:confirmed })],
  });
  if(!confirmed) return fail(c,503,"provider_stop_unconfirmed","New classroom access is blocked, but provider-side stop is unconfirmed. Retry the stop and use the provider emergency console.");
  return c.json({ ok: true, status: "stopped" });
});

/**
 * Revocable recording access grant & revocation for approved recordings.
 */
routes.post("/academic/sessions/:sessionId/private-classroom/:roomId/media/recording-grants", requireAuth, async (c) => {
  const env = await getSchoolEnvironment();
  if (!env || !(await mediaReady())) return fail(c, 503, "media_unavailable", "Recording grants unavailable.");
  const actor = c.get("user").sub;
  const sessionId = c.req.param("sessionId") ?? "";
  const roomId = c.req.param("roomId") ?? "";
  const parsed = z
    .object({
      accountId: idSchema,
      role: z.enum(["teacher", "student"]),
      validHours: z.number().int().min(1).max(720).default(72),
    })
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  const ms = (
    await db.execute({
      sql: `SELECT ms.*, s.owner_id, x.stage FROM school_classroom_media_sessions ms
            JOIN edu_schools s ON s.id = ms.school_id
            JOIN school_private_classrooms r ON r.id=ms.room_id AND r.school_id=ms.school_id AND r.environment=ms.environment
            JOIN school_academic_sessions x ON x.id=ms.session_id AND x.environment=ms.environment AND x.school_id=ms.school_id
            WHERE ms.room_id=? AND ms.session_id=? AND ms.environment=? AND ms.recording_enabled=1 AND ms.recording_consent_verified=1
              AND ms.recording_delete_after>datetime('now') AND ms.status='broadcasting' AND ${currentRoom}
              AND ((?='teacher' AND r.opened_by=?) OR (?='student' AND ${currentStudent}))`,
      args: [roomId, sessionId, env, parsed.data.role, parsed.data.accountId, parsed.data.role, parsed.data.accountId],
    })
  ).rows[0] as Row | undefined;
  if (!ms || String(ms.owner_id) !== actor) return fail(c, 404, "not_found", "Approved recorded session not found for this school owner.");
  if (!(await isSchoolLiveAuthorized(String(ms.school_id), "classroom_recording", env)) || !(await isSchoolLiveAuthorized(String(ms.school_id),"private_classroom",env)) || !(await stageScoped(String(ms.school_id),ms.stage,env))) {
    return fail(c, 403, "recording_authorization_required", "Approved 'classroom_recording' authorization is required.");
  }

  const gid = newId("srg");
  const grant = await db.execute({
    sql: `INSERT INTO school_classroom_recording_grants
          (id, media_session_id, school_id, environment, account_id, role, status, granted_by, expires_at)
          SELECT ?, ms.id, ms.school_id, ms.environment, ?, ?, 'active', ?, MIN(ms.recording_delete_after,datetime('now','+'||?||' hours'))
          FROM school_classroom_media_sessions ms JOIN edu_schools s ON s.id=ms.school_id
          JOIN school_private_classrooms r ON r.id=ms.room_id AND r.school_id=ms.school_id AND r.environment=ms.environment
          JOIN school_academic_sessions x ON x.id=ms.session_id AND x.environment=ms.environment AND x.school_id=ms.school_id
          WHERE ms.id=? AND ms.revision=? AND ms.environment=? AND s.owner_id=? AND ms.status='broadcasting'
            AND ms.recording_enabled=1 AND ms.recording_consent_verified=1 AND ms.recording_delete_after>datetime('now') AND ${currentRoom}
            AND ((?='teacher' AND r.opened_by=?) OR (?='student' AND ${currentStudent}))
            AND ${schoolLiveAuthorizedSQL(env,'ms.school_id','s.owner_id','classroom_recording')}
            AND ${schoolLiveAuthorizedSQL(env,'ms.school_id','s.owner_id','private_classroom')}
            AND ${schoolLiveAuthorizedSQL(env,'ms.school_id','s.owner_id',ms.stage==='compass'?'campus':ms.stage==='academy'?'academy':'foundations')}`,
    args: [gid,parsed.data.accountId,parsed.data.role,actor,parsed.data.validHours,String(ms.id),Number(ms.revision),env,actor,parsed.data.role,parsed.data.accountId,parsed.data.role,parsed.data.accountId],
  });
  if(grant.rowsAffected!==1)return fail(c,409,"recording_grant_changed","Current recording authority or membership changed.");
  return c.json({ ok: true, id: gid }, 201);
});

routes.post("/academic/sessions/:sessionId/private-classroom/:roomId/media/recording-grants/:grantId/revoke", requireAuth, async (c) => {
  const env = await getSchoolEnvironment();
  if (!env || !(await mediaReady())) return fail(c, 503, "media_unavailable", "Recording grant revocation unavailable.");
  const actor = c.get("user");
  const grantId = c.req.param("grantId") ?? "";
  const parsed = z.object({ reason: z.string().trim().min(3).max(300) }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);

  const w = await db.execute({
    sql: `UPDATE school_classroom_recording_grants
          SET status='revoked', revoked_by=?, revoked_at=datetime('now'), revoke_reason=?
          WHERE id=? AND environment=? AND status='active' AND EXISTS(SELECT 1 FROM school_classroom_media_sessions ms WHERE ms.id=school_classroom_recording_grants.media_session_id AND ms.environment=school_classroom_recording_grants.environment AND ms.school_id=school_classroom_recording_grants.school_id AND ms.room_id=? AND ms.session_id=?)
            AND (? = 'admin' OR EXISTS(SELECT 1 FROM edu_schools s WHERE s.id = school_classroom_recording_grants.school_id AND s.owner_id = ?))`,
    args: [actor.sub, parsed.data.reason, grantId, env, c.req.param("roomId") ?? "", c.req.param("sessionId") ?? "", actor.role, actor.sub],
  });
  return w.rowsAffected === 1 ? c.json({ ok: true }) : fail(c, 404, "not_found", "Active recording grant not found.");
});

// ============================================================================
// PART C: CLASSROOM CONNECT COMMERCIAL SERVICE OPERATIONS (CUSTOMER-FUNDED ONLY)
// ============================================================================

const compatSchema = z
  .object({
    powerVerified: z.boolean(),
    internetUplinkKbps: z.number().int().min(0).max(1_000_000),
    audioCaptureReady: z.boolean(),
    cameraMountReady: z.boolean(),
    lightingChecked: z.boolean(),
    notes: z.string().trim().max(500).default(""),
  })
  .strict();

routes.get("/schools/:schoolId/classroom-connect", requireAuth, async (c) => {
  const env = await getSchoolEnvironment();
  if (!env || !(await connectReady())) return c.json({ ready: false, environment: env, orders: [] });
  const schoolId = c.req.param("schoolId") ?? "";
  const actor = c.get("user").sub;
  const owns = (
    await db.execute({
      sql: "SELECT id FROM edu_schools WHERE id=? AND owner_id=? AND status='active' AND kind!='independent_tutor'",
      args: [schoolId, actor],
    })
  ).rows[0];
  if (!owns) return fail(c, 404, "not_found", "School not found.");
  const rows = (
    await db.execute({
      sql: "SELECT * FROM school_classroom_connect_orders WHERE school_id=? AND environment=? ORDER BY created_at DESC LIMIT 50",
      args: [schoolId, env],
    })
  ).rows;
  return c.json({ ready: true, environment: env, orders: rows.map((r) => shapeConnectOrder(r as Row)) });
});

routes.post("/schools/:schoolId/classroom-connect", requireAuth, async (c) => {
  const env = await getSchoolEnvironment();
  if (!env || !(await connectReady())) return fail(c, 503, "connect_unavailable", "Classroom Connect service operations unavailable.");
  const schoolId = c.req.param("schoolId") ?? "";
  const actor = c.get("user").sub;

  if (!(await isSchoolLiveAuthorized(schoolId, "classroom_connect", env))) {
    return fail(c, 403, "live_authorization_required", "Verified live 'classroom_connect' authorization is required.");
  }

  const parsed = z
    .object({
      siteRef: schoolRefSchema(env, 50),
      pathway: z.enum(SCHOOL_CLASSROOM_PATHWAYS),
      customerFundedOnly: z.literal(true),
      equipmentCompatibility: compatSchema,
      serviceQuoteUgx: z.number().int().min(0).max(500_000_000),
      equipmentBudgetEstimateUgx: z.number().int().min(0).max(500_000_000).default(0),
      supportTier: z.enum(["standard", "priority", "managed"]).default("standard"),
      supportNotes: z.string().trim().max(500).default(""),
    })
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const d = parsed.data;

  const school = (
    await db.execute({
      sql: `SELECT id, owner_id FROM edu_schools
            WHERE id=? AND owner_id=? AND status='active' AND kind!='independent_tutor'
              AND ${schoolLiveAuthorizedSQL(env, "edu_schools.id", "edu_schools.owner_id", "classroom_connect")}`,
      args: [schoolId, actor],
    })
  ).rows[0];
  if (!school) return fail(c, 404, "not_found", "Authorized active school not found.");

  const oid = newId("cco");
  await db.execute({
    sql: `INSERT INTO school_classroom_connect_orders
          (id, school_id, environment, owner_id, site_ref, pathway, customer_funded_only, equipment_compatibility_json, service_quote_ugx, equipment_budget_estimate_ugx, support_tier, support_notes, status, proposed_by, changed_by)
          VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, 'quoted', ?, ?)`,
    args: [
      oid,
      schoolId,
      env,
      actor,
      d.siteRef,
      d.pathway,
      JSON.stringify(d.equipmentCompatibility),
      d.serviceQuoteUgx,
      d.equipmentBudgetEstimateUgx,
      d.supportTier,
      d.supportNotes,
      actor,
      actor,
    ],
  });
  await db.execute({
    sql: `INSERT INTO school_classroom_connect_audit(id, order_id, school_id, environment, action, from_status, to_status, revision, note, actor_id)
          VALUES (?, ?, ?, ?, 'created', NULL, 'quoted', 1, 'Site assessment and customer-funded service quote submitted', ?)`,
    args: [newId("cca"), oid, schoolId, env, actor],
  });
  return c.json({ ok: true, id: oid, status: "quoted" }, 201);
});

routes.get("/admin/schools/:schoolId/classroom-connect", ...adminView, async (c) => {
  const env = await getSchoolEnvironment();
  if (!env || !(await connectReady())) return c.json({ ready: false, environment: env, orders: [] });
  const schoolId = c.req.param("schoolId") ?? "";
  const rows = (
    await db.execute({
      sql: "SELECT * FROM school_classroom_connect_orders WHERE school_id=? AND environment=? ORDER BY created_at DESC LIMIT 50",
      args: [schoolId, env],
    })
  ).rows;
  return c.json({ ready: true, environment: env, orders: rows.map((r) => shapeConnectOrder(r as Row)) });
});

routes.post("/admin/schools/:schoolId/classroom-connect/:orderId/transition", ...adminManage, async (c) => {
  const env = await getSchoolEnvironment();
  if (!env || !(await connectReady())) return fail(c, 503, "connect_unavailable", "Classroom Connect transition unavailable.");
  const schoolId = c.req.param("schoolId") ?? "";
  const orderId = c.req.param("orderId") ?? "";
  const actor = c.get("user");
  const parsed = z
    .object({
      revision: revSchema,
      status: z.enum(["approved", "installing", "commissioned", "training", "active_support", "closed", "cancelled"]),
      installerAccountId: idSchema.optional(),
      commissioningId: idSchema.optional(),
      trainingCompleted: z.boolean().optional(),
      note: z.string().trim().min(3).max(300),
      confirmed: z.literal(true),
    })
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const f = parsed.data;

  const order = (
    await db.execute({
      sql: "SELECT * FROM school_classroom_connect_orders WHERE id=? AND school_id=? AND environment=?",
      args: [orderId, schoolId, env],
    })
  ).rows[0] as Row | undefined;
  if (!order) return fail(c, 404, "not_found", "Classroom Connect order not found.");
  if (Number(order.revision) !== f.revision) return fail(c, 409, "stale_order", "Reload the Classroom Connect order.");

  if (f.status === "approved" && String(order.proposed_by) === actor.sub) {
    return fail(c, 403, "independent_approval_required", "Independent reviewer required to approve Classroom Connect quote.");
  }
  if (f.status === "installing" && !f.installerAccountId && !order.installer_account_id) {
    return fail(c, 400, "installer_required", "Assign an authorized installer before starting installation.");
  }
  if (f.status === "commissioned") {
    const cid = f.commissioningId ?? (order.commissioning_id ? String(order.commissioning_id) : null);
    if (!cid) return fail(c, 400, "commissioning_required", "Link independently approved commissioning evidence before marking commissioned.");
    const comm = (
      await db.execute({
        sql: "SELECT id FROM school_classroom_commissioning WHERE id=? AND school_id=? AND environment=? AND status='approved' AND expires_at>datetime('now')",
        args: [cid, schoolId, env],
      })
    ).rows[0];
    if (!comm) return fail(c, 409, "commissioning_unapproved", "Linked commissioning record must be currently approved and unexpired.");
  }

  const w = await db.execute({
    sql: `UPDATE school_classroom_connect_orders
          SET status=?,
              installer_account_id=COALESCE(?, installer_account_id),
              commissioning_id=COALESCE(?, commissioning_id),
              training_completed=COALESCE(?, training_completed),
              approved_by=CASE WHEN ?='approved' THEN ? ELSE approved_by END,
              approved_at=CASE WHEN ?='approved' THEN datetime('now') ELSE approved_at END,
              revision=revision+1,
              changed_by=?,
              changed_at=datetime('now')
          WHERE id=? AND school_id=? AND environment=? AND revision=?`,
    args: [
      f.status,
      f.installerAccountId ?? null,
      f.commissioningId ?? null,
      f.trainingCompleted === undefined ? null : f.trainingCompleted ? 1 : 0,
      f.status,
      actor.sub,
      f.status,
      actor.sub,
      orderId,
      schoolId,
      env,
      f.revision,
    ],
  });
  if (w.rowsAffected !== 1) return fail(c, 409, "stale_order", "Order changed concurrently.");

  await db.execute({
    sql: `INSERT INTO school_classroom_connect_audit(id, order_id, school_id, environment, action, from_status, to_status, revision, note, actor_id)
          VALUES (?, ?, ?, ?, 'transition', ?, ?, ?, ?, ?)`,
    args: [newId("cca"), orderId, schoolId, env, String(order.status), f.status, f.revision + 1, f.note, actor.sub],
  });
  await logActivity({
    actor,
    action: "schools.classroom_connect_" + f.status,
    entityType: "school",
    entityId: schoolId,
    summary: `Classroom Connect order moved to ${f.status}`,
    after: { orderId, status: f.status, note: f.note },
    ip: clientIp(c),
  });
  return c.json({ ok: true, status: f.status });
});
