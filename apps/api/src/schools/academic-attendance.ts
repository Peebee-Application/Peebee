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
const ready=async()=>Boolean(await getOperationalSchoolEnvironment())&&(await Promise.all(['school_academic_attendance','school_academic_attendance_audit','school_academic_account_roles','school_academic_sessions','school_academic_admissions','school_academic_cohort_members','school_pilot_profiles','edu_classes'].map(hasTable))).every(Boolean);
const unavailable=(c:Context)=>c.json({error:'sandbox_only',message:'Synthetic attendance is unavailable.'},409);
const denied=(c:Context)=>c.json({error:'not_found',message:'Attendance is not available to this account.'},404);
const conflict=(c:Context)=>c.json({error:'attendance_changed',message:'Current teaching authority, session, enrolment or attendance revision changed.'},409);
const invalid=(c:Context)=>c.json({error:'invalid_body',message:'Check fictional attendance details.'},400);
const teacher=`EXISTS(SELECT 1 FROM school_academic_account_roles m WHERE m.school_id=x.school_id AND m.class_id=x.class_id AND m.account_id=? AND m.role='teacher' AND m.status='verified' AND ${academicAccountCurrentSQL})`;
const reviewer=`EXISTS(SELECT 1 FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id WHERE s.id=x.school_id AND s.owner_id=? AND p.environment='sandbox' AND p.status='pilot_approved' AND s.status='active' AND s.kind!='independent_tutor' AND instr(','||p.stages||',',','||x.stage||',')>0)`;
const active=`x.environment='sandbox' AND x.status='scheduled'`;
const roster=`JOIN json_each(x.roster_json) j JOIN school_academic_admissions a ON a.id=json_extract(j.value,'$.admissionId') AND a.school_id=x.school_id AND a.environment=x.environment AND a.status='enrolled' AND a.stage=x.stage AND a.learner_ref=json_extract(j.value,'$.learnerRef') JOIN school_academic_cohort_members n ON n.admission_id=a.id AND n.school_id=x.school_id AND n.environment=x.environment AND n.class_id=x.class_id AND n.cohort_id=json_extract(j.value,'$.cohortId') AND n.status='active'`;
const id=z.string().min(1).max(160),rev=z.number().int().min(1),mode=z.enum(['onsite','online']).nullable(),result=z.enum(['present','late','absent','excused']);
const valid=(p:{result:string;actualMode:string|null})=>['present','late'].includes(p.result)===Boolean(p.actualMode);
const mark=z.object({admissionId:id,result,actualMode:mode}).strict().refine(valid);
const correction=z.object({revision:rev,result,actualMode:mode,reason:z.enum(['entry_error','verified_late_arrival','verified_mode_change','approved_excuse'])}).strict().refine(valid);
const shape=(r:Record<string,unknown>)=>({id:r.id?String(r.id):null,admissionId:String(r.admission_id),learnerRef:String(r.learner_ref),plannedMode:String(r.planned_mode),result:r.result?String(r.result):null,actualMode:r.actual_mode?String(r.actual_mode):null,pendingResult:r.pending_result?String(r.pending_result):null,pendingMode:r.pending_mode?String(r.pending_mode):null,reason:r.correction_reason?String(r.correction_reason):null,revision:Number(r.revision??0)});
export const schoolAcademicAttendanceRoutes=new Hono();const routes=schoolAcademicAttendanceRoutes;
routes.get('/academic/sessions/:sessionId/attendance',requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,teacher:false,reviewer:false,rows:[]});const sid=c.req.param('sessionId')??'',actor=c.get('user').sub;
 const a=(await db.execute({sql:`SELECT (${teacher}) AS teacher,(${reviewer}) AS reviewer,x.starts_at<=datetime('now') AS started FROM school_academic_sessions x WHERE x.id=? AND ${active}`,args:[actor,actor,sid]})).rows[0];if(!a||(!Number(a.teacher)&&!Number(a.reviewer)))return denied(c);
 const r=await db.execute({sql:`SELECT q.id,a.id AS admission_id,a.learner_ref,json_extract(j.value,'$.attendance') AS planned_mode,q.result,q.actual_mode,q.pending_result,q.pending_mode,q.correction_reason,q.revision FROM school_academic_sessions x ${roster} LEFT JOIN school_academic_attendance q ON q.session_id=x.id AND q.admission_id=a.id AND q.school_id=x.school_id AND q.environment=x.environment WHERE x.id=? AND ${active} AND ((${teacher}) OR (${reviewer})) ORDER BY a.learner_ref LIMIT 1000`,args:[sid,actor,actor]});
 return c.json({ready:true,teacher:Boolean(Number(a.teacher)),reviewer:Boolean(Number(a.reviewer)),started:Boolean(Number(a.started)),rows:r.rows.map(shape)});
});
routes.post('/academic/sessions/:sessionId/attendance',requireAuth,async c=>{
 if(!await ready())return unavailable(c);const sid=c.req.param('sessionId')??'',actor=c.get('user').sub,p=mark.safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const rid=newId('att');const w=await db.execute({sql:`INSERT OR IGNORE INTO school_academic_attendance(id,school_id,environment,session_id,admission_id,learner_ref,planned_mode,result,actual_mode,changed_by,action) SELECT ?,x.school_id,x.environment,x.id,a.id,a.learner_ref,json_extract(j.value,'$.attendance'),?,?,?,'recorded' FROM school_academic_sessions x ${roster} WHERE x.id=? AND a.id=? AND ${active} AND x.starts_at<=datetime('now') AND (? IS NOT 'onsite' OR x.room_id IS NOT NULL) AND ${teacher}`,args:[rid,p.data.result,p.data.actualMode,actor,sid,p.data.admissionId,p.data.actualMode,actor]});return w.rowsAffected===1?c.json({ok:true,id:rid},201):conflict(c);
});
routes.post('/academic/sessions/:sessionId/attendance/:attendanceId/correct',requireAuth,async c=>{
 if(!await ready())return unavailable(c);const sid=c.req.param('sessionId')??'',rid=c.req.param('attendanceId')??'',actor=c.get('user').sub,p=correction.safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const w=await db.execute({sql:`UPDATE school_academic_attendance AS q SET pending_result=?,pending_mode=?,correction_reason=?,requested_by=?,revision=revision+1,changed_by=?,changed_at=datetime('now'),action='correction_requested' WHERE q.id=? AND q.session_id=? AND q.environment='sandbox' AND q.revision=? AND q.pending_result IS NULL AND (q.result!=? OR q.actual_mode IS NOT ?) AND EXISTS(SELECT 1 FROM school_academic_sessions x ${roster} WHERE x.id=q.session_id AND x.school_id=q.school_id AND a.id=q.admission_id AND ${active} AND (? IS NOT 'onsite' OR x.room_id IS NOT NULL) AND ${teacher})`,args:[p.data.result,p.data.actualMode,p.data.reason,actor,actor,rid,sid,p.data.revision,p.data.result,p.data.actualMode,p.data.actualMode,actor]});return w.rowsAffected===1?c.json({ok:true}):conflict(c);
});
routes.post('/academic/sessions/:sessionId/attendance/:attendanceId/review',requireAuth,async c=>{
 if(!await ready())return unavailable(c);const sid=c.req.param('sessionId')??'',rid=c.req.param('attendanceId')??'',actor=c.get('user').sub,p=z.object({revision:rev,approve:z.boolean()}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const approve=p.data.approve?1:0;
 const w=await db.execute({sql:`UPDATE school_academic_attendance AS q SET result=CASE WHEN ?=1 THEN pending_result ELSE result END,actual_mode=CASE WHEN ?=1 THEN pending_mode ELSE actual_mode END,pending_result=NULL,pending_mode=NULL,correction_reason=NULL,requested_by=NULL,revision=revision+1,changed_by=?,changed_at=datetime('now'),action=? WHERE q.id=? AND q.session_id=? AND q.environment='sandbox' AND q.revision=? AND q.pending_result IS NOT NULL AND q.requested_by!=? AND EXISTS(SELECT 1 FROM school_academic_sessions x ${roster} WHERE x.id=q.session_id AND x.school_id=q.school_id AND a.id=q.admission_id AND ${active} AND ${reviewer} AND (?=0 OR EXISTS(SELECT 1 FROM school_academic_account_roles m WHERE m.school_id=x.school_id AND m.class_id=x.class_id AND m.account_id=q.requested_by AND m.role='teacher' AND m.status='verified' AND ${academicAccountCurrentSQL})))`,args:[approve,approve,actor,approve?'correction_approved':'correction_rejected',rid,sid,p.data.revision,actor,actor,approve]});return w.rowsAffected===1?c.json({ok:true}):conflict(c);
});
routes.get('/academic/me/attendance',requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,rows:[]});const actor=c.get('user').sub;
 const r=await db.execute({sql:`SELECT DISTINCT q.session_id,x.session_ref,x.starts_at,q.result,q.actual_mode,q.planned_mode FROM school_academic_account_roles m JOIN school_academic_attendance q ON q.admission_id=m.admission_id AND q.school_id=m.school_id AND q.environment=m.environment JOIN school_academic_sessions x ON x.id=q.session_id AND x.school_id=q.school_id AND x.environment=q.environment WHERE m.account_id=? AND m.role='student' AND m.status='verified' AND ${academicAccountCurrentSQL} AND ${active} AND EXISTS(SELECT 1 FROM json_each(x.roster_json) j JOIN school_academic_cohort_members n ON n.admission_id=m.admission_id AND n.school_id=m.school_id AND n.environment=m.environment AND n.class_id=x.class_id AND n.cohort_id=json_extract(j.value,'$.cohortId') AND n.status='active' WHERE json_extract(j.value,'$.admissionId')=m.admission_id) ORDER BY x.starts_at DESC LIMIT 500`,args:[actor]});
 return c.json({ready:true,rows:r.rows.map(x=>({sessionId:String(x.session_id),sessionRef:String(x.session_ref),startsAt:String(x.starts_at),result:String(x.result),actualMode:x.actual_mode?String(x.actual_mode):null,plannedMode:String(x.planned_mode)}))});
});
