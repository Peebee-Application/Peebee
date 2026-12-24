import { Hono } from "hono";
import { z } from "zod";
import { db } from "../db/client.js";
import { hasColumn,hasTable } from "../lib/schema.js";
import { getOptions } from "../lib/option-settings.js";
import { consume } from "../lib/ratelimit.js";
import { getCourseDetail,LearnStudioError,oneRow } from "./service.js";
import { buildStudyPlan,groundedReview,studyBlocks,studyRevision,visibleStudyLessons } from "./study-plan.js";
import { activeDeepPass, getDeepPassSettings } from "./deep-pass.js";
import { generateGroundedTutorReply } from "./ai/text-provider.js";

export const studyRoutes=new Hono();
const syncReady=async()=>await hasTable("learn_study_resume")&&await hasTable("learn_study_notes");
const optionKeys=["learn_studio_tutor_enabled","learn_studio_tutor_requests_per_day","learn_studio_tutor_global_per_day","learn_studio_tutor_model"];
async function tutorPreviewEligible(courseId:string,userId:string,owner:boolean,origin:string|undefined,minors:boolean|undefined){
  if(!owner||origin!=="explorer"||minors||!(await hasColumn("learn_generation_jobs","job_payload_json")))return false;
  const job=await oneRow("SELECT job_payload_json FROM learn_generation_jobs WHERE course_id=? AND user_id=? ORDER BY created_at DESC LIMIT 1",[courseId,userId]).catch(()=>null);
  try{
    const mode=JSON.parse(String(job?.job_payload_json??"{}")).learnerMode;
    return mode==="deep_trial"||(mode==="deep_paid"&&(await getDeepPassSettings()).enabled&&!!(await activeDeepPass(userId)));
  }catch{return false;}
}
async function authorized(courseId:string,userId:string,role:string){
  const course=await getCourseDetail(courseId,userId,false,role);
  if(!course.hasAccess)throw new LearnStudioError(403,"access_required","Enroll or purchase this course to use its study companion.");
  return course;
}

studyRoutes.get("/courses/:id/study-plan",async c=>{
  const user=c.get("user"),course=await authorized(c.req.param("id"),user.sub,user.role);
  const plan=buildStudyPlan(course),storageReady=await syncReady();
  const [opts,eligible]=await Promise.all([getOptions(optionKeys),tutorPreviewEligible(course.id,user.sub,course.isOwner,course.originMode,course.allowsMinors)]);
  let resume:null|{lessonId:string;blockId:string;updatedAt:string}=null;
  let notes:{lessonId:string;note:string;revision:number;updatedAt:string}[]=[];
  if(storageReady){
    const row=await oneRow("SELECT * FROM learn_study_resume WHERE user_id=? AND course_id=?",[user.sub,course.id]);
    if(row&&Number(row.course_revision)===plan.revision&&plan.lessons.some(l=>l.lessonId===row.lesson_id&&l.blocks.some(b=>b.id===row.block_id))){
      resume={lessonId:String(row.lesson_id),blockId:String(row.block_id),updatedAt:String(row.updated_at)};
    }
    const res=await db.execute({sql:"SELECT lesson_id,note,course_revision,updated_at FROM learn_study_notes WHERE user_id=? AND course_id=?",args:[user.sub,course.id]});
    notes=res.rows.filter(r=>plan.lessons.some(l=>l.lessonId===r.lesson_id)).map(r=>({lessonId:String(r.lesson_id),note:String(r.note),revision:Number(r.course_revision),updatedAt:String(r.updated_at)}));
  }
  c.header("Cache-Control","private, no-store");
  return c.json({...plan,storageReady,resume,notes,aiTutorAvailable:!!opts.learn_studio_tutor_enabled&&eligible&&Number(opts.learn_studio_tutor_requests_per_day)>0&&Number(opts.learn_studio_tutor_global_per_day)>0});
});

