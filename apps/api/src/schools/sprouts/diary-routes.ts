import { Hono,type Context } from "hono";
import { z } from "zod";
import { requireAuth } from "../../auth/middleware.js";

import {getSchoolEnvironment,createSchoolDb,getOperationalSchoolEnvironment} from "../live-authorization.js";
const db=createSchoolDb(["sprouts"]);
import { inPractice } from "../../db/practice-context.js";
import { hasTable } from "../../lib/schema.js";
import {onsiteLocationGuard} from "./on-campus.js";
import { getPlatformEnvironment } from "../../lib/settings.js";
import { newId } from "../../lib/ids.js";
const ready=async()=>Boolean(await getOperationalSchoolEnvironment())&&(await Promise.all(["sprouts_daily_diary","sprouts_daily_diary_corrections","sprouts_care_visits","sprouts_responsibility","sprouts_staff_memberships","sprouts_room_positions","sprouts_rooms","sprouts_guardians","sprouts_custody_cases","school_academic_admissions","school_pilot_profiles"].map(hasTable))).every(Boolean);
const unavailable=(c:Context)=>c.json({error:"sandbox_only",message:"Routine diary is synthetic only."},409);
const denied=(c:Context)=>c.json({error:"not_found",message:"Routine diary unavailable to this account."},404);
const conflict=(c:Context)=>c.json({error:"care_changed",message:"Current visit, room, responsibility or request changed. Refresh before recording."},409);
const invalid=(c:Context)=>c.json({error:"invalid_body",message:"Choose a fictional routine and valid outcome."},400);
const categories={meal:["all","some","declined"],hydration:["offered","drank","declined"],nap:["started","ended","rested"],hygiene:["completed","assisted"],activity:["participated","observed","adapted"]} as const;
const record=z.object({requestId:z.string().uuid(),responsibilityRevision:z.number().int().min(1),roomId:z.string().min(1).max(160),category:z.enum(["meal","hydration","nap","hygiene","activity"]),outcome:z.string().max(16)}).strict().refine(x=>(categories[x.category] as readonly string[]).includes(x.outcome));
const currentSchool="s.status='active' AND p.environment='sandbox' AND p.country_code='UG' AND p.status='pilot_approved' AND instr(','||p.stages||',',',sprouts,')>0";
const admitted="EXISTS(SELECT 1 FROM school_academic_admissions a WHERE a.school_id=v.school_id AND a.learner_ref=v.learner_ref AND a.environment='sandbox' AND a.stage='sprouts' AND a.status='enrolled')";
const schoolJoin="JOIN edu_schools s ON s.id=v.school_id JOIN school_pilot_profiles p ON p.school_id=s.id";
const caregiverJoins="JOIN sprouts_responsibility r ON r.visit_id=v.id AND r.school_id=v.school_id AND r.environment='sandbox' JOIN sprouts_staff_memberships m ON m.id=r.current_member_id AND m.school_id=v.school_id AND m.environment='sandbox' JOIN users u ON u.id=m.staff_id JOIN sprouts_room_positions x ON x.visit_id=v.id AND x.school_id=v.school_id AND x.environment='sandbox' JOIN sprouts_rooms b ON b.id=x.current_room_id AND b.school_id=v.school_id AND b.environment='sandbox'";
const caregiver=`m.staff_id=? AND m.role='caregiver' AND m.status='verified' AND m.owner_id=s.owner_id AND u.status='active' AND u.role='customer' AND (u.phone_verified_at IS NOT NULL OR u.email_verified_at IS NOT NULL) AND b.status='active' AND x.responsibility_revision=r.revision AND x.proposed_room_id IS NULL AND v.state IN ('in_care','held') AND NOT EXISTS(SELECT 1 FROM sprouts_guardians g WHERE g.school_id=v.school_id AND g.guardian_id=u.id AND g.environment='sandbox' AND g.status!='revoked')`;
const core=`v.environment='sandbox' AND ${currentSchool} AND ${admitted}`;
const diaryJoin="JOIN sprouts_daily_diary d ON d.visit_id=v.id AND d.school_id=v.school_id AND d.environment='sandbox' LEFT JOIN sprouts_daily_diary_corrections c ON c.entry_id=d.id AND c.school_id=d.school_id AND c.environment='sandbox'";
const fields="d.id,d.visit_id,d.school_id,v.learner_ref,d.category,d.outcome,d.recorded_at,c.corrected_at";
const entry=(r:Record<string,unknown>)=>({id:String(r.id),visitId:String(r.visit_id),schoolId:String(r.school_id),learnerRef:String(r.learner_ref),category:String(r.category),outcome:r.corrected_at?null:String(r.outcome),recordedAt:String(r.recorded_at),correctedAt:r.corrected_at?String(r.corrected_at):null});
export const sproutsDiaryRoutes=new Hono();
const routes=sproutsDiaryRoutes;
routes.get("/sprouts/staff/diary",requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,visits:[],entries:[]});
 const actor=c.get("user").sub,campus=await onsiteLocationGuard();
 const visits=await db.execute({sql:`SELECT v.id AS visit_id,v.school_id,v.learner_ref,r.revision,b.id AS room_id,b.room_ref FROM sprouts_care_visits v ${schoolJoin} ${caregiverJoins} WHERE ${core} AND ${caregiver} AND ${campus} LIMIT 500`,args:[actor]});
 const entries=await db.execute({sql:`SELECT ${fields} FROM sprouts_care_visits v ${schoolJoin} ${caregiverJoins} ${diaryJoin} WHERE ${core} AND ${caregiver} AND ${campus} ORDER BY d.recorded_at DESC,d.id DESC LIMIT 500`,args:[actor]});
 return c.json({ready:true,visits:visits.rows.map(r=>({visitId:String(r.visit_id),schoolId:String(r.school_id),learnerRef:String(r.learner_ref),responsibilityRevision:Number(r.revision),roomId:String(r.room_id),roomRef:String(r.room_ref)})),entries:entries.rows.map(entry)});
});
routes.post("/sprouts/staff/visits/:visitId/diary",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const campus=await onsiteLocationGuard(),actor=c.get("user").sub,visit=c.req.param("visitId")??"",p=record.safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const q=p.data,entryId=newId("sdi");
 const w=await db.execute({sql:`INSERT OR IGNORE INTO sprouts_daily_diary(id,school_id,environment,visit_id,request_id,member_id,responsibility_revision,room_id,category,outcome) SELECT ?,v.school_id,'sandbox',v.id,?,m.id,r.revision,b.id,?,? FROM sprouts_care_visits v ${schoolJoin} ${caregiverJoins} WHERE v.id=? AND ${core} AND ${caregiver} AND ${campus} AND r.revision=? AND b.id=?`,args:[entryId,q.requestId,q.category,q.outcome,visit,actor,q.responsibilityRevision,q.roomId]});
 if(w.rowsAffected===1)return c.json({ok:true,id:entryId},201);
 // An exact retry can recover the ID; changed payload or authority never writes again.
 const prior=(await db.execute({sql:`SELECT d.id FROM sprouts_care_visits v ${schoolJoin} ${caregiverJoins} ${diaryJoin} WHERE v.id=? AND ${core} AND ${caregiver} AND ${campus} AND r.revision=? AND b.id=? AND d.request_id=? AND d.member_id=m.id AND d.responsibility_revision=r.revision AND d.room_id=b.id AND d.category=? AND d.outcome=? AND c.entry_id IS NULL`,args:[visit,actor,q.responsibilityRevision,q.roomId,q.requestId,q.category,q.outcome]})).rows[0];
 return prior?c.json({ok:true,id:String(prior.id)}):conflict(c);
});
routes.get("/sprouts/family/diary",requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,entries:[]});
 const actor=c.get("user").sub;
 // During a disputed authority case, do not disclose routine observations. No staff ID, room ID or safety details.
 const list=await db.execute({sql:`SELECT ${fields} FROM sprouts_care_visits v ${schoolJoin} ${diaryJoin} WHERE ${core} AND EXISTS(SELECT 1 FROM sprouts_guardians g JOIN users gu ON gu.id=g.guardian_id WHERE g.school_id=v.school_id AND g.learner_ref=v.learner_ref AND g.environment='sandbox' AND g.status='verified' AND g.guardian_id=? AND g.guardian_id!=s.owner_id AND gu.status='active' AND (gu.phone_verified_at IS NOT NULL OR gu.email_verified_at IS NOT NULL)) AND NOT EXISTS(SELECT 1 FROM sprouts_custody_cases k WHERE k.school_id=v.school_id AND k.learner_ref=v.learner_ref AND k.environment='sandbox' AND k.status IN ('open','review_requested')) ORDER BY d.recorded_at DESC,d.id DESC LIMIT 500`,args:[actor]});
 return c.json({ready:true,entries:list.rows.map(entry)});
});
routes.get("/schools/:schoolId/sprouts/diary",requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,entries:[]});
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub;
 const o=(await db.execute({sql:`SELECT s.id FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id WHERE s.id=? AND s.owner_id=? AND ${currentSchool}`,args:[school,actor]})).rows[0];if(!o)return denied(c);
 const list=await db.execute({sql:`SELECT ${fields} FROM sprouts_care_visits v ${schoolJoin} ${diaryJoin} WHERE v.school_id=? AND s.owner_id=? AND ${core} ORDER BY d.recorded_at DESC,d.id DESC LIMIT 500`,args:[school,actor]});
 return c.json({ready:true,entries:list.rows.map(entry)});
});
routes.post("/schools/:schoolId/sprouts/diary/:entryId/correct",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const school=c.req.param("schoolId")??"",eid=c.req.param("entryId")??"",actor=c.get("user").sub;
 const p=z.object({reason:z.enum(["entry_error","duplicate","wrong_routine"])}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 // Owner can retract, not silently rewrite; retain original and audit reason. No child release or custody change.
 const w=await db.execute({sql:`INSERT OR IGNORE INTO sprouts_daily_diary_corrections(entry_id,school_id,environment,owner_id,reason) SELECT d.id,v.school_id,'sandbox',?,? FROM sprouts_care_visits v ${schoolJoin} ${diaryJoin} WHERE d.id=? AND v.school_id=? AND s.owner_id=? AND ${core} AND c.entry_id IS NULL`,args:[actor,p.data.reason,eid,school,actor]});
 return w.rowsAffected===1?c.json({ok:true}):conflict(c);
});
