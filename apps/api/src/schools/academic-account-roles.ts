import {Hono,type Context} from "hono";
import {z} from "zod";
import {requireAuth} from "../auth/middleware.js";

import {getSchoolEnvironment,createSchoolDb,getOperationalSchoolEnvironment} from "./live-authorization.js";
const db=createSchoolDb(["sprouts","foundations","academy","campus"]);
import {inPractice} from "../db/practice-context.js";
import {hasTable} from "../lib/schema.js";
import {getPlatformEnvironment} from "../lib/settings.js";
import {newId} from "../lib/ids.js";
import {staffSchemaReady} from "./staff-access.js";
const id=z.string().min(1).max(160),rev=z.number().int().min(1);
const ready=async()=>Boolean(await getOperationalSchoolEnvironment())&&(await Promise.all(["school_academic_account_roles","school_academic_account_audit","school_academic_admissions","school_pilot_profiles","school_academic_sessions","school_academic_cohort_members","edu_classes"].map(hasTable))).every(Boolean);
const unavailable=(c:Context)=>c.json({error:"sandbox_only",message:"Academic account roles are synthetic sandbox only."},409);
const denied=(c:Context)=>c.json({error:"not_found",message:"Academic account record unavailable."},404);
const conflict=(c:Context)=>c.json({error:"academic_authority_changed",message:"Identity, admission, class, school approval or revision changed. Refresh and review."},409);
const invalid=(c:Context)=>c.json({error:"invalid_body",message:"Check required fictional account details."},400);
const eligibleSchool="s.status='active' AND s.kind!='independent_tutor' AND p.environment='sandbox' AND p.status='pilot_approved'";
const eligibleAccount="u.status='active' AND u.role='customer' AND (u.phone_verified_at IS NOT NULL OR u.email_verified_at IS NOT NULL)";
const stage="('foundations','academy','compass')";
// Eligibility rechecked at every read/review, not granted by possession of an ID or prior acceptance.
export const academicAccountCurrentSQL=`m.environment='sandbox' AND EXISTS(SELECT 1 FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id JOIN users u ON u.id=m.account_id WHERE s.id=m.school_id AND s.owner_id=m.owner_id AND ${eligibleSchool} AND ${eligibleAccount}
 AND ((m.role='student' AND EXISTS(SELECT 1 FROM school_academic_admissions a WHERE a.id=m.admission_id AND a.school_id=m.school_id AND a.environment=m.environment AND a.status='enrolled' AND a.stage IN ${stage} AND instr(','||p.stages||',',','||a.stage||',')>0 AND instr(','||p.delivery_models||',',','||a.delivery_model||',')>0))
 OR (m.role='teacher' AND EXISTS(SELECT 1 FROM edu_classes k WHERE k.id=m.class_id AND k.school_id=m.school_id AND k.kind='class' AND k.stream IN ${stage} AND instr(','||p.stages||',',','||k.stream||',')>0))))`;
