import {Hono,type Context} from "hono";
import {z} from "zod";
import {requireAuth} from "../auth/middleware.js";

import {getSchoolEnvironment,createSchoolDb,getOperationalSchoolEnvironment} from "./live-authorization.js";
const db=createSchoolDb(["sprouts","foundations","academy","campus"]);
import {inPractice} from "../db/practice-context.js";
import {hasTable} from "../lib/schema.js";
import {getPlatformEnvironment} from "../lib/settings.js";
import {newId} from "../lib/ids.js";
import {academicAccountCurrentSQL} from "./academic-account-roles.js";
import {readPolicy} from "./subscription-routes.js";
import {SCHOOL_LESSON_TEMPLATES,type SchoolLessonStage,type SchoolLessonView} from "@peebee/shared";
const ready=async()=>Boolean(await getOperationalSchoolEnvironment())&&(await Promise.all(["school_session_lesson_plans","school_session_lesson_versions","school_session_lesson_responses","school_session_lesson_audit","school_academic_account_roles","school_academic_sessions","school_academic_cohort_members","school_academic_admissions"].map(hasTable))).every(Boolean);
const enabledSQL=`COALESCE((SELECT CASE WHEN json_valid(value) THEN json_extract(value,'$.allowSchoolLessonWorkspace') ELSE 0 END FROM settings WHERE key='school_subscription_sandbox_policy'),0)=1 AND (SELECT value FROM settings WHERE key='platform_environment')='sandbox'`;
const scope=`x.environment='sandbox' AND x.status='scheduled' AND x.kind IN ('lesson','practical','activity') AND x.stage IN ('foundations','academy','compass')`;
const owner=`EXISTS(SELECT 1 FROM edu_schools s JOIN school_pilot_profiles p ON p.school_id=s.id AND p.environment='sandbox' WHERE s.id=x.school_id AND s.owner_id=? AND s.status='active' AND s.kind!='independent_tutor' AND p.status='pilot_approved' AND instr(','||p.stages||',',','||x.stage||',')>0)`;
const teacher=`m.role='teacher' AND m.status='verified' AND m.school_id=x.school_id AND m.class_id=x.class_id AND ${academicAccountCurrentSQL}`;
const teaches=`EXISTS(SELECT 1 FROM school_academic_account_roles m WHERE m.account_id=? AND ${teacher})`;
const pupil=`m.role='student' AND m.status='verified' AND m.school_id=x.school_id AND ${academicAccountCurrentSQL} AND EXISTS(SELECT 1 FROM json_each(x.roster_json) j JOIN school_academic_cohort_members n ON n.admission_id=m.admission_id AND n.school_id=m.school_id AND n.environment=m.environment AND n.class_id=x.class_id AND n.cohort_id=json_extract(j.value,'$.cohortId') AND n.status='active' WHERE json_extract(j.value,'$.admissionId')=m.admission_id)`;
const student=`EXISTS(SELECT 1 FROM school_academic_account_roles m WHERE m.account_id=? AND ${pupil})`;
const currentDraft=`q.school_id=x.school_id AND q.environment=x.environment AND q.session_revision=x.revision AND EXISTS(SELECT 1 FROM school_academic_account_roles m WHERE m.id=q.teacher_role_id AND m.revision=q.teacher_role_revision AND m.owner_id=q.owner_id AND ${teacher})`;
const publication=`v.session_id=x.id AND v.school_id=x.school_id AND v.environment=x.environment AND v.version=q.active_version AND v.session_revision=x.revision AND EXISTS(SELECT 1 FROM edu_schools s WHERE s.id=x.school_id AND s.owner_id=v.owner_id AND s.status='active')`;
const empty:SchoolLessonView={ready:false,enabled:false,owner:false,teacher:false,student:false,stage:null,draft:null,published:null,responses:[],ownResponse:null};
const denied=(c:Context)=>c.json({error:"not_found",message:"School lesson unavailable to this account."},404);
const conflict=(c:Context,message="School, session, lesson or current authority changed. Refresh and review.")=>c.json({error:"lesson_workspace_changed",message},409);
const invalid=(c:Context)=>c.json({error:"invalid_body",message:"Check the stage-specific lesson text and revision."},400);
const requiredText=(max:number)=>z.string().trim().min(1).max(max);
const optionalText=(max:number)=>z.string().trim().max(max);
const draft=z.object({template:z.enum(["guided_activity","reading_story","practice_sheet","concept","worked_example","practical_plan","revision","seminar","case_study","research_prompt"]),title:requiredText(120),objective:requiredText(800),explanation:requiredText(8000),activity:requiredText(4000),homePractice:optionalText(4000),sourceReference:optionalText(1000),teacherNotes:optionalText(2000)}).strict();
const revision=z.number().int().min(0);
const id=z.string().min(1).max(160);
const shape=(r:Record<string,unknown>,staff=false)=>({id:String(r.id),revision:Number(r.revision),response:String(r.response),feedback:r.feedback==null?null:String(r.feedback),createdAt:String(r.created_at),...(staff?{learnerRef:String(r.learner_ref)}:{})});
export const schoolSessionLessonRoutes=new Hono();const routes=schoolSessionLessonRoutes;
routes.get("/academic/sessions/:sessionId/lesson-workspace",requireAuth,async c=>{
 if(!await ready())return c.json(empty);
 const {policy}=await readPolicy();if(!policy.allowSchoolLessonWorkspace)return c.json({...empty,ready:true});
 const sid=c.req.param("sessionId")??"",actor=c.get("user").sub;
 const a=(await db.execute({sql:`SELECT x.stage,(${owner}) AS owner,(${teaches}) AS teacher,(${student}) AS student,q.revision,q.status,q.draft_json,v.version,v.content_json,v.published_at
 FROM school_academic_sessions x LEFT JOIN school_session_lesson_plans q ON q.session_id=x.id AND q.school_id=x.school_id AND q.environment=x.environment LEFT JOIN school_session_lesson_versions v ON ${publication}
 WHERE x.id=? AND ${scope} AND ${enabledSQL}`,args:[actor,actor,actor,sid]})).rows[0];
 if(!a||(!Number(a.owner)&&!Number(a.teacher)&&!Number(a.student)))return denied(c);
 const owns=Number(a.owner)===1,teaching=Number(a.teacher)===1,learning=Number(a.student)===1;
 const result:SchoolLessonView={ready:true,enabled:true,owner:owns,teacher:teaching,student:learning,stage:a.stage as SchoolLessonStage,draft:owns||teaching?a.draft_json?{revision:Number(a.revision),status:a.status as NonNullable<SchoolLessonView["draft"]>["status"],content:JSON.parse(String(a.draft_json))}:null:null,published:a.version==null?null:{version:Number(a.version),content:JSON.parse(String(a.content_json)),publishedAt:String(a.published_at)},responses:[],ownResponse:null};
 if(a.version!=null){
 const joined=`FROM school_session_lesson_responses b JOIN school_academic_sessions x ON x.id=b.session_id AND x.school_id=b.school_id AND x.environment=b.environment JOIN school_session_lesson_plans q ON q.session_id=x.id JOIN school_session_lesson_versions v ON ${publication} AND v.version=b.version JOIN school_academic_account_roles m ON m.id=b.student_role_id AND m.revision=b.student_role_revision AND m.admission_id=b.admission_id JOIN school_academic_admissions ar ON ar.id=b.admission_id WHERE x.id=? AND ${scope} AND ${enabledSQL} AND ${pupil}`;
 if(teaching){const rows=await db.execute({sql:`SELECT b.*,ar.learner_ref ${joined} AND ${teaches} ORDER BY ar.learner_ref LIMIT 1000`,args:[sid,actor]});result.responses=rows.rows.map(r=>shape(r,true));}
 if(learning){const r=(await db.execute({sql:`SELECT b.* ${joined} AND m.account_id=? LIMIT 1`,args:[sid,actor]})).rows[0];if(r)result.ownResponse=shape(r);}
 }
 return c.json(result);
});
routes.post("/academic/sessions/:sessionId/lesson-workspace/draft",requireAuth,async c=>{
 if(!await ready())return conflict(c);const sid=c.req.param("sessionId")??"",actor=c.get("user").sub,p=z.object({revision,content:draft}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const s=(await db.execute({sql:`SELECT x.stage FROM school_academic_sessions x WHERE x.id=? AND ${scope} AND ${teaches} AND ${enabledSQL}`,args:[sid,actor]})).rows[0];if(!s)return denied(c);
 if(!(SCHOOL_LESSON_TEMPLATES[s.stage as SchoolLessonStage] as readonly string[]).includes(p.data.content.template))return invalid(c);
 const w=await db.execute({sql:`INSERT INTO school_session_lesson_plans(session_id,school_id,environment,session_revision,owner_id,teacher_role_id,teacher_role_revision,draft_json,status,revision,changed_by)
 SELECT x.id,x.school_id,x.environment,x.revision,m.owner_id,m.id,m.revision,?,'draft',1,? FROM school_academic_sessions x JOIN school_academic_account_roles m ON m.account_id=? AND ${teacher} WHERE x.id=? AND x.stage=? AND ${scope} AND ${enabledSQL} AND (?=0 OR EXISTS(SELECT 1 FROM school_session_lesson_plans q WHERE q.session_id=x.id AND q.revision=?))
 ON CONFLICT(session_id) DO UPDATE SET session_revision=excluded.session_revision,owner_id=excluded.owner_id,teacher_role_id=excluded.teacher_role_id,teacher_role_revision=excluded.teacher_role_revision,draft_json=excluded.draft_json,status='draft',revision=school_session_lesson_plans.revision+1,changed_by=excluded.changed_by,changed_at=datetime('now')
 WHERE school_session_lesson_plans.revision=? AND school_session_lesson_plans.status!='submitted'`,args:[JSON.stringify(p.data.content),actor,actor,sid,String(s.stage),p.data.revision,p.data.revision,p.data.revision]});
 return w.rowsAffected===1?c.json({ok:true}):conflict(c);
});
routes.post("/academic/sessions/:sessionId/lesson-workspace/submit",requireAuth,async c=>{
 if(!await ready())return conflict(c);const sid=c.req.param("sessionId")??"",actor=c.get("user").sub,p=z.object({revision:revision.min(1)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const w=await db.execute({sql:`UPDATE school_session_lesson_plans AS q SET status='submitted',revision=revision+1,changed_by=?,changed_at=datetime('now') WHERE q.session_id=? AND q.status='draft' AND q.revision=? AND EXISTS(SELECT 1 FROM school_academic_sessions x WHERE x.id=q.session_id AND ${scope} AND ${enabledSQL} AND ${currentDraft} AND EXISTS(SELECT 1 FROM school_academic_account_roles m WHERE m.id=q.teacher_role_id AND m.account_id=?))`,args:[actor,sid,p.data.revision,actor]});
 return w.rowsAffected===1?c.json({ok:true}):conflict(c);
});
routes.post("/academic/sessions/:sessionId/lesson-workspace/review",requireAuth,async c=>{
 if(!await ready())return conflict(c);const sid=c.req.param("sessionId")??"",actor=c.get("user").sub,p=z.object({revision:revision.min(1),decision:z.enum(["publish","reject","withdraw"])}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const d=p.data.decision;
 const w=await db.execute({sql:`UPDATE school_session_lesson_plans AS q SET status=?,active_version=CASE WHEN ?='publish' THEN revision+1 WHEN ?='withdraw' THEN NULL ELSE active_version END,revision=revision+1,changed_by=?,changed_at=datetime('now') WHERE q.session_id=? AND q.revision=? AND EXISTS(SELECT 1 FROM school_academic_sessions x WHERE x.id=q.session_id AND ${scope} AND ${enabledSQL} AND ${owner} AND ((?='withdraw' AND q.active_version IS NOT NULL) OR (?='reject' AND q.status='submitted') OR (?='publish' AND q.status='submitted' AND q.changed_by!=? AND ${currentDraft})))`,args:[d==="publish"?"published":d==="reject"?"rejected":"withdrawn",d,d,actor,sid,p.data.revision,actor,d,d,d,actor]});
 return w.rowsAffected===1?c.json({ok:true}):conflict(c);
});
routes.post("/academic/sessions/:sessionId/lesson-workspace/respond",requireAuth,async c=>{
 if(!await ready())return conflict(c);const sid=c.req.param("sessionId")??"",actor=c.get("user").sub,p=z.object({version:revision.min(1),response:requiredText(4000)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const w=await db.execute({sql:`INSERT OR IGNORE INTO school_session_lesson_responses(id,session_id,school_id,environment,version,admission_id,student_role_id,student_role_revision,response)
 SELECT ?,x.id,x.school_id,x.environment,v.version,m.admission_id,m.id,m.revision,? FROM school_academic_sessions x JOIN school_session_lesson_plans q ON q.session_id=x.id JOIN school_session_lesson_versions v ON ${publication} JOIN school_academic_account_roles m ON m.account_id=? AND ${pupil} WHERE x.id=? AND v.version=? AND ${scope} AND ${enabledSQL}`,args:[newId("slr"),p.data.response,actor,sid,p.data.version]});
 if(w.rowsAffected!==1){
  const prior=(await db.execute({sql:`SELECT b.id FROM school_session_lesson_responses b JOIN school_academic_sessions x ON x.id=b.session_id AND x.school_id=b.school_id AND x.environment=b.environment JOIN school_session_lesson_plans q ON q.session_id=x.id JOIN school_session_lesson_versions v ON ${publication} AND v.version=b.version JOIN school_academic_account_roles m ON m.id=b.student_role_id AND m.revision=b.student_role_revision AND m.admission_id=b.admission_id WHERE x.id=? AND v.version=? AND b.response=? AND m.account_id=? AND ${scope} AND ${enabledSQL} AND ${pupil}`,args:[sid,p.data.version,p.data.response,actor]})).rows[0];
  if(prior)return c.json({ok:true});
  return conflict(c,"This lesson response was already submitted, or the published version/roster changed.");
 }
 return c.json({ok:true},201);
});
routes.post("/academic/sessions/:sessionId/lesson-workspace/responses/:responseId/feedback",requireAuth,async c=>{
 if(!await ready())return conflict(c);const sid=c.req.param("sessionId")??"",rid=c.req.param("responseId")??"",actor=c.get("user").sub,p=z.object({revision:revision.min(1),feedback:requiredText(4000)}).strict().safeParse(await c.req.json().catch(()=>null));if(!p.success)return invalid(c);
 const w=await db.execute({sql:`UPDATE school_session_lesson_responses AS b SET feedback=?,feedback_by=?,revision=revision+1 WHERE b.id=? AND b.session_id=? AND b.environment='sandbox' AND b.revision=? AND b.feedback IS NULL AND EXISTS(SELECT 1 FROM school_academic_sessions x JOIN school_session_lesson_plans q ON q.session_id=x.id JOIN school_session_lesson_versions v ON ${publication} AND v.version=b.version JOIN school_academic_account_roles m ON m.id=b.student_role_id AND m.revision=b.student_role_revision AND m.admission_id=b.admission_id WHERE x.id=b.session_id AND x.school_id=b.school_id AND x.environment=b.environment AND ${scope} AND ${enabledSQL} AND ${pupil} AND ${teaches})`,args:[p.data.feedback,actor,rid,sid,p.data.revision,actor]});
 return w.rowsAffected===1?c.json({ok:true}):conflict(c);
});
