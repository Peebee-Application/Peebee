import {Hono,type Context} from "hono";
import {z} from "zod";
import {requireAuth} from "../auth/middleware.js";

import {getSchoolEnvironment,createSchoolDb} from "./live-authorization.js";
const db=createSchoolDb(["sprouts","foundations","academy","campus"]);
import {newId} from "../lib/ids.js";
import {readPolicy} from "./subscription-routes.js";
import {staffReady,staffPolicySQL,staffVerifiedUserSQL,appointmentCurrentSQL,noAcademicConflict} from "./staff-access.js";
const id=z.string().min(1).max(160),rev=z.number().int().min(1);
const unavailable=(c:Context)=>c.json({error:"sandbox_only",message:"Institutional staff desks are unavailable outside the sandbox pilot."},409);
const denied=(c:Context)=>c.json({error:"not_found",message:"Institutional staff appointment unavailable."},404);
const conflict=(c:Context,message="Appointment, identity, school, role or policy changed. Refresh and review.")=>c.json({error:"staff_appointment_conflict",message},409);
const invalid=(c:Context)=>c.json({error:"invalid_body",message:"Check verified fictional staff appointment details."},400);
const ownerSQL=`EXISTS(SELECT 1 FROM edu_schools s WHERE s.id=? AND s.owner_id=? AND s.status='active' AND s.kind!='independent_tutor')`;
async function owner(school:string,actor:string){return Number((await db.execute({sql:`SELECT ${ownerSQL} AS allowed`,args:[school,actor]})).rows[0]?.allowed)===1;}
const shape=(r:Record<string,unknown>)=>({id:String(r.id),schoolId:String(r.school_id),schoolName:String(r.school_name??""),accountId:String(r.account_id),role:String(r.role),status:String(r.status),revision:Number(r.revision),eligible:Number(r.eligible??0)===1});
export const schoolStaffAppointmentRoutes=new Hono();const routes=schoolStaffAppointmentRoutes;
const empty={ready:false,enabled:false,appointments:[]};
routes.get("/schools/:schoolId/staff-appointments",requireAuth,async c=>{
 if(!await staffReady())return c.json(empty);
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub;if(!await owner(school,actor))return denied(c);
 const {policy}=await readPolicy();
 const r=await db.execute({sql:`SELECT m.*,s.name AS school_name,(${appointmentCurrentSQL("m")}) AS eligible FROM school_staff_appointments m JOIN edu_schools s ON s.id=m.school_id WHERE m.school_id=? AND m.environment='sandbox' AND m.role IN ('registrar','bursar','academic_coordinator','examiner') AND s.owner_id=? AND m.owner_id=s.owner_id ORDER BY m.changed_at DESC,m.id LIMIT 500`,args:[school,actor]});
 return c.json({ready:true,enabled:policy.allowStaffDesks===true,appointments:r.rows.map(shape)});
});
routes.post("/schools/:schoolId/staff-appointments",requireAuth,async c=>{
 if(!await staffReady())return unavailable(c);
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub;if(!await owner(school,actor))return denied(c);
 const p=z.object({accountId:id,role:z.enum(["registrar","bursar","academic_coordinator","examiner"])}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 if(p.data.accountId===actor)return conflict(c,"The school owner already holds ownership authority.");
 const mid=newId("sfa");
 const w=await db.execute({sql:`INSERT OR IGNORE INTO school_staff_appointments(id,school_id,environment,owner_id,account_id,role,status,changed_by)
 SELECT ?,s.id,'sandbox',s.owner_id,u.id,?,'invited',? FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment='sandbox' JOIN users u ON u.id=?
 WHERE s.id=? AND s.owner_id=? AND s.status='active' AND s.kind!='independent_tutor' AND p.status='pilot_approved' AND ${staffVerifiedUserSQL("u")} AND ${staffPolicySQL}
 AND ${noAcademicConflict("s.id","u.id","?")}`,args:[mid,p.data.role,actor,p.data.accountId,school,actor,p.data.role]});
 if(w.rowsAffected!==1)return conflict(c,"The staff appointment is disabled, already exists, or conflicts with an academic account.");
 return c.json({ok:true,id:mid},201);
});
routes.get("/school-staff/me",requireAuth,async c=>{
 if(!await staffReady())return c.json(empty);
 const actor=c.get("user").sub,{policy}=await readPolicy();
 if(!policy.allowStaffDesks)return c.json({ready:true,enabled:false,appointments:[]});
 const r=await db.execute({sql:`SELECT m.*,s.name AS school_name,1 AS eligible FROM school_staff_appointments m JOIN edu_schools s ON s.id=m.school_id WHERE m.account_id=? AND m.role IN ('registrar','bursar','academic_coordinator','examiner') AND m.status!='revoked' AND ${appointmentCurrentSQL("m")} ORDER BY s.name,m.id LIMIT 500`,args:[actor]});
 return c.json({ready:true,enabled:true,appointments:r.rows.map(shape)});
});
routes.post("/school-staff/me/:appointmentId/accept",requireAuth,async c=>{
 if(!await staffReady())return unavailable(c);const actor=c.get("user").sub,mid=c.req.param("appointmentId")??"";
 const p=z.object({revision:rev}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const w=await db.execute({sql:`UPDATE school_staff_appointments AS m SET status='accepted',revision=revision+1,changed_by=?,changed_at=datetime('now') WHERE m.id=? AND m.account_id=? AND m.role IN ('registrar','bursar','academic_coordinator','examiner') AND m.status='invited' AND m.revision=? AND ${appointmentCurrentSQL("m")}`,args:[actor,mid,actor,p.data.revision]});
 return w.rowsAffected===1?c.json({ok:true}):conflict(c);
});
routes.post("/schools/:schoolId/staff-appointments/:appointmentId/review",requireAuth,async c=>{
 if(!await staffReady())return unavailable(c);
 const school=c.req.param("schoolId")??"",mid=c.req.param("appointmentId")??"",actor=c.get("user").sub;if(!await owner(school,actor))return denied(c);
 const p=z.object({revision:rev,status:z.enum(["verified","revoked"]),identityConfirmed:z.boolean()}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 if(p.data.status==="verified"&&!p.data.identityConfirmed)return conflict(c,"Confirm the accepted identity and staff appointment independently.");
 const w=await db.execute({sql:`UPDATE school_staff_appointments AS m SET status=?,revision=revision+1,changed_by=?,changed_at=datetime('now') WHERE m.id=? AND m.school_id=? AND m.owner_id=? AND m.role IN ('registrar','bursar','academic_coordinator','examiner') AND m.environment='sandbox' AND m.revision=? AND ${ownerSQL} AND ((?='verified' AND m.status='accepted' AND ${appointmentCurrentSQL("m")}) OR (?='revoked' AND m.status!='revoked'))`,args:[p.data.status,actor,mid,school,actor,p.data.revision,school,actor,p.data.status,p.data.status]});
 return w.rowsAffected===1?c.json({ok:true}):conflict(c);
});
