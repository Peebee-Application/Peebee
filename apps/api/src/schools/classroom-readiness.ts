import {Hono,type Context} from 'hono';
import {z} from 'zod';
import {requireAuth} from '../auth/middleware.js';

import {getSchoolEnvironment,createSchoolDb,getOperationalSchoolEnvironment} from "./live-authorization.js";
const db=createSchoolDb(["private_classroom"]);
import {inPractice} from '../db/practice-context.js';
import {hasTable} from '../lib/schema.js';
import {getPlatformEnvironment} from '../lib/settings.js';
import {academicAccountCurrentSQL} from './academic-account-roles.js';

const ready=async()=>Boolean(await getOperationalSchoolEnvironment())&&(await Promise.all(['school_classroom_readiness','school_classroom_readiness_audit','school_academic_account_roles','school_academic_sessions','school_academic_admissions','school_academic_cohort_members','school_pilot_profiles','edu_classes'].map(hasTable))).every(Boolean);
const unavailable=(c:Context)=>c.json({error:'sandbox_only',message:'Classroom readiness planning is synthetic sandbox only.'},409);
const denied=(c:Context)=>c.json({error:'not_found',message:'Classroom readiness is unavailable to this account.'},404);
const conflict=(c:Context)=>c.json({error:'classroom_readiness_changed',message:'Current school, teacher, session or readiness revision changed. Refresh and review.'},409);
const invalid=(c:Context)=>c.json({error:'invalid_body',message:'Check the fictional classroom readiness inputs.'},400);
const scope="x.environment='sandbox' AND x.status='scheduled' AND x.online_seats>0 AND x.kind='lesson' AND x.ends_at>datetime('now')";
const owner=`EXISTS(SELECT 1 FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id WHERE s.id=x.school_id AND s.owner_id=? AND s.status='active' AND s.kind!='independent_tutor' AND p.environment='sandbox' AND p.status='pilot_approved' AND instr(','||p.stages||',',','||x.stage||',')>0)`;
const teacher=`m.role='teacher' AND m.status='verified' AND m.school_id=x.school_id AND m.class_id=x.class_id AND ${academicAccountCurrentSQL}`;
const current=`q.school_id=x.school_id AND q.environment=x.environment AND q.session_revision=x.revision AND EXISTS(SELECT 1 FROM school_academic_account_roles m WHERE m.id=q.teacher_role_id AND m.revision=q.teacher_role_revision AND m.owner_id=q.owner_id AND ${teacher})`;
const student=`EXISTS(SELECT 1 FROM school_academic_account_roles m WHERE m.account_id=? AND m.role='student' AND m.status='verified' AND m.school_id=x.school_id AND ${academicAccountCurrentSQL} AND EXISTS(SELECT 1 FROM json_each(x.roster_json) j JOIN school_academic_cohort_members n ON n.admission_id=m.admission_id AND n.school_id=m.school_id AND n.environment=m.environment AND n.class_id=x.class_id AND n.cohort_id=json_extract(j.value,'$.cohortId') AND n.status='active' WHERE json_extract(j.value,'$.admissionId')=m.admission_id AND json_extract(j.value,'$.attendance')='online'))`;
const ownTeacher=`EXISTS(SELECT 1 FROM school_academic_account_roles m WHERE m.id=q.teacher_role_id AND m.account_id=? AND m.revision=q.teacher_role_revision AND ${teacher})`;
const roleId=z.string().min(1).max(160),revision=z.number().int().min(1),captureMode=z.enum(['fixed_indoor','portable_indoor','portable_outdoor']);
const proposal=z.object({teacherRoleId:roleId,captureMode,revision:z.number().int().min(0)}).strict();
const checked=z.object({revision,audioChecked:z.literal(true),videoChecked:z.literal(true),backupChecked:z.literal(true),safeguardingChecked:z.literal(true)}).strict();
const decision=z.object({revision,approve:z.boolean()}).strict();
export const schoolClassroomReadinessRoutes=new Hono();const routes=schoolClassroomReadinessRoutes;

