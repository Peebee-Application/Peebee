import { Hono, type Context } from "hono";
import { z } from "zod";
import {
  ACADEMIC_SCHOOL_STAGES, SCHOOL_DELIVERY_MODELS, SCHOOL_BILLING_MODES, SCHOOL_SUBSCRIPTION_DEFAULTS, SCHOOL_CLASSROOM_DELIVERY_PROVIDERS,
  estimateSchoolSubscription, type SchoolSubscriptionPolicy, type SchoolSubscriptionOffer, type SchoolSubscriptionPlan,
  type AcademicSchoolStage,
} from "@peebee/shared";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { requirePermission } from "../admin/permissions.js";
import { logActivity } from "../admin/activity.js";
import { clientIp } from "../lib/ratelimit.js";
import { db } from "../db/client.js";
import { inPractice } from "../db/practice-context.js";
import { getPlatformEnvironment, invalidateSettingsCache } from "../lib/settings.js";
import { hasTable,hasColumn } from "../lib/schema.js";
import { admissionSchemaReady,schoolRosterCount } from "./admission-store.js";
import { newId } from "../lib/ids.js";

const CONFIG_KEY = "school_subscription_sandbox_policy";
const MAX_UGX = 1_000_000_000_000;
const amount = z.number().int().min(0).max(MAX_UGX);
const stages = z.array(z.enum(ACADEMIC_SCHOOL_STAGES)).min(1).max(4).refine(x => new Set(x).size === x.length);
const delivery = z.array(z.enum(SCHOOL_DELIVERY_MODELS)).min(1).max(3).refine(x => new Set(x).size === x.length);
export const schoolPlanSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/),
  name: z.string().trim().min(1).max(80),
  stages, deliveryModels: delivery, mode: z.enum(SCHOOL_BILLING_MODES),
  periodDays: z.number().int().min(1).max(730), trialDays: z.number().int().min(0).max(365),
  graceDays: z.number().int().min(0).max(365), baseUgx: amount, perStudentUgx: z.number().int().min(0).max(100_000_000),
  includedStudents: z.number().int().min(0).max(1_000_000), minimumUgx: amount,
  maximumUgx: amount.nullable(), maxStudents: z.number().int().min(1).max(1_000_000), enabled: z.boolean(), classroomProvider: z.enum(SCHOOL_CLASSROOM_DELIVERY_PROVIDERS).optional(), classroomRecordingRetentionDays: z.number().int().min(30).max(1096).optional(),
}).strict().superRefine((p, c) => {
  if (p.classroomProvider === "private_cloudflare" && p.classroomRecordingRetentionDays === undefined) c.addIssue({ code: "custom", path: ["classroomRecordingRetentionDays"], message: "Choose planned cloud recording retention. Operational consent and provider approval are still separate." });
  if (p.maximumUgx !== null && p.maximumUgx < p.minimumUgx) c.addIssue({ code: "custom", path: ["maximumUgx"], message: "Maximum must be at least the minimum." });
  if (p.includedStudents > p.maxStudents) c.addIssue({ code: "custom", path: ["includedStudents"], message: "Included students exceed the roster limit." });
  if (p.mode === "institution" && (p.perStudentUgx !== 0 || p.includedStudents !== 0)) c.addIssue({ code: "custom", path: ["perStudentUgx"], message: "Flat plans cannot add student charges." });
  if (p.mode === "per_student" && p.baseUgx !== 0) c.addIssue({ code: "custom", path: ["baseUgx"], message: "Per-student plans cannot include a base fee; use hybrid." });
  if (!Number.isSafeInteger(p.baseUgx + p.perStudentUgx * p.maxStudents)) c.addIssue({ code: "custom", message: "Price exceeds safe currency range." });
});
const policySchema = z.object({
  revision: z.number().int().min(0).max(1_000_000_000), enabled: z.boolean(),
  allowSchoolOverrides: z.boolean(), allowSandboxSettlement: z.boolean().default(false), allowStaffDesks: z.boolean().default(false), allowSchoolLessonWorkspace: z.boolean().default(false), allowSchoolProgression: z.boolean().default(false), allowSchoolAcademicStatements: z.boolean().default(false), allowSchoolTuition: z.boolean().default(false), allowSchoolTuitionSettlement: z.boolean().default(false), schoolTuitionMaxInstallments: z.number().int().min(1).max(100).default(12), schoolTuitionMaxGrossUgx: z.number().int().min(1).max(1000000000).default(10000000), allowCampusProgrammes: z.boolean().default(false), allowCampusResearch: z.boolean().default(false), campusResearchMaxMilestones: z.number().int().min(1).max(20).default(10), campusResearchMaxAttempts: z.number().int().min(1).max(50).default(10), requireCampusProgramme: z.boolean().default(false), allowSchoolGuardianAccess: z.boolean().default(false), allowSproutsCarePlans: z.boolean().default(false), allowSproutsLearning: z.boolean().default(false), allowSproutsCustomTemplates: z.boolean().default(false), sproutsCustomTemplateLimit: z.number().int().min(1).max(500).default(100), sproutsLearningPlanDaysAhead: z.number().int().min(1).max(90).default(30), allowSproutsTransport: z.boolean().default(false), allowSproutsHomeTransport: z.boolean().default(false), sproutsTransportMaxChildren: z.number().int().min(1).max(40).default(12), allowPrivateSchoolClassroom: z.boolean().default(false), requireSchoolClassroomCommissioning: z.boolean().default(false), schoolClassroomCommissioningValidityDays: z.number().int().min(1).max(365).default(90), schoolClassroomEarlyMinutes: z.number().int().min(0).max(60).default(10), schoolClassroomRefreshSeconds: z.number().int().min(2).max(30).default(5), schoolClassroomMaxParticipants: z.number().int().min(1).max(1000000).default(1000), schoolClassroomQuestionLimit: z.number().int().min(1).max(25).default(5), schoolClassroomPollLimit: z.number().int().min(1).max(100).default(20), plans: z.array(schoolPlanSchema).max(50),
}).strict().refine(p=>!p.allowSchoolTuitionSettlement||p.allowSchoolTuition,{message:"Tuition obligations must be enabled for sandbox settlement.",path:["allowSchoolTuitionSettlement"]}).refine(p => new Set(p.plans.map(x => x.id)).size === p.plans.length, { message: "Plan IDs must be unique.", path: ["plans"] }).refine(p=>!p.requireCampusProgramme||(p.allowCampusProgrammes&&p.allowStaffDesks&&p.allowSchoolProgression),{message:"Required Campus registrations need programmes, staff desks and formal progression enabled.",path:["requireCampusProgramme"]});

