import {Hono,type Context} from "hono";
import {z} from "zod";
import {ACADEMIC_SCHOOL_STAGES,type SchoolCalendarView,type SchoolCalendarIntake} from "@peebee/shared";
import {requireAuth,requireRole} from "../auth/middleware.js";
import {requirePermission} from "../admin/permissions.js";
import {logActivity} from "../admin/activity.js";
import {clientIp} from "../lib/ratelimit.js";

import {getSchoolEnvironment,createSchoolDb,getOperationalSchoolEnvironment} from "./live-authorization.js";
const db=createSchoolDb(["sprouts","foundations","academy","campus"]);
import {inPractice} from "../db/practice-context.js";
import {getPlatformEnvironment} from "../lib/settings.js";
import {hasTable} from "../lib/schema.js";
import {newId} from "../lib/ids.js";
import {staffReady,schoolActorSQL} from "./staff-access.js";
export const calendarSchemaReady=async()=>(await Promise.all(["school_academic_calendar_intakes","school_academic_calendar_policy","school_academic_calendar_audit","school_academic_admissions","school_pilot_profiles"].map(hasTable))).every(Boolean);
const ready=async()=>Boolean(await getOperationalSchoolEnvironment())&&await calendarSchemaReady();
const unavailable=(c:Context)=>c.json({error:"sandbox_only",message:"The academic calendar is not available outside the sandbox pilot."},409);
const denied=(c:Context)=>c.json({error:"not_found",message:"School calendar not available to this account."},404);
const conflict=(c:Context,message="Calendar or school readiness changed. Refresh and review.")=>c.json({error:"calendar_conflict",message},409);
const invalid=(c:Context)=>c.json({error:"invalid_body",message:"Check the academic calendar dates and stage."},400);
const label=z.string().trim().min(1).max(60);
const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s=>{const d=new Date(s+"T00:00:00Z");return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===s;});
const input=z.object({stage:z.enum(ACADEMIC_SCHOOL_STAGES),periodKind:z.enum(["care_cycle","term","semester","custom"]),periodRef:label,intakeLabel:label,periodStart:day,periodEnd:day,applicationOpen:day,applicationClose:day,reportingDate:day}).strict().refine(x=>
 x.periodStart<=x.periodEnd&&x.reportingDate>=x.periodStart&&x.reportingDate<=x.periodEnd&&x.applicationOpen<=x.applicationClose&&x.applicationClose<=x.periodEnd&&
 (x.periodKind==="custom"||(x.stage==="sprouts"?x.periodKind==="care_cycle":x.stage==="compass"?["term","semester"].includes(x.periodKind):x.periodKind==="term")));
