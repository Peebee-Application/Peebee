import { Hono,type Context } from "hono";
import { z } from "zod";
import { requireAuth } from "../../auth/middleware.js";

import {getSchoolEnvironment,createSchoolDb,getOperationalSchoolEnvironment} from "../live-authorization.js";
const db=createSchoolDb(["sprouts"]);
import { inPractice } from "../../db/practice-context.js";
import { hasTable } from "../../lib/schema.js";
import { getPlatformEnvironment } from "../../lib/settings.js";
import { newId } from "../../lib/ids.js";

const id=z.string().min(1).max(160);
const revision=z.number().int().min(1);
const ready=async()=>Boolean(await getOperationalSchoolEnvironment())&&(await Promise.all(["sprouts_staff_memberships","sprouts_responsibility","sprouts_staff_audit","sprouts_guardians","sprouts_care_events","sprouts_care_visits","school_pilot_profiles","school_academic_admissions"].map(hasTable))).every(Boolean);
const unavailable=(c:Context)=>c.json({error:"sandbox_only",message:"Synthetic Sprouts responsibility is unavailable. Never use it for real children."},409);
const denied=(c:Context)=>c.json({error:"not_found",message:"Not available to this account."},404);
const conflict=(c:Context)=>c.json({error:"responsibility_changed",message:"Current authority, visit or revision has changed. Refresh and review."},409);
const invalid=(c:Context)=>c.json({error:"invalid_body",message:"Check the required synthetic details."},400);
const ownerSQL=`EXISTS(SELECT 1 FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment='sandbox'
 WHERE s.id=? AND s.owner_id=? AND s.status='active' AND p.country_code='UG' AND p.status='pilot_approved')`;
async function owner(school:string,actor:string){
 return Number((await db.execute({sql:`SELECT ${ownerSQL} AS authorized`,args:[school,actor]})).rows[0]?.authorized)===1;
}
// This predicate is repeated in every staff mutation, including the write itself.
const staffScope=`m.environment='sandbox' AND m.status='verified' AND m.role='caregiver'
 AND EXISTS(SELECT 1 FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment='sandbox'
 JOIN users u ON u.id=m.staff_id WHERE s.id=m.school_id AND s.owner_id=m.owner_id AND s.status='active'
 AND p.country_code='UG' AND p.status='pilot_approved' AND u.status='active' AND u.role='customer'
 AND (u.phone_verified_at IS NOT NULL OR u.email_verified_at IS NOT NULL))
 AND NOT EXISTS(SELECT 1 FROM sprouts_guardians g WHERE g.school_id=m.school_id AND g.guardian_id=m.staff_id AND g.environment='sandbox' AND g.status!='revoked')`;
const openVisit=`v.environment='sandbox' AND v.state IN ('in_care','held')
 AND EXISTS(SELECT 1 FROM school_academic_admissions a WHERE a.school_id=v.school_id AND a.learner_ref=v.learner_ref AND a.environment='sandbox' AND a.stage='sprouts' AND a.status='enrolled')`;
const member=(r:Record<string,unknown>)=>({id:String(r.id),schoolId:String(r.school_id),staffId:String(r.staff_id),status:String(r.status),revision:Number(r.revision),role:"caregiver"});
const responsibility=(r:Record<string,unknown>)=>({visitId:String(r.visit_id),schoolId:String(r.school_id),learnerRef:String(r.learner_ref),state:String(r.state),day:String(r.care_day),revision:Number(r.revision??0),currentMemberId:r.current_member_id?String(r.current_member_id):null,proposedMemberId:r.proposed_member_id?String(r.proposed_member_id):null,staffEligible:Number(r.staff_eligible??0)===1});
const routes=new Hono();