const offerBody = z.object({
  schoolId: z.string().min(1).max(160),
  policyRevision: z.number().int().min(0),
  expectedOfferRevision: z.number().int().min(0),
  planId: z.string().min(1).max(64),
  stage: z.enum(ACADEMIC_SCHOOL_STAGES), deliveryModel: z.enum(SCHOOL_DELIVERY_MODELS),
  estimatedStudents: z.number().int().min(0).max(1_000_000),
  countBasis: z.enum(["planned","sandbox_roster"]).default("planned"),
  custom: schoolPlanSchema.optional(),
}).strict();

type Row = Record<string, unknown>;
const failure = (c: Context, status: 400|403|404|409|503, error: string, message: string) => c.json({ error, message }, status);
const upgrade = (c: Context) => failure(c, 503, "schools_upgrade_pending", "School subscription planning is not available until the migration is applied.");
const isSandbox = async () => (await getPlatformEnvironment()) === "sandbox" && !inPractice();
const ready = async () => await hasTable("school_subscription_offers") && await hasTable("edu_schools");

export async function readPolicy(): Promise<{ policy: SchoolSubscriptionPolicy; raw: string | null }> {
  const row = (await db.execute({ sql: "SELECT value FROM settings WHERE key=?", args: [CONFIG_KEY] })).rows[0];
  if (!row) return { policy: SCHOOL_SUBSCRIPTION_DEFAULTS, raw: null };
  const raw = String(row.value);
  try {
    const parsed = policySchema.safeParse(JSON.parse(raw));
    if (parsed.success) return { policy: parsed.data, raw };
  } catch { /* corrupt configuration fails closed */ }
  return { policy: SCHOOL_SUBSCRIPTION_DEFAULTS, raw };
}

