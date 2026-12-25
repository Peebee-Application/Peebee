import {Hono,type Context} from "hono";
import {z} from "zod";
import {requireAuth} from "../../auth/middleware.js";

import {getOperationalSchoolEnvironment,createSchoolDb,schoolRefSchema} from "../live-authorization.js";
const db=createSchoolDb(["sprouts"]);
import {inPractice} from "../../db/practice-context.js";
import {hasTable} from "../../lib/schema.js";
import {getPlatformEnvironment} from "../../lib/settings.js";
import {newId} from "../../lib/ids.js";

const ready=async()=>Boolean(await getOperationalSchoolEnvironment())&&(await Promise.all(["sprouts_outing_rehearsals","sprouts_outing_events","sprouts_care_visits","sprouts_responsibility","sprouts_staff_memberships","sprouts_guardians","sprouts_custody_cases","school_pilot_profiles","school_academic_admissions"].map(hasTable))).every(Boolean);
const unavailable=(c:Context)=>c.json({error:"sandbox_only",message:"Fictional outing rehearsal only."},409);
const denied=(c:Context)=>c.json({error:"not_found",message:"Outing unavailable."},404);
const stale=(c:Context)=>c.json({error:"outing_changed",message:"Consent, responsibility or care status changed. Refresh and retain supervised care."},409);
const invalid=(c:Context)=>c.json({error:"invalid_body",message:"Confirm a fictional outing action."},400);
const school="s.status='active' AND p.environment='sandbox' AND p.country_code='UG' AND p.status='pilot_approved' AND instr(','||p.stages||',',',sprouts,')>0";
const owner="s.owner_id=? AND EXISTS(SELECT 1 FROM users u WHERE u.id=s.owner_id AND u.status='active' AND (u.phone_verified_at IS NOT NULL OR u.email_verified_at IS NOT NULL))";
const active="v.environment='sandbox' AND v.state IN ('in_care','held')";
const enrolled="EXISTS(SELECT 1 FROM school_academic_admissions a WHERE a.school_id=v.school_id AND a.learner_ref=v.learner_ref AND a.environment='sandbox' AND a.stage='sprouts' AND a.status='enrolled')";
const noDispute="NOT EXISTS(SELECT 1 FROM sprouts_custody_cases k WHERE k.school_id=v.school_id AND k.learner_ref=v.learner_ref AND k.environment='sandbox' AND k.status IN ('open','review_requested'))";
const staff="m.role='caregiver' AND m.status='verified' AND m.owner_id=s.owner_id AND u.status='active' AND u.role='customer' AND (u.phone_verified_at IS NOT NULL OR u.email_verified_at IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM sprouts_guardians g WHERE g.school_id=s.id AND g.guardian_id=m.staff_id AND g.environment='sandbox' AND g.status!='revoked')";
const guardian="g.school_id=v.school_id AND g.learner_ref=v.learner_ref AND g.environment='sandbox' AND g.status='verified' AND g.guardian_id!=s.owner_id AND gu.status='active' AND (gu.phone_verified_at IS NOT NULL OR gu.email_verified_at IS NOT NULL)";
const core="JOIN edu_schools s ON s.id=v.school_id JOIN school_pilot_profiles p ON p.school_id=s.id";
const staffJoin="JOIN sprouts_responsibility r ON r.visit_id=v.id AND r.school_id=s.id AND r.environment='sandbox' JOIN sprouts_staff_memberships m ON m.id=r.current_member_id AND m.school_id=s.id AND m.environment='sandbox' JOIN users u ON u.id=m.staff_id";
const outingJoin="JOIN sprouts_outing_rehearsals o ON o.visit_id=v.id AND o.school_id=s.id AND o.environment='sandbox'";
const family=`EXISTS(SELECT 1 FROM sprouts_guardians g JOIN users gu ON gu.id=g.guardian_id WHERE g.guardian_id=? AND ${guardian}) AND ${enrolled} AND ${noDispute}`;
const currentConsent=`EXISTS(SELECT 1 FROM sprouts_guardians g JOIN users gu ON gu.id=g.guardian_id WHERE g.id=o.guardian_link_id AND ${guardian}) AND o.consent_revoked=0 AND ${noDispute}`;
const fields="o.id,o.school_id,o.visit_id,v.learner_ref,o.destination_ref,o.status,o.revision,o.consent_revoked,o.changed_at";
const shape=(r:Record<string,unknown>)=>({id:String(r.id),schoolId:String(r.school_id),visitId:String(r.visit_id),learnerRef:String(r.learner_ref),destinationRef:String(r.destination_ref),status:String(r.status),revision:Number(r.revision),consentRevoked:Number(r.consent_revoked)===1,changedAt:String(r.changed_at)});
async function withTransport(rows:Record<string,unknown>[]) {
 const result=rows.map(shape);if(!result.length||!await hasTable('sprouts_transport_children')||!await hasTable('sprouts_transport_manifests'))return result;
 const data=await db.execute({sql:`SELECT c.outing_id,t.id AS manifest_id,t.vehicle_ref,t.status,c.state,du.name AS driver_name,nu.name AS attendant_name FROM sprouts_transport_children c JOIN sprouts_transport_manifests t ON t.id=c.manifest_id AND t.school_id=c.school_id AND t.environment=c.environment JOIN sprouts_staff_memberships d ON d.id=t.driver_member_id JOIN users du ON du.id=d.staff_id JOIN sprouts_staff_memberships n ON n.id=t.attendant_member_id JOIN users nu ON nu.id=n.staff_id WHERE c.environment='sandbox' AND c.outing_id IN (SELECT value FROM json_each(?))`,args:[JSON.stringify(result.map(r=>r.id))]});
 return result.map(r=>{const t=data.rows.find(v=>v.outing_id===r.id);return t?{...r,transport:{manifestId:String(t.manifest_id),vehicleRef:String(t.vehicle_ref),driverName:String(t.driver_name),attendantName:String(t.attendant_name),status:String(t.status),childState:String(t.state)}}:r});
}
const action=z.object({revision:z.number().int().min(1),confirmed:z.literal(true)}).strict();
const create=(env:"sandbox"|"live")=>z.object({visitId:z.string().min(1).max(160),destinationRef:schoolRefSchema(env,32),responsibilityRevision:z.number().int().min(1)}).strict();
export const sproutsOutingRoutes=new Hono();const routes=sproutsOutingRoutes;
const homeFree=async()=>await hasTable('sprouts_home_children')?"AND NOT EXISTS(SELECT 1 FROM sprouts_home_children h WHERE h.visit_id=v.id AND h.school_id=v.school_id AND h.environment=v.environment AND h.state IN('expected','boarded'))":"";
routes.get("/schools/:schoolId/sprouts/outings",requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,visits:[],outings:[]});
 const sid=c.req.param("schoolId")??"",actor=c.get("user").sub;
 if(!(await db.execute({sql:`SELECT s.id FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id WHERE s.id=? AND ${school} AND ${owner}`,args:[sid,actor]})).rows[0])return denied(c);
 const visits=await db.execute({sql:`SELECT v.id,v.learner_ref,r.revision FROM sprouts_care_visits v ${core} ${staffJoin} WHERE s.id=? AND ${school} AND ${owner} AND ${active} AND v.state='in_care' AND ${enrolled} AND ${staff} AND ${noDispute} ${await homeFree()}`,args:[sid,actor]});
 const list=await db.execute({sql:`SELECT ${fields} FROM sprouts_care_visits v ${core} ${outingJoin} WHERE s.id=? AND ${school} AND ${owner} ORDER BY (o.status='outbound') DESC,(o.status='returned') DESC,o.changed_at DESC LIMIT 500`,args:[sid,actor]});
 return c.json({ready:true,visits:visits.rows.map(r=>({visitId:String(r.id),learnerRef:String(r.learner_ref),responsibilityRevision:Number(r.revision)})),outings:await withTransport(list.rows)});
});
routes.post("/schools/:schoolId/sprouts/outings",requireAuth,async c=>{
 const env=await getOperationalSchoolEnvironment();if(!env||!await ready())return unavailable(c);const sid=c.req.param("schoolId")??"",actor=c.get("user").sub,p=create(env).safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const id=newId("sout");
 const w=await db.execute({sql:`INSERT OR IGNORE INTO sprouts_outing_rehearsals(id,school_id,environment,visit_id,destination_ref,opened_by,escort_member_id,responsibility_revision,status,changed_by)
 SELECT ?,s.id,'sandbox',v.id,?,s.owner_id,m.id,r.revision,'proposed',s.owner_id FROM sprouts_care_visits v ${core} ${staffJoin}
 WHERE v.id=? AND s.id=? AND ${school} AND ${owner} AND ${active} AND v.state='in_care' AND ${enrolled} AND ${staff} AND ${noDispute} ${await homeFree()} AND r.revision=?`,args:[id,p.data.destinationRef,p.data.visitId,sid,actor,p.data.responsibilityRevision]});
 return w.rowsAffected===1?c.json({ok:true,id},201):stale(c);
});
routes.get("/sprouts/family/outings",requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,outings:[]});
 const rows=await db.execute({sql:`SELECT ${fields} FROM sprouts_care_visits v ${core} ${outingJoin} WHERE ${school} AND ${family} ORDER BY o.changed_at DESC LIMIT 300`,args:[c.get("user").sub]});
 return c.json({ready:true,outings:await withTransport(rows.rows)});
});
routes.post("/sprouts/family/outings/:outingId/:choice",requireAuth,async c=>{
 if(!await ready())return unavailable(c);const id=c.req.param("outingId")??"",choice=c.req.param("choice"),actor=c.get("user").sub,p=action.safeParse(await c.req.json().catch(()=>null));if(!p.success||!["consent","revoke"].includes(choice??""))return invalid(c);
 const consent=choice==="consent";
 const w=await db.execute({sql:`UPDATE sprouts_outing_rehearsals AS target SET status=CASE WHEN ?=1 THEN 'consented' WHEN status='outbound' THEN status ELSE 'cancelled' END,guardian_link_id=CASE WHEN ?=1 THEN (SELECT g.id FROM sprouts_guardians g JOIN sprouts_care_visits v ON v.id=target.visit_id AND v.school_id=target.school_id WHERE g.school_id=target.school_id AND g.learner_ref=v.learner_ref AND g.environment='sandbox' AND g.status='verified' AND g.guardian_id=? LIMIT 1) ELSE guardian_link_id END,consent_revoked=CASE WHEN ?=1 THEN 0 ELSE 1 END,revision=revision+1,changed_by=?,changed_at=datetime('now')
 WHERE target.id=? AND target.revision=? AND target.environment='sandbox' AND EXISTS(SELECT 1 FROM sprouts_care_visits v ${core} ${outingJoin} JOIN sprouts_guardians g ON g.guardian_id=? JOIN users gu ON gu.id=g.guardian_id WHERE o.id=target.id AND ${school} AND ${guardian} AND ${enrolled} AND ${active} AND ((?=1 AND o.status='proposed' AND v.state='in_care' AND ${noDispute}) OR (?=0 AND o.status IN ('proposed','consented','outbound') AND o.consent_revoked=0)))`,args:[consent?1:0,consent?1:0,actor,consent?1:0,actor,id,p.data.revision,actor,consent?1:0,consent?1:0]});
 return w.rowsAffected===1?c.json({ok:true}):stale(c);
});
routes.get("/sprouts/staff/outings",requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,outings:[]});
 const rows=await db.execute({sql:`SELECT ${fields} FROM sprouts_care_visits v ${core} ${staffJoin} ${outingJoin} WHERE ${school} AND ${active} AND (${enrolled} OR o.status='outbound') AND ${staff} AND m.staff_id=? AND o.status IN ('proposed','consented','outbound','returned') ORDER BY o.changed_at DESC LIMIT 300`,args:[c.get("user").sub]});
 return c.json({ready:true,outings:await withTransport(rows.rows)});
});
routes.post("/sprouts/staff/outings/:outingId/:step",requireAuth,async c=>{
 if(!await ready())return unavailable(c);const id=c.req.param("outingId")??"",step=c.req.param("step"),actor=c.get("user").sub,p=action.safeParse(await c.req.json().catch(()=>null));if(!p.success||!["depart","return"].includes(step??""))return invalid(c);
 const departing=step==="depart";
 // Departure is frozen to the approved escort and exact revision. Return is possible with a newly verified current caregiver even on hold, so safety recovery is not blocked by revocation.
 const w=await db.execute({sql:`UPDATE sprouts_outing_rehearsals AS target SET status=?,revision=revision+1,changed_by=?,changed_at=datetime('now') WHERE target.id=? AND target.revision=? AND target.environment='sandbox' AND EXISTS(SELECT 1 FROM sprouts_care_visits v ${core} ${staffJoin} ${outingJoin} WHERE o.id=target.id AND ${school} AND ${active} AND ${staff} AND m.staff_id=? AND ((?=1 AND o.status='consented' AND o.opened_by=s.owner_id AND v.state='in_care' AND ${enrolled} AND o.escort_member_id=m.id AND o.responsibility_revision=r.revision AND ${currentConsent}) OR (?=0 AND o.status='outbound')))`,args:[departing?"outbound":"returned",actor,id,p.data.revision,actor,departing?1:0,departing?1:0]});
 return w.rowsAffected===1?c.json({ok:true}):stale(c);
});
routes.post("/schools/:schoolId/sprouts/outings/:outingId/:step",requireAuth,async c=>{
 if(!await ready())return unavailable(c);const id=c.req.param("outingId")??"",sid=c.req.param("schoolId")??"",step=c.req.param("step"),actor=c.get("user").sub,p=action.safeParse(await c.req.json().catch(()=>null));if(!p.success||!["complete","cancel"].includes(step??""))return invalid(c);
 const complete=step==="complete";
 const w=await db.execute({sql:`UPDATE sprouts_outing_rehearsals AS target SET status=?,revision=revision+1,changed_by=?,changed_at=datetime('now') WHERE target.id=? AND target.school_id=? AND target.revision=? AND target.environment='sandbox' AND EXISTS(SELECT 1 FROM sprouts_care_visits v ${core} ${outingJoin} WHERE o.id=target.id AND ${school} AND ${owner} AND ((?=1 AND o.status='returned') OR (?=0 AND o.status IN ('proposed','consented'))))`,args:[complete?"completed":"cancelled",actor,id,sid,p.data.revision,actor,complete?1:0,complete?1:0]});
 return w.rowsAffected===1?c.json({ok:true}):stale(c);
});
