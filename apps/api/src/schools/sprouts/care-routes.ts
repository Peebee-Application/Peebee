import {sproutsHomeTransportRoutes} from "./home-transport-routes.js";
import {sproutsTransportRoutes} from "./transport-routes.js";
import {sproutsCustomLearningRoutes} from "./custom-learning-routes.js";
import {sproutsLearningRoutes} from "./learning-routes.js";
import {sproutsCarePlanRoutes} from "./care-plan-routes.js";
import {sproutsOutingRoutes} from "./outing-routes.js";
import {sproutsRollCallRoutes} from "./roll-call-routes.js";
import { Hono,type Context } from "hono";
import { sproutsIncidentRoutes } from "./incident-routes.js";
import { sproutsDiaryRoutes } from "./diary-routes.js";
import { sproutsRoomRoutes } from "./room-routes.js";
import { sproutsCustodyRoutes } from "./custody-routes.js";
import { sproutsStaffRoutes } from "./staff-routes.js";
import { z } from "zod";
import { requireAuth,requireRole } from "../../auth/middleware.js";
import { requirePermission } from "../../admin/permissions.js";
import { logActivity } from "../../admin/activity.js";
import { clientIp } from "../../lib/ratelimit.js";

import {getSchoolEnvironment,createSchoolDb,getOperationalSchoolEnvironment} from "../live-authorization.js";
const db=createSchoolDb(["sprouts"]);
import { inPractice } from "../../db/practice-context.js";
import { hasTable } from "../../lib/schema.js";
import { getPlatformEnvironment,getSetting,setSetting } from "../../lib/settings.js";
import { newId } from "../../lib/ids.js";
import type { SproutsCareView } from "@peebee/shared";

const demo=z.string().regex(/^[A-Z0-9][A-Z0-9 .:/_-]{1,48}$/i);
const id=z.string().min(1).max(160);
const isoDay=()=>new Date(Date.now()+3*60*60*1000).toISOString().slice(0,10); // Kampala pilot; not a global time-zone assumption.
const sqliteTime=(ms:number)=>new Date(ms).toISOString().slice(0,19).replace("T"," ");
const sandbox=async()=>Boolean(await getOperationalSchoolEnvironment());
const ready=async()=> (await Promise.all(["sprouts_guardians","sprouts_collectors","sprouts_care_visits","sprouts_pickup_authorizations","sprouts_care_events","sprouts_safety_events","school_academic_admissions","school_pilot_profiles"].map(hasTable))).every(Boolean);
const fail=(c:Context,status:400|403|404|409|503,error:string,message:string)=>c.json({error,message},status);
const unavailable=(c:Context)=>fail(c,409,"sandbox_only","Sprouts handover is a synthetic sandbox workflow. Real children must not be released using it.");
const needSchema=(c:Context)=>fail(c,503,"upgrade_pending","Apply the sandbox Sprouts migration first.");
const empty=():SproutsCareView=>({ready:false,day:isoDay(),guardians:[],collectors:[],visits:[],pickups:[],events:[]});
const enc=new TextEncoder();
async function hash(s:string){return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(s))),v=>v.toString(16).padStart(2,"0")).join("");}
async function owner(schoolId:string,userId:string,requireApproved=true){
 return !!(await db.execute({sql:`SELECT s.id FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment='sandbox'
 WHERE s.id=? AND s.owner_id=? AND s.status='active' AND p.country_code='UG' ${requireApproved?"AND p.status='pilot_approved'":""}`,args:[schoolId,userId]})).rows[0];
}
async function enrolled(schoolId:string,ref:string){
 return !!(await db.execute({sql:"SELECT id FROM school_academic_admissions WHERE school_id=? AND learner_ref=? AND environment='sandbox' AND stage='sprouts' AND status='enrolled' LIMIT 1",args:[schoolId,ref]})).rows[0];
}
const guardianScope=`g.guardian_id=? AND g.environment='sandbox' AND g.status='verified'
 AND EXISTS(SELECT 1 FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment='sandbox'
 WHERE s.id=g.school_id AND s.status='active' AND p.country_code='UG' AND p.status='pilot_approved' AND s.owner_id!=g.guardian_id)
 AND EXISTS(SELECT 1 FROM school_academic_admissions a WHERE a.school_id=g.school_id AND a.learner_ref=g.learner_ref AND a.environment='sandbox' AND a.stage='sprouts' AND a.status='enrolled')`;