routes.get('/academic/sessions/:sessionId/classroom-readiness',requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,owner:false,teacher:false,student:false,teacherRoles:[],plan:null,mediaAvailable:false});
 const sid=c.req.param('sessionId')??'',actor=c.get('user').sub;
 const a=(await db.execute({sql:`SELECT x.environment,(${owner}) AS owner,(${student}) AS student,(${ownTeacher} AND ${current}) AS teacher,q.status,q.capture_mode,q.revision,q.teacher_role_id,(${current}) AS current FROM school_academic_sessions x LEFT JOIN school_classroom_readiness q ON q.session_id=x.id WHERE x.id=? AND ${scope}`,args:[actor,actor,actor,sid]})).rows[0];
 if(!a||(!Number(a.owner)&&!Number(a.student)&&!Number(a.teacher)))return denied(c);
 const owns=Number(a.owner)===1,teaches=Number(a.teacher)===1;
 const roles=owns?(await db.execute({sql:`SELECT m.id,m.account_id,m.revision FROM school_academic_sessions x JOIN school_academic_account_roles m ON m.school_id=x.school_id AND m.class_id=x.class_id WHERE x.id=? AND ${scope} AND ${owner} AND ${teacher} ORDER BY m.account_id LIMIT 200`,args:[sid,actor]})).rows:[];
 const valid=Number(a.current)===1;
 const maySee=owns||teaches||(Number(a.student)===1&&valid&&a.status==='approved');
 return c.json({ready:true,environment:a.environment==="live"?"live":"sandbox",owner:owns,teacher:teaches,student:Number(a.student)===1,teacherRoles:roles.map(r=>({id:String(r.id),accountId:String(r.account_id),revision:Number(r.revision)})),plan:maySee&&a.status?{status:valid?String(a.status):'stale',captureMode:String(a.capture_mode),revision:Number(a.revision),...(owns?{teacherRoleId:String(a.teacher_role_id)}:{})}:null,mediaAvailable:false});
});
routes.post('/academic/sessions/:sessionId/classroom-readiness/propose',requireAuth,async c=>{
 if(!await ready())return unavailable(c);const sid=c.req.param('sessionId')??'',actor=c.get('user').sub,p=proposal.safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 // Revision 0 creates one plan. Later proposals explicitly replace old readiness,
 // without reusing old checks or silently promoting a different teacher.
 const r=await db.execute({sql:`INSERT INTO school_classroom_readiness(session_id,school_id,environment,owner_id,teacher_role_id,teacher_role_revision,session_revision,status,capture_mode,revision,changed_by)
 SELECT x.id,x.school_id,x.environment,?,m.id,m.revision,x.revision,'proposed',?,1,? FROM school_academic_sessions x JOIN school_academic_account_roles m ON m.id=? WHERE x.id=? AND ${scope} AND ${owner} AND ${teacher} AND (?=0 OR EXISTS(SELECT 1 FROM school_classroom_readiness q WHERE q.session_id=x.id AND q.revision=?))
 ON CONFLICT(session_id) DO UPDATE SET owner_id=excluded.owner_id,teacher_role_id=excluded.teacher_role_id,teacher_role_revision=excluded.teacher_role_revision,session_revision=excluded.session_revision,status='proposed',capture_mode=excluded.capture_mode,audio_checked=0,video_checked=0,backup_checked=0,safeguarding_checked=0,revision=school_classroom_readiness.revision+1,changed_by=excluded.changed_by,changed_at=datetime('now') WHERE school_classroom_readiness.revision=?`,args:[actor,p.data.captureMode,actor,p.data.teacherRoleId,sid,actor,p.data.revision,p.data.revision,p.data.revision]});
 return r.rowsAffected===1?c.json({ok:true}):conflict(c);
});
routes.post('/academic/sessions/:sessionId/classroom-readiness/check',requireAuth,async c=>{
 if(!await ready())return unavailable(c);const sid=c.req.param('sessionId')??'',actor=c.get('user').sub,p=checked.safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const r=await db.execute({sql:`UPDATE school_classroom_readiness AS q SET status='checked',audio_checked=1,video_checked=1,backup_checked=1,safeguarding_checked=1,revision=revision+1,changed_by=?,changed_at=datetime('now') WHERE q.session_id=? AND q.revision=? AND q.status='proposed' AND q.owner_id!=? AND EXISTS(SELECT 1 FROM school_academic_sessions x WHERE x.id=q.session_id AND ${scope} AND ${current} AND ${ownTeacher})`,args:[actor,sid,p.data.revision,actor,actor]});
 return r.rowsAffected===1?c.json({ok:true}):conflict(c);
});
routes.post('/academic/sessions/:sessionId/classroom-readiness/review',requireAuth,async c=>{
 if(!await ready())return unavailable(c);const sid=c.req.param('sessionId')??'',actor=c.get('user').sub,p=decision.safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const r=await db.execute({sql:`UPDATE school_classroom_readiness AS q SET status=?,revision=revision+1,changed_by=?,changed_at=datetime('now') WHERE q.session_id=? AND q.revision=? AND q.owner_id=? AND q.status!='withdrawn' AND EXISTS(SELECT 1 FROM school_academic_sessions x WHERE x.id=q.session_id AND ${scope} AND ${owner} AND (?=0 OR (q.status='checked' AND q.changed_by!=? AND ${current})))`,args:[p.data.approve?'approved':'withdrawn',actor,sid,p.data.revision,actor,actor,p.data.approve?1:0,actor]});
 return r.rowsAffected===1?c.json({ok:true}):conflict(c);
});
