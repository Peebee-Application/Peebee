import {Hono,type Context} from "hono";
import {z} from "zod";
import {db} from "../db/client.js";
import {requireAuth} from "../auth/middleware.js";
import {inPractice} from "../db/practice-context.js";
import {getPlatformEnvironment} from "../lib/settings.js";
import {hasTable} from "../lib/schema.js";
import {newId} from "../lib/ids.js";
import {staffAuthoritySQL,staffVerifiedUserSQL,staffReady} from "./staff-access.js";
import {readPolicy} from "./subscription-routes.js";
import {SCHOOL_TUITION_CATEGORIES,type SchoolTuitionCandidate,type SchoolTuitionDesk,type SchoolTuitionRecord} from "@peebee/shared";
const ready=async()=>await getPlatformEnvironment()==="sandbox"&&!inPractice()&&await staffReady()&&(await Promise.all(["school_tuition_obligations","school_tuition_obligation_audit","school_academic_admissions","school_academic_guardian_links","sprouts_guardians","sprouts_custody_cases"].map(hasTable))).every(Boolean);
const setting=(k:string)=>`(SELECT CASE WHEN json_valid(value) THEN json_extract(value,'$.${k}') END FROM settings WHERE key='school_subscription_sandbox_policy')`;
const enabled=`COALESCE(${setting("allowSchoolTuition")},0)=1 AND (SELECT value FROM settings WHERE key='platform_environment')='sandbox'`;
const cap=`COALESCE(${setting("schoolTuitionMaxGrossUgx")},10000000)`;
const owner=`s.owner_id=caller.id AND ${staffVerifiedUserSQL("caller")}`;
const bursar=staffAuthoritySQL("s.id","caller.id","bursar");
const current=`s.status='active' AND s.kind!='independent_tutor' AND p.status='pilot_approved' AND ${staffVerifiedUserSQL("o")}`;
const base=`FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment='sandbox' JOIN users o ON o.id=s.owner_id JOIN users caller ON caller.id=?`;
const admission=`a.environment='sandbox' AND a.status='enrolled' AND instr(','||p.stages||',',','||a.stage||',')>0 AND instr(','||p.delivery_models||',',','||a.delivery_model||',')>0`;
// Every payer is drawn from an independently verified, exact institutional relationship, never arbitrary contact lookup.
const payers=`WITH payer_links AS (
 SELECT m.school_id,m.admission_id,m.owner_id,m.account_id AS payer_id,m.id AS payer_link_id,'student' AS payer_kind FROM school_academic_account_roles m JOIN school_academic_admissions a ON a.id=m.admission_id AND a.school_id=m.school_id AND a.environment=m.environment WHERE m.environment='sandbox' AND m.role='student' AND m.status='verified' AND a.stage='compass'
 UNION ALL SELECT g.school_id,g.admission_id,g.owner_id,g.account_id,g.id,'academic_guardian' FROM school_academic_guardian_links g JOIN school_academic_admissions a ON a.id=g.admission_id AND a.school_id=g.school_id AND a.environment=g.environment WHERE g.environment='sandbox' AND g.status='verified' AND a.stage IN ('foundations','academy') AND COALESCE(${setting("allowSchoolGuardianAccess")},0)=1
 UNION ALL SELECT g.school_id,a.id,g.verified_by,g.guardian_id,g.id,'sprouts_guardian' FROM sprouts_guardians g JOIN school_academic_admissions a ON a.school_id=g.school_id AND a.environment=g.environment AND a.learner_ref=g.learner_ref AND a.stage='sprouts' WHERE g.environment='sandbox' AND g.status='verified' AND NOT EXISTS(SELECT 1 FROM sprouts_custody_cases k WHERE k.school_id=a.school_id AND k.learner_ref=a.learner_ref AND k.environment='sandbox' AND k.status IN ('open','review_requested'))
), candidates AS MATERIALIZED (
 SELECT s.id AS school_id,s.owner_id,s.name AS school_name,a.id AS admission_id,a.learner_ref,a.term_label,a.stage,a.delivery_model,l.payer_id,l.payer_link_id,l.payer_kind,caller.id AS actor_id FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment='sandbox' JOIN users o ON o.id=s.owner_id JOIN users caller ON caller.id=? JOIN school_academic_admissions a ON a.school_id=s.id JOIN payer_links l ON l.school_id=s.id AND l.admission_id=a.id AND l.owner_id=s.owner_id JOIN users u ON u.id=l.payer_id
 WHERE s.id=? AND ${current} AND ${admission} AND ${staffVerifiedUserSQL("u")} AND l.payer_id!=s.owner_id AND ${enabled}
)`;
async function access(actor:string,school:string){return (await db.execute({sql:`SELECT s.owner_id,(${owner}) AS is_owner,(${bursar}) AS is_bursar ${base} WHERE s.id=? AND ${current} AND (${owner} OR ${bursar})`,args:[actor,school]})).rows[0]}
const empty:SchoolTuitionDesk={ready:false,enabled:false,owner:false,bursar:false,maxGrossUgx:0,candidates:[],records:[]};
const denied=(c:Context)=>c.json({error:"not_found",message:"School tuition desk unavailable."},404);
const stale=(c:Context)=>c.json({error:"tuition_changed",message:"Payer, enrolment, policy or record changed. Refresh and review."},409);
const invalid=(c:Context)=>c.json({error:"invalid_body",message:"Review the exact amounts, due date and verified payer."},400);
const id=z.string().min(1).max(160),reason=z.string().trim().min(1).max(300),amount=z.number().int().min(0).max(1000000000);
type Row=Record<string,unknown>;
function shape(r:Row):SchoolTuitionRecord{return {id:String(r.id),revision:Number(r.revision),status:r.status as SchoolTuitionRecord["status"],schoolName:String(r.school_name),learnerRef:String(r.learner_ref),termLabel:String(r.term_label),stage:String(r.stage),deliveryModel:String(r.delivery_model),category:r.category as SchoolTuitionRecord["category"],label:String(r.label),grossUgx:Number(r.gross_ugx),waiverUgx:Number(r.waiver_ugx),netUgx:Number(r.gross_ugx)-Number(r.waiver_ugx),waiverReason:String(r.waiver_reason),dueDay:String(r.due_day),payerKind:r.payer_kind as SchoolTuitionRecord["payerKind"],issuedAt:r.reviewed_at?String(r.reviewed_at):null,voidedAt:r.voided_at?String(r.voided_at):null}}
export const schoolTuitionRoutes=new Hono();const routes=schoolTuitionRoutes;
for(const path of ["/schools/:schoolId/tuition-obligations","/schools/:schoolId/tuition-obligations/*","/academic/me/tuition-obligations"])routes.use(path,async(c,next)=>{c.header("Cache-Control","private, no-store");await next()});
routes.get("/schools/:schoolId/tuition-obligations",requireAuth,async c=>{
 if(!await ready())return c.json(empty);const actor=c.get("user").sub,school=c.req.param("schoolId")??"",a=await access(actor,school);if(!a)return denied(c);
 const {policy}=await readPolicy(),isOwner=Number(a.is_owner)===1,isBursar=Number(a.is_bursar)===1;
 const pair=policy.allowSchoolTuition&&isBursar?(await db.execute({sql:`${payers} SELECT * FROM candidates x JOIN edu_schools s ON s.id=x.school_id JOIN users caller ON caller.id=x.actor_id WHERE ${bursar} ORDER BY x.learner_ref LIMIT 500`,args:[actor,school]})).rows:[];
 const rows=(await db.execute({sql:`SELECT t.* ${base} JOIN school_tuition_obligations t ON t.school_id=s.id AND t.environment='sandbox' AND t.owner_id=s.owner_id WHERE s.id=? AND ${current} AND (${owner} OR (${bursar} AND ${enabled})) ORDER BY t.changed_at DESC,t.id LIMIT 500`,args:[actor,school]})).rows;
 const fresh=await access(actor,school);if(!fresh||fresh.owner_id!==a.owner_id||fresh.is_owner!==a.is_owner||fresh.is_bursar!==a.is_bursar)return denied(c);
 return c.json({ready:true,enabled:policy.allowSchoolTuition===true,owner:isOwner,bursar:isBursar,maxGrossUgx:policy.schoolTuitionMaxGrossUgx??10000000,candidates:pair.map(r=>({admissionId:String(r.admission_id),learnerRef:String(r.learner_ref),termLabel:String(r.term_label),stage:String(r.stage),deliveryModel:String(r.delivery_model),payerKind:r.payer_kind as SchoolTuitionCandidate["payerKind"],payerLinkId:String(r.payer_link_id),payerId:String(r.payer_id)})),records:rows.map(r=>({...shape(r),payerId:String(r.payer_id)}))} satisfies SchoolTuitionDesk);
});
routes.post("/schools/:schoolId/tuition-obligations",requireAuth,async c=>{
 if(!await ready())return stale(c);const actor=c.get("user").sub,school=c.req.param("schoolId")??"",a=await access(actor,school);if(!a||Number(a.is_bursar)!==1||Number(a.is_owner)===1)return denied(c);
 const q=z.object({admissionId:id,payerKind:z.enum(["student","academic_guardian","sprouts_guardian"]),payerLinkId:id,category:z.enum(SCHOOL_TUITION_CATEGORIES),label:z.string().trim().min(1).max(80),grossUgx:amount.min(1),waiverUgx:amount,waiverReason:z.string().trim().max(300),dueDay:z.string().date(),confirmed:z.literal(true)}).strict().refine(x=>x.waiverUgx<=x.grossUgx&&(!x.waiverUgx||!!x.waiverReason)).safeParse(await c.req.json().catch(()=>null));if(!q.success)return invalid(c);
 const f=q.data,tid=newId("stu"),w=await db.execute({sql:`${payers} INSERT OR IGNORE INTO school_tuition_obligations(id,school_id,environment,owner_id,admission_id,payer_id,payer_kind,payer_link_id,category,label,gross_ugx,waiver_ugx,waiver_reason,due_day,learner_ref,term_label,stage,delivery_model,school_name,status,proposed_by,changed_by)
 SELECT ?,x.school_id,'sandbox',x.owner_id,x.admission_id,x.payer_id,x.payer_kind,x.payer_link_id,?,?,?,?,?,?,x.learner_ref,x.term_label,x.stage,x.delivery_model,x.school_name,'proposed',x.actor_id,x.actor_id FROM candidates x JOIN edu_schools s ON s.id=x.school_id JOIN users caller ON caller.id=x.actor_id WHERE ${bursar} AND x.actor_id!=x.owner_id AND x.admission_id=? AND x.payer_kind=? AND x.payer_link_id=? AND ?<=${cap} AND ?>=date('now','+3 hours')`,args:[actor,school,tid,f.category,f.label,f.grossUgx,f.waiverUgx,f.waiverReason,f.dueDay,f.admissionId,f.payerKind,f.payerLinkId,f.grossUgx,f.dueDay]});
 return w.rowsAffected===1?c.json({ok:true,id:tid},201):stale(c);
});
routes.post("/schools/:schoolId/tuition-obligations/:id/review",requireAuth,async c=>{
 if(!await ready())return stale(c);const actor=c.get("user").sub,school=c.req.param("schoolId")??"",tid=c.req.param("id")??"",a=await access(actor,school);if(!a||Number(a.is_owner)!==1)return denied(c);
 const q=z.object({revision:z.number().int().min(1),decision:z.enum(["issue","reject","void"]),reason,confirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!q.success)return invalid(c);
 const f=q.data,authority=`EXISTS(SELECT 1 ${base} WHERE s.id=t.school_id AND s.owner_id=t.owner_id AND ${current} AND ${owner})`;
 const proposer=staffAuthoritySQL("t.school_id","t.proposed_by","bursar");
 const match=`EXISTS(SELECT 1 FROM candidates x WHERE x.admission_id=t.admission_id AND x.payer_id=t.payer_id AND x.payer_kind=t.payer_kind AND x.payer_link_id=t.payer_link_id AND x.owner_id=t.owner_id AND x.learner_ref=t.learner_ref AND x.term_label=t.term_label AND x.stage=t.stage AND x.delivery_model=t.delivery_model)`;
 const fresh=f.decision==="issue";
 const sql=f.decision==="void"?`UPDATE school_tuition_obligations AS t SET status='void',revision=revision+1,voided_by=?,voided_at=datetime('now'),void_reason=?,changed_by=?,changed_at=datetime('now') WHERE t.id=? AND t.school_id=? AND t.environment='sandbox' AND t.revision=? AND t.status='issued' AND ${authority}`:
 `${fresh?payers:""} UPDATE school_tuition_obligations AS t SET status=?,revision=revision+1,reviewed_by=?,reviewed_at=datetime('now'),review_reason=?,changed_by=?,changed_at=datetime('now') WHERE t.id=? AND t.school_id=? AND t.environment='sandbox' AND t.revision=? AND t.status='proposed' AND t.proposed_by!=? AND ${authority}${fresh?` AND ${proposer} AND ${match} AND t.gross_ugx<=${cap} AND t.due_day>=date('now','+3 hours')`:""}`;
 const args=f.decision==="void"?[actor,f.reason,actor,tid,school,f.revision,actor]:[...(fresh?[actor,school]:[]),fresh?"issued":"rejected",actor,f.reason,actor,tid,school,f.revision,actor,actor];
 const w=await db.execute({sql,args});return w.rowsAffected===1?c.json({ok:true}):stale(c);
});
routes.get("/academic/me/tuition-obligations",requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,records:[]});const actor=c.get("user").sub;
 // Separate exact payer scope, no arbitrary invoice lookup, no school account balances or academic hold.
 const cte=payers.replace("WHERE s.id=? AND","WHERE").replace("a.status='enrolled'","a.status IN ('enrolled','completed','withdrawn')");
 const r=await db.execute({sql:`${cte} SELECT t.* FROM school_tuition_obligations t JOIN candidates x ON x.school_id=t.school_id AND x.owner_id=t.owner_id AND x.admission_id=t.admission_id AND x.payer_kind=t.payer_kind AND x.payer_link_id=t.payer_link_id AND x.payer_id=t.payer_id AND x.learner_ref=t.learner_ref AND x.term_label=t.term_label AND x.stage=t.stage AND x.delivery_model=t.delivery_model WHERE t.environment='sandbox' AND t.status IN ('issued','void') AND t.payer_id=? ORDER BY t.changed_at DESC,t.id LIMIT 100`,args:[actor,actor]});
 return c.json({ready:true,records:r.rows.map(shape)});
});