async function guardian(linkId:string,actor:string){
 return (await db.execute({sql:`SELECT g.* FROM sprouts_guardians g WHERE g.id=? AND ${guardianScope}`,args:[linkId,actor]})).rows[0]??null;
}
async function audit(schoolId:string,ref:string,kind:string,objectId:string,event:string,actor:string){
 await db.execute({sql:"INSERT INTO sprouts_safety_events(id,school_id,learner_ref,environment,object_kind,object_id,kind,actor_id) VALUES(?,?,?,'sandbox',?,?,?,?)",args:[newId("sse"),schoolId,ref,kind,objectId,event,actor]});
}
async function data(schoolId?:string,guardianId?:string):Promise<SproutsCareView>{
 // Family scope is determined by current guardian relationship. School scope is the current institution owner.
 const scope = guardianId ? "EXISTS(SELECT 1 FROM sprouts_guardians g WHERE g.school_id=x.school_id AND g.learner_ref=x.learner_ref AND g.guardian_id=? AND g.environment='sandbox' AND g.status='verified')" : "x.school_id=?";
 const arg=guardianId??schoolId??"";
 const familySchools=guardianId ? "AND EXISTS(SELECT 1 FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment='sandbox' WHERE s.id=x.school_id AND s.status='active' AND p.country_code='UG' AND s.owner_id!=?)" : "";
 const familyArgs=guardianId?[arg,arg]:[arg];
 const guards=guardianId?await db.execute({sql:`SELECT g.id,g.school_id,g.learner_ref,g.guardian_id,g.status FROM sprouts_guardians g JOIN edu_schools s ON s.id=g.school_id WHERE g.environment='sandbox' AND g.guardian_id=? AND g.status!='revoked' AND s.status='active' AND s.owner_id!=g.guardian_id LIMIT 200`,args:[arg]})
 :await db.execute({sql:"SELECT id,school_id,learner_ref,guardian_id,status FROM sprouts_guardians WHERE school_id=? AND environment='sandbox' LIMIT 500",args:[arg]});
 const collectors=await db.execute({sql:`SELECT x.id,x.school_id,x.guardian_link_id,x.learner_ref,x.collector_ref,x.status,x.approved_day FROM sprouts_collectors x WHERE x.environment='sandbox' AND ${scope} ${familySchools} ORDER BY x.proposed_at DESC LIMIT 500`,args:familyArgs});
 const visits=await db.execute({sql:`SELECT x.id,x.school_id,x.learner_ref,x.care_day,x.state,x.dropoff_ref,x.received_at,x.released_at FROM sprouts_care_visits x WHERE x.environment='sandbox' AND ${scope} ${familySchools} ORDER BY x.care_day DESC LIMIT 300`,args:familyArgs});
 const pickups=await db.execute({sql:`SELECT a.id,a.visit_id,a.collector_id,a.guardian_link_id,a.status,a.expires_at FROM sprouts_pickup_authorizations a JOIN sprouts_care_visits x ON x.id=a.visit_id WHERE a.environment='sandbox' AND ${scope} ${familySchools} ORDER BY a.authorized_at DESC LIMIT 500`,args:familyArgs});
 const events=await db.execute({sql:`SELECT e.id,e.visit_id,e.kind,e.note,e.occurred_at FROM sprouts_care_events e JOIN sprouts_care_visits x ON x.id=e.visit_id WHERE e.environment='sandbox' AND ${scope} ${familySchools} ORDER BY e.occurred_at DESC LIMIT 500`,args:familyArgs});
 return {ready:true,day:isoDay(),
  guardians:guards.rows.map(r=>({id:String(r.id),schoolId:String(r.school_id),learnerRef:String(r.learner_ref),guardianId:String(r.guardian_id),status:r.status as SproutsCareView["guardians"][number]["status"]})),
  collectors:collectors.rows.map(r=>({id:String(r.id),schoolId:String(r.school_id),guardianLinkId:String(r.guardian_link_id),learnerRef:String(r.learner_ref),collectorRef:String(r.collector_ref),status:r.status as SproutsCareView["collectors"][number]["status"],approvedDay:r.approved_day?String(r.approved_day):null})),
  visits:visits.rows.map(r=>({id:String(r.id),schoolId:String(r.school_id),learnerRef:String(r.learner_ref),careDay:String(r.care_day),state:r.state as SproutsCareView["visits"][number]["state"],dropoffRef:String(r.dropoff_ref),receivedAt:String(r.received_at),releasedAt:r.released_at?String(r.released_at):null})),
  pickups:pickups.rows.map(r=>({id:String(r.id),visitId:String(r.visit_id),collectorId:String(r.collector_id),guardianLinkId:String(r.guardian_link_id),status:r.status as SproutsCareView["pickups"][number]["status"],expiresAt:String(r.expires_at)})),
  events:events.rows.map(r=>({id:String(r.id),visitId:String(r.visit_id),kind:String(r.kind),note:String(r.note),occurredAt:String(r.occurred_at)})),
 };
}