const continuityReady=()=>hasTable("school_academic_guardian_links");
// Historical appointment may be independently verified, but cannot restore current class access.
const appointmentEligible=(history:boolean)=>history?academicAccountCurrentSQL.replace("a.status='enrolled'","a.status IN ('enrolled','completed')"):academicAccountCurrentSQL;
const ownerSQL=`EXISTS(SELECT 1 FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id WHERE s.id=? AND s.owner_id=? AND ${eligibleSchool})`;
async function owner(school:string,actor:string){return Number((await db.execute({sql:`SELECT ${ownerSQL} AS allowed`,args:[school,actor]})).rows[0]?.allowed)===1;}
const shape=(x:Record<string,unknown>)=>({id:String(x.id),schoolId:String(x.school_id),accountId:String(x.account_id),role:String(x.role),admissionId:x.admission_id?String(x.admission_id):null,classId:x.class_id?String(x.class_id):null,status:String(x.status),revision:Number(x.revision),eligible:Number(x.eligible??0)===1});
export const schoolAcademicAccountRoutes=new Hono();const routes=schoolAcademicAccountRoutes;
routes.get("/schools/:schoolId/academic-accounts",requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,roles:[]});const school=c.req.param("schoolId")??"",actor=c.get("user").sub;if(!await owner(school,actor))return denied(c);
 const rows=await db.execute({sql:`SELECT m.*,(${appointmentEligible(await continuityReady())}) AS eligible FROM school_academic_account_roles m WHERE m.school_id=? AND m.environment='sandbox' ORDER BY m.changed_at DESC LIMIT 500`,args:[school]});return c.json({ready:true,roles:rows.rows.map(shape)});
});
const invite=z.discriminatedUnion('role',[z.object({role:z.literal('student'),accountId:id,admissionId:id}).strict(),z.object({role:z.literal('teacher'),accountId:id,classId:id}).strict()]);
routes.post("/schools/:schoolId/academic-accounts",requireAuth,async c=>{
 if(!await ready())return unavailable(c);const school=c.req.param("schoolId")??"",actor=c.get("user").sub;if(!await owner(school,actor))return denied(c);
 const p=invite.safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);if(p.data.accountId===actor)return conflict(c);
 const mid=newId('aar'),student=p.data.role==='student',history=await continuityReady();
 const target=student?`EXISTS(SELECT 1 FROM school_academic_admissions a WHERE a.id=? AND a.school_id=s.id AND a.environment='sandbox' AND a.status IN ('enrolled'${history?",'completed'":""}) AND a.stage IN ${stage} AND instr(','||p.stages||',',','||a.stage||',')>0 AND instr(','||p.delivery_models||',',','||a.delivery_model||',')>0)`:`EXISTS(SELECT 1 FROM edu_classes k WHERE k.id=? AND k.school_id=s.id AND k.kind='class' AND k.stream IN ${stage} AND instr(','||p.stages||',',','||k.stream||',')>0)`;
 const targetId=p.data.role==='student'?p.data.admissionId:p.data.classId;
 const staffGuard=await staffSchemaReady()?` AND NOT EXISTS(SELECT 1 FROM school_staff_appointments sta WHERE sta.school_id=s.id AND sta.environment='sandbox' AND sta.owner_id=s.owner_id AND sta.account_id=u.id AND sta.status!='revoked' AND (${student?"1=1":"sta.role IN ('bursar','examiner')"}))`:"";
 const identityGuard=student&&history?` AND NOT EXISTS(SELECT 1 FROM school_academic_account_roles m JOIN school_academic_admissions prior ON prior.id=m.admission_id JOIN school_academic_admissions next ON next.id=? WHERE m.school_id=s.id AND m.environment='sandbox' AND m.owner_id=s.owner_id AND m.role='student' AND m.status!='revoked' AND ((m.account_id=u.id AND prior.learner_ref!=next.learner_ref) OR (m.account_id!=u.id AND prior.learner_ref=next.learner_ref))) AND NOT EXISTS(SELECT 1 FROM school_academic_guardian_links g JOIN school_academic_admissions prior ON prior.id=g.admission_id JOIN school_academic_admissions next ON next.id=? WHERE g.school_id=s.id AND g.environment='sandbox' AND g.owner_id=s.owner_id AND g.account_id=u.id AND g.status!='revoked' AND prior.learner_ref=next.learner_ref)`:"";
 const w=await db.execute({sql:`INSERT OR IGNORE INTO school_academic_account_roles(id,school_id,environment,owner_id,account_id,role,admission_id,class_id,status,changed_by)
 SELECT ?,s.id,'sandbox',s.owner_id,u.id,?,?,?,'invited',s.owner_id FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id JOIN users u ON u.id=? WHERE s.id=? AND s.owner_id=? AND ${eligibleSchool} AND ${eligibleAccount} AND ${target}
 AND NOT EXISTS(SELECT 1 FROM school_academic_account_roles m WHERE m.school_id=s.id AND m.environment='sandbox' AND m.account_id=u.id AND m.role!=? AND m.status!='revoked')${staffGuard}${identityGuard}`,args:[mid,p.data.role,student?targetId:null,student?null:targetId,p.data.accountId,school,actor,targetId,p.data.role,...(student&&history?[targetId,targetId]:[])]});
 return w.rowsAffected===1?c.json({ok:true,id:mid},201):conflict(c);
});
routes.get("/academic/me",requireAuth,async c=>{
 const env=await getSchoolEnvironment();if(!env||!await ready())return c.json({ready:false,roles:[],sessions:[]});const actor=c.get('user').sub;
 const roles=await db.execute({sql:`SELECT m.*,1 AS eligible FROM school_academic_account_roles m WHERE m.account_id=? AND m.status!='revoked' AND ${appointmentEligible(await continuityReady())} LIMIT 500`,args:[actor]});
 // Students see only sessions from their own current membership AND frozen admission snapshot, never peers or teacher roster.
 const sessions=await db.execute({sql:`SELECT DISTINCT x.id,x.school_id,x.class_id,x.stage,x.session_ref,x.kind,x.starts_at,x.ends_at,x.status,m.role,
 CASE WHEN m.role='student' THEN (SELECT json_extract(j.value,'$.attendance') FROM json_each(x.roster_json) j WHERE json_extract(j.value,'$.admissionId')=m.admission_id LIMIT 1) ELSE NULL END AS attendance
 FROM school_academic_account_roles m JOIN school_academic_sessions x ON x.school_id=m.school_id AND x.environment=m.environment
 WHERE m.account_id=? AND m.status='verified' AND ${academicAccountCurrentSQL} AND x.status='scheduled' AND ((m.role='teacher' AND x.class_id=m.class_id) OR (m.role='student' AND EXISTS(SELECT 1 FROM json_each(x.roster_json) j JOIN school_academic_cohort_members n ON n.admission_id=m.admission_id AND n.school_id=m.school_id AND n.environment=m.environment AND n.class_id=x.class_id AND n.status='active' AND n.cohort_id=json_extract(j.value,'$.cohortId') WHERE json_extract(j.value,'$.admissionId')=m.admission_id))) ORDER BY x.starts_at LIMIT 500`,args:[actor]});
 if(await getSchoolEnvironment()!==env)return c.json({ready:false,roles:[],sessions:[]});
 return c.json({ready:true,environment:env,roles:roles.rows.map(shape),sessions:sessions.rows.map(x=>({id:String(x.id),schoolId:String(x.school_id),classId:String(x.class_id),stage:String(x.stage),sessionRef:String(x.session_ref),kind:String(x.kind),startsAt:String(x.starts_at),endsAt:String(x.ends_at),role:String(x.role),attendance:x.attendance?String(x.attendance):null}))});
});
routes.post("/academic/me/:roleId/accept",requireAuth,async c=>{
 if(!await ready())return unavailable(c);const actor=c.get('user').sub,mid=c.req.param('roleId')??'';const p=z.object({revision:rev}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const w=await db.execute({sql:`UPDATE school_academic_account_roles AS m SET status='accepted',revision=revision+1,changed_by=?,changed_at=datetime('now') WHERE m.id=? AND m.account_id=? AND m.status='invited' AND m.revision=? AND ${appointmentEligible(await continuityReady())}`,args:[actor,mid,actor,p.data.revision]});return w.rowsAffected===1?c.json({ok:true}):conflict(c);
});
routes.post("/schools/:schoolId/academic-accounts/:roleId/review",requireAuth,async c=>{
 if(!await ready())return unavailable(c);const actor=c.get('user').sub,school=c.req.param('schoolId')??'',mid=c.req.param('roleId')??'';if(!await owner(school,actor))return denied(c);
 const p=z.object({revision:rev,status:z.enum(['verified','revoked']),identityConfirmed:z.boolean()}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 if(p.data.status==='verified'&&!p.data.identityConfirmed)return conflict(c);
 const w=await db.execute({sql:`UPDATE school_academic_account_roles AS m SET status=?,revision=revision+1,changed_by=?,changed_at=datetime('now') WHERE m.id=? AND m.school_id=? AND m.environment='sandbox' AND m.revision=? AND ${ownerSQL} AND ((?='verified' AND m.status='accepted' AND ${appointmentEligible(await continuityReady())}) OR (?='revoked' AND m.status!='revoked'))`,args:[p.data.status,actor,mid,school,p.data.revision,school,actor,p.data.status,p.data.status]});return w.rowsAffected===1?c.json({ok:true}):conflict(c);
});
