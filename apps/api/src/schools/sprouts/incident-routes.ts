import {Hono,type Context} from "hono";
import {z} from "zod";
import {requireAuth} from "../../auth/middleware.js";

import {getSchoolEnvironment,createSchoolDb,getOperationalSchoolEnvironment} from "../live-authorization.js";
const db=createSchoolDb(["sprouts"]);
import {inPractice} from "../../db/practice-context.js";
import {hasTable} from "../../lib/schema.js";
import {getPlatformEnvironment} from "../../lib/settings.js";
import {newId} from "../../lib/ids.js";
const ready=async()=>Boolean(await getOperationalSchoolEnvironment())&&(await Promise.all(["sprouts_incident_reports","sprouts_incident_reviews","sprouts_incident_followups","sprouts_care_visits","sprouts_responsibility","sprouts_staff_memberships","sprouts_room_positions","sprouts_rooms","sprouts_guardians","sprouts_custody_cases","school_academic_admissions","school_pilot_profiles"].map(hasTable))).every(Boolean);
const unavailable=(c:Context)=>c.json({error:"sandbox_only",message:"Care concerns are a synthetic workflow only."},409);
const conflict=(c:Context)=>c.json({error:"incident_changed",message:"Care assignment, report or authorization changed. Refresh."},409);
const denied=(c:Context)=>c.json({error:"not_found",message:"Care concern unavailable."},404);
const invalid=(c:Context)=>c.json({error:"invalid_body",message:"Choose fictional concern details."},400);
const category=z.enum(["injury_observed","unwell_observed","environment_concern","confidential_safeguarding"]);
const priority=z.enum(["attention","immediate_attention"]);
const record=z.object({requestId:z.string().uuid(),responsibilityRevision:z.number().int().min(1),roomId:z.string().min(1).max(160),category,priority}).strict();
const review=z.object({familyNotice:z.boolean(),reviewConfirmed:z.literal(true)}).strict();
const close=z.object({outcome:z.enum(["followup_documented","school_procedure_completed"]),followupConfirmed:z.literal(true)}).strict();
const currentSchool="s.status='active' AND p.environment='sandbox' AND p.country_code='UG' AND p.status='pilot_approved' AND instr(','||p.stages||',',',sprouts,')>0";
const schoolJoin="JOIN edu_schools s ON s.id=v.school_id JOIN school_pilot_profiles p ON p.school_id=s.id";
const core=`v.environment='sandbox' AND ${currentSchool}`;
const admitted="EXISTS(SELECT 1 FROM school_academic_admissions a WHERE a.school_id=v.school_id AND a.learner_ref=v.learner_ref AND a.environment='sandbox' AND a.stage='sprouts' AND a.status='enrolled')";
const staffJoins="JOIN sprouts_responsibility r ON r.visit_id=v.id AND r.school_id=v.school_id AND r.environment='sandbox' JOIN sprouts_staff_memberships m ON m.id=r.current_member_id AND m.school_id=v.school_id AND m.environment='sandbox' JOIN users u ON u.id=m.staff_id JOIN sprouts_room_positions x ON x.visit_id=v.id AND x.school_id=v.school_id AND x.environment='sandbox' JOIN sprouts_rooms b ON b.id=x.current_room_id AND b.school_id=v.school_id AND b.environment='sandbox'";
const staff=`m.staff_id=? AND m.role='caregiver' AND m.status='verified' AND m.owner_id=s.owner_id AND u.status='active' AND u.role='customer' AND (u.phone_verified_at IS NOT NULL OR u.email_verified_at IS NOT NULL) AND b.status='active' AND v.state IN ('in_care','held') AND ${admitted} AND NOT EXISTS(SELECT 1 FROM sprouts_guardians g WHERE g.school_id=v.school_id AND g.guardian_id=u.id AND g.environment='sandbox' AND g.status!='revoked')`;
const owner="s.owner_id=? AND EXISTS(SELECT 1 FROM users ow WHERE ow.id=s.owner_id AND ow.status='active' AND (ow.phone_verified_at IS NOT NULL OR ow.email_verified_at IS NOT NULL))";
const incidentJoin="JOIN sprouts_incident_reports d ON d.visit_id=v.id AND d.school_id=v.school_id AND d.environment='sandbox' LEFT JOIN sprouts_incident_reviews q ON q.report_id=d.id AND q.school_id=d.school_id AND q.environment='sandbox' LEFT JOIN sprouts_incident_followups f ON f.report_id=d.id AND f.school_id=d.school_id AND f.environment='sandbox'";
const noDispute="NOT EXISTS(SELECT 1 FROM sprouts_custody_cases k WHERE k.school_id=v.school_id AND k.learner_ref=v.learner_ref AND k.environment='sandbox' AND k.status IN ('open','review_requested'))";
const family=`EXISTS(SELECT 1 FROM sprouts_guardians g JOIN users gu ON gu.id=g.guardian_id WHERE g.school_id=v.school_id AND g.learner_ref=v.learner_ref AND g.environment='sandbox' AND g.status='verified' AND g.guardian_id=? AND g.guardian_id!=s.owner_id AND gu.status='active' AND (gu.phone_verified_at IS NOT NULL OR gu.email_verified_at IS NOT NULL)) AND ${admitted} AND ${noDispute}`;
const fields="d.id,d.visit_id,d.school_id,v.learner_ref,d.category,d.priority,d.created_at,q.reviewed_at,q.family_notice,f.completed_at,f.outcome";
const entry=(r:Record<string,unknown>)=>({id:String(r.id),visitId:String(r.visit_id),schoolId:String(r.school_id),learnerRef:String(r.learner_ref),category:String(r.category),priority:String(r.priority),createdAt:String(r.created_at),reviewedAt:r.reviewed_at?String(r.reviewed_at):null,familyNotice:Number(r.family_notice??0)===1,completedAt:r.completed_at?String(r.completed_at):null,outcome:r.outcome?String(r.outcome):null});
export const sproutsIncidentRoutes=new Hono();const routes=sproutsIncidentRoutes;
routes.get("/sprouts/staff/incidents",requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,visits:[],reports:[]});
 const actor=c.get("user").sub;
 const visits=await db.execute({sql:`SELECT v.id AS visit_id,v.school_id,v.learner_ref,r.revision,b.id AS room_id,b.room_ref FROM sprouts_care_visits v ${schoolJoin} ${staffJoins} WHERE ${core} AND ${staff} LIMIT 500`,args:[actor]});
 // Only original reporter, while still current caregiver, may see their report. No peer reports.
 const reports=await db.execute({sql:`SELECT ${fields} FROM sprouts_care_visits v ${schoolJoin} ${staffJoins} ${incidentJoin} WHERE ${core} AND ${staff} AND d.reported_by=m.staff_id AND d.member_id=m.id ORDER BY d.created_at DESC,d.id DESC LIMIT 500`,args:[actor]});
 return c.json({ready:true,visits:visits.rows.map(r=>({visitId:String(r.visit_id),schoolId:String(r.school_id),learnerRef:String(r.learner_ref),responsibilityRevision:Number(r.revision),roomId:String(r.room_id),roomRef:String(r.room_ref)})),reports:reports.rows.map(entry)});
});
routes.post("/sprouts/staff/visits/:visitId/incidents",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const actor=c.get("user").sub,visit=c.req.param("visitId")??"",p=record.safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const q=p.data,id=newId("sinc");
 const w=await db.execute({sql:`INSERT OR IGNORE INTO sprouts_incident_reports(id,school_id,environment,visit_id,request_id,member_id,responsibility_revision,room_id,reported_by,category,priority) SELECT ?,v.school_id,'sandbox',v.id,?,m.id,r.revision,b.id,m.staff_id,?,? FROM sprouts_care_visits v ${schoolJoin} ${staffJoins} WHERE v.id=? AND ${core} AND ${staff} AND r.revision=? AND b.id=?`,args:[id,q.requestId,q.category,q.priority,visit,actor,q.responsibilityRevision,q.roomId]});
 if(w.rowsAffected===1)return c.json({ok:true,id},201);
 const prior=(await db.execute({sql:`SELECT d.id FROM sprouts_care_visits v ${schoolJoin} ${staffJoins} ${incidentJoin} WHERE v.id=? AND ${core} AND ${staff} AND r.revision=? AND b.id=? AND d.request_id=? AND d.member_id=m.id AND d.reported_by=m.staff_id AND d.responsibility_revision=r.revision AND d.room_id=b.id AND d.category=? AND d.priority=?`,args:[visit,actor,q.responsibilityRevision,q.roomId,q.requestId,q.category,q.priority]})).rows[0];
 return prior?c.json({ok:true,id:String(prior.id)}):conflict(c);
});
routes.get("/schools/:schoolId/sprouts/incidents",requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,reports:[]});
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub;
 if(!(await db.execute({sql:`SELECT s.id FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id WHERE s.id=? AND ${owner} AND ${currentSchool}`,args:[school,actor]})).rows[0])return denied(c);
 const rows=await db.execute({sql:`SELECT ${fields},(${noDispute}) AS no_dispute FROM sprouts_care_visits v ${schoolJoin} ${incidentJoin} WHERE v.school_id=? AND ${core} AND ${owner} ORDER BY (f.report_id IS NULL) DESC,(q.report_id IS NULL) DESC,(d.priority='immediate_attention') DESC,d.created_at DESC LIMIT 500`,args:[school,actor]});
 return c.json({ready:true,reports:rows.rows.map(r=>({...entry(r),noticeAllowed:r.category!=="confidential_safeguarding"&&Number(r.no_dispute)===1}))});
});
routes.post("/schools/:schoolId/sprouts/incidents/:reportId/review",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const school=c.req.param("schoolId")??"",rid=c.req.param("reportId")??"",actor=c.get("user").sub,p=review.safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const n=p.data.familyNotice?1:0;
 const w=await db.execute({sql:`INSERT OR IGNORE INTO sprouts_incident_reviews(report_id,school_id,environment,reviewed_by,family_notice) SELECT d.id,v.school_id,'sandbox',s.owner_id,? FROM sprouts_care_visits v ${schoolJoin} ${incidentJoin} WHERE d.id=? AND v.school_id=? AND ${core} AND ${owner} AND d.reported_by!=s.owner_id AND q.report_id IS NULL AND (?=0 OR (d.category!='confidential_safeguarding' AND ${noDispute} AND ${admitted}))`,args:[n,rid,school,actor,n]});
 return w.rowsAffected===1?c.json({ok:true}):conflict(c);
});
routes.post("/schools/:schoolId/sprouts/incidents/:reportId/complete",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const school=c.req.param("schoolId")??"",rid=c.req.param("reportId")??"",actor=c.get("user").sub,p=close.safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 // Completion requires independent review before it. It does not clear any pickup/custody hold.
 const w=await db.execute({sql:`INSERT OR IGNORE INTO sprouts_incident_followups(report_id,school_id,environment,completed_by,outcome) SELECT d.id,v.school_id,'sandbox',s.owner_id,? FROM sprouts_care_visits v ${schoolJoin} ${incidentJoin} WHERE d.id=? AND v.school_id=? AND ${core} AND ${owner} AND d.reported_by!=s.owner_id AND q.report_id IS NOT NULL AND f.report_id IS NULL`,args:[p.data.outcome,rid,school,actor]});
 return w.rowsAffected===1?c.json({ok:true}):conflict(c);
});
routes.get("/sprouts/family/incidents",requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,notices:[]});
 const actor=c.get("user").sub;
 const list=await db.execute({sql:`SELECT d.id,d.school_id,v.learner_ref,d.category,d.created_at,q.reviewed_at,f.completed_at FROM sprouts_care_visits v ${schoolJoin} ${incidentJoin} WHERE ${core} AND ${family} AND q.family_notice=1 AND d.category!='confidential_safeguarding' ORDER BY q.reviewed_at DESC,d.id DESC LIMIT 500`,args:[actor]});
 return c.json({ready:true,notices:list.rows.map(r=>({id:String(r.id),schoolId:String(r.school_id),learnerRef:String(r.learner_ref),category:String(r.category),createdAt:String(r.created_at),reviewedAt:String(r.reviewed_at),completedAt:r.completed_at?String(r.completed_at):null}))});
});
