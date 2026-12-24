import test from "node:test";
import assert from "node:assert/strict";
import {editStudioBlocks} from "@peebee/shared/learn-studio-block-operations";
import type {CourseData,CourseSlideV2} from "@peebee/shared";
import {stageDraftSchema} from "./stage-draft-schema.js";

const block=(id:string,lessonId="lesson-a"):CourseSlideV2=>({id,lessonId,template:"pointers_grid",tag:"LESSON",title:id,subtitle:"Explanation",captions:[],audioScript:"",audioUrl:"https://example.org/audio"});
const course:CourseData={id:"course",title:"Course",subtitle:"Description",depth:"Standard",domain:"General",stages:[
 {stageNumber:1,moduleNumber:1,moduleTitle:"Module",title:"Lesson",shortTitle:"Lesson",slides:[block("a"),block("b"),block("c","lesson-b")]},
 {stageNumber:2,moduleNumber:1,moduleTitle:"Module",title:"Exam",shortTitle:"Exam",assessmentWeight:60,slides:[block("exam")]}
]};
test("Provider visual block edits preserve stable identity and unrelated lessons; formal assessments remain separate",()=>{
 const moved=editStudioBlocks(course,1,{type:"move",from:"a",to:"b"})!;
 assert.deepEqual(moved.course.stages[0].slides.map(s=>s.id),["b","a","c"]);
 const dup=editStudioBlocks(moved.course,1,{type:"duplicate",from:"a",newId:"copy"})!;
 assert.equal(dup.course.stages[0].slides[2].audioUrl,null);
 assert.equal(dup.course.stages[0].slides[2].lessonId,"lesson-a");
 assert.deepEqual(course.stages[0].slides.map(s=>s.id),["a","b","c"]);
 const fresh=editStudioBlocks(dup.course,1,{type:"add",from:"copy",newId:"fresh"})!;
 assert.equal(fresh.course.stages[0].slides[3].id,"fresh");
 const removed=editStudioBlocks(fresh.course,1,{type:"remove",from:"fresh"})!;
 assert.deepEqual(removed.course.stages[0].slides.map(s=>s.id),["b","a","copy","c"]);
 assert.equal(editStudioBlocks(course,1,{type:"move",from:"a",to:"c"}),null);
 assert.equal(editStudioBlocks(course,1,{type:"remove",from:"c"}),null);
 assert.equal(editStudioBlocks(course,2,{type:"remove",from:"exam"}),null);
 assert.equal(stageDraftSchema.safeParse(removed.course.stages).success,true);
 assert.equal(stageDraftSchema.safeParse([course.stages[0],{...course.stages[1],slides:[block("a")]}]).success,false);
 assert.equal(stageDraftSchema.safeParse([{...course.stages[0],slides:[{...block("bad-checks"),checklist:[{id:"x",text:"one"},{id:"x",text:"two"}]}]}]).success,false);
 assert.equal(stageDraftSchema.safeParse([{...course.stages[0],slides:[{...block("bad"),template:"arbitrary_html"}]}]).success,false);
 assert.equal(stageDraftSchema.safeParse([{...course.stages[0],slides:[{...block("bad"),audioUrl:"javascript:alert(1)"}]}]).success,false);
 const raster="data:image/webp;base64,"+Buffer.from("RIFF1234WEBPVP8 12345678").toString("base64");
 const img={kind:"upload",url:raster,alt:"Original creator image",rightsConfirmed:true};
 assert.equal(stageDraftSchema.safeParse([{...course.stages[0],slides:[{...block("raster"),media:img}]}]).success,true);
 assert.equal(stageDraftSchema.safeParse([{...course.stages[0],slides:[{...block("raster"),media:{...img,rightsConfirmed:false}}]}]).success,false);
 assert.equal(stageDraftSchema.safeParse([{...course.stages[0],slides:[{...block("raster"),media:{...img,url:"data:image/svg+xml;base64,PHN2Zz4="}}]}]).success,false);
});
