import {Hono,type Context} from "hono";
import {z} from "zod";
import {requireAuth} from "../../auth/middleware.js";

import {getSchoolEnvironment,createSchoolDb,getOperationalSchoolEnvironment} from "../live-authorization.js";
const db=createSchoolDb(["sprouts"]);
import {inPractice} from "../../db/practice-context.js";
import {hasTable} from "../../lib/schema.js";
import {getPlatformEnvironment} from "../../lib/settings.js";
import {newId} from "../../lib/ids.js";

const ready=async()=>Boolean(await getOperationalSchoolEnvironment())&&(await Promise.all(["sprouts_roll_call_drills","sprouts_roll_call_roster","sprouts_roll_call_checks","sprouts_care_visits","sprouts_responsibility","sprouts_staff_memberships","sprouts_guardians","school_pilot_profiles","school_academic_admissions"].map(hasTable))).every(Boolean);
const unavailable=(c:Context)=>c.json({error:"sandbox_only",message:"Synthetic roll call only."},409);
const denied=(c:Context)=>c.json({error:"not_found",message:"Drill unavailable."},404);
const conflict=(c:Context)=>c.json({error:"drill_changed",message:"Roster, responsibility or authority changed. Refresh; do not mark everyone accounted for."},409);
const invalid=(c:Context)=>c.json({error:"invalid_body",message:"Confirm the fictional drill action."},400);
const schoolStatus="s.status='active' AND p.environment='sandbox' AND p.country_code='UG' AND p.status='pilot_approved' AND instr(','||p.stages||',',',sprouts,')>0";
const owner="s.owner_id=? AND EXISTS(SELECT 1 FROM users ow WHERE ow.id=s.owner_id AND ow.status='active' AND (ow.phone_verified_at IS NOT NULL OR ow.email_verified_at IS NOT NULL))";
const active="v.environment='sandbox' AND v.state IN ('in_care','held')";
const staff="m.status='verified' AND m.role='caregiver' AND m.owner_id=s.owner_id AND u.status='active' AND u.role='customer' AND (u.phone_verified_at IS NOT NULL OR u.email_verified_at IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM sprouts_guardians g WHERE g.school_id=s.id AND g.guardian_id=u.id AND g.environment='sandbox' AND g.status!='revoked')";
const admitted="EXISTS(SELECT 1 FROM school_academic_admissions a WHERE a.school_id=v.school_id AND a.learner_ref=v.learner_ref AND a.environment='sandbox' AND a.stage='sprouts' AND a.status='enrolled')";
const schoolJoin="JOIN edu_schools s ON s.id=d.school_id JOIN school_pilot_profiles p ON p.school_id=s.id";
const rosterJoin="JOIN sprouts_roll_call_roster q ON q.drill_id=d.id JOIN sprouts_care_visits v ON v.id=q.visit_id AND v.school_id=d.school_id AND v.environment='sandbox' LEFT JOIN sprouts_responsibility r ON r.visit_id=v.id AND r.school_id=s.id AND r.environment='sandbox' LEFT JOIN sprouts_staff_memberships m ON m.id=r.current_member_id AND m.school_id=s.id AND m.environment='sandbox' LEFT JOIN users u ON u.id=m.staff_id LEFT JOIN sprouts_roll_call_checks k ON k.drill_id=d.id AND k.visit_id=v.id";
const checkCurrent=`k.visit_id IS NOT NULL AND k.member_id=m.id AND k.responsibility_revision=r.revision AND k.checked_by=m.staff_id AND ${active} AND ${admitted} AND ${staff}`;
const newVisits="EXISTS(SELECT 1 FROM sprouts_care_visits n WHERE n.school_id=d.school_id AND n.environment='sandbox' AND n.state IN ('in_care','held') AND NOT EXISTS(SELECT 1 FROM sprouts_roll_call_roster q WHERE q.drill_id=d.id AND q.visit_id=n.id))";
const fields=`q.visit_id,q.learner_ref,d.id AS drill_id,d.school_id,r.revision,k.checked_at,CASE WHEN ${checkCurrent} THEN 1 ELSE 0 END AS current_check,CASE WHEN ${active} AND ${admitted} AND ${staff} THEN 1 ELSE 0 END AS eligible`;
const item=(r:Record<string,unknown>)=>({drillId:String(r.drill_id),visitId:String(r.visit_id),schoolId:String(r.school_id),learnerRef:String(r.learner_ref),responsibilityRevision:Number(r.revision??0),checkedAt:r.checked_at?String(r.checked_at):null,currentCheck:Number(r.current_check)===1,eligible:Number(r.eligible)===1});
const drill=(r:Record<string,unknown>)=>({id:String(r.id),status:String(r.status),openedAt:String(r.opened_at),closedAt:r.closed_at?String(r.closed_at):null,newVisits:Number(r.new_visits)===1});
export const sproutsRollCallRoutes=new Hono();
const routes=sproutsRollCallRoutes;
routes.get("/schools/:schoolId/sprouts/roll-call",requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,drill:null,roster:[]});
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub;
 if(!(await db.execute({sql:`SELECT s.id FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id WHERE s.id=? AND ${schoolStatus} AND ${owner}`,args:[school,actor]})).rows[0])return denied(c);
 const d=(await db.execute({sql:`SELECT d.*,(${newVisits}) AS new_visits FROM sprouts_roll_call_drills d ${schoolJoin} WHERE d.school_id=? AND d.environment='sandbox' AND ${schoolStatus} AND ${owner} ORDER BY (d.status='open') DESC,d.opened_at DESC,d.rowid DESC LIMIT 1`,args:[school,actor]})).rows[0];
 if(!d)return c.json({ready:true,drill:null,roster:[]});
 const list=await db.execute({sql:`SELECT ${fields} FROM sprouts_roll_call_drills d ${schoolJoin} ${rosterJoin} WHERE d.id=? AND d.environment='sandbox' AND ${schoolStatus} AND ${owner} ORDER BY q.learner_ref`,args:[String(d.id),actor]});
 return c.json({ready:true,drill:drill(d),roster:list.rows.map(item)});
});
routes.post("/schools/:schoolId/sprouts/roll-call",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub,p=z.object({requestId:z.string().uuid(),drillConfirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const prior=(await db.execute({sql:`SELECT d.id FROM sprouts_roll_call_drills d ${schoolJoin} WHERE d.school_id=? AND d.request_id=? AND d.opened_by=? AND ${schoolStatus} AND ${owner}`,args:[school,p.data.requestId,actor,actor]})).rows[0];if(prior)return c.json({ok:true,id:String(prior.id)});
 const id=newId("sdrill");
 const w=await db.execute({sql:`INSERT OR IGNORE INTO sprouts_roll_call_drills(id,school_id,environment,opened_by,request_id) SELECT ?,s.id,'sandbox',s.owner_id,? FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id WHERE s.id=? AND ${schoolStatus} AND ${owner} AND EXISTS(SELECT 1 FROM sprouts_care_visits v WHERE v.school_id=s.id AND ${active})`,args:[id,p.data.requestId,school,actor]});
 if(w.rowsAffected===1)return c.json({ok:true,id},201);
 const retry=(await db.execute({sql:`SELECT d.id FROM sprouts_roll_call_drills d ${schoolJoin} WHERE d.school_id=? AND d.request_id=? AND d.opened_by=? AND ${schoolStatus} AND ${owner}`,args:[school,p.data.requestId,actor,actor]})).rows[0];
 return retry?c.json({ok:true,id:String(retry.id)}):conflict(c);
});
routes.get("/sprouts/staff/roll-call",requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,roster:[]});
 const list=await db.execute({sql:`SELECT ${fields} FROM sprouts_roll_call_drills d ${schoolJoin} ${rosterJoin} WHERE d.environment='sandbox' AND d.status='open' AND d.opened_by=s.owner_id AND ${schoolStatus} AND ${active} AND ${admitted} AND ${staff} AND m.staff_id=? ORDER BY q.learner_ref`,args:[c.get("user").sub]});
 return c.json({ready:true,roster:list.rows.map(item)});
});
routes.post("/sprouts/staff/roll-call/:drillId/:visitId/check",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const p=z.object({responsibilityRevision:z.number().int().min(1),physicallyConfirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const args=[c.req.param("drillId")??"",c.req.param("visitId")??"",c.get("user").sub,p.data.responsibilityRevision];
 const where=`d.id=? AND q.visit_id=? AND m.staff_id=? AND r.revision=? AND d.environment='sandbox' AND d.status='open' AND d.opened_by=s.owner_id AND ${schoolStatus} AND ${active} AND ${admitted} AND ${staff}`;
 const w=await db.execute({sql:`INSERT OR IGNORE INTO sprouts_roll_call_checks(drill_id,visit_id,member_id,responsibility_revision,checked_by) SELECT d.id,v.id,m.id,r.revision,m.staff_id FROM sprouts_roll_call_drills d ${schoolJoin} ${rosterJoin} WHERE ${where}`,args});
 if(w.rowsAffected===1)return c.json({ok:true},201);
 const prior=(await db.execute({sql:`SELECT k.visit_id FROM sprouts_roll_call_drills d ${schoolJoin} ${rosterJoin} WHERE ${where} AND ${checkCurrent}`,args})).rows[0];
 return prior?c.json({ok:true}):conflict(c);
});
routes.post("/schools/:schoolId/sprouts/roll-call/:drillId/finish",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const p=z.object({outcome:z.enum(["completed","abandoned"]),reviewConfirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const actor=c.get("user").sub,school=c.req.param("schoolId")??"",id=c.req.param("drillId")??"";
 // Owner can abandon an incomplete drill, never certify a changed or unaccounted roster.
 const w=await db.execute({sql:`UPDATE sprouts_roll_call_drills AS target SET status=?,closed_by=?,closed_at=datetime('now') WHERE target.id=? AND target.school_id=? AND target.environment='sandbox' AND target.status='open' AND EXISTS(
 SELECT 1 FROM sprouts_roll_call_drills d ${schoolJoin} WHERE d.id=target.id AND ${schoolStatus} AND ${owner} AND
 (?='abandoned' OR (d.opened_by=s.owner_id AND NOT ${newVisits} AND EXISTS(SELECT 1 FROM sprouts_roll_call_roster q WHERE q.drill_id=d.id) AND NOT EXISTS(
 SELECT 1 FROM sprouts_roll_call_drills sub JOIN edu_schools s ON s.id=sub.school_id JOIN sprouts_roll_call_roster q ON q.drill_id=sub.id JOIN sprouts_care_visits v ON v.id=q.visit_id AND v.school_id=sub.school_id AND v.environment='sandbox' LEFT JOIN sprouts_responsibility r ON r.visit_id=v.id AND r.school_id=s.id AND r.environment='sandbox' LEFT JOIN sprouts_staff_memberships m ON m.id=r.current_member_id AND m.school_id=s.id AND m.environment='sandbox' LEFT JOIN users u ON u.id=m.staff_id LEFT JOIN sprouts_roll_call_checks k ON k.drill_id=sub.id AND k.visit_id=v.id WHERE sub.id=d.id AND COALESCE((${checkCurrent}),0)=0))))`,args:[p.data.outcome,actor,id,school,actor,p.data.outcome]});
 return w.rowsAffected===1?c.json({ok:true}):conflict(c);
});
