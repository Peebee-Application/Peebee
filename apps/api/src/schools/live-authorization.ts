import { Hono, type Context } from "hono";
import { z } from "zod";
import {
  SCHOOL_LIVE_CAPABILITY_SCOPES,
  type AcademicSchoolStage,
  type SchoolLiveAuthorizationEvidence,
  type SchoolLiveAuthorizationRecord,
  type SchoolLiveCapabilityScope,
} from "@peebee/shared";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { requirePermission, requireSuperAdmin } from "../admin/permissions.js";
import { logActivity } from "../admin/activity.js";
import { clientIp } from "../lib/ratelimit.js";
import { db, executeBatch as rawExecuteBatch } from "../db/client.js";
import { inPractice } from "../db/practice-context.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { hasTable } from "../lib/schema.js";
import { newId } from "../lib/ids.js";

export type SchoolEnv = "sandbox" | "live";

/**
 * Returns the active school operational environment ("sandbox" or "live"),
 * or null when inside Practice mode (which must remain strictly isolated).
 */
export async function getSchoolEnvironment(): Promise<SchoolEnv | null> {
  if (inPractice()) return null;
  const env = await getPlatformEnvironment();
  return env === "live" || env === "sandbox" ? env : null;
}

/**
 * Separate policy storage keys so sandbox planning settings can never leak
 * into live operational schools and vice versa.
 */
export function schoolPolicyKey(env: SchoolEnv): string {
  return env === "live" ? "school_subscription_live_policy" : "school_subscription_sandbox_policy";
}

/**
 * Maps an academic stage to its required live capability authorization scope.
 */
export function stageToLiveScope(stage: AcademicSchoolStage): SchoolLiveCapabilityScope {
  return stage === "compass" ? "campus" : stage;
}

/**
 * Reference validator that enforces strict synthetic vs real identity separation:
 * - sandbox mode: requires fictional DEMO- prefixed references
 * - live mode: rejects DEMO- synthetic references and requires real institutional identifiers
 */
export function schoolRefSchema(env: SchoolEnv, maxLen = 48) {
  if (env === "sandbox") {
    return z.string().regex(new RegExp(`^DEMO-[A-Z0-9_-]{1,${Math.min(maxLen, 50)}}$`));
  }
  return z
    .string()
    .trim()
    .min(2)
    .max(maxLen)
    .refine((v) => !/^DEMO-/i.test(v), "Synthetic DEMO- references are prohibited in live mode.")
    .refine((v) => /^[A-Z0-9][A-Z0-9 .:/_-]{1,110}$/i.test(v), "Invalid institutional reference format.");
}

export function schoolTitleSchema(env: SchoolEnv, maxLen = 120) {
  if (env === "sandbox") {
    return z.string().trim().regex(/^DEMO-[A-Z0-9][A-Z0-9 _-]{0,110}$/);
  }
  return z
    .string()
    .trim()
    .min(3)
    .max(maxLen)
    .refine((v) => !/^DEMO-/i.test(v), "Synthetic DEMO- titles are prohibited in live mode.");
}

/**
 * Adapts a school/sprouts SQL query for the active operational environment.
 * - In 'sandbox': returns the SQL unchanged (100% isolated to environment='sandbox').
 * - In 'live': switches policy key and environment literals to 'live', and binds
 *   every pilot_approved school check to an active, unexpired, independently
 *   two-person-approved school_live_authorizations record for the required scope(s).
 */
