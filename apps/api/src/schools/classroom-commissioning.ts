import { Hono, type Context } from "hono";
import { z } from "zod";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { requirePermission } from "../admin/permissions.js";
import { logActivity } from "../admin/activity.js";
import { clientIp } from "../lib/ratelimit.js";
import { db } from "../db/client.js";
import { hasTable } from "../lib/schema.js";
import { newId } from "../lib/ids.js";
import { readPolicy } from "./subscription-routes.js";
import {
  getSchoolEnvironment,
  isSchoolLiveAuthorized,
  schoolLiveAuthorizedSQL,
  schoolPolicyKey,
  schoolRefSchema,
  type SchoolEnv,
} from "./live-authorization.js";
import {
  SCHOOL_CLASSROOM_PATHWAYS,
  SCHOOL_CLASSROOM_CAPTURE_MODES,
  SCHOOL_CLASSROOM_CHECKS,
  type SchoolClassroomCommissioningRecord,
  type SchoolClassroomCommissioningView,
} from "@peebee/shared";

const schemaReady = async () =>
  (await Promise.all(["school_classroom_commissioning", "school_classroom_commissioning_audit", "school_pilot_profiles", "school_subscription_offers", "edu_schools"].map(hasTable))).every(Boolean);

const revision = z.number().int().min(1);
const checks = z.object({
  powerBackup: z.boolean(),
  networkAccess: z.boolean(),
  audioIntelligible: z.boolean(),
  teacherBoardFraming: z.boolean(),
  privacySafeguarding: z.boolean(),
  staffTraining: z.boolean(),
  remoteLearnerSupport: z.boolean(),
  offlineContinuity: z.boolean(),
  dataBudgetReviewed: z.boolean(),
}).strict();

const empty: SchoolClassroomCommissioningView = { ready: false, required: false, validityDays: 90, canPropose: false, records: [] };
const denied = (c: Context) => c.json({ error: "not_found", message: "School commissioning unavailable." }, 404);
const stale = (c: Context) => c.json({ error: "commissioning_changed", message: "School authority, pilot readiness, subscription, evidence or revision changed. Refresh and review." }, 409);
const invalid = (c: Context) => c.json({ error: "invalid_body", message: "Check school readiness evidence." }, 400);

const owner = `s.owner_id=? AND EXISTS(SELECT 1 FROM users u WHERE u.id=s.owner_id AND u.status='active' AND (u.phone_verified_at IS NOT NULL OR u.email_verified_at IS NOT NULL))`;
const allChecks = SCHOOL_CLASSROOM_CHECKS.map((k) => `json_extract(c.checks_json,'$.${k}')=1`).join(" AND ");
const provider = `CASE json_extract(o.plan_json,'$.classroomProvider') WHEN 'private_cloudflare' THEN 'private_cloudflare' WHEN 'licensed_education_player' THEN 'licensed_education_player' WHEN 'private_conference' THEN 'private_conference' ELSE 'interactive_only' END`;

function sqlParts(env: SchoolEnv) {
  const school = `s.status='active' AND s.kind!='independent_tutor' AND p.environment='${env}' AND p.status='pilot_approved' AND ${schoolLiveAuthorizedSQL(env, "s.id", "s.owner_id", "classroom_connect")} AND (instr(','||p.stages||',',',foundations,')>0 OR instr(','||p.stages||',',',academy,')>0 OR instr(','||p.stages||',',',compass,')>0) AND (instr(','||p.delivery_models||',',',virtual,')>0 OR instr(','||p.delivery_models||',',',rotating_hybrid,')>0)`;
  const offer = `(SELECT o.id FROM school_subscription_offers o WHERE o.school_id=s.id AND o.environment='${env}' AND o.status='accepted' AND o.accepted_by=s.owner_id ORDER BY o.revision DESC LIMIT 1)`;
  const offerValid = `o.id=${offer} AND json_valid(o.plan_json) AND EXISTS(SELECT 1 FROM json_each(o.plan_json,'$.stages') j WHERE j.value IN ('foundations','academy','compass') AND instr(','||p.stages||',',','||j.value||',')>0) AND EXISTS(SELECT 1 FROM json_each(o.plan_json,'$.deliveryModels') j WHERE j.value IN ('virtual','rotating_hybrid') AND instr(','||p.delivery_models||',',','||j.value||',')>0)`;
  const base = `FROM edu_schools s LEFT JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment='${env}' LEFT JOIN school_subscription_offers o ON o.id=${offer}`;
  const current = `${school} AND ${offerValid} AND c.owner_id=s.owner_id AND c.profile_revision=p.revision AND c.offer_id=o.id AND c.delivery_provider=(${provider}) AND c.version=(SELECT MAX(n.version) FROM school_classroom_commissioning n WHERE n.school_id=s.id AND n.environment='${env}' AND n.owner_id=s.owner_id)`;
  const approved = `${current} AND c.status='approved' AND c.expires_at>datetime('now')`;
  return { school, offerValid, base, current, approved };
}

