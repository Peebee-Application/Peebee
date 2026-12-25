import {Hono,type Context} from "hono";
import {z} from "zod";
import {requireAuth,requireRole} from "../../auth/middleware.js";
import {ADMIN_ROLES,hasPermission,requirePermission} from "../../admin/permissions.js";

import {getSchoolEnvironment,createSchoolDb,getOperationalSchoolEnvironment} from "../live-authorization.js";
const db=createSchoolDb(["sprouts"]);
import {inPractice} from "../../db/practice-context.js";
import {hasTable} from "../../lib/schema.js";
import {getPlatformEnvironment} from "../../lib/settings.js";
import {newId} from "../../lib/ids.js";

const uuid=z.string().min(1).max(160);
const demo=z.string().regex(/^[A-Z0-9][A-Z0-9 .:/_-]{1,48}$/i);
const reason=z.enum(["custody_conflict","suspected_coercion","authority_uncertain"]);
const rev=z.number().int().min(1);
const ready=async()=>Boolean(await getOperationalSchoolEnvironment())&&(await Promise.all(["sprouts_custody_cases","sprouts_custody_audit","sprouts_care_visits","sprouts_pickup_authorizations","sprouts_guardians","school_academic_admissions","school_pilot_profiles"].map(hasTable))).every(Boolean);
const unavailable=(c:Context)=>c.json({error:"sandbox_only",message:"Synthetic custody review is unavailable. This is not a legal determination."},409);
const denied=(c:Context)=>c.json({error:"not_found",message:"This synthetic record is not available to this account."},404);
const conflict=(c:Context)=>c.json({error:"review_changed",message:"An active restriction may exist or authority changed. Refresh and keep supervised."},409);
const invalid=(c:Context)=>c.json({error:"invalid_body",message:"Check required synthetic review details."},400);
const eligibleSchool=`s.status='active' AND p.environment='sandbox' AND p.country_code='UG' AND p.status='pilot_approved'`;
const ownerSQL=`EXISTS(SELECT 1 FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id WHERE s.id=? AND s.owner_id=? AND ${eligibleSchool})`;
const activeLearner=`EXISTS(SELECT 1 FROM school_academic_admissions a WHERE a.school_id=? AND a.learner_ref=? AND a.environment='sandbox' AND a.stage='sprouts' AND a.status='enrolled')`;
const guardianSQL=`g.status='verified' AND g.environment='sandbox' AND g.guardian_id=?
 AND EXISTS(SELECT 1 FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id JOIN users u ON u.id=g.guardian_id
 WHERE s.id=g.school_id AND s.owner_id!=g.guardian_id AND ${eligibleSchool} AND u.status='active' AND u.role='customer' AND (u.phone_verified_at IS NOT NULL OR u.email_verified_at IS NOT NULL))
 AND EXISTS(SELECT 1 FROM school_academic_admissions a WHERE a.school_id=g.school_id AND a.learner_ref=g.learner_ref AND a.environment='sandbox' AND a.stage='sprouts' AND a.status='enrolled')`;
async function owner(school:string,actor:string){return Number((await db.execute({sql:`SELECT ${ownerSQL} AS authorized`,args:[school,actor]})).rows[0]?.authorized)===1;}
const row=(r:Record<string,unknown>)=>({id:String(r.id),schoolId:String(r.school_id),learnerRef:String(r.learner_ref),status:String(r.status),reason:String(r.reason),revision:Number(r.revision),updatedAt:String(r.updated_at)});
const routes=new Hono();

