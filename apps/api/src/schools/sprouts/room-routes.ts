import {Hono,type Context} from "hono";
import {z} from "zod";
import {requireAuth} from "../../auth/middleware.js";

import {getSchoolEnvironment,createSchoolDb,getOperationalSchoolEnvironment} from "../live-authorization.js";
const db=createSchoolDb(["sprouts"]);
import {inPractice} from "../../db/practice-context.js";
import {hasTable} from "../../lib/schema.js";
import {getPlatformEnvironment} from "../../lib/settings.js";
import {newId} from "../../lib/ids.js";

const id=z.string().min(1).max(160);
const ref=z.string().regex(/^[A-Z0-9][A-Z0-9 .:/_-]{1,48}$/i);
const rev=z.number().int().min(1);
const capacity=z.number().int().min(1).max(100000);
const ready=async()=>Boolean(await getOperationalSchoolEnvironment())&&(await Promise.all(["sprouts_rooms","sprouts_room_positions","sprouts_room_audit","sprouts_care_visits","sprouts_responsibility","sprouts_staff_memberships","sprouts_guardians","school_pilot_profiles","school_academic_admissions"].map(hasTable))).every(Boolean);
const denied=(c:Context)=>c.json({error:"not_found",message:"This synthetic room or visit is not available."},404);
const unavailable=(c:Context)=>c.json({error:"sandbox_only",message:"Synthetic room accountability is unavailable."},409);
const changed=(c:Context)=>c.json({error:"room_changed",message:"Room capacity, staff authority or visit changed. Refresh and confirm the actual location."},409);
const invalid=(c:Context)=>c.json({error:"invalid_body",message:"Use valid fictional room details."},400);
const ownerSQL=`EXISTS(SELECT 1 FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment='sandbox' WHERE s.id=? AND s.owner_id=? AND s.status='active' AND p.country_code='UG' AND p.status='pilot_approved')`;
const activeVisit=`v.environment='sandbox' AND v.state IN ('in_care','held') AND EXISTS(SELECT 1 FROM school_academic_admissions a WHERE a.school_id=v.school_id AND a.learner_ref=v.learner_ref AND a.environment='sandbox' AND a.stage='sprouts' AND a.status='enrolled')`;
const staffSQL=`m.environment='sandbox' AND m.role='caregiver' AND m.status='verified'
 AND EXISTS(SELECT 1 FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment='sandbox' JOIN users u ON u.id=m.staff_id
 WHERE s.id=m.school_id AND s.owner_id=m.owner_id AND s.status='active' AND p.country_code='UG' AND p.status='pilot_approved'
 AND u.status='active' AND u.role='customer' AND (u.phone_verified_at IS NOT NULL OR u.email_verified_at IS NOT NULL))
 AND NOT EXISTS(SELECT 1 FROM sprouts_guardians g WHERE g.school_id=m.school_id AND g.guardian_id=m.staff_id AND g.environment='sandbox' AND g.status!='revoked')`;
const occupancy=`(SELECT COUNT(*) FROM sprouts_room_positions x JOIN sprouts_care_visits v ON v.id=x.visit_id AND v.school_id=x.school_id
 WHERE x.current_room_id=b.id AND x.school_id=b.school_id AND x.environment='sandbox' AND v.environment='sandbox' AND v.state IN ('in_care','held'))`;
async function owner(school:string,actor:string){return Number((await db.execute({sql:`SELECT ${ownerSQL} AS authorized`,args:[school,actor]})).rows[0]?.authorized)===1;}
const rooms=(r:Record<string,unknown>)=>({id:String(r.id),roomRef:String(r.room_ref),kind:String(r.kind),capacity:Number(r.capacity),status:String(r.status),revision:Number(r.revision),occupancy:Number(r.occupancy)});
const position=(r:Record<string,unknown>)=>({visitId:String(r.visit_id),schoolId:String(r.school_id),learnerRef:String(r.learner_ref),state:String(r.state),currentRoomRef:r.current_room_ref?String(r.current_room_ref):null,proposedRoomRef:r.proposed_room_ref?String(r.proposed_room_ref):null,
 revision:Number(r.revision??0),memberId:r.current_member_id?String(r.current_member_id):null,proposedMemberId:r.proposed_member_id?String(r.proposed_member_id):null,proposalCurrent:Number(r.proposal_current??0)===1});
