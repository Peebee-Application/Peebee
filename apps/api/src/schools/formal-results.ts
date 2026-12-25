import {Hono,type Context} from 'hono';
import {z} from 'zod';
import {requireAuth} from '../auth/middleware.js';

import {getSchoolEnvironment,createSchoolDb,getOperationalSchoolEnvironment} from "./live-authorization.js";
const db=createSchoolDb(["sprouts","foundations","academy","campus"]);
import {inPractice} from '../db/practice-context.js';
import {hasTable} from '../lib/schema.js';
import {getPlatformEnvironment} from '../lib/settings.js';
import {newId} from '../lib/ids.js';
import {academicAccountCurrentSQL} from './academic-account-roles.js';
import {staffReady,staffAuthoritySQL,schoolActor} from './staff-access.js';
const ready=async()=>Boolean(await getOperationalSchoolEnvironment())&&(await Promise.all(['school_exam_rules','school_exam_results','school_exam_result_audit','school_academic_attendance','school_academic_account_roles','school_academic_sessions','school_academic_admissions','school_academic_cohort_members','school_pilot_profiles','edu_classes'].map(hasTable))).every(Boolean);
const unavailable=(c:Context)=>c.json({error:'sandbox_only',message:'Formal results are synthetic sandbox only.'},409);
const denied=(c:Context)=>c.json({error:'not_found',message:'Formal results are unavailable to this account.'},404);
const conflict=(c:Context)=>c.json({error:'formal_result_changed',message:'Exam, attendance, current authority or revision changed. Refresh and review.'},409);
const invalid=(c:Context)=>c.json({error:'invalid_body',message:'Check fictional exam marks and grading rules.'},400);
const scope="x.environment='sandbox' AND x.kind='exam' AND x.status='scheduled'";
const owner=`EXISTS(SELECT 1 FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id WHERE s.id=x.school_id AND s.owner_id=? AND s.status='active' AND s.kind!='independent_tutor' AND p.environment='sandbox' AND p.status='pilot_approved' AND instr(','||p.stages||',',','||x.stage||',')>0)`;
const examinerFor=(staff:boolean)=>staff?`(${staffAuthoritySQL("x.school_id","?","examiner")} AND EXISTS(SELECT 1 FROM school_pilot_profiles p WHERE p.school_id=x.school_id AND p.environment='sandbox' AND instr(','||p.stages||',',','||x.stage||',')>0))`:"0";
const teacher=`m.school_id=x.school_id AND m.class_id=x.class_id AND m.role='teacher' AND m.status='verified' AND ${academicAccountCurrentSQL}`;
const teaches=`EXISTS(SELECT 1 FROM school_academic_account_roles m WHERE m.account_id=? AND ${teacher})`;
const roster=`JOIN json_each(x.roster_json) j JOIN school_academic_admissions a ON a.id=json_extract(j.value,'$.admissionId') AND a.school_id=x.school_id AND a.environment=x.environment AND a.status='enrolled' AND a.stage=x.stage AND a.learner_ref=json_extract(j.value,'$.learnerRef') JOIN school_academic_cohort_members n ON n.admission_id=a.id AND n.school_id=x.school_id AND n.environment=x.environment AND n.class_id=x.class_id AND n.cohort_id=json_extract(j.value,'$.cohortId') AND n.status='active'`;
const rule=`r.session_id=x.id AND r.school_id=x.school_id AND r.environment=x.environment AND r.session_revision=x.revision AND EXISTS(SELECT 1 FROM edu_schools s WHERE s.id=x.school_id AND s.owner_id=r.owner_id AND s.status='active')`;
const eligible=`EXISTS(SELECT 1 FROM school_academic_attendance h WHERE h.session_id=x.id AND h.school_id=x.school_id AND h.environment=x.environment AND h.admission_id=a.id AND h.result IN ('present','late') AND h.pending_result IS NULL)`;
const points=z.number().int().min(0).max(10000),rev=z.number().int().min(0),rid=z.string().min(1).max(160);
const rules=z.object({maxPoints:points.min(1),passPoints:points.nullable()}).strict().refine(x=>x.passPoints===null||x.passPoints<=x.maxPoints);
const submit=z.object({admissionId:rid,revision:rev,points,reason:z.enum(['initial_mark','entry_error','moderated_mark','appeal_review'])}).strict();
const review=z.object({revision:rev.min(1),approve:z.boolean()}).strict();
const number=(v:unknown)=>v==null?null:Number(v);
export const schoolFormalResultsRoutes=new Hono();const routes=schoolFormalResultsRoutes;
routes.get('/academic/sessions/:sessionId/formal-results',requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,owner:false,teacher:false,student:false,ended:false,rule:null,rows:[]});
 const sid=c.req.param('sessionId')??'',actor=c.get('user').sub;
 const staff=await staffReady(),examiner=examinerFor(staff),examinerArgs=staff?[actor]:[];
 const a=(await db.execute({sql:`SELECT (${owner}) AS owner,(${teaches}) AS teacher,(${examiner}) AS examiner,x.ends_at<=datetime('now') AS ended,r.max_points,r.pass_points FROM school_academic_sessions x LEFT JOIN school_exam_rules r ON ${rule} WHERE x.id=? AND ${scope}`,args:[actor,actor,...examinerArgs,sid]})).rows[0];
 if(!a)return denied(c);
 const owns=Number(a.owner)===1,teaching=Number(a.teacher)===1,examining=Number(a.examiner)===1;
 if(owns||teaching||examining){
  const r=await db.execute({sql:`SELECT a.id AS admission_id,a.learner_ref,(${eligible}) AS eligible,q.id,q.approved_points,q.pending_points,q.pending_reason,q.revision FROM school_academic_sessions x ${roster} LEFT JOIN school_exam_results q ON q.session_id=x.id AND q.admission_id=a.id AND q.school_id=x.school_id AND q.environment=x.environment WHERE x.id=? AND ${scope} AND ((${owner}) OR (${teaches}) OR (${examiner})) ORDER BY a.learner_ref LIMIT 1000`,args:[sid,actor,actor,...examinerArgs]});
  return c.json({ready:true,owner:owns,teacher:teaching,examiner:examining,student:false,ended:Number(a.ended)===1,rule:a.max_points==null?null:{maxPoints:Number(a.max_points),passPoints:number(a.pass_points)},rows:r.rows.map(x=>({id:x.id?String(x.id):null,admissionId:String(x.admission_id),learnerRef:String(x.learner_ref),eligible:Number(x.eligible)===1,approvedPoints:number(x.approved_points),pendingPoints:number(x.pending_points),pendingReason:x.pending_reason?String(x.pending_reason):null,revision:Number(x.revision??0)}))});
 }
 // A student's projection contains only their own current admission and approved result.
 const own=(await db.execute({sql:`SELECT a.id AS admission_id,q.approved_points,r.max_points,r.pass_points FROM school_academic_sessions x ${roster} JOIN school_academic_account_roles m ON m.admission_id=a.id AND m.school_id=x.school_id AND m.environment=x.environment AND m.account_id=? AND m.role='student' AND m.status='verified' LEFT JOIN school_exam_rules r ON ${rule} LEFT JOIN school_exam_results q ON q.session_id=r.session_id AND q.admission_id=a.id AND q.school_id=x.school_id AND q.environment=x.environment WHERE x.id=? AND ${scope} AND ${academicAccountCurrentSQL} LIMIT 1`,args:[actor,sid]})).rows[0];
 if(!own)return denied(c);
 return c.json({ready:true,student:true,teacher:false,owner:false,ended:Number(a.ended)===1,rule:own.max_points==null?null:{maxPoints:Number(own.max_points),passPoints:number(own.pass_points)},rows:own.approved_points==null?[]:[{approvedPoints:Number(own.approved_points)}]});
});
// Independent examiners discover only the current institution's formal exam sessions.
routes.get('/schools/:schoolId/staff/exams',requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,sessions:[]});
 const school=c.req.param('schoolId')??'',actor=c.get('user').sub,staff=await staffReady();if(!staff)return denied(c);
 const actorScope=await schoolActor(school,actor,"examiner");if(!actorScope||actorScope.isOwner)return denied(c);
 const r=await db.execute({sql:`SELECT x.id,x.class_id,x.stage,x.session_ref,x.starts_at,x.ends_at,
 (SELECT COUNT(*) FROM school_exam_results q WHERE q.session_id=x.id AND q.school_id=x.school_id AND q.environment=x.environment AND q.pending_points IS NOT NULL) AS pending_count
 FROM school_academic_sessions x WHERE x.school_id=? AND ${scope} AND ${examinerFor(true)} ORDER BY pending_count DESC,x.starts_at DESC LIMIT 500`,args:[school,actor]});
 const fresh=await schoolActor(school,actor,"examiner");if(!fresh||fresh.isOwner||fresh.ownerId!==actorScope.ownerId)return denied(c);
 return c.json({ready:true,sessions:r.rows.map(x=>({id:String(x.id),classId:String(x.class_id),stage:String(x.stage),sessionRef:String(x.session_ref),startsAt:String(x.starts_at),endsAt:String(x.ends_at),pendingCount:Number(x.pending_count)}))});
});
routes.post('/academic/sessions/:sessionId/formal-results/rules',requireAuth,async c=>{
 if(!await ready())return unavailable(c);const sid=c.req.param('sessionId')??'',actor=c.get('user').sub,p=rules.safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const w=await db.execute({sql:`INSERT OR IGNORE INTO school_exam_rules(session_id,school_id,environment,session_revision,owner_id,max_points,pass_points) SELECT x.id,x.school_id,x.environment,x.revision,?,?,? FROM school_academic_sessions x WHERE x.id=? AND ${scope} AND x.starts_at>datetime('now') AND ${owner}`,args:[actor,p.data.maxPoints,p.data.passPoints,sid,actor]});
 return w.rowsAffected===1?c.json({ok:true}):conflict(c);
});
routes.post('/academic/sessions/:sessionId/formal-results/submit',requireAuth,async c=>{
 if(!await ready())return unavailable(c);const sid=c.req.param('sessionId')??'',actor=c.get('user').sub,p=submit.safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const d=p.data;
 const w=await db.execute({sql:`INSERT INTO school_exam_results(id,session_id,school_id,environment,admission_id,learner_ref,max_points,pending_points,pending_reason,submitted_by,submitted_role_id,submitted_role_revision,changed_by,action)
 SELECT ?,x.id,x.school_id,x.environment,a.id,a.learner_ref,r.max_points,?,?,?,m.id,m.revision,?,'submitted' FROM school_academic_sessions x ${roster} JOIN school_exam_rules r ON ${rule} JOIN school_academic_account_roles m ON m.account_id=? AND ${teacher}
 WHERE x.id=? AND a.id=? AND ${scope} AND x.ends_at<=datetime('now') AND ${eligible} AND ?<=r.max_points AND ((?=0 AND ?='initial_mark') OR EXISTS(SELECT 1 FROM school_exam_results q WHERE q.session_id=x.id AND q.admission_id=a.id AND q.revision=? AND ((q.approved_points IS NULL AND ?='initial_mark') OR (q.approved_points IS NOT NULL AND ?!='initial_mark' AND q.approved_points!=?))))
 ON CONFLICT(session_id,admission_id) DO UPDATE SET pending_points=excluded.pending_points,pending_reason=excluded.pending_reason,submitted_by=excluded.submitted_by,submitted_role_id=excluded.submitted_role_id,submitted_role_revision=excluded.submitted_role_revision,revision=school_exam_results.revision+1,changed_by=excluded.changed_by,action='submitted',changed_at=datetime('now') WHERE school_exam_results.revision=? AND school_exam_results.pending_points IS NULL`,args:[newId('examr'),d.points,d.reason,actor,actor,actor,sid,d.admissionId,d.points,d.revision,d.reason,d.revision,d.reason,d.reason,d.points,d.revision]});
 return w.rowsAffected===1?c.json({ok:true}):conflict(c);
});
routes.post('/academic/sessions/:sessionId/formal-results/:resultId/review',requireAuth,async c=>{
 if(!await ready())return unavailable(c);const sid=c.req.param('sessionId')??'',id=c.req.param('resultId')??'',actor=c.get('user').sub,p=review.safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);const approve=p.data.approve?1:0;
 const staff=await staffReady(),examiner=examinerFor(staff),examinerArgs=staff?[actor]:[];
 const w=await db.execute({sql:`UPDATE school_exam_results AS q SET approved_points=CASE WHEN ?=1 THEN pending_points ELSE approved_points END,pending_points=NULL,pending_reason=NULL,submitted_by=NULL,submitted_role_id=NULL,submitted_role_revision=NULL,revision=revision+1,changed_by=?,action=?,changed_at=datetime('now') WHERE q.id=? AND q.session_id=? AND q.environment='sandbox' AND q.revision=? AND q.pending_points IS NOT NULL AND q.submitted_by!=? AND EXISTS(SELECT 1 FROM school_academic_sessions x ${roster} JOIN school_exam_rules r ON ${rule} WHERE x.id=q.session_id AND x.school_id=q.school_id AND a.id=q.admission_id AND ${scope} AND ((${owner}) OR (${examiner})) AND (?=0 OR (${eligible} AND EXISTS(SELECT 1 FROM school_academic_account_roles m WHERE m.id=q.submitted_role_id AND m.revision=q.submitted_role_revision AND m.account_id=q.submitted_by AND ${teacher}))))`,args:[approve,actor,approve?'released':'rejected',id,sid,p.data.revision,actor,actor,...examinerArgs,approve]});
 return w.rowsAffected===1?c.json({ok:true}):conflict(c);
});