export function adaptSchoolSql(
  sql: string,
  env: SchoolEnv,
  scopes: readonly SchoolLiveCapabilityScope[],
): string {
  if (env === "sandbox") return sql;
  if (!scopes.length) throw new Error("School live scope required");
  const scopeList = scopes.map((s) => `'${s}'`).join(",");
  const stageScopes = scopes.filter(s => ["sprouts", "foundations", "academy", "campus"].includes(s));
  return sql
    .replaceAll("'school_subscription_sandbox_policy'", "'school_subscription_live_policy'")
    .replaceAll("'sandbox'", "'live'")
    .replace(
      /\b([a-z0-9_]+)\.status\s*=\s*'pilot_approved'/gi,
      (_match, profile: string) => {
        const approved = `EXISTS(SELECT 1 FROM school_live_authorizations _la
          JOIN edu_schools _ls ON _ls.id=_la.school_id AND _ls.owner_id=_la.owner_id
          JOIN users _lo ON _lo.id=_ls.owner_id
          WHERE _la.school_id=${profile}.school_id AND _la.environment='live'
          AND _la.scope IN (${scopeList}) AND _la.status='approved'
          AND _la.approved_by IS NOT NULL AND _la.approved_by<>_la.proposed_by
          AND _la.approved_by<>_la.owner_id AND _la.proposed_by<>_la.owner_id
          AND _la.expires_at>datetime('now') AND _ls.status='active'
          AND _ls.kind!='independent_tutor' AND _lo.status='active'
          AND (_lo.phone_verified_at IS NOT NULL OR _lo.email_verified_at IS NOT NULL))`;
        // Shared academic queries often lack a per-row stage predicate. For
        // these legacy queries, conservatively require every relevant stage
        // in the school's pilot profile to remain independently authorized.
        // A suspended stage cannot borrow a different stage's approval.
        const stageChecks = stageScopes.length > 1 ? stageScopes.map(scope => {
          const stage = scope === "campus" ? "compass" : scope;
          return `(instr(','||${profile}.stages||',',',${stage},')=0 OR ${schoolLiveAuthorizedSQL("live", profile+".school_id", "(SELECT owner_id FROM edu_schools WHERE id="+profile+".school_id)", scope)})`;
        }).join(" AND ") : "1=1";
        return `(${profile}.status='pilot_approved' AND ${profile}.environment='live' AND ${approved} AND ${stageChecks})`;
      },
    );
}

/**
 * Environment-aware DB wrapper for Schools & Sprouts routes.
 * Preserves sandbox queries verbatim and enforces live capability authorization in live mode.
 */
export function createSchoolDb(scopes: readonly SchoolLiveCapabilityScope[]) {
  return {
    async execute(stmt: Parameters<typeof db.execute>[0]) {
      const env = await getSchoolEnvironment();
      if (!env) throw new Error("School operations are unavailable in Practice.");
      if (typeof stmt === "string") {
        return db.execute(adaptSchoolSql(stmt, env, scopes));
      }
      return db.execute({ ...stmt, sql: adaptSchoolSql(stmt.sql, env, scopes) });
    },
  };
}

/**
 * Environment-aware atomic batch wrapper for Schools & Sprouts routes.
 */
export function createSchoolExecuteBatch(scopes: readonly SchoolLiveCapabilityScope[]) {
  return async (
    statements: Parameters<typeof rawExecuteBatch>[0],
  ) => {
    const env = await getSchoolEnvironment();
    if (!env) throw new Error("School operations are unavailable in Practice.");
    if (env === "sandbox") return rawExecuteBatch(statements);
    const adapted = statements.map((s) =>
      typeof s === "string"
        ? adaptSchoolSql(s, env, scopes)
        : "sql" in s
          ? { ...s, sql: adaptSchoolSql(s.sql, env, scopes) }
          : s,
    );
    return rawExecuteBatch(adapted as Parameters<typeof rawExecuteBatch>[0]);
  };
}

/**
 * Shared readiness check for Schools & Sprouts routes: works in sandbox AND live
 * (requiring school_live_authorizations in live), and always returns false in Practice.
 */
export async function schoolRouteReady(requiredTables: readonly string[]): Promise<boolean> {
  const env = await getSchoolEnvironment();
  if (!env) return false;
  if (env === "live" && !(await liveAuthSchemaReady())) return false;
  return (await Promise.all(requiredTables.map(hasTable))).every(Boolean);
}

/**
 * Reference schema that dynamically enforces synthetic DEMO- refs in sandbox
 * and real (non-DEMO-) institutional refs in live mode.
 */
export async function activeSchoolRefSchema(maxLen = 48) {
  const env = (await getSchoolEnvironment()) ?? "sandbox";
  return schoolRefSchema(env, maxLen);
}

export async function activeSchoolTitleSchema(maxLen = 120) {
  const env = (await getSchoolEnvironment()) ?? "sandbox";
  return schoolTitleSchema(env, maxLen);
}