const stageSet = (row: Row) => String(row.streams).split(",").filter((s): s is AcademicSchoolStage => (ACADEMIC_SCHOOL_STAGES as readonly string[]).includes(s));
function shape(row: Row): SchoolSubscriptionOffer {
  return {
    id: String(row.id), schoolId: String(row.school_id), schoolName: String(row.school_name),
    environment: "sandbox", revision: Number(row.revision), policyRevision: Number(row.policy_revision),
    stage: row.stage as SchoolSubscriptionOffer["stage"], deliveryModel: row.delivery_model as SchoolSubscriptionOffer["deliveryModel"],
    plan: JSON.parse(String(row.plan_json)), estimate: JSON.parse(String(row.estimate_json)),
    customized: Number(row.customized) === 1, countBasis: row.count_basis === "sandbox_roster" ? "sandbox_roster" : "planned", status: row.status as SchoolSubscriptionOffer["status"],
    createdAt: String(row.created_at), acceptedAt: row.accepted_at === null ? null : String(row.accepted_at),
  };
}
async function latest(schoolId: string, ownerId?: string) {
  const result = await db.execute({
    sql: `SELECT o.*, s.name AS school_name FROM school_subscription_offers o JOIN edu_schools s ON s.id=o.school_id
          WHERE o.school_id=? AND o.environment='sandbox' ${ownerId ? "AND s.owner_id=?" : ""}
          ORDER BY o.revision DESC LIMIT 1`,
    args: ownerId ? [schoolId, ownerId] : [schoolId],
  });
  return result.rows[0] ? shape(result.rows[0] as Row) : null;
}

export const schoolSubscriptionRoutes = new Hono();
const adminView = [requireAuth, requireRole("admin"), requirePermission("settings.view")] as const;
const adminManage = [requireAuth, requireRole("admin"), requirePermission("settings.manage")] as const;

schoolSubscriptionRoutes.get("/admin/school-subscriptions", ...adminView, async c => {
  const environment = await getPlatformEnvironment();
  const schemaReady = await ready();
  if (!(await isSandbox()) || !schemaReady) return c.json({ ready: schemaReady, environment, policy: SCHOOL_SUBSCRIPTION_DEFAULTS, schools: [], offers: [] });
  const { policy } = await readPolicy();
  const schools = (await db.execute({
    sql: "SELECT id,name,kind,streams FROM edu_schools WHERE status='active' AND kind != 'independent_tutor' ORDER BY name,id LIMIT 500",
    args: [],
  })).rows.map(r => ({ id: String(r.id), name: String(r.name), kind: String(r.kind), stages: stageSet(r as Row) })).filter(r => r.stages.length);
  const rosterReady=await admissionSchemaReady()&&await hasColumn("school_subscription_offers","count_basis");
  const rosterCounts=rosterReady ? new Map((await db.execute({sql:"SELECT school_id,COUNT(DISTINCT learner_ref) AS n FROM school_academic_admissions WHERE environment='sandbox' AND status='enrolled' GROUP BY school_id",args:[]})).rows.map(r=>[String(r.school_id),Number(r.n)])) : null;
  const rosterSchools=rosterCounts ? schools.map(school=>({...school,rosterStudents:rosterCounts.get(school.id)??0})) : schools;
  // Only current offer per school; older versions remain in the immutable database history.
  const offers = (await db.execute({
    sql: `SELECT o.*,s.name AS school_name FROM school_subscription_offers o JOIN edu_schools s ON s.id=o.school_id
          WHERE o.environment='sandbox' AND NOT EXISTS(SELECT 1 FROM school_subscription_offers n
               WHERE n.school_id=o.school_id AND n.environment=o.environment AND n.revision>o.revision)
          ORDER BY o.created_at DESC,o.id LIMIT 500`, args: [],
  })).rows.map(r => shape(r as Row));
  return c.json({ ready: true, environment, policy, schools: rosterSchools, offers });
});