routes.get("/schools/:schoolId/sprouts/staff",requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,members:[],visits:[]});
 const school=(c.req.param("schoolId")??""),actor=c.get("user").sub;
 if(!await owner(school,actor))return denied(c);
 const members=await db.execute({sql:"SELECT * FROM sprouts_staff_memberships WHERE school_id=? AND environment='sandbox' ORDER BY invited_at DESC LIMIT 200",args:[school]});
 const visits=await db.execute({sql:`SELECT v.id AS visit_id,v.school_id,v.learner_ref,v.state,v.care_day,r.revision,r.current_member_id,r.proposed_member_id,
 EXISTS(SELECT 1 FROM sprouts_staff_memberships m WHERE m.id=r.current_member_id AND m.school_id=v.school_id AND ${staffScope}) AS staff_eligible
 FROM sprouts_care_visits v LEFT JOIN sprouts_responsibility r ON r.visit_id=v.id AND r.school_id=v.school_id AND r.environment='sandbox'
 WHERE v.school_id=? AND v.environment='sandbox' AND v.state IN ('in_care','held') ORDER BY v.received_at DESC LIMIT 500`,args:[school]});
 return c.json({ready:true,members:members.rows.map(member),visits:visits.rows.map(responsibility)});
});
routes.post("/schools/:schoolId/sprouts/staff",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const school=(c.req.param("schoolId")??""),actor=c.get("user").sub;
 if(!await owner(school,actor))return denied(c);
 const p=z.object({staffId:id}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 if(p.data.staffId===actor)return conflict(c);
 const mid=newId("ssm");
 const w=await db.execute({sql:`INSERT OR IGNORE INTO sprouts_staff_memberships(id,school_id,environment,staff_id,owner_id,role,status,decision_by)
 SELECT ?,?,'sandbox',u.id,?,'caregiver','invited',? FROM users u
 WHERE u.id=? AND u.status='active' AND u.role='customer' AND (u.phone_verified_at IS NOT NULL OR u.email_verified_at IS NOT NULL)
 AND ${ownerSQL} AND NOT EXISTS(SELECT 1 FROM sprouts_guardians g WHERE g.school_id=? AND g.guardian_id=u.id AND g.environment='sandbox' AND g.status!='revoked')`,
 args:[mid,school,actor,actor,p.data.staffId,school,actor,school]});
 return w.rowsAffected===1?c.json({ok:true,id:mid},201):conflict(c);
});
routes.get("/sprouts/staff",requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,members:[],visits:[]});
 const actor=c.get("user").sub;
 const members=await db.execute({sql:`SELECT m.* FROM sprouts_staff_memberships m JOIN edu_schools s ON s.id=m.school_id JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment='sandbox'
 WHERE m.staff_id=? AND m.environment='sandbox' AND m.status!='revoked' AND s.owner_id=m.owner_id AND s.status='active' AND p.status='pilot_approved' AND p.country_code='UG' LIMIT 200`,args:[actor]});
 const visits=await db.execute({sql:`SELECT v.id AS visit_id,v.school_id,v.learner_ref,v.state,v.care_day,r.revision,r.current_member_id,r.proposed_member_id,1 AS staff_eligible
 FROM sprouts_care_visits v JOIN sprouts_responsibility r ON r.visit_id=v.id AND r.school_id=v.school_id AND r.environment='sandbox'
 WHERE ${openVisit} AND EXISTS(SELECT 1 FROM sprouts_staff_memberships m WHERE m.school_id=v.school_id AND m.staff_id=? AND m.id IN(r.current_member_id,r.proposed_member_id) AND ${staffScope})
 LIMIT 500`,args:[actor]});
 return c.json({ready:true,members:members.rows.map(member),visits:visits.rows.map(responsibility)});
});
routes.post("/sprouts/staff/:memberId/accept",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const actor=c.get("user").sub,mid=(c.req.param("memberId")??"");
 const p=z.object({revision}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const w=await db.execute({sql:`UPDATE sprouts_staff_memberships AS m SET status='accepted',revision=revision+1,decision_by=?,updated_at=datetime('now')
 WHERE m.id=? AND m.staff_id=? AND m.environment='sandbox' AND m.status='invited' AND m.revision=?
 AND EXISTS(SELECT 1 FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment='sandbox'
 JOIN users u ON u.id=m.staff_id WHERE s.id=m.school_id AND s.owner_id=m.owner_id AND s.status='active' AND p.status='pilot_approved' AND p.country_code='UG' AND u.status='active' AND u.role='customer' AND (u.phone_verified_at IS NOT NULL OR u.email_verified_at IS NOT NULL))`,args:[actor,mid,actor,p.data.revision]});
 return w.rowsAffected===1?c.json({ok:true}):conflict(c);
});
routes.post("/schools/:schoolId/sprouts/staff/:memberId/review",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const school=(c.req.param("schoolId")??""),actor=c.get("user").sub,mid=(c.req.param("memberId")??"");
 if(!await owner(school,actor))return denied(c);
 const p=z.object({revision,status:z.enum(["verified","revoked"]),identityConfirmed:z.boolean()}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 if(p.data.status==="verified"&&!p.data.identityConfirmed)return conflict(c);
 const w=await db.execute({sql:`UPDATE sprouts_staff_memberships AS m SET status=?,revision=revision+1,decision_by=?,updated_at=datetime('now')
 WHERE m.id=? AND m.school_id=? AND m.owner_id=? AND m.environment='sandbox' AND m.revision=? AND ${ownerSQL}
 AND ((?='verified' AND m.status='accepted' AND EXISTS(SELECT 1 FROM users u WHERE u.id=m.staff_id AND u.status='active' AND u.role='customer' AND (u.phone_verified_at IS NOT NULL OR u.email_verified_at IS NOT NULL))
 AND NOT EXISTS(SELECT 1 FROM sprouts_guardians g WHERE g.school_id=m.school_id AND g.guardian_id=m.staff_id AND g.environment='sandbox' AND g.status!='revoked'))
 OR (?='revoked' AND m.status!='revoked'))`,args:[p.data.status,actor,mid,school,actor,p.data.revision,school,actor,p.data.status,p.data.status]});
 // Revoked staff lose all authority immediately. Existing responsibilities remain visible as an urgent owner escalation, never erased.
 return w.rowsAffected===1?c.json({ok:true}):conflict(c);
});
routes.post("/schools/:schoolId/sprouts/visits/:visitId/responsibility",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const school=(c.req.param("schoolId")??""),actor=c.get("user").sub,visit=(c.req.param("visitId")??"");
 if(!await owner(school,actor))return denied(c);
 const p=z.object({memberId:id.nullable(),revision:z.number().int().min(0)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const target=p.data.memberId;
 if(p.data.revision===0&&target===null)return conflict(c);
 const w= p.data.revision===0?await db.execute({sql:`INSERT OR IGNORE INTO sprouts_responsibility(visit_id,school_id,environment,proposed_member_id,changed_by)
 SELECT v.id,v.school_id,'sandbox',?,? FROM sprouts_care_visits v WHERE v.id=? AND v.school_id=? AND ${openVisit} AND ${ownerSQL}
 AND EXISTS(SELECT 1 FROM sprouts_staff_memberships m WHERE m.id=? AND m.school_id=v.school_id AND ${staffScope})`,args:[target,actor,visit,school,school,actor,target]})
 :await db.execute({sql:`UPDATE sprouts_responsibility AS r SET proposed_member_id=?,current_member_id=CASE WHEN ? IS NULL THEN NULL ELSE current_member_id END,revision=revision+1,changed_by=?,changed_at=datetime('now')
 WHERE r.visit_id=? AND r.school_id=? AND r.environment='sandbox' AND r.revision=? AND ${ownerSQL}
 AND EXISTS(SELECT 1 FROM sprouts_care_visits v WHERE v.id=r.visit_id AND v.school_id=r.school_id AND ${openVisit})
 AND (? IS NULL OR EXISTS(SELECT 1 FROM sprouts_staff_memberships m WHERE m.id=? AND m.school_id=r.school_id AND ${staffScope}))`,
 args:[target,target,actor,visit,school,p.data.revision,school,actor,target,target]});
 return w.rowsAffected===1?c.json({ok:true}):conflict(c);
});
routes.post("/sprouts/staff/visits/:visitId/accept",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const actor=c.get("user").sub,visit=(c.req.param("visitId")??"");
 const p=z.object({revision,memberId:id}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const w=await db.execute({sql:`UPDATE sprouts_responsibility AS r SET current_member_id=proposed_member_id,proposed_member_id=NULL,revision=revision+1,changed_by=?,changed_at=datetime('now')
 WHERE r.visit_id=? AND r.environment='sandbox' AND r.revision=? AND r.proposed_member_id=?
 AND EXISTS(SELECT 1 FROM sprouts_care_visits v WHERE v.id=r.visit_id AND v.school_id=r.school_id AND ${openVisit})
 AND EXISTS(SELECT 1 FROM sprouts_staff_memberships m WHERE m.id=r.proposed_member_id AND m.school_id=r.school_id AND m.staff_id=? AND ${staffScope})`,
 args:[actor,visit,p.data.revision,p.data.memberId,actor]});
 return w.rowsAffected===1?c.json({ok:true}):conflict(c);
});
const assigned=`EXISTS(SELECT 1 FROM sprouts_responsibility r JOIN sprouts_staff_memberships m ON m.id=r.current_member_id AND m.school_id=r.school_id
 WHERE r.visit_id=v.id AND r.school_id=v.school_id AND r.environment='sandbox' AND m.staff_id=? AND ${staffScope})`;
routes.post("/sprouts/staff/visits/:visitId/note",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const actor=c.get("user").sub,visit=(c.req.param("visitId")??"");
 const p=z.object({kind:z.enum(["meal","nap","hydration","hygiene","activity","observation"]),note:z.string().trim().max(200).default("")}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const w=await db.execute({sql:`INSERT INTO sprouts_care_events(id,visit_id,school_id,environment,kind,actor_id,note)
 SELECT ?,v.id,v.school_id,'sandbox',?,?,? FROM sprouts_care_visits v WHERE v.id=? AND ${openVisit} AND ${assigned}`,
 args:[newId("sce"),p.data.kind,actor,p.data.note,visit,actor]});
 return w.rowsAffected===1?c.json({ok:true}):conflict(c);
});
routes.post("/sprouts/staff/visits/:visitId/hold",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const actor=c.get("user").sub,visit=(c.req.param("visitId")??"");
 const p=z.object({reason:z.enum(["safety_concern","identity_mismatch","no_authorization","connectivity_failure","custody_conflict"])}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const w=await db.execute({sql:`UPDATE sprouts_care_visits AS v SET state='held',held_by=?,held_at=datetime('now'),hold_reason=?
 WHERE v.id=? AND v.state='in_care' AND ${openVisit} AND ${assigned}`,args:[actor,p.data.reason,visit,actor]});
 return w.rowsAffected===1?c.json({ok:true}):conflict(c);
});
export const sproutsStaffRoutes=routes;