export const sproutsCareRoutes=new Hono();
sproutsCareRoutes.get("/admin/sprouts-safety",requireAuth,requireRole("admin"),requirePermission("settings.view"),async c=>{
 return c.json({ready:await sandbox()&&await ready(),pickupMinutes:Number(await getSetting("sprouts_sandbox_pickup_minutes"))||30});
});
sproutsCareRoutes.put("/admin/sprouts-safety",requireAuth,requireRole("admin"),requirePermission("settings.manage"),async c=>{
 if(!(await sandbox()))return unavailable(c);if(!(await ready()))return needSchema(c);
 const p=z.object({pickupMinutes:z.number().int().min(1).max(120)}).strict().safeParse(await c.req.json().catch(()=>null));
 if(!p.success)return c.json({error:"invalid_body",issues:p.error.issues},400);
 const before=await getSetting("sprouts_sandbox_pickup_minutes");
 await setSetting("sprouts_sandbox_pickup_minutes",String(p.data.pickupMinutes));
 await logActivity({actor:c.get("user"),action:"schools.sprouts_pickup_window",entityType:"settings",summary:"Updated sandbox pickup token validity",before:{pickupMinutes:Number(before)},after:p.data,ip:clientIp(c)});
 return c.json({ok:true,...p.data});
});