schoolSubscriptionRoutes.put("/admin/school-subscriptions/policy", ...adminManage, async c => {
  if (!(await isSandbox())) return failure(c, 409, "sandbox_required", "School plans are configured only in Sandbox during this pilot.");
  if (!(await ready())) return upgrade(c);
  const p = policySchema.safeParse(await c.req.json().catch(() => null));
  if (!p.success) return c.json({ error: "invalid_body", issues: p.error.issues }, 400);
  const { policy, raw } = await readPolicy();
  if (p.data.revision !== policy.revision) return failure(c, 409, "stale_policy", "Reload the policy before saving.");
  const next = { ...p.data, revision: policy.revision + 1 };
  // Compare-and-set the stored JSON so separate admins cannot silently clobber a policy.
  const change = raw === null
    ? await db.execute({ sql: "INSERT OR IGNORE INTO settings(key,value,updated_at) VALUES(?,?,datetime('now'))", args: [CONFIG_KEY, JSON.stringify(next)] })
    : await db.execute({ sql: "UPDATE settings SET value=?,updated_at=datetime('now') WHERE key=? AND value=?", args: [JSON.stringify(next), CONFIG_KEY, raw] });
  if (change.rowsAffected !== 1) return failure(c, 409, "stale_policy", "Reload the policy before saving.");
  invalidateSettingsCache();
  await logActivity({ actor: c.get("user"), action: "schools.subscription_policy", entityType: "settings", summary: "Updated sandbox school platform subscription policy", before: policy, after: next, ip: clientIp(c) });
  return c.json({ ok: true, policy: next });
});

schoolSubscriptionRoutes.post("/admin/school-subscriptions/offers", ...adminManage, async c => {
  if (!(await isSandbox())) return failure(c, 409, "sandbox_required", "School offers are sandbox planning only.");
  if (!(await ready())) return upgrade(c);
  const p = offerBody.safeParse(await c.req.json().catch(() => null));
  if (!p.success) return c.json({ error: "invalid_body", issues: p.error.issues }, 400);
  const { policy, raw } = await readPolicy();
  if (!policy.enabled) return failure(c, 409, "disabled", "Enable sandbox subscription planning first.");
  if (p.data.policyRevision !== policy.revision) return failure(c, 409, "stale_policy", "Reload the current policy.");
  const school = (await db.execute({ sql: "SELECT id,name,kind,streams FROM edu_schools WHERE id=? AND status='active' AND kind != 'independent_tutor'", args: [p.data.schoolId] })).rows[0];
  if (!school || !stageSet(school as Row).includes(p.data.stage)) return failure(c, 404, "not_found", "No eligible academic school found for this stage.");
  const base = policy.plans.find(x => x.id === p.data.planId && x.enabled);
  if (!base || !base.stages.includes(p.data.stage) || !base.deliveryModels.includes(p.data.deliveryModel)) return failure(c, 400, "plan_unavailable", "Select an enabled plan for this stage and delivery model.");
  if (p.data.custom && (!policy.allowSchoolOverrides || p.data.custom.id !== base.id)) return failure(c, 403, "override_forbidden", "Custom school terms are not permitted.");
  const plan: SchoolSubscriptionPlan = p.data.custom ?? base;
  if (!plan.enabled || !plan.stages.includes(p.data.stage) || !plan.deliveryModels.includes(p.data.deliveryModel)) return failure(c, 400, "invalid_terms", "Customized terms must cover the selected scenario.");
  const rosterBasis=p.data.countBasis==="sandbox_roster";
  const rosterReady=await admissionSchemaReady()&&await hasColumn("school_subscription_offers","count_basis");
  if(rosterBasis&&!rosterReady)return failure(c,503,"roster_upgrade_pending","The academic roster migration must be applied first.");
  const count=rosterBasis?await schoolRosterCount(p.data.schoolId):p.data.estimatedStudents;
  if(rosterBasis && count!==p.data.estimatedStudents)return failure(c,409,"roster_changed","The active sandbox roster changed; review the estimate.");
  let estimate;
  try { estimate = estimateSchoolSubscription(plan, count); } catch { return failure(c, 400, "invalid_count", "Estimated students must be within the plan limit."); }
  const id = newId("sso");
  // Single SQL insertion checks the current policy, current school status and latest offer revision atomically.
  // No silent overwrite of an accepted offer (its past terms stay intact).
  const change = await db.execute({
    sql: `INSERT INTO school_subscription_offers(id,school_id,environment,revision,policy_revision,stage,delivery_model,plan_json,estimate_json,customized,created_by${rosterReady?",count_basis":""})
          SELECT ?,s.id,'sandbox',?,?,?,?,?,?,?,?${rosterReady?",?":""} FROM edu_schools s
          WHERE s.id=? AND s.status='active' AND s.kind != 'independent_tutor'
            AND instr(','||s.streams||',',','||?||',')>0
            AND (SELECT value FROM settings WHERE key=?)=?
            AND COALESCE((SELECT MAX(revision) FROM school_subscription_offers WHERE school_id=s.id AND environment='sandbox'),0)=?
            ${rosterBasis?"AND (SELECT COUNT(DISTINCT learner_ref) FROM school_academic_admissions WHERE school_id=s.id AND environment='sandbox' AND status='enrolled')=?":""}`,
    args: [id, p.data.expectedOfferRevision + 1, policy.revision, p.data.stage, p.data.deliveryModel, JSON.stringify(plan), JSON.stringify(estimate), p.data.custom ? 1 : 0, c.get("user").sub, ...(rosterReady?[p.data.countBasis]:[]), p.data.schoolId, p.data.stage, CONFIG_KEY, raw, p.data.expectedOfferRevision, ...(rosterBasis?[count]:[])],
  });
  if (change.rowsAffected !== 1) return failure(c, 409, "stale_offer", "School or policy changed; reload before proposing.");
  const offer = await latest(p.data.schoolId);
  await logActivity({ actor: c.get("user"), action: "schools.subscription_proposal", entityType: "school_subscription_offer", entityId: id, summary: "Created sandbox school subscription proposal", after: { revision: p.data.expectedOfferRevision + 1, plan, estimate }, ip: clientIp(c) });
  return c.json({ ok: true, offer }, 201);
});