const selectPositions=`SELECT v.id AS visit_id,v.school_id,v.learner_ref,v.state,x.revision,x.proposed_member_id,r.current_member_id,
 a.room_ref AS current_room_ref,b.room_ref AS proposed_room_ref,
 CASE WHEN x.proposed_room_id IS NOT NULL AND x.responsibility_revision=COALESCE(r.revision,0) AND x.proposed_member_id IS r.current_member_id THEN 1 ELSE 0 END AS proposal_current
 FROM sprouts_care_visits v
 LEFT JOIN sprouts_room_positions x ON x.visit_id=v.id AND x.school_id=v.school_id AND x.environment='sandbox'
 LEFT JOIN sprouts_responsibility r ON r.visit_id=v.id AND r.school_id=v.school_id AND r.environment='sandbox'
 LEFT JOIN sprouts_rooms a ON a.id=x.current_room_id AND a.school_id=v.school_id AND a.environment='sandbox'
 LEFT JOIN sprouts_rooms b ON b.id=x.proposed_room_id AND b.school_id=v.school_id AND b.environment='sandbox'`;
const positionsQuery=async()=>await hasTable("sprouts_home_children")?selectPositions.replace("a.room_ref AS current_room_ref","CASE WHEN EXISTS(SELECT 1 FROM sprouts_home_children hc WHERE hc.visit_id=v.id AND hc.school_id=v.school_id AND hc.environment=v.environment AND hc.state='boarded') THEN NULL ELSE a.room_ref END AS current_room_ref"):selectPositions;
const routes=new Hono();
routes.get("/schools/:schoolId/sprouts/rooms",requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,rooms:[],positions:[]});
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub;
 if(!await owner(school,actor))return denied(c);
 const all=await db.execute({sql:`SELECT b.*,${occupancy} AS occupancy FROM sprouts_rooms b WHERE b.school_id=? AND b.environment='sandbox' LIMIT 300`,args:[school]});
 const list=await db.execute({sql:`${await positionsQuery()} WHERE v.school_id=? AND v.environment='sandbox' AND v.state IN ('in_care','held') ORDER BY v.received_at DESC LIMIT 500`,args:[school]});
 return c.json({ready:true,rooms:all.rows.map(rooms),positions:list.rows.map(position)});
});
routes.post("/schools/:schoolId/sprouts/rooms",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub;if(!await owner(school,actor))return denied(c);
 const p=z.object({roomRef:ref,kind:z.enum(["indoor","outdoor","activity"]),capacity}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const rid=newId("sroom");
 const w=await db.execute({sql:`INSERT OR IGNORE INTO sprouts_rooms(id,school_id,environment,room_ref,kind,capacity,status,changed_by)
 SELECT ?,?,'sandbox',?,?,?,'active',? WHERE ${ownerSQL}
 AND EXISTS(SELECT 1 FROM school_pilot_profiles p WHERE p.school_id=? AND p.environment='sandbox' AND p.enrolment_limit>=?)`,
 args:[rid,school,p.data.roomRef,p.data.kind,p.data.capacity,actor,school,actor,school,p.data.capacity]});
 return w.rowsAffected===1?c.json({ok:true,id:rid},201):changed(c);
});
routes.post("/schools/:schoolId/sprouts/rooms/:roomId/review",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub,rid=c.req.param("roomId")??"";if(!await owner(school,actor))return denied(c);
 const p=z.object({revision:rev,capacity,status:z.enum(["active","closed"])}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const w=await db.execute({sql:`UPDATE sprouts_rooms AS b SET capacity=?,status=?,revision=revision+1,changed_by=?,changed_at=datetime('now')
 WHERE b.id=? AND b.school_id=? AND b.environment='sandbox' AND b.revision=? AND ${ownerSQL} AND ${occupancy}<=?
 AND (?='active' OR ${occupancy}=0)
 AND EXISTS(SELECT 1 FROM school_pilot_profiles p WHERE p.school_id=b.school_id AND p.environment='sandbox' AND p.enrolment_limit>=?)`,
 args:[p.data.capacity,p.data.status,actor,rid,school,p.data.revision,school,actor,p.data.capacity,p.data.status,p.data.capacity]});
 return w.rowsAffected===1?c.json({ok:true}):changed(c);
});
routes.post("/schools/:schoolId/sprouts/visits/:visitId/room",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub,visit=c.req.param("visitId")??"";if(!await owner(school,actor))return denied(c);
 const p=z.object({roomId:id,revision:z.number().int().min(0)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const w=p.data.revision===0?await db.execute({sql:`INSERT OR IGNORE INTO sprouts_room_positions(visit_id,school_id,environment,proposed_room_id,responsibility_revision,proposed_member_id,changed_by)
 SELECT v.id,v.school_id,'sandbox',b.id,COALESCE(r.revision,0),r.current_member_id,?
 FROM sprouts_care_visits v JOIN sprouts_rooms b ON b.school_id=v.school_id AND b.environment='sandbox' AND b.id=? AND b.status='active'
 LEFT JOIN sprouts_responsibility r ON r.visit_id=v.id AND r.school_id=v.school_id AND r.environment='sandbox'
 WHERE v.id=? AND v.school_id=? AND ${activeVisit} AND ${ownerSQL}`,
 args:[actor,p.data.roomId,visit,school,school,actor]})
 :await db.execute({sql:`UPDATE sprouts_room_positions AS x SET proposed_room_id=?,responsibility_revision=COALESCE((SELECT r.revision FROM sprouts_responsibility r WHERE r.visit_id=x.visit_id AND r.school_id=x.school_id AND r.environment='sandbox'),0),
 proposed_member_id=(SELECT r.current_member_id FROM sprouts_responsibility r WHERE r.visit_id=x.visit_id AND r.school_id=x.school_id AND r.environment='sandbox'),revision=revision+1,changed_by=?,changed_at=datetime('now')
 WHERE x.visit_id=? AND x.school_id=? AND x.environment='sandbox' AND x.revision=? AND x.current_room_id IS NOT ? AND ${ownerSQL}
 AND EXISTS(SELECT 1 FROM sprouts_care_visits v WHERE v.id=x.visit_id AND v.school_id=x.school_id AND ${activeVisit})
 AND EXISTS(SELECT 1 FROM sprouts_rooms b WHERE b.id=? AND b.school_id=x.school_id AND b.environment='sandbox' AND b.status='active')`,
 args:[p.data.roomId,actor,visit,school,p.data.revision,p.data.roomId,school,actor,p.data.roomId]});
 return w.rowsAffected===1?c.json({ok:true}):changed(c);
});
routes.get("/sprouts/staff/rooms",requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,positions:[]});
 const actor=c.get("user").sub;
 const list=await db.execute({sql:`${await positionsQuery()} WHERE ${activeVisit}
 AND EXISTS(SELECT 1 FROM sprouts_staff_memberships m WHERE m.id=r.current_member_id AND m.school_id=v.school_id AND m.staff_id=? AND ${staffSQL}) LIMIT 500`,args:[actor]});
 return c.json({ready:true,positions:list.rows.map(position)});
});
routes.get("/sprouts/family/rooms",requireAuth,async c=>{
 if(!await ready())return c.json({ready:false,positions:[]});
 const actor=c.get("user").sub;
 const list=await db.execute({sql:`${await positionsQuery()} WHERE ${activeVisit}
 AND EXISTS(SELECT 1 FROM sprouts_guardians g JOIN edu_schools s ON s.id=g.school_id JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment='sandbox'
 WHERE g.school_id=v.school_id AND g.learner_ref=v.learner_ref AND g.environment='sandbox' AND g.status='verified' AND g.guardian_id=? AND s.owner_id!=g.guardian_id
 AND s.status='active' AND p.country_code='UG' AND p.status='pilot_approved') LIMIT 200`,args:[actor]});
 return c.json({ready:true,positions:list.rows.map(r=>({schoolId:String(r.school_id),learnerRef:String(r.learner_ref),currentRoomRef:r.current_room_ref?String(r.current_room_ref):null}))});
});
// Confirm by the currently accountable person, with the exact responsibility revision
// captured when the owner proposed the move. Occupancy is rechecked in the same write.
routes.post("/sprouts/rooms/visits/:visitId/confirm",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const actor=c.get("user").sub,visit=c.req.param("visitId")??"";
 const p=z.object({revision:rev,physicalLocationConfirmed:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const w=await db.execute({sql:`UPDATE sprouts_room_positions AS x SET current_room_id=proposed_room_id,proposed_room_id=NULL,revision=revision+1,changed_by=?,changed_at=datetime('now')
 WHERE x.visit_id=? AND x.environment='sandbox' AND x.revision=? AND x.proposed_room_id IS NOT NULL
 AND EXISTS(SELECT 1 FROM sprouts_care_visits v LEFT JOIN sprouts_responsibility r ON r.visit_id=v.id AND r.school_id=v.school_id AND r.environment='sandbox'
 WHERE v.id=x.visit_id AND v.school_id=x.school_id AND ${activeVisit} AND x.responsibility_revision=COALESCE(r.revision,0) AND x.proposed_member_id IS r.current_member_id
 AND ((r.current_member_id IS NULL AND EXISTS(SELECT 1 FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment='sandbox'
 WHERE s.id=v.school_id AND s.owner_id=? AND s.status='active' AND p.country_code='UG' AND p.status='pilot_approved'))
 OR EXISTS(SELECT 1 FROM sprouts_staff_memberships m WHERE m.id=r.current_member_id AND m.school_id=v.school_id AND m.staff_id=? AND ${staffSQL})))
 AND EXISTS(SELECT 1 FROM sprouts_rooms b WHERE b.id=x.proposed_room_id AND b.school_id=x.school_id AND b.environment='sandbox' AND b.status='active' AND ${occupancy}<b.capacity)`,
 args:[actor,visit,p.data.revision,actor,actor]});
 return w.rowsAffected===1?c.json({ok:true}):changed(c);
});
export const sproutsRoomRoutes=routes;