sproutsCareRoutes.get("/schools/:schoolId/sprouts",requireAuth,async c=>{
 if(!(await sandbox())||!(await ready()))return c.json(empty());
 const schoolId=c.req.param("schoolId")??"",actor=c.get("user").sub;
 if(!(await owner(schoolId,actor,false)))return fail(c,404,"not_found","School not found.");
 return c.json(await data(schoolId));
});
sproutsCareRoutes.get("/sprouts/family",requireAuth,async c=>{
 if(!(await sandbox())||!(await ready()))return c.json(empty());
 return c.json(await data(undefined,c.get("user").sub));
});
sproutsCareRoutes.post("/schools/:schoolId/sprouts/guardians",requireAuth,async c=>{
 if(!(await sandbox()))return unavailable(c);if(!(await ready()))return needSchema(c);
 const schoolId=c.req.param("schoolId")??"",actor=c.get("user").sub;
 if(!(await owner(schoolId,actor)))return fail(c,404,"not_found","School not found.");
 const p=z.object({learnerRef:demo,guardianId:id}).strict().safeParse(await c.req.json().catch(()=>null));
 if(!p.success)return c.json({error:"invalid_body",issues:p.error.issues},400);
 if(p.data.guardianId===actor||!(await enrolled(schoolId,p.data.learnerRef)))return fail(c,409,"invalid_guardian","A separate guardian account and active synthetic Sprouts enrolment are required.");
 const user=(await db.execute({sql:"SELECT id FROM users WHERE id=? AND status='active' AND role='customer' AND (phone_verified_at IS NOT NULL OR email_verified_at IS NOT NULL)",args:[p.data.guardianId]})).rows[0];
 if(!user)return fail(c,400,"guardian_unavailable","Use a separate verified synthetic account.");
 const gid=newId("sg");
 const created=await db.execute({sql:"INSERT OR IGNORE INTO sprouts_guardians(id,school_id,learner_ref,environment,guardian_id,status,invited_by) VALUES(?,?,?,'sandbox',?,'invited',?)",args:[gid,schoolId,p.data.learnerRef,p.data.guardianId,actor]});
 if(created.rowsAffected!==1)return fail(c,409,"guardian_exists","This relationship already exists; review its status.");
 await audit(schoolId,p.data.learnerRef,"guardian",gid,"invited",actor);
 return c.json({ok:true,id:gid},201);
});
sproutsCareRoutes.post("/sprouts/family/guardians/:linkId/accept",requireAuth,async c=>{
 if(!(await sandbox()))return unavailable(c);if(!(await ready()))return needSchema(c);
 const link=c.req.param("linkId")??"",actor=c.get("user").sub;
 const g=(await db.execute({sql:"SELECT * FROM sprouts_guardians WHERE id=? AND guardian_id=? AND environment='sandbox'",args:[link,actor]})).rows[0];
 if(!g)return fail(c,404,"not_found","Guardian invitation not found.");
 if(g.status==="accepted"||g.status==="verified")return c.json({ok:true});
 const changed=await db.execute({sql:`UPDATE sprouts_guardians SET status='accepted',accepted_at=datetime('now') WHERE id=? AND guardian_id=? AND environment='sandbox' AND status='invited'
 AND EXISTS(SELECT 1 FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id WHERE s.id=sprouts_guardians.school_id AND p.environment='sandbox' AND p.status='pilot_approved' AND s.owner_id!=? AND s.status='active')`,args:[link,actor,actor]});
 if(changed.rowsAffected!==1)return fail(c,409,"invitation_unavailable","This invitation is no longer available.");
 await audit(String(g.school_id),String(g.learner_ref),"guardian",link,"accepted",actor);return c.json({ok:true});
});
sproutsCareRoutes.post("/schools/:schoolId/sprouts/guardians/:linkId/review",requireAuth,async c=>{
 if(!(await sandbox()))return unavailable(c);if(!(await ready()))return needSchema(c);
 const schoolId=c.req.param("schoolId")??"",link=c.req.param("linkId")??"",actor=c.get("user").sub;
 if(!(await owner(schoolId,actor,false)))return fail(c,404,"not_found","School not found.");
 const p=z.object({status:z.enum(["verified","revoked"]),identityConfirmed:z.boolean()}).strict().safeParse(await c.req.json().catch(()=>null));
 if(!p.success)return c.json({error:"invalid_body",issues:p.error.issues},400);
 const g=(await db.execute({sql:"SELECT * FROM sprouts_guardians WHERE id=? AND school_id=? AND environment='sandbox'",args:[link,schoolId]})).rows[0];
 if(!g)return fail(c,404,"not_found","Guardian not found.");
 if(p.data.status==="verified"&&(!p.data.identityConfirmed||g.status!=="accepted"||!(await owner(schoolId,actor))||!(await enrolled(schoolId,String(g.learner_ref)))))return fail(c,409,"verification_required","Guardian must accept and staff must independently confirm synthetic identity.");
 const changed=await db.execute({sql:`UPDATE sprouts_guardians SET status=?,verified_by=CASE WHEN ?='verified' THEN ? ELSE verified_by END,verified_at=CASE WHEN ?='verified' THEN datetime('now') ELSE verified_at END
 WHERE id=? AND school_id=? AND environment='sandbox' AND status=? AND guardian_id!=?`,args:[p.data.status,p.data.status,actor,p.data.status,link,schoolId,String(g.status),actor]});
 if(changed.rowsAffected!==1)return fail(c,409,"guardian_changed","Guardian status changed.");
 await audit(schoolId,String(g.learner_ref),"guardian",link,p.data.status,actor);return c.json({ok:true});
});
sproutsCareRoutes.post("/sprouts/family/collectors",requireAuth,async c=>{
 if(!(await sandbox()))return unavailable(c);if(!(await ready()))return needSchema(c);
 const p=z.object({guardianLinkId:id,collectorRef:demo}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return c.json({error:"invalid_body",issues:p.error.issues},400);
 const actor=c.get("user").sub,g=await guardian(p.data.guardianLinkId,actor);
 if(!g)return fail(c,404,"not_found","Verified guardian relationship required.");
 const cid=newId("sc");
 const changed=await db.execute({sql:`INSERT OR IGNORE INTO sprouts_collectors(id,school_id,learner_ref,environment,guardian_link_id,collector_ref,status)
 SELECT ?,g.school_id,g.learner_ref,'sandbox',g.id,?,'proposed' FROM sprouts_guardians g WHERE g.id=? AND ${guardianScope}`,args:[cid,p.data.collectorRef,p.data.guardianLinkId,actor]});
 if(changed.rowsAffected!==1)return fail(c,409,"collector_exists","Collector already exists or guardian authority changed.");
 await audit(String(g.school_id),String(g.learner_ref),"collector",cid,"proposed",actor);return c.json({ok:true,id:cid},201);
});
sproutsCareRoutes.post("/sprouts/family/collectors/:collectorId/revoke",requireAuth,async c=>{
 if(!(await sandbox()))return unavailable(c);if(!(await ready()))return needSchema(c);
 const actor=c.get("user").sub,cid=c.req.param("collectorId")??"";
 const collector=(await db.execute({sql:`SELECT x.*,g.guardian_id FROM sprouts_collectors x JOIN sprouts_guardians g ON g.id=x.guardian_link_id
 WHERE x.id=? AND x.environment='sandbox' AND ${guardianScope}`,args:[cid,actor]})).rows[0];
 if(!collector)return fail(c,404,"not_found","Collector not found in your approved guardian relationship.");
 const change=await db.execute({sql:"UPDATE sprouts_collectors SET status='revoked' WHERE id=? AND environment='sandbox' AND status!='revoked' AND EXISTS(SELECT 1 FROM sprouts_guardians g WHERE g.id=sprouts_collectors.guardian_link_id AND g.guardian_id=? AND g.status='verified')",args:[cid,actor]});
 if(change.rowsAffected!==1)return fail(c,409,"collector_closed","Collector authority has already changed.");
 await audit(String(collector.school_id),String(collector.learner_ref),"collector",cid,"guardian_revoked",actor);return c.json({ok:true});
});
sproutsCareRoutes.post("/schools/:schoolId/sprouts/collectors/:collectorId/review",requireAuth,async c=>{
 if(!(await sandbox()))return unavailable(c);if(!(await ready()))return needSchema(c);
 const schoolId=c.req.param("schoolId")??"",cid=c.req.param("collectorId")??"",actor=c.get("user").sub;
 if(!(await owner(schoolId,actor,false)))return fail(c,404,"not_found","School not found.");
 const p=z.object({status:z.enum(["approved","revoked"]),identityConfirmed:z.boolean()}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return c.json({error:"invalid_body",issues:p.error.issues},400);
 const collector=(await db.execute({sql:"SELECT x.*,g.status AS guardian_status FROM sprouts_collectors x JOIN sprouts_guardians g ON g.id=x.guardian_link_id WHERE x.school_id=? AND x.id=? AND x.environment='sandbox'",args:[schoolId,cid]})).rows[0];
 if(!collector)return fail(c,404,"not_found","Collector not found.");
 if(p.data.status==="approved"&&(!p.data.identityConfirmed||collector.status!=="proposed"||collector.guardian_status!=="verified"||!(await owner(schoolId,actor))))return fail(c,409,"verification_required","Staff must review a collector proposed by a verified guardian.");
 const changed=await db.execute({sql:`UPDATE sprouts_collectors SET status=?,approved_by=CASE WHEN ?='approved' THEN ? ELSE approved_by END,approved_at=CASE WHEN ?='approved' THEN datetime('now') ELSE approved_at END,approved_day=CASE WHEN ?='approved' THEN ? ELSE approved_day END
 WHERE id=? AND school_id=? AND environment='sandbox' AND status=?`,args:[p.data.status,p.data.status,actor,p.data.status,p.data.status,isoDay(),cid,schoolId,String(collector.status)]});
 if(changed.rowsAffected!==1)return fail(c,409,"collector_changed","Collector status changed.");
 await audit(schoolId,String(collector.learner_ref),"collector",cid,p.data.status,actor);return c.json({ok:true});
});
sproutsCareRoutes.post("/schools/:schoolId/sprouts/arrival",requireAuth,async c=>{
 if(!(await sandbox()))return unavailable(c);if(!(await ready()))return needSchema(c);
 const schoolId=c.req.param("schoolId")??"",actor=c.get("user").sub;if(!(await owner(schoolId,actor)))return fail(c,404,"not_found","School not found.");
 const p=z.object({learnerRef:demo,dropoffRef:demo,identityConfirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return c.json({error:"invalid_body",issues:p.error.issues},400);
 if(!(await enrolled(schoolId,p.data.learnerRef)))return fail(c,409,"not_enrolled","Active synthetic Sprouts enrolment required.");
 const vid=newId("sv"),day=isoDay();
 const changed=await db.execute({sql:`INSERT OR IGNORE INTO sprouts_care_visits(id,school_id,learner_ref,environment,care_day,state,dropoff_ref,received_by)
 SELECT ?,s.id,?,'sandbox',?,'in_care',?,? FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment='sandbox'
 WHERE s.id=? AND s.owner_id=? AND s.status='active' AND p.status='pilot_approved' AND p.country_code='UG'
 AND EXISTS(SELECT 1 FROM school_academic_admissions a WHERE a.school_id=s.id AND a.learner_ref=? AND a.environment='sandbox' AND a.stage='sprouts' AND a.status='enrolled')`,args:[vid,p.data.learnerRef,day,p.data.dropoffRef,actor,schoolId,actor,p.data.learnerRef]});
 if(changed.rowsAffected!==1)return fail(c,409,"care_conflict","A care visit already exists or readiness changed; check the existing handover.");
 return c.json({ok:true,id:vid},201);
});
sproutsCareRoutes.post("/sprouts/family/pickup",requireAuth,async c=>{
 if(!(await sandbox()))return unavailable(c);if(!(await ready()))return needSchema(c);
 const p=z.object({guardianLinkId:id,collectorId:id,visitId:id}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return c.json({error:"invalid_body",issues:p.error.issues},400);
 const actor=c.get("user").sub,g=await guardian(p.data.guardianLinkId,actor);
 if(!g)return fail(c,404,"not_found","Verified guardian required.");
 const custodyGuard=await hasTable("sprouts_custody_cases")?"AND NOT EXISTS(SELECT 1 FROM sprouts_custody_cases k WHERE k.school_id=v.school_id AND k.learner_ref=v.learner_ref AND k.environment='sandbox' AND k.status IN ('open','review_requested'))":"";
 const day=isoDay(), minutes=Math.max(1,Math.min(120,Number(await getSetting("sprouts_sandbox_pickup_minutes"))||30)),token=crypto.randomUUID().replaceAll("-","")+crypto.randomUUID().replaceAll("-","");
 const expires=sqliteTime(Math.min(Date.now()+minutes*60000, new Date(day+"T21:00:00Z").getTime()-1000));
 const aid=newId("spa");
 const change=await db.execute({sql:`INSERT OR IGNORE INTO sprouts_pickup_authorizations(id,visit_id,school_id,environment,guardian_link_id,collector_id,pass_hash,approved_day,expires_at,status)
 SELECT ?,v.id,v.school_id,'sandbox',g.id,x.id,?,?,?,'authorized'
 FROM sprouts_care_visits v JOIN sprouts_guardians g ON g.school_id=v.school_id AND g.learner_ref=v.learner_ref
 JOIN sprouts_collectors x ON x.school_id=v.school_id AND x.learner_ref=v.learner_ref AND x.guardian_link_id=g.id
 WHERE v.id=? AND v.environment='sandbox' AND v.state='in_care' AND v.care_day=?
 AND g.id=? AND ${guardianScope} ${custodyGuard}
 AND x.id=? AND x.environment='sandbox' AND x.status='approved' AND x.approved_day<?`,
 args:[aid,await hash(token),day,expires,p.data.visitId,day,p.data.guardianLinkId,actor,p.data.collectorId,day]});
 if(change.rowsAffected!==1)return fail(c,409,"pickup_not_authorized","Collector must have been approved before today and current attendance and guardian authority must be valid. Revoke any old pass first.");
 await audit(String(g.school_id),String(g.learner_ref),"pickup",aid,"authorized",actor);return c.json({ok:true,id:aid,token,expiresAt:expires},201);
});
sproutsCareRoutes.post("/sprouts/family/pickup/:pickupId/revoke",requireAuth,async c=>{
 if(!(await sandbox()))return unavailable(c);if(!(await ready()))return needSchema(c);
 const actor=c.get("user").sub,pickupId=c.req.param("pickupId")??"";
 const a=(await db.execute({sql:`SELECT a.*,g.learner_ref FROM sprouts_pickup_authorizations a JOIN sprouts_guardians g ON g.id=a.guardian_link_id WHERE a.id=? AND a.environment='sandbox' AND g.guardian_id=?`,args:[pickupId,actor]})).rows[0];
 if(!a)return fail(c,404,"not_found","Pickup authorization not found.");
 const change=await db.execute({sql:"UPDATE sprouts_pickup_authorizations SET status='revoked' WHERE id=? AND environment='sandbox' AND status='authorized' AND EXISTS(SELECT 1 FROM sprouts_guardians g WHERE g.id=sprouts_pickup_authorizations.guardian_link_id AND g.guardian_id=?)",args:[pickupId,actor]});
 if(change.rowsAffected!==1)return fail(c,409,"pickup_closed","This authorization is no longer open.");
 await audit(String(a.school_id),String(a.learner_ref),"pickup",pickupId,"revoked",actor);return c.json({ok:true});
});
sproutsCareRoutes.post("/schools/:schoolId/sprouts/visits/:visitId/hold",requireAuth,async c=>{
 if(!(await sandbox()))return unavailable(c);if(!(await ready()))return needSchema(c);
 const schoolId=c.req.param("schoolId")??"",visitId=c.req.param("visitId")??"",actor=c.get("user").sub;
 if(!(await owner(schoolId,actor,false)))return fail(c,404,"not_found","School not found.");
 const p=z.object({reason:z.enum(['safety_concern','identity_mismatch','no_authorization','connectivity_failure','custody_conflict']).default('safety_concern')}).strict().safeParse(await c.req.json().catch(()=>({})));
 if(!p.success)return c.json({error:'invalid_body',issues:p.error.issues},400);
 const change=await db.execute({sql:"UPDATE sprouts_care_visits SET state='held',held_by=?,held_at=datetime('now'),hold_reason=? WHERE id=? AND school_id=? AND environment='sandbox' AND state='in_care'",args:[actor,p.data.reason,visitId,schoolId]});
 if(change.rowsAffected!==1)return fail(c,409,"care_not_open","Visit is already closed or held.");

 return c.json({ok:true});
});
sproutsCareRoutes.post("/schools/:schoolId/sprouts/visits/:visitId/note",requireAuth,async c=>{
 if(!(await sandbox()))return unavailable(c);if(!(await ready()))return needSchema(c);
 const schoolId=c.req.param("schoolId")??"",visitId=c.req.param("visitId")??"",actor=c.get("user").sub;
 if(!(await owner(schoolId,actor,false)))return fail(c,404,"not_found","School not found.");
 const p=z.object({kind:z.enum(["meal","nap","hydration","hygiene","activity","observation"]),note:z.string().trim().max(200).default("")}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return c.json({error:"invalid_body",issues:p.error.issues},400);
 const change=await db.execute({sql:`INSERT INTO sprouts_care_events(id,visit_id,school_id,environment,kind,actor_id,note)
 SELECT ?,v.id,v.school_id,'sandbox',?,?,? FROM sprouts_care_visits v WHERE v.id=? AND v.school_id=? AND v.environment='sandbox' AND v.state IN ('in_care','held')`,args:[newId("sce"),p.data.kind,actor,p.data.note,visitId,schoolId]});
 if(change.rowsAffected!==1)return fail(c,409,"care_not_open","No active care visit found.");return c.json({ok:true});
});
sproutsCareRoutes.post("/schools/:schoolId/sprouts/visits/:visitId/release",requireAuth,async c=>{
 if(!(await sandbox()))return unavailable(c);if(!(await ready()))return needSchema(c);
 const schoolId=c.req.param("schoolId")??"",visitId=c.req.param("visitId")??"",actor=c.get("user").sub;
 if(!(await owner(schoolId,actor)))return fail(c,404,"not_found","School not found.");
 const p=z.object({collectorRef:demo,token:z.string().regex(/^[a-f0-9]{64}$/),identityConfirmed:z.literal(true),pickupId:id}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return c.json({error:"invalid_body",issues:p.error.issues},400);
 const day=isoDay();
 const custodyGuard=await hasTable("sprouts_custody_cases")?"AND NOT EXISTS(SELECT 1 FROM sprouts_custody_cases k WHERE k.school_id=sprouts_care_visits.school_id AND k.learner_ref=sprouts_care_visits.learner_ref AND k.environment='sandbox' AND k.status IN ('open','review_requested'))":"";
 // Critical transition is one SQL statement; an AFTER trigger consumes the pass and writes the audit event.
 // Current roster approval, current guardian and child enrolment, day, expiry, school, person and pass must ALL agree.
 const change=await db.execute({sql:`UPDATE sprouts_care_visits SET state='released',pickup_authorization_id=?,released_by=?,released_at=datetime('now')
 WHERE id=? AND school_id=? AND environment='sandbox' AND care_day=? AND state='in_care' ${custodyGuard}
 AND EXISTS (SELECT 1 FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment='sandbox'
   WHERE s.id=sprouts_care_visits.school_id AND s.owner_id=? AND s.status='active' AND p.status='pilot_approved' AND p.country_code='UG')
 AND EXISTS(SELECT 1 FROM school_academic_admissions a WHERE a.school_id=sprouts_care_visits.school_id AND a.learner_ref=sprouts_care_visits.learner_ref AND a.environment='sandbox' AND a.stage='sprouts' AND a.status='enrolled')
 AND EXISTS(SELECT 1 FROM sprouts_pickup_authorizations a JOIN sprouts_collectors x ON x.id=a.collector_id JOIN sprouts_guardians g ON g.id=a.guardian_link_id
 WHERE a.id=? AND a.visit_id=sprouts_care_visits.id AND a.school_id=sprouts_care_visits.school_id AND a.environment='sandbox' AND a.status='authorized' AND a.approved_day=? AND a.expires_at>datetime('now') AND a.pass_hash=?
 AND x.school_id=sprouts_care_visits.school_id AND x.learner_ref=sprouts_care_visits.learner_ref AND x.environment='sandbox' AND x.guardian_link_id=g.id AND x.collector_ref=? AND x.status='approved' AND x.approved_day<?
 AND g.school_id=sprouts_care_visits.school_id AND g.learner_ref=sprouts_care_visits.learner_ref AND g.environment='sandbox' AND g.status='verified' AND g.guardian_id!=?)`,
 args:[p.data.pickupId,actor,visitId,schoolId,day,actor,p.data.pickupId,day,await hash(p.data.token),p.data.collectorRef,day,actor]});
 if(change.rowsAffected!==1)return fail(c,409,"release_blocked","Release is blocked. Keep the child in supervised care and review the current authorization, collector identity and school safeguarding procedure.");
 return c.json({ok:true,state:"released",synthetic:true});
});

sproutsCareRoutes.route("/",sproutsStaffRoutes);
sproutsCareRoutes.route("/",sproutsCustodyRoutes);
sproutsCareRoutes.route("/",sproutsRoomRoutes);
sproutsCareRoutes.route("/",sproutsDiaryRoutes);
sproutsCareRoutes.route("/",sproutsIncidentRoutes);
sproutsCareRoutes.route("/",sproutsRollCallRoutes);
sproutsCareRoutes.route("/",sproutsOutingRoutes);
sproutsCareRoutes.route("/",sproutsCarePlanRoutes);
sproutsCareRoutes.route("/",sproutsLearningRoutes);
sproutsCareRoutes.route("/",sproutsCustomLearningRoutes);
sproutsCareRoutes.route("/",sproutsTransportRoutes);
sproutsCareRoutes.route("/",sproutsHomeTransportRoutes);