/**
 * Returns true if at least one school holds an active, unexpired, independently
 * two-person-approved live capability authorization. Keeps all live school routes
 * strictly default-off (ready: false) until genuine institutional approval exists.
 */
export async function hasAnyActiveLiveAuthorization(): Promise<boolean> {
  if (!(await liveAuthSchemaReady())) return false;
  const row = (
    await db.execute(
      `SELECT la.id FROM school_live_authorizations la
       JOIN edu_schools s ON s.id = la.school_id
       WHERE la.environment = 'live' AND la.status = 'approved'
         AND la.owner_id = s.owner_id AND s.status = 'active'
         AND la.approved_by IS NOT NULL AND la.approved_by <> la.proposed_by
         AND la.approved_by <> la.owner_id AND la.proposed_by <> la.owner_id
         AND la.expires_at > datetime('now')
       LIMIT 1`,
    )
  ).rows[0];
  return !!row;
}

/**
 * Operational environment for school routes:
 * - "sandbox" in sandbox mode (never in Practice)
 * - "live" ONLY when at least one verified live authorization is active & unexpired
 * - null otherwise (default-off in live until authorized; always null in Practice)
 */
export async function getOperationalSchoolEnvironment(): Promise<SchoolEnv | null> {
  const env = await getSchoolEnvironment();
  if (!env) return null;
  if (env === "sandbox") return "sandbox";
  return (await hasAnyActiveLiveAuthorization()) ? "live" : null;
}

export const liveAuthSchemaReady = async () =>
  (await hasTable("school_live_authorizations")) && (await hasTable("school_live_authorization_audit"));

/**
 * SQL predicate enforcing verified live-school authorization by institution,
 * leadership owner, environment, capability scope, independent two-person approval,
 * and non-expired status. In sandbox mode returns "1=1" (sandbox remains isolated by environment='sandbox').
 */
export function schoolLiveAuthorizedSQL(
  env: SchoolEnv,
  schoolIdExpr: string,
  ownerIdExpr: string,
  scope: SchoolLiveCapabilityScope,
): string {
  if (env === "sandbox") return "1=1";
  return `EXISTS(
    SELECT 1 FROM school_live_authorizations la
    WHERE la.school_id = ${schoolIdExpr}
      AND la.environment = 'live'
      AND la.scope = '${scope}'
      AND la.owner_id = ${ownerIdExpr}
      AND la.status = 'approved'
      AND la.approved_by IS NOT NULL
      AND la.approved_by <> la.proposed_by
      AND la.approved_by <> la.owner_id
      AND la.proposed_by <> la.owner_id
      AND la.expires_at > datetime('now')
      AND EXISTS (SELECT 1 FROM edu_schools ls JOIN users lo ON lo.id=ls.owner_id
        WHERE ls.id=la.school_id AND ls.owner_id=la.owner_id AND ls.status='active'
          AND ls.kind!='independent_tutor' AND lo.status='active'
          AND (lo.phone_verified_at IS NOT NULL OR lo.email_verified_at IS NOT NULL))
  )`;
}

/**
 * SQL predicate checking that a school has at least one active, unexpired live authorization
 * matching any of the provided scopes (e.g., for shared school desks like admissions/timetable/staff).
 */
export function schoolAnyLiveAuthorizedSQL(
  env: SchoolEnv,
  schoolIdExpr: string,
  ownerIdExpr: string,
  scopes: readonly SchoolLiveCapabilityScope[],
): string {
  if (env === "sandbox") return "1=1";
  const list = scopes.map((s) => `'${s}'`).join(",");
  return `EXISTS(
    SELECT 1 FROM school_live_authorizations la
    WHERE la.school_id = ${schoolIdExpr}
      AND la.environment = 'live'
      AND la.scope IN (${list})
      AND la.owner_id = ${ownerIdExpr}
      AND la.status = 'approved'
      AND la.approved_by IS NOT NULL
      AND la.approved_by <> la.proposed_by
      AND la.approved_by <> la.owner_id
      AND la.proposed_by <> la.owner_id
      AND la.expires_at > datetime('now')
      AND EXISTS (SELECT 1 FROM edu_schools ls JOIN users lo ON lo.id=ls.owner_id
        WHERE ls.id=la.school_id AND ls.owner_id=la.owner_id AND ls.status='active'
          AND ls.kind!='independent_tutor' AND lo.status='active'
          AND (lo.phone_verified_at IS NOT NULL OR lo.email_verified_at IS NOT NULL))
  )`;
}