schoolSubscriptionRoutes.get("/schools/:schoolId/subscription", requireAuth, async c => {
  if (!(await isSandbox()) || !(await ready())) return c.json({ ready: false, enabled: false, offer: null });
  const schoolId = c.req.param("schoolId") ?? "";
  const owner = c.get("user").sub;
  const school = (await db.execute({ sql: "SELECT id FROM edu_schools WHERE id=? AND owner_id=? AND status='active' AND kind!='independent_tutor'", args: [schoolId, owner] })).rows[0];
  if (!school) return failure(c, 404, "not_found", "School not found.");
  const { policy } = await readPolicy();
  return c.json({ ready: true, enabled: policy.enabled, offer: await latest(schoolId, owner) });
});

schoolSubscriptionRoutes.post("/schools/:schoolId/subscription/:offerId/accept", requireAuth, async c => {
  if (!(await isSandbox())) return failure(c, 409, "sandbox_required", "This is a sandbox proposal only.");
  if (!(await ready())) return upgrade(c);
  const { policy, raw } = await readPolicy();
  if (!policy.enabled) return failure(c, 409, "disabled", "Subscription planning is disabled.");
  const schoolId = c.req.param("schoolId") ?? "", id = c.req.param("offerId") ?? "", owner = c.get("user").sub;
  const school = (await db.execute({ sql: "SELECT id FROM edu_schools WHERE id=? AND owner_id=? AND status='active' AND kind!='independent_tutor'", args: [schoolId, owner] })).rows[0];
  if (!school) return failure(c, 404, "not_found", "School not found.");
  const offer = await latest(schoolId, owner);
  if (!offer || offer.id !== id) return failure(c, 409, "stale_offer", "Only the current proposal can be acknowledged.");
  if (offer.status === "accepted") return c.json({ ok: true, offer });
  if (offer.status !== "proposed") return failure(c, 409, "unavailable", "This proposal is not open.");
  const updated = await db.execute({
    sql: `UPDATE school_subscription_offers SET status='accepted',accepted_by=?,accepted_at=datetime('now')
          WHERE id=? AND school_id=? AND environment='sandbox' AND status='proposed'
            AND EXISTS(SELECT 1 FROM edu_schools WHERE id=? AND owner_id=? AND status='active' AND kind!='independent_tutor')
            AND (SELECT value FROM settings WHERE key=?)=?
            AND NOT EXISTS(SELECT 1 FROM school_subscription_offers n WHERE n.school_id=? AND n.environment='sandbox' AND n.revision>?)`,
    args: [owner, id, schoolId, schoolId, owner, CONFIG_KEY, raw, schoolId, offer.revision],
  });
  const current = await latest(schoolId, owner);
  if (updated.rowsAffected !== 1 && !(current?.id === id && current.status === "accepted")) return failure(c, 409, "stale_offer", "The proposal or school changed.");
  // Acceptance is recorded only. No invoice, payment, activation, access or payout.
  return c.json({ ok: true, offer: current });
});
