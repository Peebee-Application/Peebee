import { Hono, type Context } from "hono";
import { z } from "zod";
import { ACADEMIC_SCHOOL_STAGES, SCHOOL_DELIVERY_MODELS, type SchoolSubscriptionPlan } from "@peebee/shared";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { requirePermission } from "../admin/permissions.js";
import { logActivity } from "../admin/activity.js";
import { clientIp } from "../lib/ratelimit.js";
import { db } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { admissionSchemaReady, admissionShape, schoolPilotProfile, schoolRosterCount } from "./admission-store.js";
import { readPolicy } from "./subscription-routes.js";
import { calendarSchemaReady, schoolCalendar } from "./academic-calendar.js";
import { schoolActor, schoolActorSQL } from "./staff-access.js";
import { hasTable } from "../lib/schema.js";
import {
  getOperationalSchoolEnvironment,
  getSchoolEnvironment,
  isSchoolLiveAuthorized,
  schoolAnyLiveAuthorizedSQL,
  schoolLiveAuthorizedSQL,
  schoolRefSchema,
  stageToLiveScope,
  type SchoolEnv,
} from "./live-authorization.js";

const err = (c: Context, status: 400 | 403 | 404 | 409 | 503, error: string, message: string) => c.json({ error, message }, status);
const needSchema = (c: Context) => err(c, 503, "schools_upgrade_pending", "The academic admission migration must be applied first.");
const profileInput = z.object({
  revision: z.number().int().min(0),
  countryCode: z.string().regex(/^[A-Z]{2}$/),
  campusLabel: z.string().trim().min(1).max(80),
  stages: z.array(z.enum(ACADEMIC_SCHOOL_STAGES)).min(1).max(4).refine((x) => new Set(x).size === x.length),
  deliveryModels: z.array(z.enum(SCHOOL_DELIVERY_MODELS)).min(1).max(3).refine((x) => new Set(x).size === x.length),
  enrolmentLimit: z.number().int().min(1).max(1_000_000),
  status: z.enum(["candidate", "pilot_approved", "paused"]),
}).strict();

const transitionInput = z.object({
  revision: z.number().int().min(1),
  status: z.enum(["enrolled", "declined", "withdrawn", "completed"]),
}).strict();

export const schoolAdmissionRoutes = new Hono();

async function activeSchool(id: string, ownerId?: string) {
  const row = (
    await db.execute({
      sql: `SELECT id,owner_id,name,streams FROM edu_schools WHERE id=? AND status='active' AND kind!='independent_tutor' ${ownerId ? "AND owner_id=?" : ""}`,
      args: ownerId ? [id, ownerId] : [id],
    })
  ).rows[0];
  return row ?? null;
}

async function acknowledgedOffer(schoolId: string, ownerId: string, env: SchoolEnv) {
  const row = (
    await db.execute({
      sql: `SELECT id,plan_json FROM school_subscription_offers WHERE school_id=? AND environment=? AND status='accepted' AND accepted_by=? ORDER BY revision DESC LIMIT 1`,
      args: [schoolId, env, ownerId],
    })
  ).rows[0];
  return row ?? null;
}

schoolAdmissionRoutes.get("/admin/school-admissions/:schoolId/readiness", requireAuth, requireRole("admin"), requirePermission("settings.view"), async (c) => {
  const env = await getOperationalSchoolEnvironment();
  if (!env || !(await admissionSchemaReady())) return c.json({ ready: false, profile: null, activeStudents: 0 });
  const schoolId = c.req.param("schoolId") ?? "";
  if (!(await activeSchool(schoolId))) return err(c, 404, "not_found", "School not found.");
  return c.json({ ready: true, profile: await schoolPilotProfile(schoolId, env), activeStudents: await schoolRosterCount(schoolId, env) });
});

