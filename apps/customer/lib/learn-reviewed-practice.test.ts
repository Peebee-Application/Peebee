import test from "node:test";
import assert from "node:assert/strict";
import {createEducationSimulation} from "./practice/education";

test("Practice Quick Learn sponge cake uses the reviewed pack, no network or paid entitlement",async()=>{
 const practice=createEducationSimulation();
 const request=(path:string,method="GET",body:Record<string,unknown>={})=>practice(new URL(path,"https://practice.invalid"),method,body)!;
 const input={topic:"How do I bake a sponge cake?",learnerMode:"quick",language:"English",requestKey:"practice-cake-replay-001"};
 const response=request("/v1/learn/courses/generate","POST",input);
 assert.equal(response.status,200);const created=await response.json() as any;
 assert.equal(created.course.llmProviderUsed,"reviewed-pack");assert.equal(created.course.priceAmount,0);
 const repeated=await request("/v1/learn/courses/generate","POST",input).json() as any;
 assert.equal(repeated.courseId,created.courseId);assert.equal(repeated.replay,true);
 assert.equal((await request(`/v1/learn/generation-requests/${input.requestKey}`).json() as any).courseId,created.courseId);
 assert.equal(request("/v1/learn/courses/generate","POST",{...input,topic:"other topic"}).status,409);
 const read=await request(`/v1/learn/courses/${created.courseId}`).json() as any;
 assert.equal(read.course.modules.length,3);
 const material=JSON.stringify(read.course.modules);
 assert.ok(material.includes("200 g self-raising flour")&&material.includes("170°C fan")&&material.includes("wet batter"));
 assert.equal(request("/v1/learn/deep-pass/purchase","POST",{}).status,403);
});

test("Practice history uses the reviewed learning route with the factual references and no network",async()=>{
 const practice=createEducationSimulation();
 const request=(path:string,method="GET",body:Record<string,unknown>={})=>practice(new URL(path,"https://practice.invalid"),method,body)!;
 const created=await request("/v1/learn/courses/generate","POST",{topic:"French Revolution and Napoleon",learnerMode:"quick",language:"English",requestKey:"practice-french-history-test"}).json() as any;
 assert.equal(created.course.llmProviderUsed,"reviewed-pack");
 const course=(await request(`/v1/learn/courses/${created.courseId}`).json() as any).course;
 const content=JSON.stringify(course.modules);
 for(const text of ["1789","1792","1799","1804","1815","Waterloo","assemblee-nationale.fr","napoleon.org"])assert.ok(content.includes(text),text);
 assert.equal(course.finalExam.title,"Optional course review");
 assert.equal(course.priceAmount,0);
});

test("Practice Deep physics uses a representative reviewed preview, retaining quota and no paid access",async()=>{
 const practice=createEducationSimulation();const request=(path:string,method="GET",body:Record<string,unknown>={})=>practice(new URL(path,"https://practice.invalid"),method,body)!;
 const input={topic:"Physics exam revision",learnerMode:"deep_trial",language:"English",curriculum:"Uganda UCE S4 Physics",priorKnowledge:"Already studied the basics",requestKey:"practice-physics-preview-1"};
 const res=request("/v1/learn/courses/generate","POST",input),d=await res.json() as any;assert.equal(res.status,200);assert.equal(d.course.llmProviderUsed,"reviewed-pack");
 const course=(await request(`/v1/learn/courses/${d.courseId}`).json() as any).course;
 assert.match(course.description,/focused preview/);assert.match(course.modules[0].title,/Test your current understanding/);
 assert.ok(JSON.stringify(course.modules).includes("Illustrative example"));
 assert.equal(request("/v1/learn/courses/generate","POST",{...input,requestKey:"practice-physics-preview-2"}).status,429);
 assert.equal(request("/v1/learn/deep-pass/purchase","POST",{}).status,403);
});

test("Practice learners cannot masquerade as providers to add original media captions",async()=>{
 const practice=createEducationSimulation();const request=(path:string,method="GET",body:Record<string,unknown>={})=>practice(new URL(path,"https://practice.invalid"),method,body)!;
 const d=await request("/v1/learn/courses/generate","POST",{topic:"Cooking",learnerMode:"quick",originMode:"provider"}).json() as any;
 const detail=(await request(`/v1/learn/courses/${d.courseId}`).json() as any).course;
 const lessonId=detail.modules[0].lessons[0].id;
 assert.equal(request(`/v1/learn/studio/courses/${d.courseId}/assets`,"POST",{lessonId,kind:"video",rightsConfirmed:true,mimeType:"video/mp4",dataBase64:"AAAA"}).status,403);
 assert.equal(request(`/v1/learn/studio/courses/${d.courseId}/lessons/${lessonId}/assets/fake/accessibility`,"PATCH",{expectedRevision:1,transcript:"Private",captionsVtt:"",captionLanguage:"en"}).status,404);
});

test("Practice refuses large originals without making an actual storage request",async()=>{
 const practice=createEducationSimulation();const request=(path:string,method="GET",body:Record<string,unknown>={})=>practice(new URL(path,"https://practice.invalid"),method,body)!;
 const d=await request("/v1/learn/courses/generate","POST",{topic:"Cooking",learnerMode:"quick"}).json() as any;
 const root=`/v1/learn/studio/courses/${d.courseId}/resumable-assets`;
 const config=await request(root+"/config").json() as any;
 assert.equal(config.enabled,false);assert.equal(config.maxBytes,9_000_000);
 assert.equal(request(root,"POST",{bytes:10_000_000,rightsConfirmed:true}).status,403);
 assert.equal(request(root+"/fake/parts/1","PUT",{}).status,403);
});

test("Practice accepts an explicitly qualified S4 physics topic and generic NCDC curriculum",async()=>{
 const practice=createEducationSimulation();const request=(path:string,method="GET",body:Record<string,unknown>={})=>practice(new URL(path,"https://practice.invalid"),method,body)!;
 const input={topic:"S4 physics voltage and resistance",learnerMode:"deep_trial",language:"English",curriculum:"Uganda NCDC S4",priorKnowledge:"I know the definition of voltage but struggle with calculations.",studyTime:"25 minutes",requestKey:"practice-s4-physics-ui-regression"};
 const res=request("/v1/learn/courses/generate","POST",input),d=await res.json() as any;
 assert.equal(res.status,200);assert.equal(d.course.llmProviderUsed,"reviewed-pack");
 const course=(await request(`/v1/learn/courses/${d.courseId}`).json() as any).course;
 assert.equal(course.category,"Physics");assert.match(course.description,/focused preview/);
 const material=JSON.stringify(course.modules);
 for(const expected of ["20 Ω","page=48","Illustrative example"])assert.ok(material.includes(expected),expected);
});
