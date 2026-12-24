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