schoolAdmissionRoutes.put("/admin/school-admissions/:schoolId/readiness", requireAuth, requireRole("admin"), requirePermission("settings.manage"), async (c) => {
  const env = await getSchoolEnvironment();
  if (!env) return err(c, 409, "practice_isolated", "Academic readiness cannot be modified in Practice mode.");
  if (!(await admissionSchemaReady())) return needSchema(c);
  const schoolId = c.req.param("schoolId") ?? "";
  const school = await activeSchool(schoolId);
  if (!school) return err(c, 404, "not_found", "School not found.");
  const p = profileInput.safeParse(await c.req.json().catch(() => null));
  if (!p.success) return c.json({ error: "invalid_body", issues: p.error.issues }, 400);
  if (!p.data.stages.every((s) => String(school.streams).split(",").includes(s))) {
    return err(c, 400, "invalid_stage", "Select academic stages already offered by the school.");
  }
  if (env === "live") {
    for (const stage of p.data.stages) {
      if (!(await isSchoolLiveAuthorized(schoolId, stageToLiveScope(stage), "live"))) {
        return err(c, 409, "live_authorization_required", `Verified live authorization is required for stage '${stage}'.`);
      }
    }
  }
  const current = await schoolPilotProfile(schoolId, env);
  if (p.data.revision !== (current?.revision ?? 0)) return err(c, 409, "stale_profile", "Reload the current readiness record.");
  const limit = await schoolRosterCount(schoolId, env);
  if (p.data.enrolmentLimit < limit) return err(c, 409, "capacity_below_roster", "Withdraw or complete enrolments before lowering the approved limit.");
  const a = [p.data.countryCode, p.data.campusLabel, p.data.stages.join(","), p.data.deliveryModels.join(","), p.data.enrolmentLimit, p.data.status, c.get("user").sub];
  const changed = current
    ? await db.execute({
        sql: `UPDATE school_pilot_profiles SET country_code=?,campus_label=?,stages=?,delivery_models=?,enrolment_limit=?,status=?,reviewed_by=?,reviewed_at=datetime('now'),revision=revision+1
              WHERE school_id=? AND environment=? AND revision=? AND
              (SELECT COUNT(DISTINCT learner_ref) FROM school_academic_admissions WHERE school_id=? AND environment=? AND status='enrolled')<=?`,
        args: [...a, schoolId, env, p.data.revision, schoolId, env, p.data.enrolmentLimit],
      })
    : await db.execute({
        sql: `INSERT OR IGNORE INTO school_pilot_profiles(school_id,environment,revision,country_code,campus_label,stages,delivery_models,enrolment_limit,status,reviewed_by)
              VALUES(?,?,1,?,?,?,?,?,?,?)`,
        args: [schoolId, env, ...a],
      });
  if (changed.rowsAffected !== 1) return err(c, 409, "stale_profile", "Readiness or roster changed. Reload and review.");
  const profile = await schoolPilotProfile(schoolId, env);
  await logActivity({ actor: c.get("user"), action: "schools.pilot_readiness", entityType: "school", entityId: schoolId, summary: `Updated ${env} school readiness`, before: current, after: profile, ip: clientIp(c) });
  return c.json({ ok: true, profile });
});

schoolAdmissionRoutes.get("/schools/:schoolId/admissions", requireAuth, async (c) => {
  const env = await getOperationalSchoolEnvironment();
  if (!env || !(await admissionSchemaReady())) {
    return c.json({ ready: false, profile: null, admissions: [], activeStudents: 0, subscriptionAcknowledged: false, planningEnabled: false });
  }
  const schoolId = c.req.param("schoolId") ?? "", actor = c.get("user").sub;
  const authority = await schoolActor(schoolId, actor, "registrar");
  if (!authority) return err(c, 404, "not_found", "School not found.");
  const profile = await schoolPilotProfile(schoolId, env);
  const { policy } = await readPolicy(env);
  const rows = (
    await db.execute({
      sql: `SELECT a.* FROM school_academic_admissions a JOIN edu_schools s ON s.id=a.school_id
            WHERE a.school_id=? AND a.environment=? AND s.status='active'
              AND (${ACADEMIC_SCHOOL_STAGES.map(stage=>`(a.stage='${stage}' AND ${schoolLiveAuthorizedSQL(env,"s.id","s.owner_id",stageToLiveScope(stage))})`).join(" OR ")})
              AND EXISTS(SELECT 1 FROM users caller WHERE caller.id=? AND ${schoolActorSQL("s", "caller.id", authority.staffReady, "registrar", env)})
            ORDER BY a.created_at DESC,a.id LIMIT 500`,
      args: [schoolId, env, actor],
    })
  ).rows;
  const data = {
    ready: true,
    profile,
    admissions: rows.map((r) => admissionShape(r)),
    activeStudents: await schoolRosterCount(schoolId, env),
    subscriptionAcknowledged: !!(await acknowledgedOffer(schoolId, authority.ownerId, env)),
    planningEnabled: policy.enabled,
    calendar: await schoolCalendar(schoolId),
    ...(!authority.isOwner ? { staffRole: "registrar" } : {}),
  };
  if (!(await schoolActor(schoolId, actor, "registrar"))) return err(c, 404, "not_found", "School not found.");
  return c.json(data);
});

