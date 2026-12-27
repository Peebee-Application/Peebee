import test from "node:test";
import assert from "node:assert/strict";
import type {LearnStudioCourseDetail} from "@peebee/shared";
import {buildStudyPlan,groundedReview,lessonProgressPct} from "./study-plan.js";

test("practice evidence and revision dates prioritize review without counting locked lessons",()=>{
 const now=Date.parse("2026-12-24T10:00:00Z");
 const lesson=(id:string,completed:boolean,score:number,rating:string,submittedAt:string,locked=false)=>({
  id,title:id,estimatedMinutes:10,isCompleted:completed,isLocked:locked,content:{slides:[{id:id+"-block",heading:"Fractions",bullets:["A denominator counts equal parts."],takeaway:"Compare equal-size parts."}]},
  quiz:{id:"quiz-"+id,latestAttempt:{scorePct:score,rating,submittedAt,weakAreas:rating==="Fail"?["Fractions"]:[]}},
 });
 const course={isOwner:false,publishedRevision:2,reviewedAt:"2026-12-20T10:00:00Z",modules:[{title:"Module",lessons:[
  lesson("old",true,100,"Distinction","2026-12-19T10:00:00Z"),
  lesson("weak",true,30,"Fail","2026-12-22T10:00:00Z"),
  lesson("correct",true,100,"Distinction","2026-12-22T10:00:00Z"),
  lesson("locked",false,25,"Fail","2026-12-24T10:00:00Z",true),
 ]}]} as unknown as LearnStudioCourseDetail;
 const plan=buildStudyPlan(course,now);
 assert.equal(plan.totalLessons,3);
 assert.equal(plan.progressPct,100);
 assert.equal(plan.nextLessonId,"old");
 assert.equal(plan.lessons[0].status,"review_revision");
 assert.equal(plan.lessons[1].status,"needs_review");
 assert.equal(plan.lessons[2].reviewDueAt,"2027-01-05T10:00:00.000Z");
 assert.equal(plan.lessons[2].status,"studied");
 const review=groundedReview(course.modules[0].lessons[0],"Explain denominators");
 assert.equal(review.mode,"lesson_review");
 assert.equal(review.sources.length,0,"no invented answer for unmatched search");
 const matched=groundedReview(course.modules[0].lessons[0],"What is a denominator?");
 assert.equal(matched.sources[0].id,"old-block");
});


test("study progress reserves 100 percent for complete lesson sets",()=>{
 assert.equal(lessonProgressPct(0,0),0);
 assert.equal(lessonProgressPct(0,201),0);
 assert.equal(lessonProgressPct(2,8),25);
 assert.equal(lessonProgressPct(200,201),99);
 assert.equal(lessonProgressPct(201,201),100);
});