studyRoutes.put("/courses/:id/study-resume",async c=>{
  const user=c.get("user"),course=await authorized(c.req.param("id"),user.sub,user.role);
  if(!(await syncReady()))throw new LearnStudioError(503,"study_sync_pending","Synced bookmarks are not enabled yet.");
  const parsed=z.object({lessonId:z.string().max(100),blockId:z.string().max(140),revision:z.number().int().positive()}).safeParse(await c.req.json().catch(()=>null));
  if(!parsed.success)return c.json({error:"invalid_bookmark",message:"Select a valid lesson block."},400);
  const data=parsed.data;
  if(studyRevision(course)!==data.revision||!visibleStudyLessons(course).some(({lesson:l})=>l.id===data.lessonId&&studyBlocks(l).some(b=>b.id===data.blockId)))return c.json({error:"study_revision_changed",message:"Refresh the lesson before saving your place."},409);
  await db.execute({sql:`INSERT INTO learn_study_resume(user_id,course_id,lesson_id,block_id,course_revision) VALUES(?,?,?,?,?)
    ON CONFLICT(user_id,course_id) DO UPDATE SET lesson_id=excluded.lesson_id,block_id=excluded.block_id,course_revision=excluded.course_revision,updated_at=datetime('now')`,args:[user.sub,course.id,data.lessonId,data.blockId,data.revision]});
  return c.json({ok:true});
});

studyRoutes.put("/courses/:id/study-notes/:lessonId",async c=>{
  const user=c.get("user"),course=await authorized(c.req.param("id"),user.sub,user.role);
  if(!(await syncReady()))throw new LearnStudioError(503,"study_sync_pending","Private synced notes are not enabled yet.");
  const lessonId=c.req.param("lessonId");
  const parsed=z.object({note:z.string().trim().max(2000),revision:z.number().int().positive()}).safeParse(await c.req.json().catch(()=>null));
  if(!parsed.success)return c.json({error:"invalid_note",message:"Notes can contain up to 2,000 characters."},400);
  if(studyRevision(course)!==parsed.data.revision||!visibleStudyLessons(course).some(({lesson:l})=>l.id===lessonId))return c.json({error:"study_revision_changed",message:"Refresh the lesson before saving your note."},409);
  if(!parsed.data.note)await db.execute({sql:"DELETE FROM learn_study_notes WHERE user_id=? AND course_id=? AND lesson_id=?",args:[user.sub,course.id,lessonId]});
  else await db.execute({sql:`INSERT INTO learn_study_notes(user_id,course_id,lesson_id,note,course_revision) VALUES(?,?,?,?,?)
    ON CONFLICT(user_id,course_id,lesson_id) DO UPDATE SET note=excluded.note,course_revision=excluded.course_revision,updated_at=datetime('now')`,args:[user.sub,course.id,lessonId,parsed.data.note,parsed.data.revision]});
  return c.json({ok:true});
});

studyRoutes.post("/courses/:id/study-tutor",async c=>{
  const user=c.get("user"),course=await authorized(c.req.param("id"),user.sub,user.role);
  const parsed=z.object({lessonId:z.string().max(100),question:z.string().trim().min(3).max(400)}).safeParse(await c.req.json().catch(()=>null));
  if(!parsed.success)return c.json({error:"invalid_question",message:"Ask a short question about a lesson."},400);
  const lesson=visibleStudyLessons(course).find(x=>x.lesson.id===parsed.data.lessonId)?.lesson;
  if(!lesson)throw new LearnStudioError(404,"lesson_not_found","Select an accessible lesson.");
  // Never send private notes, student records or assessment answers to a model.
  const review=groundedReview(lesson,parsed.data.question);
  const opts=await getOptions(optionKeys);
  const budget=Math.max(0,Math.min(20,Math.floor(Number(opts.learn_studio_tutor_requests_per_day)||0)));
  const globalBudget=Math.max(0,Math.min(1000,Math.floor(Number(opts.learn_studio_tutor_global_per_day)||0)));
  const eligible=globalBudget>0&&!user.practice&&!!opts.learn_studio_tutor_enabled&&budget>0&&!( /@|https?:\/\/|\b(?:\+?\d[\s()-]*){8,}\b/.test(parsed.data.question))&&await tutorPreviewEligible(course.id,user.sub,course.isOwner,course.originMode,course.allowsMinors);
  if(eligible){
    const quota=await consume(`learn-study-tutor:${user.sub}`,budget,86400);
    if(quota.allowed&&(await consume("learn-study-tutor:global",globalBudget,86400)).allowed)try{
      const blocks=studyBlocks(lesson).slice(0,8);
      const result=await generateGroundedTutorReply({provider:String(opts.learn_studio_tutor_model),question:parsed.data.question,blocks,language:course.language});
      if(result)return c.json({mode:"ai_tutor",answer:result.answer,followUp:result.followUp,sources:blocks.filter(b=>result.sourceIds.includes(b.id))});
    }catch{/* Never retry a potentially billable request or switch providers. */}
  }
  return c.json(review);
});