routes.get("/schools/:schoolId/sprouts/custody",requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,cases:[]});
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub;if(!await owner(school,actor))return denied(c);
 const data=await db.execute({sql:"SELECT id,school_id,learner_ref,status,reason,revision,updated_at FROM sprouts_custody_cases WHERE school_id=? AND environment='sandbox' ORDER BY updated_at DESC LIMIT 300",args:[school]});
 return c.json({ready:true,cases:data.rows.map(row)});
});
routes.get("/sprouts/family/custody",requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,restrictions:[]});
 const actor=c.get("user").sub;
 const data=await db.execute({sql:`SELECT DISTINCT x.school_id,x.learner_ref,x.status FROM sprouts_custody_cases x
 WHERE x.environment='sandbox' AND x.status IN ('open','review_requested') AND EXISTS(SELECT 1 FROM sprouts_guardians g WHERE g.school_id=x.school_id AND g.learner_ref=x.learner_ref AND ${guardianSQL}) LIMIT 200`,args:[actor]});
 // Families never receive other guardian identities, reports, or reasons.
 return c.json({ready:true,restrictions:data.rows.map(r=>({schoolId:String(r.school_id),learnerRef:String(r.learner_ref),status:String(r.status)}))});
});
routes.post("/schools/:schoolId/sprouts/custody",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub;if(!await owner(school,actor))return denied(c);
 const p=z.object({learnerRef:demo,reason}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const cid=newId("scc");
 const w=await db.execute({sql:`INSERT OR IGNORE INTO sprouts_custody_cases(id,school_id,learner_ref,environment,reason,status,opened_by,decision_by)
 SELECT ?,?,?,'sandbox',?,'open',?,? WHERE ${ownerSQL} AND ${activeLearner}`,args:[cid,school,p.data.learnerRef,p.data.reason,actor,actor,school,actor,school,p.data.learnerRef]});
 return w.rowsAffected===1?c.json({ok:true,id:cid},201):conflict(c);
});
routes.post("/sprouts/family/custody",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const actor=c.get("user").sub,p=z.object({guardianLinkId:uuid,reason}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const cid=newId("scc");
 const w=await db.execute({sql:`INSERT OR IGNORE INTO sprouts_custody_cases(id,school_id,learner_ref,environment,reason,status,opened_by,decision_by)
 SELECT ?,g.school_id,g.learner_ref,'sandbox',?,'open',?,? FROM sprouts_guardians g WHERE g.id=? AND ${guardianSQL}`,args:[cid,p.data.reason,actor,actor,p.data.guardianLinkId,actor]});
 return w.rowsAffected===1?c.json({ok:true,id:cid},201):conflict(c);
});
routes.post("/schools/:schoolId/sprouts/custody/:caseId/request-review",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub,cid=c.req.param("caseId")??"";
 if(!await owner(school,actor))return denied(c);
 const p=z.object({revision:rev,evidenceReviewed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const w=await db.execute({sql:`UPDATE sprouts_custody_cases SET status='review_requested',revision=revision+1,requested_by=?,requested_at=datetime('now'),decision_by=?,updated_at=datetime('now')
 WHERE id=? AND school_id=? AND environment='sandbox' AND status='open' AND revision=? AND ${ownerSQL}`,args:[actor,actor,cid,school,p.data.revision,school,actor]});
 return w.rowsAffected===1?c.json({ok:true}):conflict(c);
});
routes.get("/admin/sprouts-custody",requireAuth,requireRole("admin"),requirePermission("settings.view"),async c=>{
 if(!await ready())return c.json({ready:false,cases:[]});
 const records=await db.execute({sql:"SELECT id,school_id,learner_ref,status,reason,revision,updated_at FROM sprouts_custody_cases WHERE environment='sandbox' ORDER BY updated_at DESC LIMIT 300",args:[]});
 return c.json({ready:true,cases:records.rows.map(row)});
});
routes.post("/admin/sprouts-custody/:caseId/review",requireAuth,requireRole("admin"),requirePermission("settings.manage"),async c=>{
 if(!await ready())return unavailable(c);
 const actor=c.get("user").sub,cid=c.req.param("caseId")??"";
 const p=z.object({revision:rev,decision:z.enum(["retain","clear"]),independentEvidenceConfirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 // A current school owner must request the review. Admin cannot clear unilaterally.
 // Clearing never grants legal custody, changes guardians/collectors, restores old passes, or overrides an existing safeguarding hold.
 const reviewerRoles=ADMIN_ROLES.filter(r=>hasPermission(r,"settings.manage"));
 const w=await db.execute({sql:`UPDATE sprouts_custody_cases AS x SET status=?,revision=revision+1,reviewed_by=?,reviewed_at=datetime('now'),decision_by=?,updated_at=datetime('now')
 WHERE x.id=? AND x.environment='sandbox' AND x.status='review_requested' AND x.revision=? AND x.requested_by!=? AND x.opened_by!=?
 AND EXISTS(SELECT 1 FROM users reviewer WHERE reviewer.id=? AND reviewer.status='active' AND reviewer.role='admin' AND reviewer.admin_role IN (${reviewerRoles.map(()=>'?').join(',')}))
 AND EXISTS(SELECT 1 FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id
 JOIN users u ON u.id=x.requested_by WHERE s.id=x.school_id AND s.owner_id=x.requested_by AND ${eligibleSchool} AND u.status='active')`,
 args:[p.data.decision==="clear"?"cleared":"open",actor,actor,cid,p.data.revision,actor,actor,actor,...reviewerRoles]});
 return w.rowsAffected===1?c.json({ok:true}):conflict(c);
});
export const sproutsCustodyRoutes=routes;
