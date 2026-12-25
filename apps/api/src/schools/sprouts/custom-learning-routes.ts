import {Hono,type Context} from "hono";
import {z} from "zod";

import {getSchoolEnvironment,createSchoolDb,getOperationalSchoolEnvironment} from "../live-authorization.js";
const db=createSchoolDb(["sprouts"]);
import {requireAuth} from "../../auth/middleware.js";
import {inPractice} from "../../db/practice-context.js";
import {hasTable} from "../../lib/schema.js";
import {getPlatformEnvironment} from "../../lib/settings.js";
import {newId} from "../../lib/ids.js";
import {readPolicy} from "../subscription-routes.js";
import {SPROUTS_AGE_BANDS,type SproutsCustomTemplateVersion,type SproutsLearningTemplate} from "@peebee/shared";

export const customTemplatesReady=async()=>Boolean(await getOperationalSchoolEnvironment())&&(await Promise.all(["sprouts_custom_templates","sprouts_custom_template_audit","sprouts_learning_plans","sprouts_staff_memberships","sprouts_guardians","school_pilot_profiles"].map(hasTable))).every(Boolean);
const cfg=(key:string,fallback:number)=>`COALESCE((SELECT CASE WHEN json_valid(value) THEN json_extract(value,'$.${key}') END FROM settings WHERE key='school_subscription_sandbox_policy'),${fallback})`;
export const customEnabled=`${cfg("allowSproutsLearning",0)}=1 AND ${cfg("allowSproutsCustomTemplates",0)}=1 AND (SELECT value FROM settings WHERE key='platform_environment')='sandbox'`;
const cap=cfg("sproutsCustomTemplateLimit",100);
const base="FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment='sandbox' JOIN users o ON o.id=s.owner_id";
const verified=(u:string)=>`${u}.status='active' AND (${u}.phone_verified_at IS NOT NULL OR ${u}.email_verified_at IS NOT NULL)`;
const school=`s.status='active' AND p.country_code='UG' AND p.status='pilot_approved' AND instr(','||p.stages||',',',sprouts,')>0 AND ${verified("o")}`;
const staffJoin="JOIN sprouts_staff_memberships m ON m.school_id=s.id AND m.environment='sandbox' AND m.owner_id=s.owner_id JOIN users u ON u.id=m.staff_id";
const member=`m.status='verified' AND m.role='caregiver' AND m.staff_id!=s.owner_id AND u.role='customer' AND ${verified("u")} AND NOT EXISTS(SELECT 1 FROM sprouts_guardians g WHERE g.school_id=s.id AND g.environment='sandbox' AND g.guardian_id=u.id AND g.status!='revoked')`;
const authorCurrent=`EXISTS(SELECT 1 FROM sprouts_staff_memberships m JOIN users u ON u.id=m.staff_id WHERE m.id=t.author_member_id AND m.staff_id=t.author_id AND m.school_id=s.id AND m.environment='sandbox' AND m.owner_id=s.owner_id AND ${member})`;
const ownerScope=`s.id=? AND s.owner_id=? AND ${school}`;
const currentOwner=async(sid:string,actor:string)=>!!(await db.execute({sql:`SELECT s.id ${base} WHERE ${ownerScope}`,args:[sid,actor]})).rows[0];
type Row=Record<string,unknown>;
const activity=(r:Row):SproutsLearningTemplate=>({id:String(r.id),...JSON.parse(String(r.content_json))});
const shape=(r:Row):SproutsCustomTemplateVersion=>({id:String(r.id),schoolId:String(r.school_id),version:Number(r.version),previousId:r.previous_id?String(r.previous_id):null,status:r.status as SproutsCustomTemplateVersion["status"],activity:activity(r),createdAt:String(r.created_at)});
const empty=()=>({ready:false,enabled:false,schools:[],versions:[]});
const stale=(c:Context)=>c.json({error:"activity_changed",message:"Activity author, school, policy or version changed. Refresh before continuing."},409);
const text=(max:number)=>z.string().trim().min(1).max(max).refine(x=>!/[\u0000-\u0008\u000b-\u001f<>]/.test(x)&&!/(https?:\/\/|www\.|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i.test(x),"Use plain fictional activity text, not links or personal records.");
const input=z.object({band:z.enum(SPROUTS_AGE_BANDS),title:text(80),domain:text(60),language:text(50),guidance:text(1200),homeExtension:text(600),printPrompt:text(600),interaction:z.literal("pair").optional(),pairs:z.array(z.object({prompt:text(120),answer:text(80)}).strict()).min(2).max(4).optional(),previousId:z.string().min(1).max(160).optional(),requestId:z.string().uuid(),confirmed:z.literal(true)}).strict().superRefine((x,c)=>{
 if(x.interaction!==undefined||x.pairs!==undefined){if(x.band!=="kindergarten"||x.interaction!=="pair"||!x.pairs||new Set(x.pairs.map(p=>p.answer)).size!==x.pairs.length||new Set(x.pairs.map(p=>p.prompt)).size!==x.pairs.length)c.addIssue({code:"custom",message:"Only kindergarten can have a short adult-guided pairing activity with unique answers and prompts."});}
});
export async function approvedCustomTemplates(sid:string,actor:string):Promise<SproutsLearningTemplate[]>{
 if(!await customTemplatesReady())return [];
 const {policy}=await readPolicy();if(!policy.allowSproutsLearning||!policy.allowSproutsCustomTemplates)return [];
 const rows=await db.execute({sql:`SELECT t.* ${base} JOIN sprouts_custom_templates t ON t.school_id=s.id AND t.environment='sandbox' AND t.owner_id=s.owner_id WHERE ${ownerScope} AND ${customEnabled} AND t.status='approved' AND ${authorCurrent} ORDER BY t.created_at,t.id LIMIT 500`,args:[sid,actor]});
 return rows.rows.map(activity);
}
// Used inside the plan INSERT, not only during the earlier template lookup.
export const customPlanGuard=`${customEnabled} AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM sprouts_custom_templates t WHERE t.id=j.value AND t.school_id=s.id AND t.environment='sandbox' AND t.owner_id=s.owner_id AND t.status='approved' AND ${authorCurrent}))`;
export const sproutsCustomLearningRoutes=new Hono();const routes=sproutsCustomLearningRoutes;
for(const path of ["/sprouts/staff/learning/templates","/sprouts/staff/learning/templates/*","/schools/:schoolId/sprouts/learning/templates","/schools/:schoolId/sprouts/learning/templates/*"])routes.use(path,async(c,next)=>{c.header("Cache-Control","private, no-store");await next()});
routes.get("/sprouts/staff/learning/templates",requireAuth,async c=>{
 if(!await customTemplatesReady())return c.json(empty());const actor=c.get("user").sub,{policy}=await readPolicy();
 if(!policy.allowSproutsLearning||!policy.allowSproutsCustomTemplates)return c.json({...empty(),ready:true});
 const schools=await db.execute({sql:`SELECT DISTINCT s.id,s.name ${base} ${staffJoin} WHERE m.staff_id=? AND ${school} AND ${member} AND ${customEnabled} ORDER BY s.name LIMIT 100`,args:[actor]});
 const rows=await db.execute({sql:`SELECT t.* ${base} ${staffJoin} JOIN sprouts_custom_templates t ON t.school_id=s.id AND t.environment='sandbox' AND t.owner_id=s.owner_id AND t.author_member_id=m.id AND t.author_id=u.id WHERE m.staff_id=? AND ${school} AND ${member} AND ${customEnabled} ORDER BY t.created_at DESC,t.id LIMIT 500`,args:[actor]});
 return c.json({ready:true,enabled:true,schools:schools.rows.map(r=>({schoolId:String(r.id),name:String(r.name)})),versions:rows.rows.map(shape)});
});
routes.post("/sprouts/staff/learning/templates/:schoolId",requireAuth,async c=>{
 if(!await customTemplatesReady())return stale(c);const actor=c.get("user").sub,sid=c.req.param("schoolId")??"",parsed=input.safeParse(await c.req.json().catch(()=>null));if(!parsed.success)return c.json({error:"invalid_activity",message:"Supply plain fictional guided activity content for the correct age band."},400);
 const {policy}=await readPolicy();if(!policy.allowSproutsLearning||!policy.allowSproutsCustomTemplates)return stale(c);
 const {requestId,previousId,confirmed:_,...content}=parsed.data,encoded=JSON.stringify(content),tid=newId("sct"),previous=previousId??null;
 const w=await db.execute({sql:`INSERT OR IGNORE INTO sprouts_custom_templates(id,school_id,environment,owner_id,author_member_id,author_id,request_id,previous_id,version,content_json,status,changed_by)
 SELECT ?,s.id,'sandbox',s.owner_id,m.id,u.id,?,?,COALESCE(prev.version+1,1),?,'proposed',u.id ${base} ${staffJoin}
 LEFT JOIN sprouts_custom_templates prev ON prev.id=? AND prev.school_id=s.id AND prev.environment='sandbox' AND prev.owner_id=s.owner_id AND prev.author_id=u.id AND prev.status!='proposed'
 WHERE s.id=? AND m.staff_id=? AND ${school} AND ${member} AND ${customEnabled} AND (? IS NULL OR prev.id IS NOT NULL)
 AND ${cap} BETWEEN 1 AND 500 AND (SELECT COUNT(*) FROM sprouts_custom_templates t WHERE t.school_id=s.id AND t.environment='sandbox')<${cap}`,args:[tid,requestId,previous,encoded,previous,sid,actor,previous]});
 if(w.rowsAffected===1)return c.json({ok:true,id:tid},201);
 const prior=(await db.execute({sql:`SELECT t.id ${base} ${staffJoin} JOIN sprouts_custom_templates t ON t.school_id=s.id AND t.environment='sandbox' AND t.owner_id=s.owner_id AND t.author_member_id=m.id AND t.author_id=u.id WHERE s.id=? AND m.staff_id=? AND ${school} AND ${member} AND ${customEnabled} AND t.request_id=? AND t.previous_id IS ? AND t.content_json=?`,args:[sid,actor,requestId,previous,encoded]})).rows[0];
 return prior?c.json({ok:true,id:String(prior.id)}):stale(c);
});
routes.get("/schools/:schoolId/sprouts/learning/templates",requireAuth,async c=>{
 if(!await customTemplatesReady())return c.json(empty());const actor=c.get("user").sub,sid=c.req.param("schoolId")??"";
 if(!await currentOwner(sid,actor))return c.json({error:"not_found"},404);
 const {policy}=await readPolicy();const rows=await db.execute({sql:`SELECT t.* ${base} JOIN sprouts_custom_templates t ON t.school_id=s.id AND t.environment='sandbox' AND t.owner_id=s.owner_id WHERE ${ownerScope} ORDER BY t.created_at DESC,t.id LIMIT 500`,args:[sid,actor]});
 if(!await currentOwner(sid,actor))return c.json({error:"not_found"},404);
 return c.json({ready:true,enabled:!!(policy.allowSproutsLearning&&policy.allowSproutsCustomTemplates),schools:[],versions:rows.rows.map(shape)});
});
routes.post("/schools/:schoolId/sprouts/learning/templates/:templateId/review",requireAuth,async c=>{
 if(!await customTemplatesReady())return stale(c);const actor=c.get("user").sub,sid=c.req.param("schoolId")??"",tid=c.req.param("templateId")??"",parsed=z.object({decision:z.enum(["approve","reject","archive"]),confirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!parsed.success)return c.json({error:"invalid_review"},400);
 const decision=parsed.data.decision,{policy}=await readPolicy();if(decision==="approve"&&(!policy.allowSproutsLearning||!policy.allowSproutsCustomTemplates))return stale(c);
 const status=decision==="approve"?"approved":decision==="reject"?"rejected":"archived";
 const w=await db.execute({sql:`UPDATE sprouts_custom_templates AS t SET status=?,changed_by=?,changed_at=datetime('now') WHERE t.id=? AND t.school_id=? AND t.environment='sandbox' AND t.owner_id=? AND t.author_id!=? AND t.status=? AND EXISTS(SELECT 1 ${base} WHERE s.id=t.school_id AND s.owner_id=t.owner_id AND ${school} AND (SELECT value FROM settings WHERE key='platform_environment')='sandbox' ${decision==="approve"?`AND ${customEnabled} AND ${authorCurrent}`:""})`,args:[status,actor,tid,sid,actor,actor,decision==="archive"?"approved":"proposed"]});
 return w.rowsAffected===1?c.json({ok:true}):stale(c);
});
