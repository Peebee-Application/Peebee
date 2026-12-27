import { db } from "../db/client.js";
import { hasTable } from "../lib/schema.js";
import { getOperationalSchoolEnvironment, schoolAnyLiveAuthorizedSQL, schoolPolicyKey, type SchoolEnv } from "./live-authorization.js";

export type SchoolStaffRole = "registrar" | "bursar" | "academic_coordinator" | "examiner";

export const staffSchemaReady = async () =>
  (await Promise.all(["school_staff_appointments", "school_staff_appointment_audit", "school_academic_account_roles", "school_pilot_profiles"].map(hasTable))).every(Boolean);

export const staffReady = async () => !!(await getOperationalSchoolEnvironment()) && (await staffSchemaReady());

export function staffPolicySQLFor(env: SchoolEnv = "sandbox") {
  const key = schoolPolicyKey(env);
  return `COALESCE((SELECT CASE WHEN json_valid(value) THEN json_extract(value,'$.allowStaffDesks') ELSE 0 END FROM settings WHERE key='${key}'),0)=1 AND (SELECT value FROM settings WHERE key='platform_environment')='${env}'`;
}

export const staffPolicySQL = staffPolicySQLFor("sandbox");

export const staffVerifiedUserSQL = (u: string) =>
  `${u}.status='active' AND ${u}.role='customer' AND (${u}.phone_verified_at IS NOT NULL OR ${u}.email_verified_at IS NOT NULL)`;

/** A student may never receive school staff access; a bursar or examiner cannot also hold a teaching account in that institution. */
export const noAcademicConflict = (school: string, actor: string, role: string, env: SchoolEnv = "sandbox") =>
  `NOT EXISTS(SELECT 1 FROM school_academic_account_roles ar WHERE ar.school_id=${school} AND ar.environment='${env}' AND ar.owner_id=(SELECT owner_id FROM edu_schools WHERE id=${school}) AND ar.account_id=${actor} AND ar.status!='revoked' AND (ar.role='student' OR (${role} IN ('bursar','examiner') AND ar.role='teacher')))`;

export const appointmentCurrentSQL = (m: string, env: SchoolEnv = "sandbox") =>
  `${m}.environment='${env}' AND ${staffPolicySQLFor(env)}
 AND EXISTS(SELECT 1 FROM edu_schools ss JOIN school_pilot_profiles pp ON pp.school_id=ss.id AND pp.environment='${env}' JOIN users uu ON uu.id=${m}.account_id
 WHERE ss.id=${m}.school_id AND ss.owner_id=${m}.owner_id AND ss.status='active' AND ss.kind!='independent_tutor' AND pp.status='pilot_approved' AND ${staffVerifiedUserSQL("uu")})
 AND ${noAcademicConflict(m + ".school_id", m + ".account_id", m + ".role", env)}`;

export function staffAuthoritySQL(school: string, actor: string, role: SchoolStaffRole, env: SchoolEnv = "sandbox") {
  return `EXISTS(SELECT 1 FROM school_staff_appointments sta WHERE sta.school_id=${school} AND sta.account_id=${actor} AND sta.role='${role}' AND sta.status='verified' AND ${appointmentCurrentSQL("sta", env)})`;
}

/** Use this inside each write's conditional SQL as well as its initial check. */
export function schoolActorSQL(schoolAlias: string, actor: string, staff: boolean, role: SchoolStaffRole, env: SchoolEnv = "sandbox") {
  return `(${schoolAlias}.owner_id=${actor}${staff ? ` OR ${staffAuthoritySQL(schoolAlias + ".id", actor, role, env)}` : ""})`;
}

export async function schoolActor(school: string, actor: string, role: SchoolStaffRole) {
  const env = await getOperationalSchoolEnvironment();
  if (!env) return null;
  const staff = await staffSchemaReady();
  const scopes = role === "bursar" ? ["subscription_billing","tuition_billing"] as const : ["sprouts","foundations","academy","campus"] as const;
  const row = (
    await db.execute({
      sql: `SELECT s.id,s.owner_id,s.name,s.streams FROM edu_schools s JOIN users caller ON caller.id=? WHERE s.id=? AND s.status='active' AND s.kind!='independent_tutor' AND ${env === "live" ? staffVerifiedUserSQL("caller") : "1=1"} AND ${schoolAnyLiveAuthorizedSQL(env,"s.id","s.owner_id",scopes)} AND ${schoolActorSQL("s", "caller.id", staff, role, env)}`,
      args: [actor, school],
    })
  ).rows[0];
  return row ? { schoolId: String(row.id), ownerId: String(row.owner_id), name: String(row.name), isOwner: String(row.owner_id) === actor, staffReady: staff, env } : null;
}