/**
 * Programmatic check for whether a specific school + capability scope is currently authorized in the active environment.
 */
export async function isSchoolLiveAuthorized(
  schoolId: string,
  scope: SchoolLiveCapabilityScope,
  env?: SchoolEnv,
): Promise<boolean> {
  const activeEnv = env ?? (await getSchoolEnvironment());
  if (!activeEnv) return false;
  if (activeEnv === "sandbox") return true;
  if (!(await liveAuthSchemaReady())) return false;
  const row = (
    await db.execute({
      sql: `SELECT la.id FROM school_live_authorizations la
            JOIN edu_schools s ON s.id = la.school_id
            JOIN users o ON o.id = s.owner_id
            WHERE la.school_id = ? AND la.environment = 'live' AND la.scope = ?
              AND la.owner_id = s.owner_id AND la.status = 'approved'
              AND la.approved_by IS NOT NULL AND la.approved_by <> la.proposed_by
              AND la.approved_by <> la.owner_id AND la.proposed_by <> la.owner_id
              AND la.expires_at > datetime('now')
              AND s.status = 'active' AND s.kind != 'independent_tutor'
              AND o.status = 'active' AND (o.phone_verified_at IS NOT NULL OR o.email_verified_at IS NOT NULL)
            LIMIT 1`,
      args: [schoolId, scope],
    })
  ).rows[0];
  return !!row;
}

const refField = z
  .string()
  .trim()
  .min(4)
  .max(160)
  .refine((v) => !/^DEMO-/i.test(v), "Live authorization evidence cannot use synthetic DEMO- references.");

const evidenceSchema = z
  .object({
    institutionRegistrationRef: refField,
    leadershipVerificationRef: refField,
    safeguardingPolicyRef: refField,
    staffVettingRef: refField,
    dataProtectionRef: refField,
    incidentRecoveryRef: refField,
  })
  .strict();

const proposeSchema = z
  .object({
    schoolId: z.string().min(1).max(160),
    scope: z.enum(SCHOOL_LIVE_CAPABILITY_SCOPES),
    institutionVerificationRef: refField,
    safeguardingReadinessRef: refField,
    staffVerificationRef: refField,
    evidence: evidenceSchema,
    validDays: z.number().int().min(1).max(365).default(180),
  })
  .strict();

const decisionSchema = z
  .object({
    revision: z.number().int().min(1),
    reason: z.string().trim().min(3).max(300),
    confirmed: z.literal(true),
  })
  .strict();

const renewSchema = z
  .object({
    revision: z.number().int().min(1),
    validDays: z.number().int().min(1).max(365),
    reason: z.string().trim().min(3).max(300),
    confirmed: z.literal(true),
  })
  .strict();

type Row = Record<string, unknown>;

