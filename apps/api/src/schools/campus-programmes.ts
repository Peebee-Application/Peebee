import {Hono,type Context} from "hono";
import {z} from "zod";

import {getSchoolEnvironment,createSchoolDb,getOperationalSchoolEnvironment} from "./live-authorization.js";
const db=createSchoolDb(["campus"]);
import {requireAuth} from "../auth/middleware.js";
import {getPlatformEnvironment} from "../lib/settings.js";
import {inPractice} from "../db/practice-context.js";
import {hasTable} from "../lib/schema.js";
import {newId} from "../lib/ids.js";
import {staffReady,staffAuthoritySQL,staffVerifiedUserSQL} from "./staff-access.js";
import {readPolicy} from "./subscription-routes.js";
import type {CampusProgramme,CampusRegistration,CampusProgrammeDesk} from "@peebee/shared";
const ready=async()=>Boolean(await getOperationalSchoolEnvironment())&&(await Promise.all(["school_campus_programmes","school_campus_registrations","school_campus_audit","school_academic_calendar_intakes","school_academic_admissions","school_progression_policies","school_academic_account_roles","school_pilot_profiles","school_academic_cohort_members"].map(hasTable))).every(Boolean);
const id=z.string().min(1).max(160),label=z.string().trim().min(1).max(120),version=z.number().int().min(1);
const input=z.object({intakeId:id,faculty:label,department:label,programmeCode:z.string().trim().min(1).max(40),programmeName:label,minimumCredits:z.number().int().min(1).max(10000),subjects:z.array(z.object({classId:id,credits:z.number().int().min(1).max(1000)}).strict()).min(1).max(100).refine(x=>new Set(x.map(y=>y.classId)).size===x.length),confirmed:z.literal(true)}).strict().refine(x=>x.minimumCredits<=x.subjects.reduce((n,b)=>n+b.credits,0));
const enabled=`COALESCE((SELECT CASE WHEN json_valid(value) THEN json_extract(value,'$.allowCampusProgrammes') ELSE 0 END FROM settings WHERE key='school_subscription_sandbox_policy'),0)=1 AND (SELECT value FROM settings WHERE key='platform_environment')='sandbox'`;
const school=`s.status='active' AND s.kind!='independent_tutor' AND p.status='pilot_approved' AND p.environment='sandbox' AND instr(','||p.stages||',',',compass,')>0 AND o.status='active' AND (o.phone_verified_at IS NOT NULL OR o.email_verified_at IS NOT NULL)`;
const base="FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment='sandbox' JOIN users o ON o.id=s.owner_id JOIN users caller ON caller.id=?";
const owner="s.owner_id=caller.id";
const role=(staff:boolean,kind:"academic_coordinator"|"registrar")=>staff?staffAuthoritySQL("s.id","caller.id",kind):"0";
const intakeJoin="JOIN school_academic_calendar_intakes i ON i.school_id=s.id AND i.environment='sandbox' AND i.stage='compass'";
const programmeJoin="JOIN school_campus_programmes c ON c.intake_id=i.id AND c.school_id=s.id AND c.environment='sandbox' AND c.owner_id=s.owner_id";
const admissionJoin="JOIN school_academic_admissions a ON a.school_id=s.id AND a.environment='sandbox' AND a.stage='compass' AND a.term_label=i.intake_label";
const registrationJoin="JOIN school_campus_registrations r ON r.programme_id=c.id AND r.admission_id=a.id AND r.school_id=s.id AND r.environment='sandbox' AND r.owner_id=s.owner_id";
const currentAdmission=`a.status IN ('applied','enrolled') AND instr(','||p.delivery_models||',',','||a.delivery_model||',')>0`;
const validClasses=(json:string)=>`NOT EXISTS(SELECT 1 FROM json_each(${json}) j WHERE NOT EXISTS(SELECT 1 FROM edu_classes k WHERE k.id=json_extract(j.value,'$.classId') AND k.school_id=s.id AND k.stream='compass' AND k.kind='class'))`;
const matchProgression=(json:string,credits:string)=>`NOT EXISTS(SELECT 1 FROM school_progression_policies k WHERE k.school_id=s.id AND k.environment='sandbox' AND k.owner_id=s.owner_id AND k.intake_id=i.id AND (k.subjects_json!=${json} OR k.minimum_credits!=${credits}))`;
const stale=(c:Context)=>c.json({error:"campus_changed",message:"Programme, current authority, intake or credit evidence changed. Refresh and review."},409);
const denied=(c:Context)=>c.json({error:"not_found",message:"Campus programme unavailable."},404);
const invalid=(c:Context)=>c.json({error:"invalid_body",message:"Choose a valid fictional programme, term and distinct Campus credit subjects."},400);
type Row=Record<string,unknown>;
const programme=(r:Row):CampusProgramme=>({id:String(r.id),intakeId:String(r.intake_id),intakeLabel:String(r.intake_label),periodRef:String(r.period_ref),faculty:String(r.faculty),department:String(r.department),programmeCode:String(r.programme_code),programmeName:String(r.programme_name),minimumCredits:Number(r.minimum_credits),subjects:JSON.parse(String(r.subjects_json)),subjectNames:JSON.parse(String(r.subject_names_json)),version:Number(r.version),status:r.status as CampusProgramme["status"]});
const registration=(r:Row):CampusRegistration=>({id:String(r.id),programmeId:String(r.programme_id),admissionId:String(r.admission_id),learnerRef:String(r.learner_ref),termLabel:String(r.term_label),version:Number(r.version),status:r.status as CampusRegistration["status"]});
const empty:CampusProgrammeDesk={ready:false,enabled:false,owner:false,coordinator:false,registrar:false,intakes:[],classes:[],admissions:[],programmes:[],registrations:[]};
async function access(schoolId:string,actor:string){const staff=await staffReady();return (await db.execute({sql:`SELECT s.owner_id,(${owner}) AS owner,(${role(staff,"academic_coordinator")}) AS coordinator,(${role(staff,"registrar")}) AS registrar ${base} WHERE s.id=? AND ${school} AND (${owner} OR ${role(staff,"academic_coordinator")} OR ${role(staff,"registrar")})`,args:[actor,schoolId]})).rows[0]}
export const schoolCampusProgrammeRoutes=new Hono();const routes=schoolCampusProgrammeRoutes;
for(const path of ["/schools/:schoolId/campus-programmes","/schools/:schoolId/campus-programmes/*","/academic/me/campus-programmes"])routes.use(path,async(c,next)=>{c.header("Cache-Control","private, no-store");await next()});
routes.get("/schools/:schoolId/campus-programmes",requireAuth,async c=>{
 if(!await ready())return c.json(empty);const schoolId=c.req.param("schoolId")??"",actor=c.get("user").sub,a=await access(schoolId,actor);if(!a)return denied(c);
 const {policy}=await readPolicy(),staff=await staffReady(),isOwner=Number(a.owner)===1,coordinator=Number(a.coordinator)===1,registrar=Number(a.registrar)===1;
 if(!policy.allowCampusProgrammes&&!isOwner)return c.json({...empty,ready:true});
 const allowed=`WHERE s.id=? AND ${school} AND (${owner} OR (${enabled} AND (${role(staff,"academic_coordinator")} OR ${role(staff,"registrar")})))`;
 const args=[actor,schoolId];
 const [p,i,k,ad,r]=await Promise.all([
 db.execute({sql:`SELECT c.*,i.intake_label,i.period_ref ${base} ${intakeJoin} ${programmeJoin} ${allowed} AND (${owner} OR ${role(staff,"academic_coordinator")} OR c.status='approved') ORDER BY c.version DESC LIMIT 500`,args}),
 policy.allowCampusProgrammes&&(isOwner||coordinator)?db.execute({sql:`SELECT i.id,i.intake_label,i.period_ref,i.period_start ${base} ${intakeJoin} ${allowed} AND date('now')<i.period_start ORDER BY i.period_start LIMIT 300`,args}):Promise.resolve({rows:[]}),
 policy.allowCampusProgrammes&&(isOwner||coordinator)?db.execute({sql:`SELECT k.id,k.name ${base} JOIN edu_classes k ON k.school_id=s.id AND k.stream='compass' AND k.kind='class' ${allowed} ORDER BY k.name LIMIT 500`,args}):Promise.resolve({rows:[]}),
 policy.allowCampusProgrammes&&(isOwner||registrar)?db.execute({sql:`SELECT a.id,a.learner_ref,a.term_label,a.status ${base} ${intakeJoin} ${admissionJoin} ${allowed} AND ${currentAdmission} AND (${owner} OR ${role(staff,"registrar")}) LIMIT 500`,args}):Promise.resolve({rows:[]}),
 isOwner||registrar?db.execute({sql:`SELECT r.*,a.learner_ref,a.term_label ${base} ${intakeJoin} ${programmeJoin} ${admissionJoin} ${registrationJoin} ${allowed} AND (${owner} OR ${role(staff,"registrar")}) ORDER BY r.version DESC LIMIT 500`,args}):Promise.resolve({rows:[]})]);
 const fresh=await access(schoolId,actor);if(!fresh||fresh.owner_id!==a.owner_id||fresh.owner!==a.owner||fresh.coordinator!==a.coordinator||fresh.registrar!==a.registrar)return denied(c);
 return c.json({ready:true,enabled:policy.allowCampusProgrammes===true,owner:isOwner,coordinator,registrar,programmes:p.rows.map(programme),registrations:r.rows.map(registration),intakes:i.rows.map(x=>({id:String(x.id),intakeLabel:String(x.intake_label),periodRef:String(x.period_ref),periodStart:String(x.period_start)})),classes:k.rows.map(x=>({id:String(x.id),name:String(x.name)})),admissions:ad.rows.map(x=>({id:String(x.id),learnerRef:String(x.learner_ref),termLabel:String(x.term_label),status:String(x.status)}))} satisfies CampusProgrammeDesk);
});
routes.post("/schools/:schoolId/campus-programmes",requireAuth,async c=>{
 if(!await ready())return stale(c);const schoolId=c.req.param("schoolId")??"",actor=c.get("user").sub,q=input.safeParse(await c.req.json().catch(()=>null));if(!q.success)return invalid(c);
 const a=await access(schoolId,actor);if(!a||Number(a.coordinator)!==1||Number(a.owner)===1)return denied(c);
 const i=q.data,subjects=JSON.stringify([...i.subjects].sort((a,b)=>a.classId.localeCompare(b.classId))),pid=newId("cup");
 const w=await db.execute({sql:`INSERT OR IGNORE INTO school_campus_programmes(id,school_id,environment,owner_id,intake_id,version,faculty,department,programme_code,programme_name,subjects_json,subject_names_json,minimum_credits,status,proposed_by)
 SELECT ?,s.id,'sandbox',s.owner_id,i.id,COALESCE((SELECT MAX(x.version) FROM school_campus_programmes x WHERE x.school_id=s.id AND x.environment='sandbox' AND x.intake_id=i.id),0)+1,?,?,?,?,?,
 (SELECT json_group_array(json_object('classId',k.id,'name',k.name,'credits',json_extract(j.value,'$.credits'))) FROM json_each(?) j JOIN edu_classes k ON k.id=json_extract(j.value,'$.classId') AND k.school_id=s.id),?,'proposed',caller.id
 ${base} ${intakeJoin} WHERE s.id=? AND i.id=? AND ${school} AND ${role(await staffReady(),"academic_coordinator")} AND caller.id!=s.owner_id AND ${enabled} AND date('now')<i.period_start AND ${validClasses("?")} AND ${matchProgression("?","?")}`,args:[pid,i.faculty,i.department,i.programmeCode,i.programmeName,subjects,subjects,i.minimumCredits,actor,schoolId,i.intakeId,subjects,subjects,i.minimumCredits]});
 return w.rowsAffected===1?c.json({ok:true,id:pid},201):stale(c);
});
routes.post("/schools/:schoolId/campus-programmes/:programmeId/review",requireAuth,async c=>{
 if(!await ready())return stale(c);const schoolId=c.req.param("schoolId")??"",pid=c.req.param("programmeId")??"",actor=c.get("user").sub,q=z.object({version,approve:z.boolean(),confirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!q.success)return invalid(c);
 const a=await access(schoolId,actor);if(!a||Number(a.owner)!==1)return denied(c);
 const proposer=await staffReady()?staffAuthoritySQL("s.id","t.proposed_by","academic_coordinator"):"0";
 const w=await db.execute({sql:`UPDATE school_campus_programmes AS t SET status=?,reviewed_by=?,reviewed_at=datetime('now') WHERE t.id=? AND t.school_id=? AND t.owner_id=? AND t.environment='sandbox' AND t.version=? AND t.status='proposed' AND EXISTS(SELECT 1 ${base} ${intakeJoin} WHERE s.id=t.school_id AND i.id=t.intake_id AND ${school} AND ${owner} AND (?=0 OR (${enabled} AND date('now')<i.period_start AND ${proposer} AND ${validClasses("t.subjects_json")} AND ${matchProgression("t.subjects_json","t.minimum_credits")})))`,args:[q.data.approve?"approved":"rejected",actor,pid,schoolId,actor,q.data.version,actor,q.data.approve?1:0]});
 return w.rowsAffected===1?c.json({ok:true}):stale(c);
});
routes.post("/schools/:schoolId/campus-programmes/registrations",requireAuth,async c=>{
 if(!await ready())return stale(c);const schoolId=c.req.param("schoolId")??"",actor=c.get("user").sub,q=z.object({programmeId:id,admissionId:id,confirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!q.success)return invalid(c);
 const a=await access(schoolId,actor);if(!a||Number(a.registrar)!==1||Number(a.owner)===1)return denied(c);
 const pid=newId("cur"),w=await db.execute({sql:`INSERT OR IGNORE INTO school_campus_registrations(id,school_id,environment,owner_id,programme_id,admission_id,admission_revision,version,status,proposed_by)
 SELECT ?,s.id,'sandbox',s.owner_id,c.id,a.id,a.revision,COALESCE((SELECT MAX(k.version) FROM school_campus_registrations k WHERE k.school_id=s.id AND k.environment='sandbox' AND k.admission_id=a.id),0)+1,'proposed',caller.id ${base} ${intakeJoin} ${programmeJoin} ${admissionJoin} WHERE s.id=? AND c.id=? AND a.id=? AND c.status='approved' AND ${school} AND ${currentAdmission} AND ${role(await staffReady(),"registrar")} AND caller.id!=s.owner_id AND ${enabled} AND date('now')<=i.period_end`,args:[pid,actor,schoolId,q.data.programmeId,q.data.admissionId]});
 return w.rowsAffected===1?c.json({ok:true,id:pid},201):stale(c);
});
routes.post("/schools/:schoolId/campus-programmes/registrations/:registrationId/review",requireAuth,async c=>{
 if(!await ready())return stale(c);const schoolId=c.req.param("schoolId")??"",rid=c.req.param("registrationId")??"",actor=c.get("user").sub,q=z.object({version,decision:z.enum(["approve","reject","revoke"]),confirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!q.success)return invalid(c);
 const a=await access(schoolId,actor);if(!a||Number(a.owner)!==1)return denied(c);
 const i=q.data,proposer=await staffReady()?staffAuthoritySQL("s.id","t.proposed_by","registrar"):"0";
 const exact=`EXISTS(SELECT 1 ${base} ${intakeJoin} ${programmeJoin} ${admissionJoin} WHERE s.id=t.school_id AND c.id=t.programme_id AND a.id=t.admission_id AND ${school} AND ${owner}`;
 const w=i.decision==="revoke"?await db.execute({sql:`UPDATE school_campus_registrations AS t SET status='revoked',revoked_at=datetime('now') WHERE t.id=? AND t.school_id=? AND t.owner_id=? AND t.environment='sandbox' AND t.version=? AND t.status='approved' AND ${exact})`,args:[rid,schoolId,actor,i.version,actor]}):await db.execute({sql:`UPDATE school_campus_registrations AS t SET status=?,reviewed_by=?,reviewed_at=datetime('now') WHERE t.id=? AND t.school_id=? AND t.owner_id=? AND t.environment='sandbox' AND t.version=? AND t.status='proposed' AND ${exact} AND (?=0 OR (${enabled} AND ${currentAdmission} AND a.revision=t.admission_revision AND c.status='approved' AND date('now')<=i.period_end AND ${proposer} AND NOT EXISTS(SELECT 1 FROM school_academic_cohort_members m WHERE m.admission_id=a.id AND m.school_id=s.id AND m.environment='sandbox' AND m.status='active' AND NOT EXISTS(SELECT 1 FROM json_each(c.subjects_json) j WHERE json_extract(j.value,'$.classId')=m.class_id)))) )`,args:[i.decision==="approve"?"approved":"rejected",actor,rid,schoolId,actor,i.version,actor,i.decision==="approve"?1:0]});
 return w.rowsAffected===1?c.json({ok:true}):stale(c);
});
routes.get("/academic/me/campus-programmes",requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,programmes:[]});const actor=c.get("user").sub;
 const r=await db.execute({sql:`SELECT c.*,i.intake_label,i.period_ref,s.name AS school_name,a.learner_ref,a.term_label ${base} ${intakeJoin} ${programmeJoin} ${admissionJoin} ${registrationJoin} JOIN school_academic_account_roles m ON m.admission_id=a.id AND m.school_id=s.id AND m.environment='sandbox' AND m.owner_id=s.owner_id AND m.role='student' AND m.status='verified' WHERE m.account_id=caller.id AND ${staffVerifiedUserSQL("caller")} AND ${school} AND ${enabled} AND c.status='approved' AND r.status='approved' AND a.status IN ('enrolled','completed') ORDER BY i.period_start DESC LIMIT 100`,args:[actor]});return c.json({ready:true,programmes:r.rows.map(x=>({schoolName:String(x.school_name),learnerRef:String(x.learner_ref),termLabel:String(x.term_label),programme:programme(x)}))});
});
