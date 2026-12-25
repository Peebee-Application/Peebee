import {Hono,type Context} from "hono";
import {z} from "zod";

import {getSchoolEnvironment,createSchoolDb,getOperationalSchoolEnvironment} from "../live-authorization.js";
const db=createSchoolDb(["sprouts"]);
import {requireAuth} from "../../auth/middleware.js";
import {inPractice} from "../../db/practice-context.js";
import {onsiteLocationGuard} from "./on-campus.js";
import {hasTable} from "../../lib/schema.js";
import {getPlatformEnvironment} from "../../lib/settings.js";
import {newId} from "../../lib/ids.js";
import {approvedCustomTemplates,customPlanGuard} from "./custom-learning-routes.js";
import {readPolicy} from "../subscription-routes.js";
import {SPROUTS_AGE_BANDS,SPROUTS_LEARNING_TEMPLATES,type SproutsLearningProfile,type SproutsLearningPlan,type SproutsLearningObservation,type SproutsLearningAdmission,type SproutsLearningStaffPlan} from "@peebee/shared";
const ready=async()=>Boolean(await getOperationalSchoolEnvironment())&&(await Promise.all(["sprouts_learning_profiles","sprouts_learning_plans","sprouts_learning_observations","sprouts_learning_audit","school_academic_admissions","school_pilot_profiles","sprouts_guardians","sprouts_custody_cases","sprouts_care_visits","sprouts_responsibility","sprouts_staff_memberships","sprouts_room_positions","sprouts_rooms"].map(hasTable))).every(Boolean);
const id=z.string().min(1).max(160),uuid=z.string().uuid(),version=z.number().int().min(1),outcome=z.enum(["participated","observed","adapted","declined"]);
const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(x=>{const d=new Date(x+"T00:00:00Z");return !Number.isNaN(d.valueOf())&&d.toISOString().slice(0,10)===x});
const today=()=>new Date(Date.now()+10800000).toISOString().slice(0,10),latestDay=(n:number)=>new Date(Date.now()+10800000+n*86400000).toISOString().slice(0,10);
const enabled=`COALESCE((SELECT CASE WHEN json_valid(value) THEN json_extract(value,'$.allowSproutsLearning') ELSE 0 END FROM settings WHERE key='school_subscription_sandbox_policy'),0)=1 AND (SELECT value FROM settings WHERE key='platform_environment')='sandbox'`;
const horizon=`COALESCE((SELECT CASE WHEN json_valid(value) THEN json_extract(value,'$.sproutsLearningPlanDaysAhead') END FROM settings WHERE key='school_subscription_sandbox_policy'),30)`;
const verified=(u:string)=>`${u}.status='active' AND ${u}.role='customer' AND (${u}.phone_verified_at IS NOT NULL OR ${u}.email_verified_at IS NOT NULL)`;
const ownerVerified=`o.status='active' AND (o.phone_verified_at IS NOT NULL OR o.email_verified_at IS NOT NULL)`;
const school=`s.status='active' AND p.country_code='UG' AND p.environment='sandbox' AND p.status='pilot_approved' AND instr(','||p.stages||',',',sprouts,')>0 AND ${ownerVerified}`;
const noDispute=`NOT EXISTS(SELECT 1 FROM sprouts_custody_cases k WHERE k.school_id=a.school_id AND k.learner_ref=a.learner_ref AND k.environment='sandbox' AND k.status IN ('open','review_requested'))`;
const active=`a.environment='sandbox' AND a.stage='sprouts' AND a.status='enrolled' AND instr(','||p.delivery_models||',',','||a.delivery_model||',')>0 AND ${school} AND ${noDispute}`;
const base="FROM school_academic_admissions a JOIN edu_schools s ON s.id=a.school_id JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment='sandbox' JOIN users o ON o.id=s.owner_id";
const guardianJoin="JOIN sprouts_guardians g ON g.school_id=a.school_id AND g.learner_ref=a.learner_ref AND g.environment=a.environment JOIN users u ON u.id=g.guardian_id";
const guardian=`g.status='verified' AND g.verified_by=s.owner_id AND g.guardian_id!=s.owner_id AND ${verified("u")}`;
const profileJoin="JOIN sprouts_learning_profiles q ON q.admission_id=a.id AND q.school_id=s.id AND q.environment=a.environment AND q.owner_id=s.owner_id";
const profileCurrent=`q.status='approved' AND q.version=(SELECT MAX(z.version) FROM sprouts_learning_profiles z WHERE z.school_id=s.id AND z.admission_id=a.id AND z.owner_id=s.owner_id AND z.environment='sandbox' AND z.status='approved') AND NOT EXISTS(SELECT 1 FROM sprouts_learning_profiles z WHERE z.school_id=s.id AND z.admission_id=a.id AND z.owner_id=s.owner_id AND z.environment='sandbox' AND z.status='proposed')`;
const planJoin="JOIN sprouts_learning_plans l ON l.admission_id=a.id AND l.profile_id=q.id AND l.school_id=s.id AND l.environment=a.environment AND l.owner_id=s.owner_id";
const planCurrent=`l.status='published' AND (l.mode='home' OR a.delivery_model!='virtual') AND ${profileCurrent}`;
const staffJoin="JOIN sprouts_care_visits v ON v.school_id=s.id AND v.learner_ref=a.learner_ref AND v.environment=a.environment AND v.care_day=l.plan_day JOIN sprouts_responsibility r ON r.visit_id=v.id AND r.school_id=s.id AND r.environment=a.environment JOIN sprouts_staff_memberships m ON m.id=r.current_member_id AND m.school_id=s.id AND m.environment=a.environment JOIN users su ON su.id=m.staff_id JOIN sprouts_room_positions x ON x.visit_id=v.id AND x.school_id=s.id AND x.environment=a.environment JOIN sprouts_rooms b ON b.id=x.current_room_id AND b.school_id=s.id AND b.environment=a.environment";
const staff=`v.state='in_care' AND m.status='verified' AND m.role='caregiver' AND m.owner_id=s.owner_id AND ${verified("su")} AND b.status='active' AND x.responsibility_revision=r.revision AND x.proposed_room_id IS NULL AND l.mode='onsite' AND l.plan_day=date('now','+3 hours') AND NOT EXISTS(SELECT 1 FROM sprouts_guardians h WHERE h.school_id=s.id AND h.environment='sandbox' AND h.guardian_id=su.id AND h.status!='revoked')`;
const denied=(c:Context)=>c.json({error:"not_found",message:"Sprouts developmental plan unavailable."},404);
const stale=(c:Context)=>c.json({error:"learning_changed",message:"Current age band, authority, plan, or responsibility changed. Refresh and review."},409);
const invalid=(c:Context)=>c.json({error:"invalid_body",message:"Choose a valid fictional guided activity and school day."},400);
type Row=Record<string,unknown>;
const admission=(r:Row):SproutsLearningAdmission=>({admissionId:String(r.admission_id),schoolId:String(r.school_id),learnerRef:String(r.learner_ref),termLabel:String(r.term_label),deliveryModel:String(r.delivery_model),...(r.guardian_link_id?{guardianLinkId:String(r.guardian_link_id)}:{})});
const prof=(r:Row):SproutsLearningProfile=>({id:String(r.id),schoolId:String(r.school_id),admissionId:String(r.admission_id),learnerRef:String(r.learner_ref),termLabel:String(r.term_label),deliveryModel:String(r.delivery_model),band:r.band as SproutsLearningProfile["band"],version:Number(r.version),status:r.status as SproutsLearningProfile["status"],reviewedAt:r.reviewed_at?String(r.reviewed_at):null});
const plan=(r:Row):SproutsLearningPlan=>({id:String(r.id),schoolId:String(r.school_id),admissionId:String(r.admission_id),learnerRef:String(r.learner_ref),termLabel:String(r.term_label),profileId:String(r.profile_id),band:r.band as SproutsLearningPlan["band"],day:String(r.plan_day),mode:r.mode as SproutsLearningPlan["mode"],status:r.status as SproutsLearningPlan["status"],templates:JSON.parse(String(r.templates_json))});
const obs=(r:Row):SproutsLearningObservation=>({id:String(r.id),planId:String(r.plan_id),templateId:String(r.template_id),outcome:r.outcome as SproutsLearningObservation["outcome"],status:r.status as SproutsLearningObservation["status"],recordedAt:String(r.recorded_at),reviewedAt:r.reviewed_at?String(r.reviewed_at):null});
const empty=()=>({ready:false,enabled:false,today:today(),latestDay:today(),templates:[],admissions:[],profiles:[],plans:[],observations:[]});
async function owner(schoolId:string,actor:string){return !!(await db.execute({sql:`SELECT 1 FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment='sandbox' JOIN users o ON o.id=s.owner_id WHERE s.id=? AND s.owner_id=? AND ${school}`,args:[schoolId,actor]})).rows[0]}
export const sproutsLearningRoutes=new Hono();const routes=sproutsLearningRoutes;
for(const path of ["/sprouts/family/learning","/sprouts/family/learning/*","/sprouts/staff/learning","/sprouts/staff/learning/*","/schools/:schoolId/sprouts/learning","/schools/:schoolId/sprouts/learning/*"])routes.use(path,async(c,next)=>{c.header("Cache-Control","private, no-store");await next()});
routes.get("/sprouts/family/learning",requireAuth,async c=>{
 if(!await ready())return c.json(empty());const actor=c.get("user").sub,{policy}=await readPolicy();if(!policy.allowSproutsLearning)return c.json({...empty(),ready:true});
 const where=`WHERE ${active} AND ${guardian} AND g.guardian_id=? AND ${enabled}`;
 const [a,q,l,n]=await Promise.all([
 db.execute({sql:`SELECT a.id AS admission_id,a.school_id,a.learner_ref,a.term_label,a.delivery_model,g.id AS guardian_link_id ${base} ${guardianJoin} ${where} LIMIT 100`,args:[actor]}),
 db.execute({sql:`SELECT q.*,a.learner_ref,a.term_label,a.delivery_model ${base} ${guardianJoin} ${profileJoin} ${where} AND (q.status='approved' OR q.proposed_by=g.guardian_id) ORDER BY q.version DESC LIMIT 300`,args:[actor]}),
 db.execute({sql:`SELECT l.*,q.band,a.learner_ref,a.term_label ${base} ${guardianJoin} ${profileJoin} ${planJoin} ${where} AND ${planCurrent} ORDER BY l.plan_day DESC LIMIT 300`,args:[actor]}),
 db.execute({sql:`SELECT n.* ${base} ${guardianJoin} ${profileJoin} ${planJoin} JOIN sprouts_learning_observations n ON n.plan_id=l.id AND n.school_id=s.id AND n.environment=a.environment ${where} AND ${planCurrent} AND (n.status='approved' OR n.reporter_id=g.guardian_id) ORDER BY n.recorded_at DESC LIMIT 300`,args:[actor]})]);
 // Recheck the current guardian/admission scope after assembling the separate projections.
 const fresh=(await db.execute({sql:`SELECT a.id AS admission_id,g.id AS guardian_link_id ${base} ${guardianJoin} ${where} LIMIT 100`,args:[actor]})).rows;
 const current=new Set(fresh.map(r=>String(r.admission_id)+":"+String(r.guardian_link_id)));
 const admissions=a.rows.filter(r=>current.has(String(r.admission_id)+":"+String(r.guardian_link_id)));
 const allowed=new Set(admissions.map(r=>String(r.admission_id))),plans=l.rows.filter(r=>allowed.has(String(r.admission_id))),planIds=new Set(plans.map(r=>String(r.id)));
 return c.json({ready:true,enabled:true,today:today(),latestDay:latestDay(policy.sproutsLearningPlanDaysAhead??30),templates:[],admissions:admissions.map(admission),profiles:q.rows.filter(r=>allowed.has(String(r.admission_id))).map(prof),plans:plans.map(plan),observations:n.rows.filter(r=>planIds.has(String(r.plan_id))).map(obs)});
});
routes.post("/sprouts/family/learning/profile",requireAuth,async c=>{
 if(!await ready())return stale(c);const actor=c.get("user").sub,q=z.object({admissionId:id,guardianLinkId:id,band:z.enum(SPROUTS_AGE_BANDS),confirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!q.success)return invalid(c);
 const input=q.data,pid=newId("slp"),w=await db.execute({sql:`INSERT OR IGNORE INTO sprouts_learning_profiles(id,school_id,environment,owner_id,admission_id,guardian_link_id,band,version,status,proposed_by)
 SELECT ?,s.id,'sandbox',s.owner_id,a.id,g.id,?,COALESCE((SELECT MAX(k.version) FROM sprouts_learning_profiles k WHERE k.school_id=s.id AND k.admission_id=a.id AND k.environment='sandbox'),0)+1,'proposed',g.guardian_id ${base} ${guardianJoin} WHERE a.id=? AND g.id=? AND g.guardian_id=? AND ${active} AND ${guardian} AND ${enabled}`,args:[pid,input.band,input.admissionId,input.guardianLinkId,actor]});
 return w.rowsAffected===1?c.json({ok:true,id:pid},201):stale(c);
});
routes.get("/schools/:schoolId/sprouts/learning",requireAuth,async c=>{
 if(!await ready())return c.json(empty());const schoolId=c.req.param("schoolId")??"",actor=c.get("user").sub;if(!await owner(schoolId,actor))return denied(c);
 const {policy}=await readPolicy();
 const where=`WHERE s.id=? AND s.owner_id=? AND ${active} AND ${enabled}`;
 // Safety withdrawal remains available even if the optional switch is off or a child's custody changes.
 const ownerOnly=`WHERE s.id=? AND s.owner_id=? AND ${school} AND a.environment='sandbox' AND a.stage='sprouts'`;
 if(!policy.allowSproutsLearning){
  const rows=await db.execute({sql:`SELECT l.*,q.band,a.learner_ref,a.term_label ${base} ${profileJoin} ${planJoin} ${ownerOnly} ORDER BY l.plan_day DESC LIMIT 500`,args:[schoolId,actor]});
  if(!await owner(schoolId,actor))return denied(c);
  return c.json({...empty(),ready:true,plans:rows.rows.map(plan)});
 }
 const [a,q,l,n]=await Promise.all([
 db.execute({sql:`SELECT a.id AS admission_id,a.school_id,a.learner_ref,a.term_label,a.delivery_model ${base} ${where} LIMIT 500`,args:[schoolId,actor]}),
 db.execute({sql:`SELECT q.*,a.learner_ref,a.term_label,a.delivery_model ${base} ${profileJoin} ${where} ORDER BY q.version DESC LIMIT 500`,args:[schoolId,actor]}),
 db.execute({sql:`SELECT l.*,q.band,a.learner_ref,a.term_label ${base} ${profileJoin} ${planJoin} ${ownerOnly} ORDER BY l.plan_day DESC LIMIT 500`,args:[schoolId,actor]}),
 db.execute({sql:`SELECT n.* ${base} ${profileJoin} ${planJoin} JOIN sprouts_learning_observations n ON n.plan_id=l.id AND n.environment=a.environment AND n.school_id=s.id ${where} ORDER BY n.recorded_at DESC LIMIT 500`,args:[schoolId,actor]})]);
 if(!await owner(schoolId,actor))return denied(c);
 return c.json({ready:true,enabled:true,today:today(),latestDay:latestDay(policy.sproutsLearningPlanDaysAhead??30),templates:[...SPROUTS_LEARNING_TEMPLATES,...await approvedCustomTemplates(schoolId,actor)],admissions:a.rows.map(admission),profiles:q.rows.map(prof),plans:l.rows.map(plan),observations:n.rows.map(obs)});
});
routes.post("/schools/:schoolId/sprouts/learning/profiles/:profileId/review",requireAuth,async c=>{
 if(!await ready())return stale(c);const schoolId=c.req.param("schoolId")??"",pid=c.req.param("profileId")??"",actor=c.get("user").sub,q=z.object({version,approve:z.boolean(),confirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!q.success)return invalid(c);
 const w=await db.execute({sql:`UPDATE sprouts_learning_profiles AS t SET status=?,reviewed_by=?,reviewed_at=datetime('now') WHERE t.school_id=? AND t.owner_id=? AND t.environment='sandbox' AND t.id=? AND t.version=? AND t.status='proposed' AND t.proposed_by!=? AND EXISTS(SELECT 1 ${base} ${guardianJoin} WHERE a.id=t.admission_id AND s.id=t.school_id AND s.owner_id=t.owner_id AND g.id=t.guardian_link_id AND ${school} AND ${enabled} AND (?=0 OR (${active} AND ${guardian} AND g.guardian_id=t.proposed_by)))`,args:[q.data.approve?"approved":"rejected",actor,schoolId,actor,pid,q.data.version,actor,q.data.approve?1:0]});
 return w.rowsAffected===1?c.json({ok:true}):stale(c);
});
routes.post("/schools/:schoolId/sprouts/learning/plans",requireAuth,async c=>{
 if(!await ready())return stale(c);const schoolId=c.req.param("schoolId")??"",actor=c.get("user").sub,q=z.object({profileId:id,day,mode:z.enum(["home","onsite"]),templateIds:z.array(id).min(1).max(4).refine(x=>new Set(x).size===x.length),requestId:uuid,confirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!q.success)return invalid(c);
 const i=q.data;if(!await owner(schoolId,actor))return stale(c);
 // Recover only an exact published request, even if a custom version was safely archived later.
 const prior=(await db.execute({sql:`SELECT l.id,l.templates_json ${base} ${profileJoin} ${planJoin} WHERE s.id=? AND s.owner_id=? AND q.id=? AND ${active} AND ${enabled} AND ${planCurrent} AND l.request_id=? AND l.plan_day=? AND l.mode=?`,args:[schoolId,actor,i.profileId,i.requestId,i.day,i.mode]})).rows[0];
 if(prior)return JSON.stringify(JSON.parse(String(prior.templates_json)).map((t:{id:string})=>t.id))===JSON.stringify(i.templateIds)?c.json({ok:true,id:String(prior.id)}):stale(c);
 const curated=new Map(SPROUTS_LEARNING_TEMPLATES.map(t=>[t.id,t]));
 const customIds=i.templateIds.filter(t=>!curated.has(t));
 const custom=customIds.length?await approvedCustomTemplates(schoolId,actor):[];
 const templates=i.templateIds.map(t=>curated.get(t)??custom.find(x=>x.id===t));
 if(templates.some(x=>!x)||new Set(templates.map(t=>t!.band)).size!==1)return invalid(c);
 const encoded=JSON.stringify(templates),band=templates[0]!.band,pid=newId("sla");
 const scope=`${base} ${profileJoin} WHERE s.id=? AND s.owner_id=? AND q.id=? AND q.band=? AND ${profileCurrent} AND ${active} AND ${enabled} AND (?='home' OR a.delivery_model!='virtual') AND date(?) BETWEEN date('now','+3 hours') AND date('now','+3 hours','+'||${horizon}||' days') ${customIds.length?"AND "+customPlanGuard:""}`;
 const args=[schoolId,actor,i.profileId,band,i.mode,i.day,...(customIds.length?[JSON.stringify(customIds)]:[])];
 const w=await db.execute({sql:`INSERT OR IGNORE INTO sprouts_learning_plans(id,school_id,environment,owner_id,admission_id,profile_id,plan_day,mode,templates_json,request_id,status) SELECT ?,s.id,'sandbox',s.owner_id,a.id,q.id,?,?,?,?,'published' ${scope}`,args:[pid,i.day,i.mode,encoded,i.requestId,...args]});
 if(w.rowsAffected===1)return c.json({ok:true,id:pid},201);
 const replay=(await db.execute({sql:`SELECT l.id ${base} ${profileJoin} ${planJoin} WHERE s.id=? AND s.owner_id=? AND q.id=? AND q.band=? AND ${active} AND ${enabled} AND ${planCurrent} AND l.request_id=? AND l.plan_day=? AND l.mode=? AND l.templates_json=?`,args:[schoolId,actor,i.profileId,band,i.requestId,i.day,i.mode,encoded]})).rows[0];return replay?c.json({ok:true,id:String(replay.id)}):stale(c);
});
routes.post("/schools/:schoolId/sprouts/learning/plans/:planId/withdraw",requireAuth,async c=>{
 if(!await ready())return stale(c);const schoolId=c.req.param("schoolId")??"",pid=c.req.param("planId")??"",actor=c.get("user").sub,q=z.object({confirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!q.success)return invalid(c);
 const w=await db.execute({sql:`UPDATE sprouts_learning_plans AS l SET status='withdrawn',withdrawn_at=datetime('now') WHERE l.id=? AND l.school_id=? AND l.owner_id=? AND l.environment='sandbox' AND l.status='published' AND EXISTS(SELECT 1 FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment='sandbox' JOIN users o ON o.id=s.owner_id WHERE s.id=l.school_id AND s.owner_id=l.owner_id AND ${school})`,args:[pid,schoolId,actor]});return w.rowsAffected===1?c.json({ok:true}):stale(c);
});
routes.get("/sprouts/staff/learning",requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,enabled:false,today:today(),plans:[],observations:[]});const actor=c.get("user").sub,{policy}=await readPolicy();if(!policy.allowSproutsLearning)return c.json({ready:true,enabled:false,today:today(),plans:[],observations:[]});
 const campus=await onsiteLocationGuard();const where=`WHERE ${active} AND ${planCurrent} AND ${staff} AND ${campus} AND su.id=? AND ${enabled}`;
 const [plans,rows]=await Promise.all([db.execute({sql:`SELECT l.*,q.band,a.learner_ref,a.term_label,v.id AS visit_id,b.id AS room_id,b.room_ref,r.revision AS responsibility_revision ${base} ${profileJoin} ${planJoin} ${staffJoin} ${where} LIMIT 100`,args:[actor]}),db.execute({sql:`SELECT n.* ${base} ${profileJoin} ${planJoin} ${staffJoin} JOIN sprouts_learning_observations n ON n.plan_id=l.id AND n.school_id=s.id AND n.environment=a.environment ${where} AND n.reporter_id=su.id LIMIT 300`,args:[actor]})]);
 const fresh=(await db.execute({sql:`SELECT l.id,v.id AS visit_id,b.id AS room_id,r.revision AS responsibility_revision ${base} ${profileJoin} ${planJoin} ${staffJoin} ${where} LIMIT 100`,args:[actor]})).rows;
 const key=(r:Row)=>[r.id,r.visit_id,r.room_id,r.responsibility_revision].join(":"),current=new Set(fresh.map(key));
 const allowed=plans.rows.filter(r=>current.has(key(r))),ids=new Set(allowed.map(r=>String(r.id)));
 return c.json({ready:true,enabled:true,today:today(),plans:allowed.map(r=>({...plan(r),visitId:String(r.visit_id),roomId:String(r.room_id),roomRef:String(r.room_ref),responsibilityRevision:Number(r.responsibility_revision)} satisfies SproutsLearningStaffPlan)),observations:rows.rows.filter(r=>ids.has(String(r.plan_id))).map(obs)});
});
const commonObs=z.object({planId:id,templateId:id,requestId:uuid,outcome,confirmed:z.literal(true)});
const contains="EXISTS(SELECT 1 FROM json_each(l.templates_json) j WHERE json_extract(j.value,'$.id')=?)";
routes.post("/sprouts/staff/learning/observe",requireAuth,async c=>{
 if(!await ready())return stale(c);const actor=c.get("user").sub,q=commonObs.extend({visitId:id,roomId:id,responsibilityRevision:version}).strict().safeParse(await c.req.json().catch(()=>null));if(!q.success)return invalid(c);const i=q.data,oid=newId("slo");
 const campus=await onsiteLocationGuard();const scope=`${base} ${profileJoin} ${planJoin} ${staffJoin} WHERE ${active} AND ${planCurrent} AND ${staff} AND ${campus} AND ${enabled} AND l.id=? AND su.id=? AND v.id=? AND b.id=? AND r.revision=? AND ${contains}`;
 const args=[i.planId,actor,i.visitId,i.roomId,i.responsibilityRevision,i.templateId];
 const w=await db.execute({sql:`INSERT OR IGNORE INTO sprouts_learning_observations(id,school_id,environment,plan_id,template_id,source,request_id,reporter_id,visit_id,responsibility_revision,room_id,outcome,status) SELECT ?,s.id,'sandbox',l.id,?,'onsite',?,su.id,v.id,r.revision,b.id,?,'proposed' ${scope}`,args:[oid,i.templateId,i.requestId,i.outcome,...args]});
 if(w.rowsAffected===1)return c.json({ok:true,id:oid},201);
 const prior=(await db.execute({sql:`SELECT n.id ${base} ${profileJoin} ${planJoin} ${staffJoin} JOIN sprouts_learning_observations n ON n.plan_id=l.id AND n.environment=a.environment AND n.school_id=s.id WHERE ${active} AND ${planCurrent} AND ${staff} AND ${campus} AND ${enabled} AND l.id=? AND su.id=? AND v.id=? AND b.id=? AND r.revision=? AND ${contains} AND n.reporter_id=su.id AND n.request_id=? AND n.template_id=? AND n.outcome=? AND n.visit_id=v.id AND n.room_id=b.id AND n.responsibility_revision=r.revision`,args:[...args,i.requestId,i.templateId,i.outcome]})).rows[0];
 return prior?c.json({ok:true,id:String(prior.id)}):stale(c);
});
routes.post("/sprouts/family/learning/observe",requireAuth,async c=>{
 if(!await ready())return stale(c);const actor=c.get("user").sub,q=commonObs.extend({guardianLinkId:id}).strict().safeParse(await c.req.json().catch(()=>null));if(!q.success)return invalid(c);const i=q.data,oid=newId("slo");
 const where=`WHERE ${active} AND ${guardian} AND ${planCurrent} AND ${enabled} AND l.id=? AND g.id=? AND g.guardian_id=? AND l.mode='home' AND l.plan_day=date('now','+3 hours') AND ${contains}`;
 const args=[i.planId,i.guardianLinkId,actor,i.templateId];
 const w=await db.execute({sql:`INSERT OR IGNORE INTO sprouts_learning_observations(id,school_id,environment,plan_id,template_id,source,request_id,reporter_id,guardian_link_id,outcome,status) SELECT ?,s.id,'sandbox',l.id,?,'home',?,g.guardian_id,g.id,?,'proposed' ${base} ${guardianJoin} ${profileJoin} ${planJoin} ${where}`,args:[oid,i.templateId,i.requestId,i.outcome,...args]});
 if(w.rowsAffected===1)return c.json({ok:true,id:oid},201);
 const prior=(await db.execute({sql:`SELECT n.id ${base} ${guardianJoin} ${profileJoin} ${planJoin} JOIN sprouts_learning_observations n ON n.plan_id=l.id AND n.school_id=s.id AND n.environment=a.environment ${where} AND n.reporter_id=g.guardian_id AND n.guardian_link_id=g.id AND n.request_id=? AND n.template_id=? AND n.outcome=?`,args:[...args,i.requestId,i.templateId,i.outcome]})).rows[0];
 return prior?c.json({ok:true,id:String(prior.id)}):stale(c);
});
routes.post("/schools/:schoolId/sprouts/learning/observations/:observationId/review",requireAuth,async c=>{
 if(!await ready())return stale(c);const schoolId=c.req.param("schoolId")??"",oid=c.req.param("observationId")??"",actor=c.get("user").sub,q=z.object({approve:z.boolean(),confirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!q.success)return invalid(c);
 const w=await db.execute({sql:`UPDATE sprouts_learning_observations AS n SET status=?,reviewed_by=?,reviewed_at=datetime('now') WHERE n.id=? AND n.school_id=? AND n.environment='sandbox' AND n.status='proposed' AND n.reporter_id!=? AND EXISTS(SELECT 1 ${base} ${profileJoin} ${planJoin} WHERE l.id=n.plan_id AND s.id=n.school_id AND s.owner_id=? AND ${school} AND ${enabled} AND (?=0 OR (${active} AND ${planCurrent} AND ((n.source='home' AND EXISTS(SELECT 1 FROM sprouts_guardians g JOIN users u ON u.id=g.guardian_id WHERE g.id=n.guardian_link_id AND g.school_id=s.id AND g.learner_ref=a.learner_ref AND g.environment=a.environment AND g.guardian_id=n.reporter_id AND ${guardian})) OR (n.source='onsite' AND EXISTS(SELECT 1 FROM sprouts_staff_memberships m JOIN users su ON su.id=m.staff_id WHERE m.school_id=s.id AND m.environment=a.environment AND m.owner_id=s.owner_id AND m.staff_id=n.reporter_id AND m.status='verified' AND m.role='caregiver' AND ${verified("su")}))))))`,args:[q.data.approve?"approved":"rejected",actor,oid,schoolId,actor,actor,q.data.approve?1:0]});
 return w.rowsAffected===1?c.json({ok:true}):stale(c);
});
