import test from "node:test";
import assert from "node:assert/strict";
import {assessBenchmarkCandidate,benchmarkCases,summarizeGenerationJobs} from "./benchmark-observability.js";
import {addAdmin,addUser,app,freshDatabase} from "../test-support/db.js";

test("reviewed baselines pass structural and coverage screens but always need manual review",()=>{
 for(const c of benchmarkCases()){
   const report=assessBenchmarkCandidate(c.id,c.baseline)!;
   assert.equal(report.blocked,false,JSON.stringify(report));
   assert.match(report.disclaimer,/NOT verified accuracy/);
   assert.ok(report.metrics?.lessons);
 }
 const invalid=assessBenchmarkCandidate("cake",{description:"<script>bad</script>"})!;
 assert.equal(invalid.blocked,true);assert.ok(invalid.checks.some(c=>!c.passed));
 const cake=structuredClone(benchmarkCases()[0].baseline!);
 cake.modules[0].lessons[0].questions[0].correctIndex=5;
 const malformed=assessBenchmarkCandidate("cake",cake)!;
 assert.equal(malformed.blocked,true);
 assert.equal(malformed.checks.find(x=>x.label==="Question integrity")?.passed,false);
 cake.modules[0].lessons[0].studyNotes+="\nhttps://example.invalid/fabricated-reference";
 assert.equal(assessBenchmarkCandidate("cake",cake)?.checks.find(x=>x.label==="Reference-domain evidence")?.passed,false);
});

test("aggregate metrics distinguish cancelled, failed and pending, limit samples, and never surface raw route labels or cost estimates",()=>{
 const rows=[
   {status:"completed",origin:"explorer",mode:"quick",elapsed:10,provider:"reviewed-pack",cancelled:0},
   {status:"completed",origin:"explorer",mode:"deep_trial",elapsed:20,provider:"cf-qwen3-30b-a3b",cancelled:0},
   {status:"failed",origin:"explorer",mode:"deep_paid",elapsed:9,provider:"private-secret-provider-value",cancelled:1},
   {status:"failed",origin:"provider",mode:null,elapsed:99,provider:null,cancelled:0},
   {status:"running",origin:"explorer",mode:"quick",elapsed:2,provider:null,cancelled:0},
 ];
 const r=summarizeGenerationJobs(rows,7,"2026-12-24");
 assert.deepEqual(r.totals,{total:5,completed:2,failed:1,cancelled:1,queued:0,running:1,unknown:0});
 assert.equal(r.completionRate,2/3);assert.deepEqual(r.completedJobElapsedSeconds,{p50:10,p95:20,measured:2});assert.equal(r.cost,null);
 assert.doesNotMatch(JSON.stringify(r),/private-secret-provider-value/);
 assert.equal(summarizeGenerationJobs(Array.from({length:1002},()=>rows[0]),7,"now").truncated,true);
});

test("admin metric and benchmark endpoints disclose no learner data and do not mutate courses or model settings",async()=>{
 const db=await freshDatabase();const admin=await addAdmin(db,"benchmark_admin"),customer=await addUser(db,"benchmark_customer");
 await db.execute("INSERT OR IGNORE INTO learn_users(id,name) VALUES ('benchmark_customer','Learner')");
 await db.execute("INSERT INTO learn_courses(id,creator_id,title,slug,prompt_topic,audience,origin_mode,status,visibility) VALUES ('bench_course','benchmark_customer','Private learner course','bench-course','UNIQUE_PRIVATE_PROMPT','Private audience','explorer','ready','private')");
 await db.execute({sql:"INSERT INTO learn_generation_jobs(id,course_id,user_id,stage,status,job_payload_json,providers_json,created_at,updated_at) VALUES ('bench_job','bench_course','benchmark_customer','ready','completed',?,?,datetime('now','-12 seconds'),datetime('now'))",args:[JSON.stringify({learnerMode:"quick",priorKnowledge:"UNIQUE_PRIVATE_DIAGNOSTIC"}),JSON.stringify({text:"reviewed-pack"})]});
 const req=(token:string,path:string,method="GET",body?:object)=>app.request(path,{method,headers:{Authorization:`Bearer ${token}`,...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
 const root="/v1/admin/learning-ai";
 assert.equal((await req(customer,root+"/generation-metrics")).status,403);
 const metrics=await req(admin.token,root+"/generation-metrics");assert.equal(metrics.status,200);
 const text=await metrics.text();const data=JSON.parse(text);assert.equal(data.totals.completed,1);assert.equal(data.cost,null);
 assert.doesNotMatch(text,/UNIQUE_PRIVATE|benchmark_customer|bench_course|bench_job/);
 const cases=(await(await req(admin.token,root+"/benchmark-cases")).json() as any).cases;
 assert.equal(cases.length,3);
 const before=(await(await req(admin.token,root)).json() as any).config;
 assert.equal((await req(customer,root+"/benchmark","POST",{caseId:"cake",candidate:cases[0].baseline})).status,403);
 const result=await req(admin.token,root+"/benchmark","POST",{caseId:"cake",candidate:cases[0].baseline});
 assert.equal(result.status,200);assert.equal((await result.json() as any).blocked,false);
 assert.deepEqual((await(await req(admin.token,root)).json() as any).config,before);
 assert.equal((await db.execute("SELECT id FROM learn_courses")).rows.length,1);
 assert.equal((await db.execute("SELECT id FROM learn_transactions")).rows.length,0);
});

test("admin can load previous approved route assignments without activation; stale settings saves are rejected",async()=>{
 const db=await freshDatabase();const admin=await addAdmin(db,"route_history_admin"),other=await addUser(db,"route_history_customer");
 const root="/v1/admin/learning-ai";
 const req=(token:string,path:string,method="GET",body?:object)=>app.request(path,{method,headers:{Authorization:`Bearer ${token}`,...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
 const initial=(await(await req(admin.token,root)).json() as any);
 assert.match(initial.configVersion,/^[a-f0-9]{64}$/);
 const changed=await req(admin.token,root,"PUT",{expectedConfigVersion:initial.configVersion,objectives:{lesson_writing:{provider:"groq-gpt-oss-20b",language:"auto"}},allowOpenSourceFallback:false});
 assert.equal(changed.status,200,await changed.clone().text());const newer=await changed.json() as any;
 assert.notEqual(newer.configVersion,initial.configVersion);
 assert.equal((await req(admin.token,root,"PUT",{expectedConfigVersion:initial.configVersion,allowOpenSourceFallback:true})).status,409);
 assert.equal((await req(other,root+"/route-history")).status,403);
 const r=await req(admin.token,root+"/route-history");assert.equal(r.status,200);
 const history=(await r.json() as any).history;assert.equal(history.length,1);
 assert.equal(history[0].objectives.lesson_writing.provider,initial.config.objectives.lesson_writing.provider);
 assert.equal(history[0].allowOpenSourceFallback,initial.config.allowOpenSourceFallback);
 assert.ok(!("keys" in history[0]));assert.ok(!("actor_id" in history[0]));
 assert.deepEqual((await(await req(admin.token,root)).json() as any).config,newer.config,"loading history doesn't activate a model route");
 const restored=await req(admin.token,root,"PUT",{expectedConfigVersion:newer.configVersion,objectives:history[0].objectives,activeLanguages:history[0].activeLanguages,allowOpenSourceFallback:history[0].allowOpenSourceFallback});
 assert.equal(restored.status,200);assert.deepEqual((await restored.json() as any).config,initial.config);
 assert.equal((await db.execute("SELECT id FROM learn_transactions")).rows.length,0);
});