schoolAdmissionRoutes.post("/schools/:schoolId/admissions", requireAuth, async (c) => {
  const env = await getOperationalSchoolEnvironment();
  if (!env) return err(c, 409, "live_authorization_required", "Verified live school authorization is required.");
  if (!(await admissionSchemaReady())) return needSchema(c);
  const schoolId = c.req.param("schoolId") ?? "", actor = c.get("user").sub;
  const authority = await schoolActor(schoolId, actor, "registrar");
  if (!authority) return err(c, 404, "not_found", "School not found.");
  const applicationInput = z.object({
    learnerRef: schoolRefSchema(env, 32),
    stage: z.enum(ACADEMIC_SCHOOL_STAGES),
    deliveryModel: z.enum(SCHOOL_DELIVERY_MODELS),
    termLabel: z.string().trim().min(1).max(60),
  }).strict();
  const p = applicationInput.safeParse(await c.req.json().catch(() => null));
  if (!p.success) return c.json({ error: "invalid_body", issues: p.error.issues }, 400);
  const stageScope = stageToLiveScope(p.data.stage);
  if (env === "live" && !(await isSchoolLiveAuthorized(schoolId, stageScope, "live"))) {
    return err(c, 403, "live_authorization_required", `Verified live authorization is required for stage '${p.data.stage}'.`);
  }
  const profile = await schoolPilotProfile(schoolId, env);
  if (!profile || profile.status !== "pilot_approved" || !profile.stages.includes(p.data.stage) || !profile.deliveryModels.includes(p.data.deliveryModel)) {
    return err(c, 409, "not_ready", "School readiness does not support this stage and attendance model.");
  }
  const calendarReady = await calendarSchemaReady();
  const calendarGuard = calendarReady
    ? ` AND (NOT EXISTS(SELECT 1 FROM school_academic_calendar_policy c WHERE c.school_id=s.id AND c.environment='${env}' AND c.required=1) AND NOT EXISTS(SELECT 1 FROM school_academic_calendar_intakes i WHERE i.school_id=s.id AND i.environment='${env}' AND i.stage=? AND i.intake_label=?) OR EXISTS(SELECT 1 FROM school_academic_calendar_intakes i WHERE i.school_id=s.id AND i.environment='${env}' AND i.stage=? AND i.intake_label=? AND i.status='open' AND date('now') BETWEEN i.application_open AND i.application_close))`
    : "";
  const id = newId("sad");
  const inserted = await db.execute({
    sql: `INSERT OR IGNORE INTO school_academic_admissions(id,school_id,environment,learner_ref,stage,delivery_model,term_label,actor_id)
          SELECT ?,s.id,?,?,?,?,?,? FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment=?
          WHERE s.id=? AND EXISTS(SELECT 1 FROM users caller WHERE caller.id=? AND ${schoolActorSQL("s", "caller.id", authority.staffReady, "registrar", env)})
            AND s.status='active' AND p.status='pilot_approved' AND p.revision=?
            AND ${schoolLiveAuthorizedSQL(env, "s.id", "s.owner_id", stageScope)}${calendarGuard}`,
    args: [id, env, p.data.learnerRef, p.data.stage, p.data.deliveryModel, p.data.termLabel, actor, env, schoolId, actor, profile.revision, ...(calendarReady ? [p.data.stage, p.data.termLabel, p.data.stage, p.data.termLabel] : [])],
  });
  if (!(await schoolActor(schoolId, actor, "registrar"))) return err(c, 404, "not_found", "School not found.");
  const result = (
    await db.execute({
      sql: "SELECT * FROM school_academic_admissions WHERE school_id=? AND environment=? AND learner_ref=? AND term_label=?",
      args: [schoolId, env, p.data.learnerRef, p.data.termLabel],
    })
  ).rows[0];
  if (!result || result.stage !== p.data.stage || result.delivery_model !== p.data.deliveryModel) {
    return err(c, 409, "application_conflict", "An application already exists with different terms, or school readiness or intake availability changed.");
  }
  return c.json({ ok: true, admission: admissionShape(result) }, inserted.rowsAffected ? 201 : 200);
});