function shapeAuth(r: Row): SchoolLiveAuthorizationRecord {
  const expiresAt = String(r.expires_at);
  const expired = new Date(expiresAt.replace(" ", "T") + (expiresAt.endsWith("Z") ? "" : "Z")).getTime() <= Date.now();
  const status = String(r.status) as SchoolLiveAuthorizationRecord["status"];
  let evidence: SchoolLiveAuthorizationEvidence;
  try {
    evidence = JSON.parse(String(r.evidence_json));
  } catch {
    evidence = {
      institutionRegistrationRef: "",
      leadershipVerificationRef: "",
      safeguardingPolicyRef: "",
      staffVettingRef: "",
      dataProtectionRef: "",
      incidentRecoveryRef: "",
    };
  }
  return {
    id: String(r.id),
    schoolId: String(r.school_id),
    ...(r.school_name ? { schoolName: String(r.school_name) } : {}),
    environment: "live",
    scope: String(r.scope) as SchoolLiveCapabilityScope,
    ownerId: String(r.owner_id),
    institutionVerificationRef: String(r.institution_verification_ref),
    safeguardingReadinessRef: String(r.safeguarding_readiness_ref),
    staffVerificationRef: String(r.staff_verification_ref),
    evidence,
    status,
    effective: status === "approved" && !expired && r.approved_by !== null,
    expired,
    revision: Number(r.revision),
    proposedBy: String(r.proposed_by),
    proposedAt: String(r.proposed_at),
    approvedBy: r.approved_by ? String(r.approved_by) : null,
    approvedAt: r.approved_at ? String(r.approved_at) : null,
    expiresAt,
    suspendedBy: r.suspended_by ? String(r.suspended_by) : null,
    suspendedAt: r.suspended_at ? String(r.suspended_at) : null,
    suspendReason: r.suspend_reason ? String(r.suspend_reason) : null,
    revokedBy: r.revoked_by ? String(r.revoked_by) : null,
    revokedAt: r.revoked_at ? String(r.revoked_at) : null,
    revokeReason: r.revoke_reason ? String(r.revoke_reason) : null,
  };
}

