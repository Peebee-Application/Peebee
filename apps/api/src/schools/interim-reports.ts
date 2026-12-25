import {Hono,type Context} from "hono";
import {z} from "zod";
import {requireAuth} from "../auth/middleware.js";

import {getSchoolEnvironment,createSchoolDb,getOperationalSchoolEnvironment} from "./live-authorization.js";
const db=createSchoolDb(["sprouts","foundations","academy","campus"]);
import {inPractice} from "../db/practice-context.js";
import {hasTable} from "../lib/schema.js";
import {getPlatformEnvironment} from "../lib/settings.js";
import {newId} from "../lib/ids.js";
import {academicAccountCurrentSQL} from "./academic-account-roles.js";

const ready=async()=>Boolean(await getOperationalSchoolEnvironment())&&(await Promise.all(["school_interim_reports","school_academic_sessions","school_academic_admissions","school_academic_account_roles","school_academic_cohort_members","school_academic_attendance","school_exam_rules","school_exam_results","school_pilot_profiles","edu_classes"].map(hasTable))).every(Boolean);
const unavailable=(c:Context)=>c.json({error:"sandbox_only",message:"Synthetic interim reports only."},409);
const denied=(c:Context)=>c.json({error:"not_found",message:"Academic report unavailable."},404);
const stale=(c:Context)=>c.json({error:"report_changed",message:"Results, attendance or authority changed. Refresh the preview."},409);
const schoolSQL="s.status='active' AND s.kind!='independent_tutor' AND p.environment='sandbox' AND p.status='pilot_approved'";
const owner="s.owner_id=? AND EXISTS(SELECT 1 FROM users u WHERE u.id=s.owner_id AND u.status='active' AND (u.phone_verified_at IS NOT NULL OR u.email_verified_at IS NOT NULL))";
// Every ended, currently assigned exam in the frozen roster counts, including unresolved exams.
const cte=`WITH adm AS MATERIALIZED (
 SELECT a.id,a.school_id,a.stage,a.term_label,a.learner_ref,a.revision,s.owner_id FROM school_academic_admissions a JOIN edu_schools s ON s.id=a.school_id JOIN school_pilot_profiles p ON p.school_id=s.id
 WHERE a.school_id=? AND a.id=? AND a.environment='sandbox' AND a.status='enrolled' AND a.stage IN ('foundations','academy','compass') AND ${schoolSQL} AND ${owner} AND instr(','||p.stages||',',','||a.stage||',')>0 AND instr(','||p.delivery_models||',',','||a.delivery_model||',')>0),
 exams AS MATERIALIZED (
 SELECT DISTINCT x.id AS session_id,x.session_ref,x.ends_at,x.revision AS session_revision,r.max_points,r.pass_points,q.approved_points,q.revision AS result_revision,h.revision AS attendance_revision,
 CASE WHEN r.session_id IS NOT NULL AND q.approved_points IS NOT NULL AND q.pending_points IS NULL AND h.result IN ('present','late') AND h.pending_result IS NULL THEN 1 ELSE 0 END AS eligible
 FROM adm a JOIN school_academic_sessions x ON x.school_id=a.school_id AND x.environment='sandbox' AND x.stage=a.stage AND x.kind='exam' AND x.status='scheduled' AND x.ends_at<=datetime('now')
 JOIN json_each(x.roster_json) j ON json_extract(j.value,'$.admissionId')=a.id AND json_extract(j.value,'$.learnerRef')=a.learner_ref
 JOIN school_academic_cohort_members n ON n.admission_id=a.id AND n.school_id=a.school_id AND n.environment='sandbox' AND n.status='active' AND n.class_id=x.class_id AND n.cohort_id=json_extract(j.value,'$.cohortId')
 LEFT JOIN school_exam_rules r ON r.session_id=x.id AND r.school_id=x.school_id AND r.environment='sandbox' AND r.session_revision=x.revision AND r.owner_id=a.owner_id
 LEFT JOIN school_exam_results q ON q.session_id=r.session_id AND q.school_id=a.school_id AND q.environment='sandbox' AND q.admission_id=a.id
 LEFT JOIN school_academic_attendance h ON h.session_id=x.id AND h.school_id=a.school_id AND h.environment='sandbox' AND h.admission_id=a.id),
 snapshot AS MATERIALIZED (
 SELECT (SELECT count(*) FROM exams) AS due_count,(SELECT count(*) FROM exams WHERE eligible=1) AS released_count,
 (SELECT json_group_array(json_object('sessionId',session_id,'sessionRef',session_ref,'endedAt',ends_at,'maxPoints',max_points,'passPoints',pass_points,'points',approved_points,'resultRevision',result_revision,'sessionRevision',session_revision,'attendanceRevision',attendance_revision)) FROM (SELECT * FROM exams WHERE eligible=1 ORDER BY ends_at,session_id)) AS snapshot_json)`;