const shape = (r: Record<string, unknown>): SchoolClassroomCommissioningRecord => ({
  id: String(r.id),
  schoolId: String(r.school_id),
  version: Number(r.version),
  revision: Number(r.revision),
  status: r.status as SchoolClassroomCommissioningRecord["status"],
  pathway: r.pathway as SchoolClassroomCommissioningRecord["pathway"],
  siteRef: String(r.site_ref),
  serviceRef: r.service_ref ? String(r.service_ref) : null,
  provider: r.delivery_provider as SchoolClassroomCommissioningRecord["provider"],
  captureModes: JSON.parse(String(r.capture_modes_json)),
  checks: JSON.parse(String(r.checks_json)),
  proposedAt: String(r.proposed_at),
  reviewedAt: r.reviewed_at ? String(r.reviewed_at) : null,
  expiresAt: r.expires_at ? String(r.expires_at) : null,
  current: Number(r.current) === 1,
});

export const schoolClassroomCommissioningRoutes = new Hono();
const routes = schoolClassroomCommissioningRoutes;

for (const path of ["/schools/:schoolId/classroom-commissioning", "/admin/schools/:schoolId/classroom-commissioning", "/admin/schools/:schoolId/classroom-commissioning/*"]) {
  routes.use(path, async (c, next) => {
    c.header("Cache-Control", "private, no-store");
    await next();
  });
}

async function view(sid: string, actor: string | null, env: SchoolEnv) {
  const { policy } = await readPolicy(env);
  const { school, offerValid, base, approved } = sqlParts(env);
  const row = (await db.execute({ sql: `SELECT s.id,(${school} AND ${offerValid}) AS eligible ${base} WHERE s.id=? ${actor ? `AND ${owner}` : ""}`, args: [sid, ...(actor ? [actor] : [])] })).rows[0];
  if (!row) return null;
  const records = await db.execute({
    sql: `SELECT c.*,(${approved}) AS current ${base} JOIN school_classroom_commissioning c ON c.school_id=s.id AND c.environment=? WHERE s.id=? ${actor ? `AND ${owner} AND c.owner_id=s.owner_id` : ""} ORDER BY c.proposed_at DESC,c.version DESC LIMIT 50`,
    args: [env, sid, ...(actor ? [actor] : [])],
  });
  return {
    ready: true,
    required: policy.requireSchoolClassroomCommissioning === true,
    validityDays: policy.schoolClassroomCommissioningValidityDays ?? 90,
    canPropose: !!actor && policy.enabled && Number(row.eligible) === 1 && !records.rows.some((c) => c.status === "proposed"),
    records: records.rows.map(shape),
  } satisfies SchoolClassroomCommissioningView;
}

routes.get("/schools/:schoolId/classroom-commissioning", requireAuth, async (c) => {
  const env = await getSchoolEnvironment();
  if (!env || !(await schemaReady())) return c.json(empty);
  const result = await view(c.req.param("schoolId") ?? "", c.get("user").sub, env);
  return result ? c.json(result) : denied(c);
});