schoolAdmissionRoutes.post("/schools/:schoolId/admissions/:admissionId/transition", requireAuth, async (c) => {
  const env = await getOperationalSchoolEnvironment();
  if (!env) return err(c, 409, "live_authorization_required", "Verified live school authorization is required.");
  if (!(await admissionSchemaReady())) return needSchema(c);
  const schoolId = c.req.param("schoolId") ?? "", id = c.req.param("admissionId") ?? "", actor = c.get("user").sub;
  const authority = await schoolActor(schoolId, actor, "registrar");
  if (!authority) return err(c, 404, "not_found", "School not found.");
  const p = transitionInput.safeParse(await c.req.json().catch(() => null));
  if (!p.success) return c.json({ error: "invalid_body", issues: p.error.issues }, 400);
  if (!authority.isOwner && p.data.status === "completed") {
    return err(c, 403, "owner_required", "Term completion remains an independent school-owner decision.");
  }
  const row = (
    await db.execute({
      sql: "SELECT * FROM school_academic_admissions WHERE id=? AND school_id=? AND environment=?",
      args: [id, schoolId, env],
    })
  ).rows[0];
  if (!row) return err(c, 404, "not_found", "Admission not found.");
  const a = admissionShape(row);
  if (a.status === p.data.status && a.revision === p.data.revision + 1) return c.json({ ok: true, admission: a });
  if (a.revision !== p.data.revision) return err(c, 409, "stale_admission", "Reload the admission.");
  const allowed =
    (a.status === "applied" && ["enrolled", "declined", "withdrawn"].includes(p.data.status)) ||
    (a.status === "enrolled" && ["withdrawn", "completed"].includes(p.data.status));
  if (!allowed) return err(c, 409, "invalid_transition", "This academic decision cannot be made from the current state.");

  const stageScope = stageToLiveScope(a.stage);
  const calendarReady = await calendarSchemaReady();
  const { policy, raw, key } = await readPolicy(env);
  if (a.stage === "compass" && p.data.status === "completed" && policy.requireCampusProgramme && (!(await hasTable("school_campus_registrations")) || !(await hasTable("school_campus_programmes")))) {
    return err(c, 409, "campus_programme_upgrade", "Campus programme registration is required but the schema is not ready.");
  }
  const progressionBound = p.data.status === "completed" && (await hasTable("school_progression_policies")) && (await hasTable("school_academic_calendar_intakes"));
  const progressionGuard = progressionBound
    ? ` AND NOT EXISTS(SELECT 1 FROM school_progression_policies pr JOIN school_academic_calendar_intakes pi ON pi.id=pr.intake_id AND pi.school_id=pr.school_id AND pi.environment=pr.environment WHERE pr.school_id=school_academic_admissions.school_id AND pr.environment=school_academic_admissions.environment AND pi.stage=school_academic_admissions.stage AND pi.intake_label=school_academic_admissions.term_label)`
    : "";
  const calendarGuard = (kind: "enrolled" | "completed") =>
    calendarReady
      ? ` AND (NOT EXISTS(SELECT 1 FROM school_academic_calendar_policy c WHERE c.school_id=school_academic_admissions.school_id AND c.environment='${env}' AND c.required=1) AND NOT EXISTS(SELECT 1 FROM school_academic_calendar_intakes i WHERE i.school_id=school_academic_admissions.school_id AND i.environment='${env}' AND i.stage=school_academic_admissions.stage AND i.intake_label=school_academic_admissions.term_label) OR EXISTS(SELECT 1 FROM school_academic_calendar_intakes i WHERE i.school_id=school_academic_admissions.school_id AND i.environment='${env}' AND i.stage=school_academic_admissions.stage AND i.intake_label=school_academic_admissions.term_label AND ${kind === "enrolled" ? "i.status='open' AND date('now') BETWEEN i.application_open AND i.application_close" : "date('now')>i.period_end"}))`
      : "";

  let result;
  if (p.data.status === "enrolled") {
    if (env === "live" && !(await isSchoolLiveAuthorized(schoolId, stageScope, "live"))) {
      return err(c, 403, "live_authorization_required", `Verified live authorization is required for stage '${a.stage}'.`);
    }
    if (a.stage === "compass" && policy.requireCampusProgramme && (!(await hasTable("school_campus_registrations")) || !(await hasTable("school_campus_programmes")))) {
      return err(c, 409, "campus_programme_upgrade", "Campus programme registration is required but the schema is not ready.");
    }
    if (!policy.enabled) return err(c, 409, "subscription_disabled", "School subscription policy is disabled.");
    const profile = await schoolPilotProfile(schoolId, env);
    if (!profile || profile.status !== "pilot_approved" || !profile.stages.includes(a.stage) || !profile.deliveryModels.includes(a.deliveryModel)) {
      return err(c, 409, "not_ready", "School readiness no longer supports this admission.");
    }
    const offer = await acknowledgedOffer(schoolId, authority.ownerId, env);
    if (!offer) return err(c, 409, "subscription_required", "Accept an institutional subscription offer first.");
    let plan: SchoolSubscriptionPlan;
    try {
      plan = JSON.parse(String(offer.plan_json));
    } catch {
      return err(c, 409, "invalid_plan", "Subscription terms need review.");
    }
    if (!plan.stages.includes(a.stage) || !plan.deliveryModels.includes(a.deliveryModel)) {
      return err(c, 409, "plan_out_of_scope", "The accepted subscription does not cover this stage and attendance model.");
    }
    const limit = Math.min(plan.maxStudents, profile.enrolmentLimit);
    result = await db.execute({
      sql: `UPDATE school_academic_admissions SET status='enrolled',revision=revision+1,actor_id=?,accepted_offer_id=?,updated_at=datetime('now')
            WHERE id=? AND school_id=? AND environment=? AND revision=? AND status='applied'
              AND EXISTS(SELECT 1 FROM edu_schools s WHERE s.id=? AND s.owner_id=? AND s.status='active' AND s.kind!='independent_tutor' AND ${schoolLiveAuthorizedSQL(env, "s.id", "s.owner_id", stageScope)} AND EXISTS(SELECT 1 FROM users caller WHERE caller.id=? AND ${schoolActorSQL("s", "caller.id", authority.staffReady, "registrar", env)}))
              AND EXISTS(SELECT 1 FROM school_pilot_profiles WHERE school_id=? AND environment=? AND status='pilot_approved' AND revision=?)
              AND (SELECT value FROM settings WHERE key=?)=?
              AND ?=(SELECT id FROM school_subscription_offers WHERE school_id=? AND environment=? AND status='accepted' AND accepted_by=? ORDER BY revision DESC LIMIT 1)
              AND (EXISTS(SELECT 1 FROM school_academic_admissions q WHERE q.school_id=? AND q.environment=? AND q.status='enrolled' AND q.learner_ref=?)
                    OR (SELECT COUNT(DISTINCT learner_ref) FROM school_academic_admissions WHERE school_id=? AND environment=? AND status='enrolled')<?)${calendarGuard("enrolled")}`,
      args: [actor, String(offer.id), id, schoolId, env, a.revision, schoolId, authority.ownerId, actor, schoolId, env, profile.revision, key, raw, String(offer.id), schoolId, env, authority.ownerId, schoolId, env, a.learnerRef, schoolId, env, limit],
    });
  } else {
    // Withdrawals and safe closure remain available even if live authorization was suspended
    result = await db.execute({
      sql: `UPDATE school_academic_admissions SET status=?,revision=revision+1,actor_id=?,updated_at=datetime('now')
            WHERE id=? AND school_id=? AND environment=? AND revision=? AND status=?
              AND EXISTS(SELECT 1 FROM edu_schools s WHERE s.id=? AND s.owner_id=? AND s.status='active' AND s.kind!='independent_tutor' AND EXISTS(SELECT 1 FROM users caller WHERE caller.id=? AND ${schoolActorSQL("s", "caller.id", p.data.status !== "completed" && authority.staffReady, "registrar", env)}))${p.data.status === "completed" ? calendarGuard("completed") : ""}${progressionGuard}`,
      args: [p.data.status, actor, id, schoolId, env, a.revision, a.status, schoolId, authority.ownerId, actor],
    });
  }
  if (result.rowsAffected !== 1) {
    return err(c, 409, "decision_conflict", "Readiness, subscription, capacity, calendar or progression authority changed. Reload; policy-bound term completion requires formal progression review.");
  }
  if (!(await schoolActor(schoolId, actor, "registrar"))) return err(c, 404, "not_found", "School not found.");
  const updated = (
    await db.execute({
      sql: "SELECT * FROM school_academic_admissions WHERE school_id=? AND id=? AND environment=?",
      args: [schoolId, id, env],
    })
  ).rows[0];
  return c.json({ ok: true, admission: admissionShape(updated) });
});
