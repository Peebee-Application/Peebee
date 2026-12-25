import { db } from "../db/client.js";
import { hasTable } from "../lib/schema.js";
import type { SchoolPilotReadiness, AcademicAdmission } from "@peebee/shared";
import { getSchoolEnvironment, type SchoolEnv } from "./live-authorization.js";

type Row = Record<string, unknown>;
export const admissionSchemaReady = async () =>
  (await hasTable("school_pilot_profiles")) &&
  (await hasTable("school_academic_admissions")) &&
  (await hasTable("school_academic_admission_events"));

export function profileShape(r: Row): SchoolPilotReadiness {
  return {
    schoolId: String(r.school_id),
    revision: Number(r.revision),
    countryCode: String(r.country_code),
    campusLabel: String(r.campus_label),
    stages: String(r.stages).split(",") as SchoolPilotReadiness["stages"],
    deliveryModels: String(r.delivery_models).split(",") as SchoolPilotReadiness["deliveryModels"],
    enrolmentLimit: Number(r.enrolment_limit),
    status: r.status as SchoolPilotReadiness["status"],
    reviewedAt: String(r.reviewed_at),
  };
}

export async function schoolPilotProfile(schoolId: string, env?: SchoolEnv): Promise<SchoolPilotReadiness | null> {
  const activeEnv = env ?? (await getSchoolEnvironment()) ?? "sandbox";
  const row = (
    await db.execute({
      sql: "SELECT * FROM school_pilot_profiles WHERE school_id=? AND environment=?",
      args: [schoolId, activeEnv],
    })
  ).rows[0];
  return row ? profileShape(row as Row) : null;
}

export async function schoolRosterCount(schoolId: string, env?: SchoolEnv): Promise<number> {
  const activeEnv = env ?? (await getSchoolEnvironment()) ?? "sandbox";
  const r = await db.execute({
    sql: "SELECT COUNT(DISTINCT learner_ref) AS n FROM school_academic_admissions WHERE school_id=? AND environment=? AND status='enrolled'",
    args: [schoolId, activeEnv],
  });
  return Number(r.rows[0]?.n ?? 0);
}

export function admissionShape(r: Row): AcademicAdmission {
  return {
    id: String(r.id),
    learnerRef: String(r.learner_ref),
    stage: r.stage as AcademicAdmission["stage"],
    deliveryModel: r.delivery_model as AcademicAdmission["deliveryModel"],
    termLabel: String(r.term_label),
    status: r.status as AcademicAdmission["status"],
    revision: Number(r.revision),
    updatedAt: String(r.updated_at),
  };
}