routes.post("/schools/:schoolId/classroom-commissioning", requireAuth, async (c) => {
  const env = await getSchoolEnvironment();
  if (!env || !(await schemaReady())) return stale(c);
  const actor = c.get("user").sub, sid = c.req.param("schoolId") ?? "";
  if (env === "live" && !(await isSchoolLiveAuthorized(sid, "classroom_connect", "live"))) return stale(c);
  const ref = schoolRefSchema(env, 50);
  const input = z.object({
    pathway: z.enum(SCHOOL_CLASSROOM_PATHWAYS),
    serviceRef: ref.nullable(),
    siteRef: ref,
    captureModes: z.array(z.enum(SCHOOL_CLASSROOM_CAPTURE_MODES)).min(1).max(3).refine((x) => new Set(x).size === x.length),
    checks,
    confirmed: z.literal(true),
  }).strict().refine((x) => x.pathway === "existing_equipment" || x.serviceRef !== null);
  const p = input.safeParse(await c.req.json().catch(() => null));
  if (!p.success) return invalid(c);
  const q = p.data, { policy, raw, key } = await readPolicy(env);
  if (!policy.enabled || !raw) return stale(c);
  const { school, offerValid, base } = sqlParts(env);
  const id = newId("scc");
  const w = await db.execute({
    sql: `INSERT OR IGNORE INTO school_classroom_commissioning(id,school_id,environment,owner_id,version,profile_revision,offer_id,pathway,service_ref,site_ref,delivery_provider,capture_modes_json,checks_json,status,changed_by)
          SELECT ?,s.id,?,s.owner_id,COALESCE((SELECT MAX(n.version) FROM school_classroom_commissioning n WHERE n.school_id=s.id AND n.environment=? AND n.owner_id=s.owner_id),0)+1,p.revision,o.id,?,?,?,${provider},?,?,'proposed',s.owner_id ${base}
          WHERE s.id=? AND ${owner} AND ${school} AND ${offerValid} AND (SELECT value FROM settings WHERE key=?)=?`,
    args: [id, env, env, q.pathway, q.serviceRef, q.siteRef, JSON.stringify([...q.captureModes].sort()), JSON.stringify(q.checks), sid, actor, key, raw],
  });
  return w.rowsAffected === 1 ? c.json({ ok: true, id }, 201) : stale(c);
});

const adminView = [requireAuth, requireRole("admin"), requirePermission("settings.view")] as const;
const adminManage = [requireAuth, requireRole("admin"), requirePermission("settings.manage")] as const;

routes.get("/admin/schools/:schoolId/classroom-commissioning", ...adminView, async (c) => {
  const env = await getSchoolEnvironment();
  if (!env || !(await schemaReady())) return c.json(empty);
  const result = await view(c.req.param("schoolId") ?? "", null, env);
  return result ? c.json(result) : denied(c);
});

routes.post("/admin/schools/:schoolId/classroom-commissioning/:id/review", ...adminManage, async (c) => {
  const env = await getSchoolEnvironment();
  if (!env || !(await schemaReady())) return stale(c);
  const actor = c.get("user").sub, sid = c.req.param("schoolId") ?? "", id = c.req.param("id") ?? "";
  const p = z.object({ revision, decision: z.enum(["approve", "reject", "revoke"]), confirmed: z.literal(true) }).strict().safeParse(await c.req.json().catch(() => null));
  if (!p.success) return invalid(c);
  const { policy, raw, key } = await readPolicy(env), days = policy.schoolClassroomCommissioningValidityDays ?? 90, d = p.data.decision, approve = d === "approve", revoke = d === "revoke";
  if (approve && (!policy.enabled || !raw)) return stale(c);
  const { base, current } = sqlParts(env);
  const w = await db.execute({
    sql: `UPDATE school_classroom_commissioning AS c SET status=?,revision=revision+1,changed_by=?,changed_at=datetime('now'),reviewed_by=CASE WHEN ?=1 THEN reviewed_by ELSE ? END,reviewed_at=CASE WHEN ?=1 THEN reviewed_at ELSE datetime('now') END,expires_at=CASE WHEN ?=1 THEN expires_at WHEN ?=1 THEN datetime('now','+'||?||' days') ELSE NULL END
          WHERE c.id=? AND c.school_id=? AND c.environment=? AND c.revision=? AND c.owner_id!=? AND c.status=?
            AND (?=0 OR (EXISTS(SELECT 1 ${base} WHERE s.id=c.school_id AND ${current}) AND ${allChecks} AND (SELECT value FROM settings WHERE key=?)=?))`,
    args: [approve ? "approved" : revoke ? "revoked" : "rejected", actor, revoke ? 1 : 0, actor, revoke ? 1 : 0, revoke ? 1 : 0, approve ? 1 : 0, days, id, sid, env, p.data.revision, actor, revoke ? "approved" : "proposed", approve ? 1 : 0, key, raw],
  });
  if (w.rowsAffected !== 1) return stale(c);
  await logActivity({ actor: c.get("user"), action: "schools.classroom_commissioning_" + d, entityType: "school", entityId: sid, summary: `Reviewed ${env} school classroom commissioning`, after: { commissioningId: id, revision: p.data.revision + 1, decision: d }, ip: clientIp(c) });
  return c.json({ ok: true });
});
