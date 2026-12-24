import {Hono,type Context} from "hono";
import {z} from "zod";
import {requireAuth,requireRole} from "../auth/middleware.js";
import {requirePermission} from "../admin/permissions.js";
import {db} from "../db/client.js";
import {inPractice} from "../db/practice-context.js";
import {hasTable} from "../lib/schema.js";
import {getPlatformEnvironment} from "../lib/settings.js";
import {newId} from "../lib/ids.js";

const ref=z.string().regex(/^DEMO-[A-Z0-9_-]{1,32}$/);
const id=z.string().min(1).max(160);
const rev=z.number().int().min(1);
const cap=z.number().int().min(1).max(1_000_000);
const model=z.enum(["physical","virtual","rotating_hybrid"]);
const stageSet="'foundations','academy','compass'";
const ready=async()=>await getPlatformEnvironment()==="sandbox"&&!inPractice()&&(await Promise.all(["school_timetable_capacity","school_timetable_rooms","school_academic_cohorts","school_academic_cohort_members","school_academic_sessions","school_timetable_audit","school_pilot_profiles","school_academic_admissions","edu_classes"].map(hasTable))).every(Boolean);
const denied=(c:Context)=>c.json({error:"not_found",message:"This school timetable is not available to this account."},404);
const unavailable=(c:Context)=>c.json({error:"sandbox_only",message:"Academic timetable planning is synthetic sandbox only."},409);
const conflict=(c:Context,message="Readiness, roster, timetable or capacity changed. Refresh and review.")=>c.json({error:"timetable_conflict",message},409);
const invalid=(c:Context)=>c.json({error:"invalid_body",message:"Check the fictional timetable inputs."},400);
const ownerSQL=`EXISTS(SELECT 1 FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment='sandbox' WHERE s.id=? AND s.owner_id=? AND s.status='active' AND s.kind!='independent_tutor' AND p.status='pilot_approved')`;
async function owner(school:string,actor:string){return Number((await db.execute({sql:`SELECT ${ownerSQL} AS authorized`,args:[school,actor]})).rows[0]?.authorized)===1;}
function ts(iso:string){return new Date(iso).toISOString().slice(0,19).replace("T"," ");}
type Row=Record<string,unknown>;
const capacityShape=(x:Row|undefined)=>({onsiteLimit:Number(x?.onsite_limit??0),revision:Number(x?.revision??0)});
const cohortShape=(x:Row)=>({id:String(x.id),classId:String(x.class_id),stage:String(x.stage),deliveryModel:String(x.delivery_model),cohortRef:String(x.cohort_ref),revision:Number(x.revision),students:Number(x.students??0)});
const memberShape=(x:Row)=>({id:String(x.id),cohortId:String(x.cohort_id),admissionId:String(x.admission_id),learnerRef:String(x.learner_ref),revision:Number(x.revision),status:String(x.status),enrolled:Number(x.enrolled??0)===1});
const sessionShape=(x:Row)=>({id:String(x.id),classId:String(x.class_id),stage:String(x.stage),sessionRef:String(x.session_ref),kind:String(x.kind),startsAt:String(x.starts_at),endsAt:String(x.ends_at),roomId:x.room_id?String(x.room_id):null,onsiteSeats:Number(x.onsite_seats),onlineSeats:Number(x.online_seats),status:String(x.status),revision:Number(x.revision),cohorts:JSON.parse(String(x.cohort_json))});
export const schoolAcademicTimetableRoutes=new Hono();
const routes=schoolAcademicTimetableRoutes;
const empty={ready:false,capacity:{onsiteLimit:0,revision:0},classes:[],admissions:[],rooms:[],cohorts:[],members:[],sessions:[]};
routes.get("/schools/:schoolId/academic-timetable",requireAuth,async c=>{
 if(!await ready())return c.json(empty);
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub;if(!await owner(school,actor))return denied(c);
 const queries=await Promise.all([
  db.execute({sql:"SELECT * FROM school_timetable_capacity WHERE school_id=? AND environment='sandbox'",args:[school]}),
  db.execute({sql:`SELECT id,name,stream,capacity FROM edu_classes WHERE school_id=? AND kind='class' AND stream IN (${stageSet}) ORDER BY name,id LIMIT 300`,args:[school]}),
  db.execute({sql:`SELECT id,learner_ref,stage,delivery_model,term_label FROM school_academic_admissions WHERE school_id=? AND environment='sandbox' AND status='enrolled' AND stage IN (${stageSet}) ORDER BY learner_ref,term_label LIMIT 1000`,args:[school]}),
  db.execute({sql:"SELECT id,room_ref,capacity,status,revision FROM school_timetable_rooms WHERE school_id=? AND environment='sandbox' ORDER BY room_ref LIMIT 300",args:[school]}),
  db.execute({sql:`SELECT h.*,(SELECT COUNT(*) FROM school_academic_cohort_members m JOIN school_academic_admissions a ON a.id=m.admission_id AND a.school_id=m.school_id AND a.environment=m.environment WHERE m.cohort_id=h.id AND m.school_id=h.school_id AND m.environment=h.environment AND m.status='active' AND a.status='enrolled') AS students
    FROM school_academic_cohorts h WHERE h.school_id=? AND h.environment='sandbox' LIMIT 500`,args:[school]}),
  db.execute({sql:`SELECT m.*,EXISTS(SELECT 1 FROM school_academic_admissions a WHERE a.id=m.admission_id AND a.school_id=m.school_id AND a.environment=m.environment AND a.status='enrolled') AS enrolled FROM school_academic_cohort_members m WHERE m.school_id=? AND m.environment='sandbox' AND m.status='active' LIMIT 1000`,args:[school]}),
  db.execute({sql:"SELECT * FROM school_academic_sessions WHERE school_id=? AND environment='sandbox' ORDER BY starts_at DESC LIMIT 500",args:[school]})
 ]);
 return c.json({ready:true,capacity:capacityShape(queries[0].rows[0]),classes:queries[1].rows.map(x=>({id:String(x.id),name:String(x.name),stage:String(x.stream),capacity:Number(x.capacity)})),
 admissions:queries[2].rows.map(x=>({id:String(x.id),learnerRef:String(x.learner_ref),stage:String(x.stage),deliveryModel:String(x.delivery_model),termLabel:String(x.term_label)})),
 rooms:queries[3].rows.map(x=>({id:String(x.id),roomRef:String(x.room_ref),capacity:Number(x.capacity),status:String(x.status),revision:Number(x.revision)})),cohorts:queries[4].rows.map(cohortShape),members:queries[5].rows.map(memberShape),sessions:queries[6].rows.map(sessionShape)});
});
routes.get("/admin/school-timetable/:schoolId/capacity",requireAuth,requireRole("admin"),requirePermission("settings.view"),async c=>{
 if(!await ready())return c.json({ready:false,onsiteLimit:0,revision:0});
 const school=c.req.param("schoolId")??"";
 const p=(await db.execute({sql:"SELECT enrolment_limit FROM school_pilot_profiles WHERE school_id=? AND environment='sandbox'",args:[school]})).rows[0];if(!p)return denied(c);
 const row=(await db.execute({sql:"SELECT * FROM school_timetable_capacity WHERE school_id=? AND environment='sandbox'",args:[school]})).rows[0];
 return c.json({ready:true,...capacityShape(row),enrolmentLimit:Number(p.enrolment_limit)});
});
routes.put("/admin/school-timetable/:schoolId/capacity",requireAuth,requireRole("admin"),requirePermission("settings.manage"),async c=>{
 if(!await ready())return unavailable(c);
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub;
 const p=z.object({revision:z.number().int().min(0),onsiteLimit:z.number().int().min(0).max(1_000_000)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 // Maximum simultaneous reserved seats, evaluated at each scheduled session start,
 // not the sum of all sessions in a day. A lower ceiling cannot strand scheduled rooms.
 const safe=`EXISTS(SELECT 1 FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment='sandbox' WHERE s.id=? AND s.status='active' AND p.status='pilot_approved' AND p.enrolment_limit>=?)
 AND NOT EXISTS(SELECT 1 FROM school_timetable_rooms b WHERE b.school_id=? AND b.environment='sandbox' AND b.status='active' AND b.capacity>?)
 AND NOT EXISTS(SELECT 1 FROM school_academic_sessions z WHERE z.school_id=? AND z.environment='sandbox' AND z.status='scheduled' AND z.ends_at>datetime('now')
 AND (SELECT COALESCE(SUM(y.onsite_seats),0) FROM school_academic_sessions y WHERE y.school_id=z.school_id AND y.environment=z.environment AND y.status='scheduled' AND y.starts_at<=z.starts_at AND y.ends_at>z.starts_at)>?)`;
 const args=[school,p.data.onsiteLimit,school,p.data.onsiteLimit,school,p.data.onsiteLimit];
 const w=p.data.revision===0?await db.execute({sql:`INSERT OR IGNORE INTO school_timetable_capacity(school_id,environment,onsite_limit,changed_by) SELECT ?,'sandbox',?,? WHERE ${safe}`,args:[school,p.data.onsiteLimit,actor,...args]})
 :await db.execute({sql:`UPDATE school_timetable_capacity SET onsite_limit=?,revision=revision+1,changed_by=?,changed_at=datetime('now') WHERE school_id=? AND environment='sandbox' AND revision=? AND ${safe}`,args:[p.data.onsiteLimit,actor,school,p.data.revision,...args]});
 return w.rowsAffected===1?c.json({ok:true}):conflict(c,"Capacity exceeds readiness, strands existing rooms/sessions, or revision changed.");
});
routes.post("/schools/:schoolId/academic-timetable/rooms",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub;if(!await owner(school,actor))return denied(c);
 const p=z.object({roomRef:ref,capacity:cap}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const rid=newId("atr");
 const w=await db.execute({sql:`INSERT OR IGNORE INTO school_timetable_rooms(id,school_id,environment,room_ref,capacity,created_by,changed_by)
 SELECT ?,?,'sandbox',?,?,?,? WHERE ${ownerSQL} AND EXISTS(SELECT 1 FROM school_timetable_capacity k WHERE k.school_id=? AND k.environment='sandbox' AND k.onsite_limit>=?)`,args:[rid,school,p.data.roomRef,p.data.capacity,actor,actor,school,actor,school,p.data.capacity]});
 return w.rowsAffected===1?c.json({ok:true,id:rid},201):conflict(c,"Admin must configure sufficient physical capacity first.");
});
routes.post("/schools/:schoolId/academic-timetable/rooms/:roomId/review",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub,room=c.req.param("roomId")??"";if(!await owner(school,actor))return denied(c);
 const p=z.object({revision:rev,capacity:cap,status:z.enum(["active","closed"])}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const w=await db.execute({sql:`UPDATE school_timetable_rooms AS b SET capacity=?,status=?,revision=revision+1,changed_by=? WHERE b.id=? AND b.school_id=? AND b.environment='sandbox' AND b.revision=? AND ${ownerSQL}
 AND (?='closed' OR EXISTS(SELECT 1 FROM school_timetable_capacity k WHERE k.school_id=b.school_id AND k.environment='sandbox' AND k.onsite_limit>=?))
 AND NOT EXISTS(SELECT 1 FROM school_academic_sessions x WHERE x.room_id=b.id AND x.school_id=b.school_id AND x.environment='sandbox' AND x.status='scheduled' AND x.ends_at>datetime('now') AND (?='closed' OR x.onsite_seats>?))`,
 args:[p.data.capacity,p.data.status,actor,room,school,p.data.revision,school,actor,p.data.status,p.data.capacity,p.data.status,p.data.capacity]});
 return w.rowsAffected===1?c.json({ok:true}):conflict(c,"Future reservations or capacity prevent this room change.");
});
routes.post("/schools/:schoolId/academic-timetable/cohorts",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub;if(!await owner(school,actor))return denied(c);
 const p=z.object({classId:id,cohortRef:ref,deliveryModel:model}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const hid=newId("ach");
 const w=await db.execute({sql:`INSERT OR IGNORE INTO school_academic_cohorts(id,school_id,class_id,environment,stage,delivery_model,cohort_ref,created_by)
 SELECT ?,k.school_id,k.id,'sandbox',k.stream,?,?,? FROM edu_classes k JOIN school_pilot_profiles p ON p.school_id=k.school_id AND p.environment='sandbox'
 WHERE k.id=? AND k.school_id=? AND k.kind='class' AND k.stream IN (${stageSet}) AND p.status='pilot_approved'
 AND instr(','||p.stages||',',','||k.stream||',')>0 AND instr(','||p.delivery_models||',',','||?||',')>0 AND ${ownerSQL}`,
 args:[hid,p.data.deliveryModel,p.data.cohortRef,actor,p.data.classId,school,p.data.deliveryModel,school,actor]});
 return w.rowsAffected===1?c.json({ok:true,id:hid},201):conflict(c,"Choose an approved academic class and delivery model.");
});
routes.post("/schools/:schoolId/academic-timetable/cohorts/:cohortId/members",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub,hid=c.req.param("cohortId")??"";if(!await owner(school,actor))return denied(c);
 const p=z.object({admissionId:id,revision:rev}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const mid=newId("acm");
 const w=await db.execute({sql:`INSERT OR IGNORE INTO school_academic_cohort_members(id,cohort_id,school_id,class_id,environment,admission_id,learner_ref,status,changed_by)
 SELECT ?,h.id,h.school_id,h.class_id,'sandbox',a.id,a.learner_ref,'active',? FROM school_academic_cohorts h JOIN edu_classes k ON k.id=h.class_id AND k.school_id=h.school_id AND k.stream=h.stage AND k.kind='class'
 JOIN school_academic_admissions a ON a.id=? AND a.school_id=h.school_id AND a.environment=h.environment AND a.status='enrolled' AND a.stage=h.stage AND a.delivery_model=h.delivery_model
 WHERE h.id=? AND h.school_id=? AND h.environment='sandbox' AND h.revision=? AND ${ownerSQL}
 AND (SELECT COUNT(*) FROM school_academic_cohort_members m WHERE m.school_id=h.school_id AND m.class_id=h.class_id AND m.environment=h.environment AND m.status='active')<k.capacity`,
 args:[mid,actor,p.data.admissionId,hid,school,p.data.revision,school,actor]});
 return w.rowsAffected===1?c.json({ok:true,id:mid},201):conflict(c,"Admission, rotation group membership or class capacity changed.");
});
routes.post("/schools/:schoolId/academic-timetable/members/:memberId/remove",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub,mid=c.req.param("memberId")??"";if(!await owner(school,actor))return denied(c);
 const p=z.object({revision:rev}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const w=await db.execute({sql:`UPDATE school_academic_cohort_members SET status='removed',revision=revision+1,changed_by=?,changed_at=datetime('now') WHERE id=? AND school_id=? AND environment='sandbox' AND status='active' AND revision=? AND ${ownerSQL}`,args:[actor,mid,school,p.data.revision,school,actor]});
 return w.rowsAffected===1?c.json({ok:true}):conflict(c);
});
const slot=z.object({classId:id,sessionRef:ref,kind:z.enum(["lesson","exam","activity","practical"]),startsAt:z.string().datetime({offset:true}),endsAt:z.string().datetime({offset:true}),roomId:id.nullable(),
 cohorts:z.array(z.object({cohortId:id,revision:rev,expectedStudents:z.number().int().min(1).max(1000000),attendance:z.enum(["onsite","online"])}).strict()).min(1).max(100).refine(a=>new Set(a.map(x=>x.cohortId)).size===a.length)}).strict();
routes.post("/schools/:schoolId/academic-timetable/sessions",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub;if(!await owner(school,actor))return denied(c);
 const p=slot.safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const start=ts(p.data.startsAt),end=ts(p.data.endsAt),duration=Date.parse(p.data.endsAt)-Date.parse(p.data.startsAt);
 if(end<=start||duration>86400000)return invalid(c);
 const sid=newId("ats");
 // Single SQL write: validate all requested current cohort revisions, take an exact enrolment snapshot,
 // check actual simultaneous capacity at each boundary, room/class exclusivity, and learner clashes.
 // No remote classroom, recording, formal attendance or tuition is manufactured.
 const w=await db.execute({sql:`WITH selected AS (
  SELECT json_extract(value,'$.cohortId') AS id,json_extract(value,'$.revision') AS revision,json_extract(value,'$.expectedStudents') AS expected_students,json_extract(value,'$.attendance') AS attendance FROM json_each(?)
 ), chosen AS (
  SELECT h.id,h.stage,s.attendance,s.expected_students,h.delivery_model,h.class_id FROM selected s JOIN school_academic_cohorts h ON h.id=s.id AND h.revision=s.revision
  JOIN school_pilot_profiles p ON p.school_id=h.school_id AND p.environment=h.environment AND p.status='pilot_approved'
  JOIN edu_classes k ON k.id=h.class_id AND k.school_id=h.school_id AND k.stream=h.stage AND k.kind='class'
  WHERE h.school_id=? AND h.class_id=? AND h.environment='sandbox' AND instr(','||p.stages||',',','||h.stage||',')>0 AND instr(','||p.delivery_models||',',','||h.delivery_model||',')>0
  AND (s.attendance='online' OR h.delivery_model!='virtual' OR ?!='lesson')
 ), members AS (
  SELECT m.learner_ref,m.admission_id,h.id AS cohort_id,h.attendance
  FROM chosen h JOIN school_academic_cohort_members m ON m.cohort_id=h.id AND m.school_id=? AND m.environment='sandbox' AND m.status='active'
  JOIN school_academic_admissions a ON a.id=m.admission_id AND a.school_id=m.school_id AND a.environment=m.environment AND a.status='enrolled' AND a.learner_ref=m.learner_ref AND a.stage=h.stage AND a.delivery_model=h.delivery_model
 ), summary AS (
  SELECT COUNT(*) AS total,COALESCE(SUM(CASE WHEN attendance='onsite' THEN 1 ELSE 0 END),0) AS onsite,
  COALESCE(SUM(CASE WHEN attendance='online' THEN 1 ELSE 0 END),0) AS online,json_group_array(json_object('learnerRef',learner_ref,'admissionId',admission_id,'cohortId',cohort_id,'attendance',attendance)) AS snapshot FROM members
 ), points AS (
  SELECT ? AS t UNION SELECT z.starts_at FROM school_academic_sessions z WHERE z.school_id=? AND z.environment='sandbox' AND z.status='scheduled' AND z.starts_at>? AND z.starts_at<?
 )
 INSERT INTO school_academic_sessions(id,school_id,class_id,environment,stage,session_ref,kind,starts_at,ends_at,room_id,onsite_seats,online_seats,cohort_json,roster_json,status,changed_by)
 SELECT ?,k.school_id,k.id,'sandbox',k.stream,?,?,?,?,?,s.onsite,s.online,?,s.snapshot,'scheduled',?
 FROM summary s JOIN edu_classes k ON k.id=? AND k.school_id=? AND k.kind='class'
 WHERE s.total>0 AND s.total<=k.capacity AND (SELECT COUNT(*) FROM chosen)=(SELECT COUNT(*) FROM selected)
 AND NOT EXISTS(SELECT 1 FROM chosen h WHERE (SELECT COUNT(*) FROM members m WHERE m.cohort_id=h.id)!=h.expected_students)
 AND ?>=datetime('now') AND ${ownerSQL}
 AND ((s.onsite=0 AND ? IS NULL) OR (s.onsite>0 AND EXISTS(SELECT 1 FROM school_timetable_rooms b WHERE b.id=? AND b.school_id=k.school_id AND b.environment='sandbox' AND b.status='active' AND b.capacity>=s.onsite)
 AND EXISTS(SELECT 1 FROM school_timetable_capacity cap WHERE cap.school_id=k.school_id AND cap.environment='sandbox' AND NOT EXISTS(
  SELECT 1 FROM points p WHERE s.onsite+(SELECT COALESCE(SUM(z.onsite_seats),0) FROM school_academic_sessions z WHERE z.school_id=k.school_id AND z.environment='sandbox' AND z.status='scheduled' AND z.starts_at<=p.t AND z.ends_at>p.t)>MIN(cap.onsite_limit,(SELECT p.enrolment_limit FROM school_pilot_profiles p WHERE p.school_id=k.school_id AND p.environment='sandbox'))
 ))))
 AND NOT EXISTS(SELECT 1 FROM school_academic_sessions z WHERE z.school_id=k.school_id AND z.environment='sandbox' AND z.status='scheduled' AND z.starts_at<? AND z.ends_at>?
 AND (z.class_id=k.id OR (s.onsite>0 AND z.room_id=?) OR EXISTS(SELECT 1 FROM json_each(z.roster_json) prior JOIN members m ON m.learner_ref=json_extract(prior.value,'$.learnerRef'))))
 `,
 args:[JSON.stringify(p.data.cohorts),school,p.data.classId,p.data.kind,school,start,school,start,end,
 sid,p.data.sessionRef,p.data.kind,start,end,p.data.roomId,JSON.stringify(p.data.cohorts),actor,p.data.classId,school,start,school,actor,p.data.roomId,p.data.roomId,end,start,p.data.roomId]});
 return w.rowsAffected===1?c.json({ok:true,id:sid},201):conflict(c,"Session conflicts with a cohort, learner, class, physical room, approved capacity, or current roster.");
});
routes.post("/schools/:schoolId/academic-timetable/sessions/:sessionId/cancel",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub,sid=c.req.param("sessionId")??"";if(!await owner(school,actor))return denied(c);
 const p=z.object({revision:rev}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const w=await db.execute({sql:`UPDATE school_academic_sessions SET status='cancelled',revision=revision+1,changed_by=?,changed_at=datetime('now') WHERE id=? AND school_id=? AND environment='sandbox' AND status='scheduled' AND revision=? AND starts_at>=datetime('now') AND ${ownerSQL}`,args:[actor,sid,school,p.data.revision,school,actor]});
 return w.rowsAffected===1?c.json({ok:true}):conflict(c);
});