const calendarActorSQL=(staff:boolean)=>`EXISTS(SELECT 1 FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment='sandbox' WHERE s.id=? AND EXISTS(SELECT 1 FROM users caller WHERE caller.id=? AND ${schoolActorSQL("s","caller.id",staff,"registrar")}) AND s.status='active' AND s.kind!='independent_tutor' AND p.status='pilot_approved')`;
async function canAccess(school:string,actor:string){return Number((await db.execute({sql:`SELECT ${calendarActorSQL(await staffReady())} AS allowed`,args:[school,actor]})).rows[0]?.allowed)===1;}
const missing=`NOT EXISTS(SELECT 1 FROM school_academic_calendar_intakes i WHERE i.school_id=a.school_id AND i.environment=a.environment AND i.stage=a.stage AND i.intake_label=a.term_label)`;
type Row=Record<string,unknown>;
function shape(r:Row):SchoolCalendarIntake{return {id:String(r.id),stage:r.stage as SchoolCalendarIntake["stage"],periodKind:r.period_kind as SchoolCalendarIntake["periodKind"],periodRef:String(r.period_ref),intakeLabel:String(r.intake_label),periodStart:String(r.period_start),periodEnd:String(r.period_end),applicationOpen:String(r.application_open),applicationClose:String(r.application_close),reportingDate:String(r.reporting_date),status:r.status as SchoolCalendarIntake["status"],revision:Number(r.revision),acceptingApplications:Number(r.accepting)===1,periodEnded:Number(r.period_ended)===1};}
export const emptyCalendar:SchoolCalendarView={ready:false,required:false,policyRevision:0,intakes:[],unmatchedActiveAdmissions:0};
export async function schoolCalendar(school:string):Promise<SchoolCalendarView>{
 if(!await ready())return emptyCalendar;
 const p=(await db.execute({sql:"SELECT required,revision FROM school_academic_calendar_policy WHERE school_id=? AND environment='sandbox'",args:[school]})).rows[0];
 const rows=(await db.execute({sql:"SELECT *, (status='open' AND date('now') BETWEEN application_open AND application_close) AS accepting, (date('now')>period_end) AS period_ended FROM school_academic_calendar_intakes WHERE school_id=? AND environment='sandbox' ORDER BY accepting DESC,period_start DESC,reporting_date,intake_label LIMIT 500",args:[school]})).rows;
 const count=(await db.execute({sql:`SELECT COUNT(*) AS n FROM school_academic_admissions a WHERE a.school_id=? AND a.environment='sandbox' AND a.status IN ('applied','enrolled') AND ${missing}`,args:[school]})).rows[0];
 return {ready:true,required:Number(p?.required??0)===1,policyRevision:Number(p?.revision??0),intakes:rows.map(shape),unmatchedActiveAdmissions:Number(count?.n??0)};
}
export const schoolAcademicCalendarRoutes=new Hono();
const routes=schoolAcademicCalendarRoutes;
routes.get("/schools/:schoolId/academic-calendar",requireAuth,async c=>{
 if(!await ready())return c.json(emptyCalendar);
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub;if(!await canAccess(school,actor))return denied(c);
 const data=await schoolCalendar(school);if(!await canAccess(school,actor))return denied(c);return c.json(data);
});
routes.get("/admin/school-calendars/:schoolId",requireAuth,requireRole("admin"),requirePermission("settings.view"),async c=>{
 if(!await ready())return c.json(emptyCalendar);
 const school=c.req.param("schoolId")??"";
 if(!(await db.execute({sql:"SELECT 1 FROM edu_schools WHERE id=? AND kind!='independent_tutor'",args:[school]})).rows[0])return denied(c);
 return c.json(await schoolCalendar(school));
});
routes.put("/admin/school-calendars/:schoolId",requireAuth,requireRole("admin"),requirePermission("settings.manage"),async c=>{
 if(!await ready()||!await hasTable("school_academic_sessions"))return unavailable(c);
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub;
 const p=z.object({revision:z.number().int().min(0),required:z.boolean()}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const before=await schoolCalendar(school);
 if(before.policyRevision!==p.data.revision)return conflict(c);
 // Existing active admissions must have an exact intake before this policy can be enabled.
 // Future scheduled sessions also must fit every learner's reporting and teaching dates.
 const check=`EXISTS(SELECT 1 FROM edu_schools s JOIN school_pilot_profiles x ON x.school_id=s.id AND x.environment='sandbox' WHERE s.id=? AND s.status='active' AND s.kind!='independent_tutor' AND x.status='pilot_approved')
 AND (?=0 OR (EXISTS(SELECT 1 FROM school_academic_calendar_intakes i WHERE i.school_id=? AND i.environment='sandbox')
 AND NOT EXISTS(SELECT 1 FROM school_academic_admissions a WHERE a.school_id=? AND a.environment='sandbox' AND a.status IN ('applied','enrolled') AND ${missing})
 AND NOT EXISTS(SELECT 1 FROM school_academic_sessions s JOIN json_each(s.roster_json) m
 JOIN school_academic_admissions a ON a.id=json_extract(m.value,'$.admissionId') AND a.school_id=s.school_id AND a.environment=s.environment
 WHERE s.school_id=? AND s.environment='sandbox' AND s.status='scheduled' AND s.ends_at>datetime('now') AND NOT EXISTS(
 SELECT 1 FROM school_academic_calendar_intakes i WHERE i.school_id=a.school_id AND i.environment=a.environment AND i.stage=a.stage AND i.intake_label=a.term_label
 AND date(s.starts_at)>=i.reporting_date AND date(s.ends_at)<=i.period_end))))`;
 const args=[school,p.data.required?1:0,school,school,school];
 const w=p.data.revision===0?await db.execute({sql:`INSERT OR IGNORE INTO school_academic_calendar_policy(school_id,environment,required,revision,changed_by) SELECT ?,'sandbox',?,1,? WHERE ${check}`,args:[school,p.data.required?1:0,actor,...args]}):
 await db.execute({sql:`UPDATE school_academic_calendar_policy SET required=?,revision=revision+1,changed_by=?,changed_at=datetime('now') WHERE school_id=? AND environment='sandbox' AND revision=? AND ${check}`,args:[p.data.required?1:0,actor,school,p.data.revision,...args]});
 if(w.rowsAffected!==1)return conflict(c,"Map current admissions and future timetable sessions into valid calendar intakes before enabling the requirement.");
 const after=await schoolCalendar(school);
 await logActivity({actor:c.get("user"),action:"schools.academic_calendar_policy",entityType:"school",entityId:school,summary:"Updated school sandbox academic calendar requirement",before:{required:before.required,revision:before.policyRevision},after:{required:after.required,revision:after.policyRevision},ip:clientIp(c)});
 return c.json(after);
});
routes.post("/schools/:schoolId/academic-calendar/intakes",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub;if(!await canAccess(school,actor))return denied(c);
 const p=input.safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const a=p.data;
 const w=await db.execute({sql:`INSERT OR IGNORE INTO school_academic_calendar_intakes(id,school_id,environment,stage,period_kind,period_ref,intake_label,period_start,period_end,application_open,application_close,reporting_date,changed_by)
 SELECT ?,?,'sandbox',?,?,?,?,?,?,?,?,?,? WHERE ${calendarActorSQL(await staffReady())}
 AND EXISTS(SELECT 1 FROM school_pilot_profiles p WHERE p.school_id=? AND p.environment='sandbox' AND instr(','||p.stages||',',','||?||',')>0)
 AND NOT EXISTS(SELECT 1 FROM school_academic_calendar_intakes i WHERE i.school_id=? AND i.environment='sandbox' AND i.stage=? AND i.period_ref=? AND (i.period_kind!=? OR i.period_start!=? OR i.period_end!=?))`,
 args:[newId("sci"),school,a.stage,a.periodKind,a.periodRef,a.intakeLabel,a.periodStart,a.periodEnd,a.applicationOpen,a.applicationClose,a.reportingDate,actor,school,actor,school,a.stage,school,a.stage,a.periodRef,a.periodKind,a.periodStart,a.periodEnd]});
 if(!await canAccess(school,actor))return denied(c);
 const row=(await db.execute({sql:"SELECT *, (status='open' AND date('now') BETWEEN application_open AND application_close) AS accepting, (date('now')>period_end) AS period_ended FROM school_academic_calendar_intakes WHERE school_id=? AND environment='sandbox' AND intake_label=?",args:[school,a.intakeLabel]})).rows[0];
 if(!row)return conflict(c,"The period dates or school stage do not match.");
 const i=shape(row);
 if(Object.entries(a).some(([k,v])=>i[k as keyof SchoolCalendarIntake]!==v))return conflict(c,"This intake label already has different dates or terms.");
 return c.json({ok:true,intake:i},w.rowsAffected===1?201:200);
});
routes.post("/schools/:schoolId/academic-calendar/intakes/:intakeId/status",requireAuth,async c=>{
 if(!await ready())return unavailable(c);
 const school=c.req.param("schoolId")??"",actor=c.get("user").sub,i=c.req.param("intakeId")??"";if(!await canAccess(school,actor))return denied(c);
 const p=z.object({revision:z.number().int().min(1),status:z.enum(["open","closed"])}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const w=await db.execute({sql:`UPDATE school_academic_calendar_intakes SET status=?,revision=revision+1,changed_by=?,changed_at=datetime('now') WHERE id=? AND school_id=? AND environment='sandbox' AND revision=? AND status!=? AND ${calendarActorSQL(await staffReady())}`,args:[p.data.status,actor,i,school,p.data.revision,p.data.status,school,actor]});
 if(w.rowsAffected!==1)return conflict(c);
 return c.json({ok:true});
});
