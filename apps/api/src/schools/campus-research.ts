import {Hono,type Context} from 'hono';
import {z} from 'zod';

import {getSchoolEnvironment,createSchoolDb,getOperationalSchoolEnvironment} from "./live-authorization.js";
const db=createSchoolDb(["campus"]);
import {requireAuth} from '../auth/middleware.js';
import {getPlatformEnvironment} from '../lib/settings.js';
import {inPractice} from '../db/practice-context.js';
import {hasTable} from '../lib/schema.js';
import {newId} from '../lib/ids.js';
import {staffReady,staffAuthoritySQL,staffVerifiedUserSQL,appointmentCurrentSQL} from './staff-access.js';
import {readPolicy} from './subscription-routes.js';
import {CAMPUS_RESEARCH_KINDS,type CampusResearchDesk,type CampusResearchPlan,type CampusResearchMilestone} from '@peebee/shared';
type Row=Record<string,unknown>;
const ready=async()=>Boolean(await getOperationalSchoolEnvironment())&&await staffReady()&&(await Promise.all(['school_campus_research_plans','school_campus_research_milestones','school_campus_research_submissions','school_campus_research_final_reviews','school_campus_research_audit','school_campus_registrations','school_campus_programmes','school_academic_calendar_intakes','school_academic_admissions','school_academic_account_roles','school_pilot_profiles'].map(hasTable))).every(Boolean);
const id=z.string().min(1).max(160),revision=z.number().int().min(1),fiction=z.string().trim().regex(/^[A-Z0-9][A-Z0-9 .:/_-]{1,115}$/i),evidence=z.string().regex(/^[A-Z0-9][A-Z0-9 .:/_-]{1,64}$/i);
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(x=>{const d=new Date(x+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===x});
const text=z.string().trim().min(1).max(500);
const policy=(key:string,defaultValue:number)=>`COALESCE((SELECT CASE WHEN json_valid(value) THEN json_extract(value,'$.${key}') ELSE 0 END FROM settings WHERE key='school_subscription_sandbox_policy'),${defaultValue})`;
const enabled=`${policy('allowCampusResearch',0)}=1 AND ${policy('allowCampusProgrammes',0)}=1 AND ${policy('allowStaffDesks',0)}=1 AND (SELECT value FROM settings WHERE key='platform_environment')='sandbox'`;
const maxMilestones=policy('campusResearchMaxMilestones',10),maxAttempts=policy('campusResearchMaxAttempts',10);
const scope=`s.kind!='independent_tutor' AND pp.environment='sandbox' AND instr(','||pp.stages||',',',compass,')>0 AND ${staffVerifiedUserSQL('o')}`;
const school=`${scope} AND s.status='active' AND pp.status='pilot_approved'`;
const base=`FROM edu_schools s JOIN school_pilot_profiles pp ON pp.school_id=s.id JOIN users o ON o.id=s.owner_id JOIN users caller ON caller.id=?`;
const regJoin=`JOIN school_campus_registrations r ON r.school_id=s.id AND r.environment='sandbox' AND r.owner_id=s.owner_id JOIN school_campus_programmes c ON c.id=r.programme_id AND c.school_id=s.id AND c.environment=r.environment AND c.owner_id=s.owner_id JOIN school_academic_calendar_intakes i ON i.id=c.intake_id AND i.school_id=s.id AND i.environment=r.environment AND i.stage='compass' JOIN school_academic_admissions a ON a.id=r.admission_id AND a.school_id=s.id AND a.environment=r.environment AND a.stage='compass' AND a.term_label=i.intake_label`;
const regCurrent=`r.status='approved' AND c.status='approved' AND a.status='enrolled' AND instr(','||pp.delivery_models||',',','||a.delivery_model||',')>0`;
const term=`date('now') BETWEEN i.period_start AND i.period_end`;
const planJoin=`JOIN school_campus_research_plans t ON t.registration_id=r.id AND t.programme_id=c.id AND t.admission_id=a.id AND t.intake_id=i.id AND t.school_id=s.id AND t.environment=r.environment AND t.owner_id=s.owner_id`;
const studentJoin=`JOIN school_academic_account_roles st ON st.school_id=s.id AND st.environment='sandbox' AND st.owner_id=s.owner_id AND st.role='student' AND st.admission_id=a.id JOIN users su ON su.id=st.account_id`;
const supervisorJoin=`JOIN school_academic_account_roles sv ON sv.school_id=s.id AND sv.environment='sandbox' AND sv.owner_id=s.owner_id AND sv.role='teacher' JOIN users vu ON vu.id=sv.account_id`;
const examinerJoin=`JOIN school_staff_appointments ex ON ex.school_id=s.id AND ex.environment='sandbox' AND ex.owner_id=s.owner_id AND ex.role='examiner' JOIN users eu ON eu.id=ex.account_id`;
const studentCurrent=`st.status='verified' AND ${staffVerifiedUserSQL('su')}`;
const supervisorCurrent=`sv.status='verified' AND ${staffVerifiedUserSQL('vu')} AND EXISTS(SELECT 1 FROM json_each(c.subjects_json) j JOIN edu_classes k ON k.id=json_extract(j.value,'$.classId') AND k.school_id=s.id AND k.stream='compass' AND k.kind='class' WHERE k.id=sv.class_id)`;
const examinerCurrent=`ex.status='verified' AND ${staffVerifiedUserSQL('eu')} AND ${appointmentCurrentSQL('ex')}`;
const bindings=`st.id=t.student_role_id AND st.account_id=t.student_id AND sv.id=t.supervisor_role_id AND sv.account_id=t.supervisor_id AND ex.id=t.examiner_appointment_id AND ex.account_id=t.examiner_id`;
const allBound=`${bindings} AND ${studentCurrent} AND ${supervisorCurrent} AND ${examinerCurrent}`;
const active=`${school} AND ${regCurrent} AND ${allBound} AND ${enabled} AND t.status='approved'`;
const owner=`s.owner_id=caller.id`,coordinator=staffAuthoritySQL('s.id','caller.id','academic_coordinator');
const planFrom=`${base} ${regJoin} ${planJoin} ${studentJoin} ${supervisorJoin} ${examinerJoin}`;
const empty:CampusResearchDesk={ready:false,enabled:false,owner:false,coordinator:false,maxMilestones:10,maxAttempts:10,plans:[],registrations:[],supervisors:[],examiners:[]};
const unavailable=(c:Context)=>c.json({error:'campus_research_unavailable',message:'Fictional research workspace unavailable.'},409);
const stale=(c:Context)=>c.json({error:'campus_research_changed',message:'Research registration, authority, milestone, version or policy changed. Refresh and review.'},409);
const denied=(c:Context)=>c.json({error:'not_found',message:'Research record unavailable.'},404);
const invalid=(c:Context)=>c.json({error:'invalid_body',message:'Check the fictional research details.'},400);
const response=(c:Context,w:{rowsAffected:number})=>w.rowsAffected===1?c.json({ok:true}):stale(c);
export const schoolCampusResearchRoutes=new Hono();const routes=schoolCampusResearchRoutes;
for(const path of ['/schools/:schoolId/campus-research','/schools/:schoolId/campus-research/*','/academic/me/campus-research','/academic/me/campus-research/*'])routes.use(path,async(c,next)=>{c.header('Cache-Control','private, no-store');await next()});
const input=z.object({registrationId:id,supervisorRoleId:id,examinerAppointmentId:id,title:fiction,milestones:z.array(z.object({kind:z.enum(CAMPUS_RESEARCH_KINDS),label:z.string().trim().min(1).max(100),dueDay:date}).strict()).min(1).max(20),confirmed:z.literal(true)}).strict();

const planRows=async(actor:string,sid?:string)=>{
 const roles=sid?`CASE WHEN ${owner} THEN 'owner' ELSE 'coordinator' END`:`CASE WHEN caller.id=t.student_id THEN 'student' WHEN caller.id=t.supervisor_id THEN 'supervisor' ELSE 'examiner' END`;
 const guard=sid?`${scope} AND s.id=? AND (${owner} OR (${school} AND ${coordinator}))`:`${school} AND ${enabled} AND r.status='approved' AND c.status='approved' AND a.status IN('enrolled','completed') AND t.status IN('approved','completed')
 AND ((caller.id=t.student_id AND ${studentCurrent}) OR (caller.id=t.supervisor_id AND ${supervisorCurrent}) OR (caller.id=t.examiner_id AND ${examinerCurrent}))`;
 return (await db.execute({sql:`SELECT t.*,s.name school_name,c.programme_name,a.learner_ref,a.term_label,${roles} AS my_role,CASE WHEN ${active} AND ${term} THEN 1 ELSE 0 END editable ${planFrom} WHERE ${bindings} AND ${guard} ORDER BY t.changed_at DESC LIMIT 100`,args:[actor,...(sid?[sid]:[])]})).rows;
};
async function project(actor:string,sid?:string):Promise<CampusResearchPlan[]|null>{
 const rows=await planRows(actor,sid);if(!rows.length)return [];
 const ids=JSON.stringify(rows.map(r=>String(r.id)));
 const m=await db.execute({sql:`SELECT * FROM school_campus_research_milestones WHERE plan_id IN(SELECT value FROM json_each(?)) ORDER BY position`,args:[ids]});
 const ss=await db.execute({sql:`SELECT q.*,CASE WHEN f.id IS NOT NULL THEN 1 ELSE 0 END reopened,f.feedback examiner_feedback FROM school_campus_research_submissions q LEFT JOIN school_campus_research_final_reviews f ON f.target_submission_id=q.id WHERE q.plan_id IN(SELECT value FROM json_each(?)) ORDER BY attempt DESC`,args:[ids]});
 // Do not disclose evidence if any binding or authority changed during projection.
 const finals=await db.execute({sql:`SELECT plan_id,feedback,reviewed_at FROM school_campus_research_final_reviews WHERE outcome='completed' AND plan_id IN(SELECT value FROM json_each(?))`,args:[ids]});
 const fresh=await planRows(actor,sid);const fingerprint=(a:Row[])=>JSON.stringify(a.map(x=>[x.id,x.status,x.revision,x.my_role,x.editable]));
 if(fingerprint(rows)!==fingerprint(fresh))return null;
 return rows.map(t=>{
  const role=t.my_role as CampusResearchPlan['role'],canEvidence=role==='student'||role==='supervisor'||role==='examiner';
  const milestones=m.rows.filter(x=>x.plan_id===t.id).map((x):CampusResearchMilestone=>({id:String(x.id),position:Number(x.position),kind:x.kind as CampusResearchMilestone['kind'],label:String(x.label),dueDay:String(x.due_day),submissions:ss.rows.filter(q=>q.milestone_id===x.id).map(q=>({id:String(q.id),attempt:Number(q.attempt),revision:Number(q.revision),status:q.status as 'submitted'|'accepted'|'revision_requested',submittedAt:String(q.submitted_at),reopened:Number(q.reopened)===1,...(canEvidence&&(role!=='examiner'||q.status==='accepted')?{evidenceRef:String(q.evidence_ref),reflection:String(q.reflection),...(q.feedback?{feedback:String(q.feedback)}:{}),...(q.examiner_feedback?{examinerFeedback:String(q.examiner_feedback)}:{})}:{})}))}));
  return {id:String(t.id),schoolId:String(t.school_id),schoolName:String(t.school_name),registrationId:String(t.registration_id),programmeName:String(t.programme_name),termLabel:String(t.term_label),learnerRef:String(t.learner_ref),title:String(t.title),status:t.status as CampusResearchPlan['status'],revision:Number(t.revision),role,milestones,editable:Number(t.editable)===1,...(canEvidence&&finals.rows.find(f=>f.plan_id===t.id)?{finalFeedback:String(finals.rows.find(f=>f.plan_id===t.id)?.feedback),finalReviewedAt:String(finals.rows.find(f=>f.plan_id===t.id)?.reviewed_at)}:{})};
 });
}
routes.get('/schools/:schoolId/campus-research',requireAuth,async c=>{
 if(!await ready())return c.json(empty);const sid=c.req.param('schoolId')??'',actor=c.get('user').sub;
 const auth=(await db.execute({sql:`SELECT (${owner}) owner,(${coordinator}) coordinator ${base} WHERE s.id=? AND ${scope} AND (${owner} OR (${school} AND ${coordinator}))`,args:[actor,sid]})).rows[0];if(!auth)return denied(c);
 const {policy:p}=await readPolicy(),plans=await project(actor,sid);if(!plans)return denied(c);
 const enabledView=p.allowCampusResearch===true&&p.allowCampusProgrammes===true&&p.allowStaffDesks===true;
 const isCoordinator=Number(auth.coordinator)===1&&Number(auth.owner)!==1;
 let registrations:CampusResearchDesk['registrations']=[],supervisors:CampusResearchDesk['supervisors']=[],examiners:CampusResearchDesk['examiners']=[];
 if(enabledView&&isCoordinator){
  const [regs,sups,exs]=await Promise.all([
   db.execute({sql:`SELECT r.id,c.id programme_id,c.programme_name,a.learner_ref,i.period_start,i.period_end,st.account_id ${base} ${regJoin} ${studentJoin} WHERE s.id=? AND ${school} AND ${regCurrent} AND ${studentCurrent} AND ${coordinator} AND ${enabled} AND date('now')<=i.period_end AND NOT EXISTS(SELECT 1 FROM school_campus_research_plans t WHERE t.registration_id=r.id AND t.status IN('proposed','approved','completed')) LIMIT 300`,args:[actor,sid]}),
   db.execute({sql:`SELECT DISTINCT sv.id,sv.account_id,k.name class_name,c.id programme_id ${base} ${regJoin} ${supervisorJoin} JOIN edu_classes k ON k.id=sv.class_id WHERE s.id=? AND ${school} AND ${regCurrent} AND ${supervisorCurrent} AND ${coordinator} AND ${enabled} AND sv.account_id!=caller.id LIMIT 500`,args:[actor,sid]}),
   db.execute({sql:`SELECT ex.id,ex.account_id ${base} ${examinerJoin} WHERE s.id=? AND ${school} AND ${examinerCurrent} AND ${coordinator} AND ${enabled} AND ex.account_id!=caller.id LIMIT 200`,args:[actor,sid]})]);
  registrations=regs.rows.map(x=>({id:String(x.id),programmeId:String(x.programme_id),programmeName:String(x.programme_name),learnerRef:String(x.learner_ref),intakeStart:String(x.period_start),intakeEnd:String(x.period_end),studentId:String(x.account_id)}));
  const map=new Map<string,CampusResearchDesk['supervisors'][number]>();for(const x of sups.rows){const key=String(x.id),prev=map.get(key);if(prev)prev.programmeIds.push(String(x.programme_id));else map.set(key,{roleId:key,accountId:String(x.account_id),className:String(x.class_name),programmeIds:[String(x.programme_id)]});}supervisors=[...map.values()];
  examiners=exs.rows.map(x=>({appointmentId:String(x.id),accountId:String(x.account_id)}));
 }
 const current=(await db.execute({sql:`SELECT (${owner}) owner,(${coordinator}) coordinator ${base} WHERE s.id=? AND ${scope} AND (${owner} OR (${school} AND ${coordinator}))`,args:[actor,sid]})).rows[0];if(!current||current.owner!==auth.owner||current.coordinator!==auth.coordinator)return denied(c);
 return c.json({ready:true,enabled:enabledView,owner:Number(auth.owner)===1,coordinator:isCoordinator,maxMilestones:p.campusResearchMaxMilestones??10,maxAttempts:p.campusResearchMaxAttempts??10,plans,registrations,supervisors,examiners} satisfies CampusResearchDesk);
});
routes.post('/schools/:schoolId/campus-research',requireAuth,async c=>{
 if(!await ready())return unavailable(c);const sid=c.req.param('schoolId')??'',actor=c.get('user').sub,p=input.safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);const q=p.data,pid=newId('crp'),milestones=JSON.stringify(q.milestones.map(x=>({...x,id:newId('crm')})));
 const w=await db.execute({sql:`INSERT OR IGNORE INTO school_campus_research_plans(id,school_id,environment,owner_id,registration_id,programme_id,admission_id,intake_id,student_role_id,supervisor_role_id,examiner_appointment_id,student_id,supervisor_id,examiner_id,coordinator_id,title,milestones_json,status,changed_by)
 SELECT ?,s.id,'sandbox',s.owner_id,r.id,c.id,a.id,i.id,st.id,sv.id,ex.id,st.account_id,sv.account_id,ex.account_id,caller.id,?,?,'proposed',caller.id ${base} ${regJoin} ${studentJoin} ${supervisorJoin} ${examinerJoin}
 WHERE s.id=? AND r.id=? AND sv.id=? AND ex.id=? AND ${school} AND ${regCurrent} AND ${enabled} AND ${coordinator} AND ${studentCurrent} AND ${supervisorCurrent} AND ${examinerCurrent}
 AND caller.id NOT IN(s.owner_id,st.account_id,sv.account_id,ex.account_id) AND st.account_id NOT IN(s.owner_id,sv.account_id,ex.account_id) AND sv.account_id NOT IN(s.owner_id,ex.account_id) AND ex.account_id!=s.owner_id
 AND date('now')<=i.period_end AND json_array_length(?)<=${maxMilestones} AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE json_extract(j.value,'$.dueDay') NOT BETWEEN i.period_start AND i.period_end)`,args:[pid,q.title,milestones,actor,sid,q.registrationId,q.supervisorRoleId,q.examinerAppointmentId,milestones,milestones]});
 return w.rowsAffected===1?c.json({ok:true,id:pid},201):stale(c);
});
routes.post('/schools/:schoolId/campus-research/:planId/review',requireAuth,async c=>{
 if(!await ready())return unavailable(c);const sid=c.req.param('schoolId')??'',pid=c.req.param('planId')??'',actor=c.get('user').sub,p=z.object({revision,decision:z.enum(['approve','reject','withdraw']),confirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);const d=p.data.decision,approve=d==='approve';
 const w=await db.execute({sql:`UPDATE school_campus_research_plans AS target SET status=?,revision=revision+1,changed_by=?,changed_at=datetime('now') WHERE target.id=? AND target.school_id=? AND target.environment='sandbox' AND target.revision=? AND target.status=? AND EXISTS(SELECT 1 ${planFrom} WHERE t.id=target.id AND ${bindings} AND ${scope} AND ${owner}
 ${approve?`AND ${school} AND ${enabled} AND ${regCurrent} AND ${allBound} AND ${staffAuthoritySQL('s.id','t.coordinator_id','academic_coordinator')} AND date('now')<=i.period_end AND json_array_length(t.milestones_json)<=${maxMilestones}`:""})`,args:[approve?'approved':d==='reject'?'rejected':'withdrawn',actor,pid,sid,p.data.revision,d==='withdraw'?'approved':'proposed',actor]});
 return response(c,w);
});
routes.get('/academic/me/campus-research',requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,plans:[],maxAttempts:10});const plans=await project(c.get('user').sub);if(!plans)return denied(c);const {policy:p}=await readPolicy();return c.json({ready:true,plans,maxAttempts:p.campusResearchMaxAttempts??10});
});
routes.post('/academic/me/campus-research/:planId/milestones/:milestoneId/submit',requireAuth,async c=>{
 if(!await ready())return unavailable(c);const actor=c.get('user').sub,pid=c.req.param('planId')??'',mid=c.req.param('milestoneId')??'',p=z.object({planRevision:revision,requestId:z.string().uuid(),evidenceRef:evidence,reflection:z.string().trim().max(500),confirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);const q=p.data,sid=newId('crs');
 const w=await db.execute({sql:`INSERT OR IGNORE INTO school_campus_research_submissions(id,plan_id,milestone_id,student_id,request_id,attempt,evidence_ref,reflection,status)
 SELECT ?,t.id,m.id,caller.id,?,COALESCE((SELECT MAX(x.attempt) FROM school_campus_research_submissions x WHERE x.milestone_id=m.id),0)+1,?,?,'submitted' ${planFrom} JOIN school_campus_research_milestones m ON m.plan_id=t.id
 WHERE t.id=? AND m.id=? AND t.revision=? AND ${active} AND ${term} AND caller.id=t.student_id
 AND (SELECT COUNT(*) FROM school_campus_research_submissions x WHERE x.milestone_id=m.id)<${maxAttempts}
 AND NOT EXISTS(SELECT 1 FROM school_campus_research_submissions x WHERE x.milestone_id=m.id AND x.attempt=(SELECT MAX(y.attempt) FROM school_campus_research_submissions y WHERE y.milestone_id=m.id) AND (x.status='submitted' OR (x.status='accepted' AND NOT EXISTS(SELECT 1 FROM school_campus_research_final_reviews f WHERE f.target_submission_id=x.id))))`,args:[sid,q.requestId,q.evidenceRef,q.reflection,actor,pid,mid,q.planRevision]});
 if(w.rowsAffected===1)return c.json({ok:true,id:sid},201);
 // Never replay another learner's request or accept an altered payload.
 const prior=(await db.execute({sql:`SELECT x.id,x.evidence_ref,x.reflection,x.milestone_id ${planFrom} JOIN school_campus_research_submissions x ON x.plan_id=t.id AND x.student_id=t.student_id WHERE t.id=? AND x.request_id=? AND caller.id=t.student_id AND ${school} AND ${bindings} AND ${studentCurrent} AND r.status='approved' AND c.status='approved' AND a.status IN('enrolled','completed') AND t.status IN('approved','completed') AND ${enabled}`,args:[actor,pid,q.requestId]})).rows[0];
 return prior&&prior.evidence_ref===q.evidenceRef&&prior.reflection===q.reflection&&prior.milestone_id===mid?c.json({ok:true,id:String(prior.id),replayed:true}):stale(c);
});
routes.post('/academic/me/campus-research/:planId/submissions/:submissionId/review',requireAuth,async c=>{
 if(!await ready())return unavailable(c);const actor=c.get('user').sub,pid=c.req.param('planId')??'',sid=c.req.param('submissionId')??'',p=z.object({revision,planRevision:revision,decision:z.enum(['accepted','revision_requested']),feedback:text,confirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);const q=p.data;
 const w=await db.execute({sql:`UPDATE school_campus_research_submissions AS target SET status=?,revision=revision+1,feedback=?,reviewed_by=?,reviewed_at=datetime('now') WHERE target.id=? AND target.plan_id=? AND target.revision=? AND target.status='submitted' AND EXISTS(SELECT 1 ${planFrom} WHERE t.id=target.plan_id AND t.revision=? AND target.student_id=t.student_id AND ${active} AND ${term} AND caller.id=t.supervisor_id)`,args:[q.decision,q.feedback,actor,sid,pid,q.revision,actor,q.planRevision]});
 return response(c,w);
});
routes.post('/academic/me/campus-research/:planId/final-review',requireAuth,async c=>{
 if(!await ready())return unavailable(c);const actor=c.get('user').sub,pid=c.req.param('planId')??'',p=z.object({revision,outcome:z.enum(['completed','revision_requested']),targetSubmissionId:id.optional(),feedback:text,confirmed:z.literal(true)}).strict().refine(x=>(x.outcome==='revision_requested')===!!x.targetSubmissionId).safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);const q=p.data;
 const w=await db.execute({sql:`INSERT OR IGNORE INTO school_campus_research_final_reviews(id,plan_id,plan_revision,outcome,target_submission_id,feedback,examiner_id)
 SELECT ?,t.id,t.revision,?,?,?,caller.id ${planFrom} WHERE t.id=? AND t.revision=? AND ${active} AND ${term} AND caller.id=t.examiner_id`,args:[newId('crf'),q.outcome,q.targetSubmissionId??null,q.feedback,actor,pid,q.revision]});
 return response(c,w);
});
