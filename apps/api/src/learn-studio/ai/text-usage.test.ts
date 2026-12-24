import test from "node:test";
import assert from "node:assert/strict";
import {reportedTextUsage} from "./text-usage.js";
import {setAiBinding} from "../../ai/binding.js";
import {SwappableTextProvider,generatedCourseSchema} from "./text-provider.js";
import {addAdmin,addUser,app,freshDatabase} from "../../test-support/db.js";
import {invalidateSettingsCache} from "../../lib/settings.js";
import {matchReviewedQuickPack} from "@peebee/shared/reviewed-quick-packs";
import {summarizeGenerationJobs} from "../benchmark-observability.js";

test("provider token usage is recorded only when a response actually contains valid numbers",()=>{
 assert.deepEqual(reportedTextUsage({usage:{prompt_tokens:42,completion_tokens:15}}),{inputTokens:42,outputTokens:15});
 assert.deepEqual(reportedTextUsage({usageMetadata:{promptTokenCount:33,candidatesTokenCount:12}}),{inputTokens:33,outputTokens:12});
 assert.deepEqual(reportedTextUsage({usage:{input_tokens:7,output_tokens:3}}),{inputTokens:7,outputTokens:3});
 assert.deepEqual(reportedTextUsage({usage:{prompt_tokens:"32",completion_tokens:-1}}),{inputTokens:null,outputTokens:null});
 assert.deepEqual(reportedTextUsage({response:"Private prompt or provider body"}),{inputTokens:null,outputTokens:null});
});

test("synthetic Workers AI objective calls persist only elapsed, actual route and response usage",async t=>{
 const db=await freshDatabase();invalidateSettingsCache();const admin=await addAdmin(db,"telemetry_admin");
 const configured=await app.request("/v1/admin/learning-ai",{method:"PUT",headers:{Authorization:`Bearer ${admin.token}`,"Content-Type":"application/json"},body:JSON.stringify({objectives:{research_outline:{provider:"cf-qwen3-30b-a3b",language:"auto"}},allowOpenSourceFallback:true})});
 assert.equal(configured.status,200);
 const pack=matchReviewedQuickPack("How do I bake a sponge cake?","English")!;
 let calls=0;
 setAiBinding({run:async(model,payload)=>{
   calls++;if(model.includes("qwen3"))return {response:""};
   const system=(payload.messages as any[])[0].content;
   const content=system.includes("master curriculum architect")?{title:pack.title,description:pack.description,category:pack.category,difficulty:pack.difficulty,outcomes:["Measure ingredients"],modules:pack.modules}:
       system.includes("ONE module")?{lessons:pack.modules[0].lessons}:
       {moduleQuestions:[{moduleIndex:0,questions:pack.finalExam}],finalExam:pack.finalExam};
   return {response:JSON.stringify(content),usage:{prompt_tokens:100,completion_tokens:20}};
 }});
 t.after(()=>setAiBinding(undefined));
 const provider=new SwappableTextProvider("cf-llama-3.3-70b");
 const output=await provider.generateCourseText(JSON.stringify({topic:"Synthetic recipe demonstration",language:"English",audience:"fictional learner",depth:"short",maxModules:2}),generatedCourseSchema);
 assert.ok(generatedCourseSchema.safeParse(output).success);
 const metrics=provider.getTextMetrics();assert.equal(metrics.length,calls-1,"the empty fallback attempt is not claimed as a successful response");assert.ok(calls>=4);
 assert.equal(metrics[0].task,"outline");assert.ok(metrics.some(m=>m.task==="lesson"));assert.ok(metrics.some(m=>m.task==="quiz"));
 assert.ok(metrics.every(m=>m.route==="cf-llama-3.3-70b"&&m.inputTokens===100&&m.outputTokens===20&&m.outcome==="completed"));
 assert.doesNotMatch(JSON.stringify(metrics),/fictional learner|Synthetic recipe demonstration|ingredients/);
 const aggregate=summarizeGenerationJobs([{status:"completed",origin:"explorer",mode:"quick",elapsed:10,cancelled:0,provider:"cf-llama-3.3-70b",textMetrics:JSON.stringify(metrics)}],7,"now");
 assert.equal(aggregate.objectiveTextCalls.reduce((n,m)=>n+m.reportedInputTokens,0),metrics.length*100);
 assert.equal(aggregate.cost,null);
 // Exercise the actual generation endpoint with only the synthetic binding.
 const owner=await addUser(db,"telemetry_learner");await admin.call("/admin/learn-settings","PATCH",{requireCompleteNarration:false});
 const response=await app.request("/v1/learn/courses/generate",{method:"POST",headers:{Authorization:`Bearer ${owner}`,"Content-Type":"application/json"},body:JSON.stringify({topic:"Synthetic recipe demonstration",learnerMode:"quick",includeImages:false,includeAudio:false,includeVideo:false,language:"English"})});
 assert.equal(response.status,201,await response.clone().text());const generated=await response.json() as any;
 assert.equal(generated.job.providers.outline,"cf-llama-3.3-70b","successful fallback is visible as the actual outcome");
 assert.ok(!("textMetrics" in generated.job.providers),"internal token trace stays out of learner responses");
 const stored=await db.execute({sql:"SELECT providers_json FROM learn_generation_jobs WHERE id=?",args:[generated.jobId]});
 const trace=JSON.parse(String(stored.rows[0].providers_json));
 const observed=JSON.parse(trace.textMetrics);
 assert.ok(observed.some((m:any)=>m.task==="outline"&&m.route==="cf-llama-3.3-70b"&&m.inputTokens===100));
 assert.doesNotMatch(JSON.stringify(observed),/Synthetic recipe demonstration|fictional learner/);
});