const report=(r:Record<string,unknown>)=>({id:String(r.id),schoolId:String(r.school_id),stage:String(r.stage),termLabel:String(r.term_label),version:Number(r.version),issuedAt:String(r.issued_at),rows:JSON.parse(String(r.snapshot_json))});
export const schoolInterimReportRoutes=new Hono();
const routes=schoolInterimReportRoutes;
routes.get("/schools/:schoolId/admissions/:admissionId/interim-report",requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,preview:null,reports:[]});
 const school=c.req.param("schoolId")??"",admission=c.req.param("admissionId")??"",actor=c.get("user").sub;
 const v=(await db.execute({sql:`${cte} SELECT a.*,t.* FROM adm a CROSS JOIN snapshot t`,args:[school,admission,actor]})).rows[0];
 if(!v)return denied(c);
 const history=await db.execute({sql:`SELECT q.* FROM school_interim_reports q JOIN school_academic_admissions a ON a.id=q.admission_id AND a.school_id=q.school_id AND a.environment=q.environment JOIN edu_schools s ON s.id=q.school_id JOIN school_pilot_profiles p ON p.school_id=s.id WHERE q.school_id=? AND q.admission_id=? AND q.environment='sandbox' AND a.status='enrolled' AND ${schoolSQL} AND ${owner} ORDER BY q.version DESC LIMIT 50`,args:[school,admission,actor]});
 return c.json({ready:true,preview:{stage:String(v.stage),termLabel:String(v.term_label),admissionRevision:Number(v.revision),dueCount:Number(v.due_count),releasedCount:Number(v.released_count),snapshot:String(v.snapshot_json),rows:JSON.parse(String(v.snapshot_json))},reports:history.rows.map(report)});
});
routes.post("/schools/:schoolId/admissions/:admissionId/interim-report",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const school=c.req.param("schoolId")??"",admission=c.req.param("admissionId")??"",actor=c.get("user").sub;
 const p=z.object({admissionRevision:z.number().int().min(1),snapshot:z.string().min(2).max(250000),reviewConfirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));
 if(!p.success)return c.json({error:"invalid_body",message:"Review the exact fictional preview."},400);
 const id=newId("sreport");
 // One statement rechecks exact snapshot, all due exam evidence and current owner.
 const w=await db.execute({sql:`${cte} INSERT OR IGNORE INTO school_interim_reports(id,school_id,environment,admission_id,stage,term_label,admission_revision,version,snapshot_json,issued_by)
 SELECT ?,a.school_id,'sandbox',a.id,a.stage,a.term_label,a.revision,COALESCE((SELECT max(version) FROM school_interim_reports q WHERE q.school_id=a.school_id AND q.admission_id=a.id AND q.environment='sandbox'),0)+1,t.snapshot_json,a.owner_id FROM adm a CROSS JOIN snapshot t WHERE a.revision=? AND t.due_count>0 AND t.due_count=t.released_count AND t.snapshot_json=?`,args:[school,admission,actor,id,p.data.admissionRevision,p.data.snapshot]});
 if(w.rowsAffected===1)return c.json({ok:true,id},201);
 const same=(await db.execute({sql:`${cte} SELECT q.id FROM adm a CROSS JOIN snapshot t JOIN school_interim_reports q ON q.admission_id=a.id AND q.school_id=a.school_id AND q.environment='sandbox' AND q.admission_revision=a.revision AND q.snapshot_json=t.snapshot_json WHERE a.revision=? AND t.due_count>0 AND t.due_count=t.released_count AND t.snapshot_json=?`,args:[school,admission,actor,p.data.admissionRevision,p.data.snapshot]})).rows[0];
 return same?c.json({ok:true,id:String(same.id)}):stale(c);
});
routes.get("/academic/me/interim-reports",requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,reports:[]});
 const r=await db.execute({sql:`SELECT q.* FROM school_interim_reports q JOIN school_academic_account_roles m ON m.admission_id=q.admission_id AND m.school_id=q.school_id AND m.environment=q.environment WHERE q.environment='sandbox' AND m.role='student' AND m.status='verified' AND m.account_id=? AND ${academicAccountCurrentSQL} ORDER BY q.issued_at DESC,q.version DESC LIMIT 100`,args:[c.get("user").sub]});
 return c.json({ready:true,reports:r.rows.map(report)});
});
