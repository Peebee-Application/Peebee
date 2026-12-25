import {Hono,type Context} from "hono";
import {z} from "zod";
import {requireChangedRow} from "../db/client.js";
import {getSchoolEnvironment,createSchoolDb,createSchoolExecuteBatch,getOperationalSchoolEnvironment} from "./live-authorization.js";
const db=createSchoolDb(["sprouts","foundations","academy","campus"]);
const executeBatch=createSchoolExecuteBatch(["sprouts","foundations","academy","campus"]);
import {requireAuth} from "../auth/middleware.js";
import {inPractice} from "../db/practice-context.js";
import {getPlatformEnvironment} from "../lib/settings.js";
import {hasTable} from "../lib/schema.js";
import {newId} from "../lib/ids.js";
import {schoolActor,staffAuthoritySQL,staffReady,staffVerifiedUserSQL} from "./staff-access.js";
import {readPolicy} from "./subscription-routes.js";
import type {SchoolProgressionDecision,SchoolProgressionPolicy,SchoolProgressionDeskView,SchoolProgressionEvidence} from "@peebee/shared";
const tables=["school_progression_policies","school_progression_decisions","school_progression_audit","school_academic_calendar_intakes","school_academic_admissions","school_academic_sessions","school_exam_rules","school_exam_results","school_academic_attendance","school_pilot_profiles"];
export const progressionSchemaReady=async()=>(await Promise.all(tables.map(hasTable))).every(Boolean);
const ready=async()=>Boolean(await getOperationalSchoolEnvironment())&&await progressionSchemaReady();
const enabledSQL=`COALESCE((SELECT CASE WHEN json_valid(value) THEN json_extract(value,'$.allowSchoolProgression') ELSE 0 END FROM settings WHERE key='school_subscription_sandbox_policy'),0)=1 AND (SELECT value FROM settings WHERE key='platform_environment')='sandbox'`;
const denied=(c:Context)=>c.json({error:"not_found",message:"School progression record unavailable."},404);
const stale=(c:Context,message="Progression criteria, exam evidence, authority or revision changed. Refresh and review.")=>c.json({error:"progression_changed",message},409);
const invalid=(c:Context)=>c.json({error:"invalid_body",message:"Check stage-specific progression criteria and evidence."},400);
const id=z.string().min(1).max(160),revision=z.number().int().min(1);
const outcome=z.enum(["progression_approved","support_required","credit_requirements_met","credit_review_required"]);
const input=z.object({intakeId:id,minimumPercent:z.number().int().min(0).max(100),requireExamPass:z.boolean(),minimumCredits:z.number().int().min(0).max(10000),subjects:z.array(z.object({classId:id,credits:z.number().int().min(0).max(1000)}).strict()).min(1).max(100).refine(x=>new Set(x.map(s=>s.classId)).size===x.length)}).strict();
const owner=`s.owner_id=caller.id AND caller.status='active' AND (caller.phone_verified_at IS NOT NULL OR caller.email_verified_at IS NOT NULL)`;
const scope=(staff:boolean,role:"owner"|"examiner"|"either")=>role==="owner"?owner:role==="examiner"?(staff?staffAuthoritySQL("s.id","caller.id","examiner"):"0"):`(${owner}${staff?` OR ${staffAuthoritySQL("s.id","caller.id","examiner")}`:""})`;
type Row=Record<string,unknown>;
const policyShape=(r:Row):SchoolProgressionPolicy=>({id:String(r.id),intakeId:String(r.intake_id),intakeLabel:String(r.intake_label),stage:r.stage as SchoolProgressionPolicy["stage"],minimumPercent:Number(r.minimum_percent),requireExamPass:Number(r.require_exam_pass)===1,minimumCredits:Number(r.minimum_credits),subjects:JSON.parse(String(r.subjects_json)),createdAt:String(r.created_at)});
const decisionShape=(r:Row):SchoolProgressionDecision=>({id:String(r.id),version:Number(r.version),revision:Number(r.revision),status:r.status as SchoolProgressionDecision["status"],outcome:r.outcome as SchoolProgressionDecision["outcome"],rationale:String(r.rationale),evidence:JSON.parse(String(r.evidence_json)),reviewedAt:r.reviewed_at?String(r.reviewed_at):null,finalizedAt:r.finalized_at?String(r.finalized_at):null,intakeLabel:String(r.intake_label),stage:r.stage as SchoolProgressionDecision["stage"]});
const empty:SchoolProgressionDeskView={ready:false,enabled:false,owner:false,examiner:false,intakes:[],classes:[],policies:[],admissions:[]};
const schoolActive=`s.status='active' AND s.kind!='independent_tutor' AND p.environment='sandbox' AND p.status='pilot_approved'`;
// All examinations actually assigned in the immutable scheduled roster count, including those
// whose cohort membership has since been removed. Every required subject needs reviewed evidence.
function evidenceCTE(staff:boolean,role:"owner"|"examiner"|"either"){
 return `WITH adm AS MATERIALIZED (
 SELECT a.id,a.school_id,a.stage,a.term_label,a.revision,a.learner_ref,s.owner_id,i.id AS intake_id,i.period_start,i.period_end,i.reporting_date,caller.id AS actor_id
 FROM school_academic_admissions a JOIN edu_schools s ON s.id=a.school_id JOIN school_pilot_profiles p ON p.school_id=s.id JOIN users caller ON caller.id=?
 JOIN school_academic_calendar_intakes i ON i.school_id=a.school_id AND i.environment=a.environment AND i.stage=a.stage AND i.intake_label=a.term_label
 WHERE a.school_id=? AND a.id=? AND a.environment='sandbox' AND a.status='enrolled' AND a.stage IN ('foundations','academy','compass') AND ${schoolActive} AND ${scope(staff,role)} AND ${enabledSQL}
 AND instr(','||p.stages||',',','||a.stage||',')>0 AND instr(','||p.delivery_models||',',','||a.delivery_model||',')>0),
 pol AS MATERIALIZED (SELECT k.* FROM adm a JOIN school_progression_policies k ON k.school_id=a.school_id AND k.environment='sandbox' AND k.owner_id=a.owner_id AND k.intake_id=a.intake_id AND k.stage=a.stage),
 subj AS MATERIALIZED (SELECT json_extract(j.value,'$.classId') AS class_id,CAST(json_extract(j.value,'$.credits') AS INTEGER) AS credits,k.name FROM pol p JOIN json_each(p.subjects_json) j LEFT JOIN edu_classes k ON k.id=json_extract(j.value,'$.classId') AND k.school_id=p.school_id AND k.stream=p.stage AND k.kind='class'),
 exams AS MATERIALIZED (
 SELECT d.class_id,x.id AS session_id,x.session_ref,x.revision AS session_revision,x.ends_at,r.max_points,r.pass_points,q.approved_points AS points,q.revision AS result_revision,h.revision AS attendance_revision,
 CASE WHEN date(x.starts_at)>=a.reporting_date AND date(x.ends_at)<=a.period_end AND x.ends_at<=datetime('now') AND r.session_id IS NOT NULL AND q.approved_points IS NOT NULL AND q.pending_points IS NULL AND h.result IN ('present','late') AND h.pending_result IS NULL AND (p.require_exam_pass=0 OR r.pass_points IS NOT NULL) THEN 1 ELSE 0 END AS eligible
 FROM adm a CROSS JOIN pol p JOIN subj d JOIN school_academic_sessions x ON x.school_id=a.school_id AND x.environment='sandbox' AND x.class_id=d.class_id AND x.stage=a.stage AND x.kind='exam' AND x.status='scheduled'
 LEFT JOIN school_exam_rules r ON r.session_id=x.id AND r.school_id=a.school_id AND r.environment='sandbox' AND r.session_revision=x.revision AND r.owner_id=a.owner_id
 LEFT JOIN school_exam_results q ON q.session_id=r.session_id AND q.school_id=a.school_id AND q.environment='sandbox' AND q.admission_id=a.id
 LEFT JOIN school_academic_attendance h ON h.session_id=x.id AND h.school_id=a.school_id AND h.environment='sandbox' AND h.admission_id=a.id
 WHERE EXISTS(SELECT 1 FROM json_each(x.roster_json) j WHERE json_extract(j.value,'$.admissionId')=a.id AND json_extract(j.value,'$.learnerRef')=a.learner_ref)),
 subject_totals AS MATERIALIZED (SELECT d.class_id,d.name,d.credits,COUNT(e.session_id) AS exam_count,COALESCE(SUM(e.eligible),0) AS released_count,
 COALESCE(SUM(CASE WHEN e.eligible=1 THEN e.points ELSE 0 END),0) AS points,
 COALESCE(SUM(CASE WHEN e.eligible=1 THEN e.max_points ELSE 0 END),0) AS max_points,
 COALESCE(SUM(CASE WHEN e.eligible=1 AND e.pass_points IS NOT NULL AND e.points<e.pass_points THEN 1 ELSE 0 END),0) AS failed_exams
 FROM subj d LEFT JOIN exams e ON e.class_id=d.class_id GROUP BY d.class_id,d.name,d.credits),
 evaluated AS MATERIALIZED (SELECT t.*,(t.name IS NOT NULL AND t.exam_count>0 AND t.exam_count=t.released_count) AS complete,
 (t.name IS NOT NULL AND t.exam_count>0 AND t.exam_count=t.released_count AND t.max_points>0 AND t.points*100>=p.minimum_percent*t.max_points AND (p.require_exam_pass=0 OR t.failed_exams=0)) AS passed FROM subject_totals t CROSS JOIN pol p),
 summary AS MATERIALIZED (
 SELECT COUNT(*) AS subject_count,COALESCE(SUM(complete),0) AS completed_subjects,COALESCE(SUM(passed),0) AS passed_subjects,COALESCE(SUM(CASE WHEN passed=1 THEN credits ELSE 0 END),0) AS reviewed_credits,
 (SELECT json_group_array(json_object('classId',d.class_id,'name',COALESCE(d.name,'Unavailable class'),'credits',d.credits,'examCount',d.exam_count,'releasedCount',d.released_count,'points',d.points,'maxPoints',d.max_points,'passed',json(CASE WHEN d.passed=1 THEN 'true' ELSE 'false' END),'complete',json(CASE WHEN d.complete=1 THEN 'true' ELSE 'false' END),'exams',json((SELECT json_group_array(json_object('sessionId',e.session_id,'sessionRef',e.session_ref,'sessionRevision',e.session_revision,'resultRevision',e.result_revision,'attendanceRevision',e.attendance_revision,'points',e.points,'maxPoints',e.max_points,'passPoints',e.pass_points,'eligible',json(CASE WHEN e.eligible=1 THEN 'true' ELSE 'false' END))) FROM (SELECT * FROM exams WHERE class_id=d.class_id ORDER BY ends_at,session_id) e)))) FROM (SELECT * FROM evaluated ORDER BY class_id) d) AS subject_json FROM evaluated),
 snapshot AS MATERIALIZED (
 SELECT a.*,p.id AS policy_id,p.minimum_credits,t.subject_count,t.completed_subjects,t.passed_subjects,t.reviewed_credits,
 CASE WHEN a.stage='compass' THEN CASE WHEN t.reviewed_credits>=p.minimum_credits THEN 'credit_requirements_met' ELSE 'credit_review_required' END ELSE CASE WHEN t.passed_subjects=t.subject_count THEN 'progression_approved' ELSE 'support_required' END END AS recommended,
 (date('now')>a.period_end AND t.subject_count>0 AND t.subject_count=t.completed_subjects) AS can_decide,
 json_object('policyId',p.id,'admissionRevision',a.revision,'stage',a.stage,'periodEnded',json(CASE WHEN date('now')>a.period_end THEN 'true' ELSE 'false' END),'complete',json(CASE WHEN date('now')>a.period_end AND t.subject_count>0 AND t.subject_count=t.completed_subjects THEN 'true' ELSE 'false' END),'passedSubjects',t.passed_subjects,'subjectCount',t.subject_count,'reviewedCredits',t.reviewed_credits,'minimumCredits',p.minimum_credits,'minimumPercent',p.minimum_percent,'requireExamPass',json(CASE WHEN p.require_exam_pass=1 THEN 'true' ELSE 'false' END),'recommended',CASE WHEN a.stage='compass' THEN CASE WHEN t.reviewed_credits>=p.minimum_credits THEN 'credit_requirements_met' ELSE 'credit_review_required' END ELSE CASE WHEN t.passed_subjects=t.subject_count THEN 'progression_approved' ELSE 'support_required' END END,'subjects',json(t.subject_json)) AS evidence_json
 FROM adm a CROSS JOIN pol p CROSS JOIN summary t)`;
}
export const schoolFormalProgressionRoutes=new Hono();const routes=schoolFormalProgressionRoutes;
routes.get("/schools/:schoolId/progression",requireAuth,async c=>{
 if(!await ready())return c.json(empty);
 const {policy}=await readPolicy();if(!policy.allowSchoolProgression)return c.json({...empty,ready:true});
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub,access=await schoolActor(school,actor,"examiner");if(!access)return denied(c);
 const [intakes,classes,policies,admissions]=await Promise.all([
 db.execute({sql:"SELECT id,stage,intake_label,period_start,period_end FROM school_academic_calendar_intakes WHERE school_id=? AND environment='sandbox' AND stage IN ('foundations','academy','compass') ORDER BY period_start DESC LIMIT 500",args:[school]}),
 db.execute({sql:"SELECT id,name,stream FROM edu_classes WHERE school_id=? AND kind='class' AND stream IN ('foundations','academy','compass') ORDER BY name LIMIT 300",args:[school]}),
 db.execute({sql:"SELECT p.*,i.intake_label FROM school_progression_policies p JOIN school_academic_calendar_intakes i ON i.id=p.intake_id WHERE p.school_id=? AND p.environment='sandbox' AND p.owner_id=? ORDER BY p.created_at DESC LIMIT 500",args:[school,access.ownerId]}),
 db.execute({sql:"SELECT a.id,a.learner_ref,a.stage,a.term_label,a.status FROM school_academic_admissions a JOIN school_academic_calendar_intakes i ON i.school_id=a.school_id AND i.environment=a.environment AND i.stage=a.stage AND i.intake_label=a.term_label WHERE a.school_id=? AND a.environment='sandbox' AND a.status IN ('enrolled','completed') AND a.stage IN ('foundations','academy','compass') ORDER BY a.learner_ref LIMIT 1000",args:[school]})]);
 const fresh=await schoolActor(school,actor,"examiner");if(!fresh||fresh.ownerId!==access.ownerId)return denied(c);
 return c.json({ready:true,enabled:true,owner:access.isOwner,examiner:!access.isOwner,intakes:intakes.rows.map(r=>({id:String(r.id),stage:String(r.stage),intakeLabel:String(r.intake_label),periodStart:String(r.period_start),periodEnd:String(r.period_end)})),classes:classes.rows.map(r=>({id:String(r.id),name:String(r.name),stage:String(r.stream)})),policies:policies.rows.map(policyShape),admissions:admissions.rows.map(r=>({id:String(r.id),learnerRef:String(r.learner_ref),stage:String(r.stage),termLabel:String(r.term_label),status:String(r.status)}))});
});
routes.post("/schools/:schoolId/progression/policies",requireAuth,async c=>{
 if(!await ready())return stale(c);const school=c.req.param("schoolId")??"",actor=c.get("user").sub,p=input.safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const access=await schoolActor(school,actor,"examiner");if(!access?.isOwner)return denied(c);
 const d=p.data,subjects=JSON.stringify([...d.subjects].sort((a,b)=>a.classId.localeCompare(b.classId))),pid=newId("spp");
 const w=await db.execute({sql:`INSERT OR IGNORE INTO school_progression_policies(id,school_id,environment,intake_id,stage,owner_id,minimum_percent,require_exam_pass,minimum_credits,subjects_json)
 SELECT ?,s.id,'sandbox',i.id,i.stage,s.owner_id,?,?,?,? FROM edu_schools s JOIN users caller ON caller.id=? JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment='sandbox' JOIN school_academic_calendar_intakes i ON i.school_id=s.id AND i.environment='sandbox'
 WHERE s.id=? AND i.id=? AND ${schoolActive} AND ${owner} AND ${enabledSQL} AND i.stage IN ('foundations','academy','compass') AND date('now')<i.period_start
 AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM edu_classes k WHERE k.id=json_extract(j.value,'$.classId') AND k.school_id=s.id AND k.stream=i.stage AND k.kind='class'))
 AND ((i.stage='compass' AND ?>0 AND ?<=(SELECT SUM(json_extract(j.value,'$.credits')) FROM json_each(?) j) AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE json_extract(j.value,'$.credits')<=0)) OR (i.stage!='compass' AND ?=0 AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE json_extract(j.value,'$.credits')!=0)))`,args:[pid,d.minimumPercent,d.requireExamPass?1:0,d.minimumCredits,subjects,actor,school,d.intakeId,subjects,d.minimumCredits,d.minimumCredits,subjects,subjects,d.minimumCredits,subjects]});
 return w.rowsAffected===1?c.json({ok:true,id:pid},201):stale(c,"Freeze one eligible stage-specific policy before the academic period begins.");
});
routes.get("/schools/:schoolId/progression/:admissionId",requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,owner:false,examiner:false,preview:null,snapshot:null,decisions:[]});
 const school=c.req.param("schoolId")??"",aid=c.req.param("admissionId")??"",actor=c.get("user").sub,access=await schoolActor(school,actor,"examiner");
 if(!access)return denied(c);const {policy}=await readPolicy();if(!policy.allowSchoolProgression)return c.json({ready:false,owner:false,examiner:false,preview:null,snapshot:null,decisions:[]});
 const v=(await db.execute({sql:`${evidenceCTE(await staffReady(),"either")} SELECT * FROM snapshot`,args:[actor,school,aid]})).rows[0];
 const history=await db.execute({sql:`SELECT d.*,i.intake_label,p.stage FROM school_progression_decisions d JOIN school_progression_policies p ON p.id=d.policy_id JOIN school_academic_calendar_intakes i ON i.id=p.intake_id JOIN school_academic_admissions a ON a.id=d.admission_id AND a.school_id=d.school_id AND a.environment=d.environment WHERE d.school_id=? AND d.admission_id=? AND d.environment='sandbox' AND p.owner_id=? AND a.status IN ('enrolled','completed') ORDER BY d.version DESC LIMIT 50`,args:[school,aid,access.ownerId]});
 const fresh=await schoolActor(school,actor,"examiner");if(!fresh||fresh.ownerId!==access.ownerId)return denied(c);
 return c.json({ready:true,owner:access.isOwner,examiner:!access.isOwner,preview:v?JSON.parse(String(v.evidence_json)):null,snapshot:v?String(v.evidence_json):null,decisions:history.rows.map(decisionShape)});
});
routes.post("/schools/:schoolId/progression/:admissionId/propose",requireAuth,async c=>{
 if(!await ready())return stale(c);const school=c.req.param("schoolId")??"",aid=c.req.param("admissionId")??"",actor=c.get("user").sub;
 const p=z.object({snapshot:z.string().min(2).max(500000),outcome,rationale:z.string().trim().min(1).max(2000),overrideConfirmed:z.boolean().default(false),reviewConfirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const v=p.data,mid=newId("sprg");
 const w=await db.execute({sql:`${evidenceCTE(await staffReady(),"owner")} INSERT OR IGNORE INTO school_progression_decisions(id,school_id,environment,admission_id,policy_id,admission_revision,version,evidence_json,outcome,rationale,status,proposed_by,changed_by)
 SELECT ?,a.school_id,'sandbox',a.id,a.policy_id,a.revision,COALESCE((SELECT MAX(d.version) FROM school_progression_decisions d WHERE d.school_id=a.school_id AND d.admission_id=a.id AND d.environment='sandbox'),0)+1,a.evidence_json,?,?,'proposed',a.actor_id,a.actor_id FROM snapshot a WHERE a.can_decide=1 AND a.evidence_json=?
 AND ((a.stage='compass' AND ? IN ('credit_requirements_met','credit_review_required')) OR (a.stage!='compass' AND ? IN ('progression_approved','support_required')))
 AND (?=a.recommended OR (?=1 AND length(?)>=12 AND NOT (a.stage='compass' AND ?='credit_requirements_met')))
 AND NOT EXISTS(SELECT 1 FROM school_progression_decisions d WHERE d.admission_id=a.id AND d.environment='sandbox' AND d.status='approved' AND d.evidence_json=a.evidence_json AND d.outcome=?)`,args:[actor,school,aid,mid,v.outcome,v.rationale,v.snapshot,v.outcome,v.outcome,v.outcome,v.overrideConfirmed?1:0,v.rationale,v.outcome,v.outcome]});
 return w.rowsAffected===1?c.json({ok:true,id:mid},201):stale(c,"Review every required exam after the intake ends, then submit the exact current evidence.");
});
routes.post("/schools/:schoolId/progression/:admissionId/:decisionId/review",requireAuth,async c=>{
 if(!await ready())return stale(c);const school=c.req.param("schoolId")??"",aid=c.req.param("admissionId")??"",did=c.req.param("decisionId")??"",actor=c.get("user").sub;
 const p=z.object({revision,approve:z.boolean(),reviewConfirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const w=await db.execute({sql:`${evidenceCTE(await staffReady(),"examiner")} UPDATE school_progression_decisions AS d SET status=?,revision=revision+1,reviewed_by=?,reviewed_at=datetime('now'),changed_by=?,changed_at=datetime('now') WHERE d.id=? AND d.school_id=? AND d.admission_id=? AND d.environment='sandbox' AND d.revision=? AND d.status='proposed' AND d.proposed_by!=? AND EXISTS(SELECT 1 FROM snapshot a WHERE a.id=d.admission_id AND a.policy_id=d.policy_id AND (?=0 OR (a.can_decide=1 AND a.evidence_json=d.evidence_json)))`,args:[actor,school,aid,p.data.approve?"approved":"rejected",actor,actor,did,school,aid,p.data.revision,actor,p.data.approve?1:0]});
 return w.rowsAffected===1?c.json({ok:true}):stale(c);
});
// Finalization changes only the internal term admission status; never enrols next term or issues a credential.
routes.post("/schools/:schoolId/progression/:admissionId/:decisionId/finalize",requireAuth,async c=>{
 if(!await ready())return stale(c);const school=c.req.param("schoolId")??"",aid=c.req.param("admissionId")??"",did=c.req.param("decisionId")??"",actor=c.get("user").sub;
 const p=z.object({revision,reviewConfirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 if((await readPolicy()).policy.requireCampusProgramme&&(!await hasTable("school_campus_programmes")||!await hasTable("school_campus_registrations"))&&(await db.execute({sql:"SELECT stage FROM school_academic_admissions WHERE id=? AND school_id=? AND environment='sandbox'",args:[aid,school]})).rows[0]?.stage==="compass")return stale(c,"Campus registration schema is not ready.");
 // Recheck exact evidence, then finalize the decision and admission together on the same transaction.
 try{await executeBatch([{sql:`${evidenceCTE(await staffReady(),"owner")} UPDATE school_progression_decisions AS d SET status='finalized',revision=revision+1,finalized_at=datetime('now'),changed_by=?,changed_at=datetime('now') WHERE d.id=? AND d.school_id=? AND d.admission_id=? AND d.environment='sandbox' AND d.revision=? AND d.status='approved' AND d.proposed_by=? AND NOT EXISTS(SELECT 1 FROM school_progression_decisions n WHERE n.admission_id=d.admission_id AND n.school_id=d.school_id AND n.environment=d.environment AND n.version>d.version AND n.status IN ('approved','proposed','finalized')) AND EXISTS(SELECT 1 FROM snapshot a WHERE a.id=d.admission_id AND a.policy_id=d.policy_id AND a.can_decide=1 AND a.evidence_json=d.evidence_json AND a.revision=d.admission_revision)`,args:[actor,school,aid,actor,did,school,aid,p.data.revision,actor]},requireChangedRow,{sql:`UPDATE school_academic_admissions SET status='completed',revision=revision+1,actor_id=?,updated_at=datetime('now') WHERE id=? AND school_id=? AND environment='sandbox' AND status='enrolled' AND EXISTS(SELECT 1 FROM school_progression_decisions d WHERE d.id=? AND d.admission_id=school_academic_admissions.id AND d.school_id=school_academic_admissions.school_id AND d.status='finalized' AND d.admission_revision=school_academic_admissions.revision AND d.revision=? AND d.changed_by=?)`,args:[actor,aid,school,did,p.data.revision+1,actor]},requireChangedRow]);}
 catch(e){if(String(e).includes("abort_atomic_write")||String(e).includes("bad JSON path"))return stale(c,"Approved evidence changed or a newer decision exists. Nothing finalized.");throw e;}
 return c.json({ok:true});
});
routes.get("/academic/me/progression",requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,decisions:[]});const actor=c.get("user").sub;
 const r=await db.execute({sql:`SELECT d.*,i.intake_label,p.stage FROM school_progression_decisions d JOIN school_progression_policies p ON p.id=d.policy_id JOIN school_academic_calendar_intakes i ON i.id=p.intake_id JOIN school_academic_admissions a ON a.id=d.admission_id AND a.school_id=d.school_id AND a.environment=d.environment JOIN school_academic_account_roles m ON m.admission_id=a.id AND m.school_id=a.school_id AND m.environment=a.environment AND m.role='student' AND m.status='verified' JOIN edu_schools s ON s.id=a.school_id AND s.owner_id=m.owner_id JOIN users u ON u.id=m.account_id WHERE d.environment='sandbox' AND d.status='finalized' AND a.status='completed' AND m.account_id=? AND s.status='active' AND ${staffVerifiedUserSQL("u")} ORDER BY d.finalized_at DESC LIMIT 100`,args:[actor]});
 return c.json({ready:true,decisions:r.rows.map(decisionShape)});
});