async function auditAuth(params: {
  authorizationId: string;
  schoolId: string;
  scope: string;
  action: string;
  fromStatus: string | null;
  toStatus: string;
  revision: number;
  reason: string;
  actorId: string;
}) {
  await db.execute({
    sql: `INSERT INTO school_live_authorization_audit
          (id, authorization_id, school_id, scope, action, from_status, to_status, revision, reason, actor_id)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      newId("slaa"),
      params.authorizationId,
      params.schoolId,
      params.scope,
      params.action,
      params.fromStatus,
      params.toStatus,
      params.revision,
      params.reason,
      params.actorId,
    ],
  });
}

export const schoolLiveAuthorizationRoutes = new Hono();
const routes = schoolLiveAuthorizationRoutes;

const adminView = [requireAuth, requireRole("admin"), requirePermission("settings.view")] as const;
const adminManage = [requireAuth, requireRole("admin"), requirePermission("settings.manage")] as const;
const superAdmin = [requireAuth, requireRole("admin"), requireSuperAdmin()] as const;

const fail = (c: Context, status: 400 | 403 | 404 | 409 | 503, error: string, message: string) =>
  c.json({ error, message }, status);

routes.get("/admin/schools/live-authorizations", ...adminView, async (c) => {
  const environment = await getPlatformEnvironment();
  if (!(await liveAuthSchemaReady())) {
    return c.json({ ready: false, environment, scopes: SCHOOL_LIVE_CAPABILITY_SCOPES, schools: [], authorizations: [] });
  }
  const [schoolsRes, authRes] = await Promise.all([
    db.execute(
      "SELECT id, name, owner_id, streams FROM edu_schools WHERE status='active' AND kind!='independent_tutor' ORDER BY name, id LIMIT 500",
    ),
    db.execute(
      `SELECT la.*, s.name AS school_name
       FROM school_live_authorizations la
       JOIN edu_schools s ON s.id = la.school_id
       ORDER BY la.changed_at DESC, la.id DESC LIMIT 500`,
    ),
  ]);
  return c.json({
    ready: true,
    environment,
    scopes: SCHOOL_LIVE_CAPABILITY_SCOPES,
    schools: schoolsRes.rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      ownerId: String(r.owner_id),
      stages: String(r.streams).split(",").filter(Boolean),
    })),
    authorizations: authRes.rows.map((r) => shapeAuth(r as Row)),
  });
});

routes.post("/admin/schools/live-authorizations", ...adminManage, async (c) => {
  if (!(await liveAuthSchemaReady())) return fail(c, 503, "migration_required", "Apply live authorization migration first.");
  const parsed = proposeSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const d = parsed.data;
  const actor = c.get("user");
  const school = (
    await db.execute({
      sql: `SELECT s.id, s.owner_id, s.streams FROM edu_schools s
            JOIN users o ON o.id = s.owner_id
            WHERE s.id = ? AND s.status = 'active' AND s.kind != 'independent_tutor'
              AND o.status = 'active' AND (o.phone_verified_at IS NOT NULL OR o.email_verified_at IS NOT NULL)`,
      args: [d.schoolId],
    })
  ).rows[0];
  if (!school) return fail(c, 404, "not_found", "Verified active academic school with verified leadership owner is required.");
  const ownerId = String(school.owner_id);
  if (ownerId === actor.sub) {
    return fail(c, 403, "independent_proposer_required", "School leadership cannot self-propose live authorization.");
  }
  const id = newId("sla");
  const w = await db.execute({
    sql: `INSERT OR IGNORE INTO school_live_authorizations
          (id, school_id, environment, scope, owner_id, institution_verification_ref, safeguarding_readiness_ref, staff_verification_ref, evidence_json, status, proposed_by, expires_at, changed_by)
          SELECT ?, ?, 'live', ?, ?, ?, ?, ?, ?, 'proposed', ?, datetime('now', '+' || ? || ' days'), ?
          WHERE NOT EXISTS(
            SELECT 1 FROM school_live_authorizations existing
            WHERE existing.school_id = ? AND existing.scope = ? AND existing.status IN ('proposed', 'approved', 'suspended')
          )`,
    args: [
      id,
      d.schoolId,
      d.scope,
      ownerId,
      d.institutionVerificationRef,
      d.safeguardingReadinessRef,
      d.staffVerificationRef,
      JSON.stringify(d.evidence),
      actor.sub,
      d.validDays,
      actor.sub,
      d.schoolId,
      d.scope,
    ],
  });
  if (w.rowsAffected !== 1) {
    return fail(c, 409, "authorization_exists", "An active, proposed, or suspended authorization already exists for this school and scope.");
  }
  await auditAuth({
    authorizationId: id,
    schoolId: d.schoolId,
    scope: d.scope,
    action: "proposed",
    fromStatus: null,
    toStatus: "proposed",
    revision: 1,
    reason: "Proposed live capability authorization",
    actorId: actor.sub,
  });
  await logActivity({
    actor,
    action: "schools.live_authorization_proposed",
    entityType: "school",
    entityId: d.schoolId,
    summary: `Proposed live authorization for ${d.scope}`,
    after: { id, scope: d.scope, validDays: d.validDays },
    ip: clientIp(c),
  });
  return c.json({ ok: true, id, status: "proposed" }, 201);
});

routes.post("/admin/schools/live-authorizations/:id/:decision", ...superAdmin, async (c) => {
  if (!(await liveAuthSchemaReady())) return fail(c, 503, "migration_required", "Apply live authorization migration first.");
  const id = c.req.param("id") ?? "";
  const decision = z.enum(["approve", "suspend", "resume", "revoke", "renew"]).safeParse(c.req.param("decision"));
  if (!decision.success) return fail(c, 400, "invalid_decision", "Unsupported authorization decision.");
  const actor = c.get("user");
  const current = (
    await db.execute({ sql: "SELECT * FROM school_live_authorizations WHERE id = ?", args: [id] })
  ).rows[0] as Row | undefined;
  if (!current) return fail(c, 404, "not_found", "Live authorization record not found.");

  if (decision.data === "renew") {
    const parsed = renewSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
    const w = await db.execute({
      sql: `UPDATE school_live_authorizations
            SET expires_at = datetime('now', '+' || ? || ' days'), revision = revision + 1, changed_by = ?, changed_at = datetime('now')
            WHERE id = ? AND revision = ? AND status = 'approved' AND owner_id <> ? AND proposed_by <> ?`,
      args: [parsed.data.validDays, actor.sub, id, parsed.data.revision, actor.sub, actor.sub],
    });
    if (w.rowsAffected !== 1) return fail(c, 409, "authorization_conflict", "Independent approval and current approved revision are required to renew.");
    await auditAuth({
      authorizationId: id,
      schoolId: String(current.school_id),
      scope: String(current.scope),
      action: "renewed",
      fromStatus: String(current.status),
      toStatus: "approved",
      revision: Number(current.revision) + 1,
      reason: parsed.data.reason,
      actorId: actor.sub,
    });
    return c.json({ ok: true });
  }

  const parsed = decisionSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const { revision, reason } = parsed.data;

  let w: { rowsAffected: number };
  let toStatus: string;
  if (decision.data === "approve") {
    toStatus = "approved";
    w = await db.execute({
      sql: `UPDATE school_live_authorizations
            SET status = 'approved', approved_by = ?, approved_at = datetime('now'), revision = revision + 1, changed_by = ?, changed_at = datetime('now')
            WHERE id = ? AND revision = ? AND status = 'proposed'
              AND proposed_by <> ? AND owner_id <> ? AND expires_at > datetime('now')
              AND EXISTS(SELECT 1 FROM edu_schools s WHERE s.id = school_live_authorizations.school_id AND s.owner_id = school_live_authorizations.owner_id AND s.status = 'active')`,
      args: [actor.sub, actor.sub, id, revision, actor.sub, actor.sub],
    });
  } else if (decision.data === "suspend") {
    toStatus = "suspended";
    w = await db.execute({
      sql: `UPDATE school_live_authorizations
            SET status = 'suspended', suspended_by = ?, suspended_at = datetime('now'), suspend_reason = ?, revision = revision + 1, changed_by = ?, changed_at = datetime('now')
            WHERE id = ? AND revision = ? AND status = 'approved'`,
      args: [actor.sub, reason, actor.sub, id, revision],
    });
  } else if (decision.data === "resume") {
    toStatus = "approved";
    w = await db.execute({
      sql: `UPDATE school_live_authorizations
            SET status = 'approved', approved_by = ?, approved_at = datetime('now'), suspended_by = NULL, suspended_at = NULL, suspend_reason = NULL, revision = revision + 1, changed_by = ?, changed_at = datetime('now')
            WHERE id = ? AND revision = ? AND status = 'suspended'
              AND proposed_by <> ? AND owner_id <> ? AND expires_at > datetime('now')`,
      args: [actor.sub, actor.sub, id, revision, actor.sub, actor.sub],
    });
  } else {
    toStatus = "revoked";
    w = await db.execute({
      sql: `UPDATE school_live_authorizations
            SET status = 'revoked', revoked_by = ?, revoked_at = datetime('now'), revoke_reason = ?, revision = revision + 1, changed_by = ?, changed_at = datetime('now')
            WHERE id = ? AND revision = ? AND status IN ('proposed', 'approved', 'suspended')`,
      args: [actor.sub, reason, actor.sub, id, revision],
    });
  }

  if (w.rowsAffected !== 1) {
    return fail(c, 409, "authorization_conflict", "Independent approver, valid status transition, and current revision are required.");
  }

  await auditAuth({
    authorizationId: id,
    schoolId: String(current.school_id),
    scope: String(current.scope),
    action: decision.data,
    fromStatus: String(current.status),
    toStatus,
    revision: Number(current.revision) + 1,
    reason,
    actorId: actor.sub,
  });
  await logActivity({
    actor,
    action: `schools.live_authorization_${decision.data}`,
    entityType: "school",
    entityId: String(current.school_id),
    summary: `Live authorization ${decision.data} for ${String(current.scope)}`,
    after: { id, status: toStatus, reason },
    ip: clientIp(c),
  });
  return c.json({ ok: true, status: toStatus });
});

routes.get("/schools/:schoolId/live-authorizations", requireAuth, async (c) => {
  const environment = await getPlatformEnvironment();
  if (inPractice() || !(await liveAuthSchemaReady())) {
    return c.json({ ready: false, environment, authorizations: [] });
  }
  const schoolId = c.req.param("schoolId") ?? "";
  const actor = c.get("user").sub;
  const owns = (
    await db.execute({
      sql: "SELECT id FROM edu_schools WHERE id = ? AND owner_id = ? AND status = 'active' AND kind != 'independent_tutor'",
      args: [schoolId, actor],
    })
  ).rows[0];
  if (!owns) return fail(c, 404, "not_found", "School not found.");
  const rows = (
    await db.execute({
      sql: "SELECT * FROM school_live_authorizations WHERE school_id = ? ORDER BY changed_at DESC, id DESC LIMIT 100",
      args: [schoolId],
    })
  ).rows;
  return c.json({
    ready: true,
    environment,
    authorizations: rows.map((r) => shapeAuth(r as Row)),
  });
});
