import test from "node:test";
import assert from "node:assert/strict";
import {addAdmin,addUser,app,freshDatabase} from "../test-support/db.js";
import {invalidateSettingsCache} from "../lib/settings.js";
import {setLearnAiTestOverrides} from "./ai/index.js";
import {buildFallbackCourse} from "./ai/curriculum-fallback.js";
import {preContentLifecycle} from "./generation-lifecycle.js";

test("interrupted generation is only retryable after quiet lease expiry; no replay of saved content",()=>{
 const now=Date.now(),old=new Date(now-16*60_000).toISOString();
 const row={status:"running",updated_at:old,running_lock_until:old,job_payload_json:JSON.stringify({runNonce:"nonce",typedInput:{topic:"Topic"}})};
 assert.equal(preContentLifecycle(row,0,now).stalled,true);
 assert.equal(preContentLifecycle(row,0,now).retryEligible,true);
 assert.equal(preContentLifecycle({...row,running_lock_until:new Date(now+5000).toISOString()},0,now).retryEligible,false);
 assert.equal(preContentLifecycle(row,3,now).retryEligible,false);
});

test("cancel fences in-flight generation and one explicit retry uses same course, with no new purchase",async t=>{
 const db=await freshDatabase();invalidateSettingsCache();
 const user=await addUser(db,"generation_control_owner"),stranger=await addUser(db,"generation_control_other"),admin=await addAdmin(db,"generation_control_admin");
 await admin.call("/admin/learn-settings","PATCH",{requireCompleteNarration:false});
 let calls=0;let signal!:()=>void;const entered=new Promise<void>(r=>signal=r);
 let release!:()=>void;const blocked=new Promise<void>(r=>release=r);
 setLearnAiTestOverrides({text:async prompt=>{calls++;if(calls===1){signal();await blocked;}return buildFallbackCourse(JSON.parse(prompt));}});
 t.after(()=>setLearnAiTestOverrides(null));
 const post=(token:string,path:string,body:object)=>app.request(path,{method:"POST",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},body:JSON.stringify(body)});
 const status=(id:string)=>app.request(`/v1/learn/courses/${id}/status`,{headers:{Authorization:`Bearer ${user}`}});
 const response=await post(user,"/v1/learn/courses/generate",{requestKey:"generation-cancel-test-001",topic:"Small business bookkeeping",learnerMode:"quick",includeImages:false,includeAudio:false,wait:false});
 assert.equal(response.status,202,await response.clone().text());const data=await response.json() as any;
 await entered;
 const cancelUrl=`/v1/learn/courses/${data.courseId}/generation/cancel`;
 const retryUrl=`/v1/learn/courses/${data.courseId}/generation/retry`;
 assert.equal((await post(stranger,cancelUrl,{})).status,404);
 const stopped=await post(user,cancelUrl,{});assert.equal(stopped.status,200,await stopped.clone().text());
 assert.equal((await stopped.json() as any).job.cancelled,true);
 assert.equal((await post(user,retryUrl,{confirm:true,wait:true})).status,409,"old worker still has lease");
 assert.equal((await post(user,`/v1/learn/courses/${data.courseId}/narration/retry`,{wait:true})).status,409,"narration cannot revive pre-content generation");
 assert.equal((await post(user,`/v1/learn/courses/${data.courseId}/share`,{channel:"public_link"})).status,409,"cancelled draft cannot be shared");
 release();
 // The in-flight model can finish, but the cancelled worker may not save
 // lessons or revive the job; wait for its fenced lease to be released.
 let job:any;
 for(let i=0;i<100;i++){
   job=(await(await status(data.courseId)).json() as any).job;
   if(job.retryEligible)break;
   await new Promise(r=>setTimeout(r,35));
 }
 assert.equal(job.cancelled,true);assert.equal(job.retryEligible,true);
 assert.equal((await db.execute({sql:"SELECT id FROM learn_lessons WHERE course_id=?",args:[data.courseId]})).rows.length,0);
 assert.equal((await post(user,retryUrl,{confirm:false,wait:true})).status,400);
 const retried=await post(user,retryUrl,{confirm:true,wait:true});
 assert.equal(retried.status,200,await retried.clone().text());const finished=await retried.json() as any;
 assert.equal(finished.courseId,data.courseId);assert.equal(finished.job.id,data.jobId);assert.equal(finished.job.status,"completed");
 assert.equal(calls,2);assert.equal(finished.job.retryEligible,false);
 assert.equal((await post(user,retryUrl,{confirm:true,wait:true})).status,409);
 assert.equal((await post(user,cancelUrl,{})).status,409,"saved lessons cannot be cancelled");
 assert.ok((await db.execute({sql:"SELECT id FROM learn_lessons WHERE course_id=?",args:[data.courseId]})).rows.length>0);
 assert.equal((await db.execute("SELECT id FROM learn_transactions")).rows.length,0);
});

test("failed text generation exposes a safe recovery message and retries the same job",async t=>{
 const db=await freshDatabase();invalidateSettingsCache();
 const user=await addUser(db,"generation_failure_owner"),admin=await addAdmin(db,"generation_failure_admin");
 await admin.call("/admin/learn-settings","PATCH",{requireCompleteNarration:false});
 let calls=0;
 setLearnAiTestOverrides({text:async prompt=>{
   if(++calls===1)throw new Error("provider returned private-secret-test-value");
   return buildFallbackCourse(JSON.parse(prompt));
 }});
 t.after(()=>setLearnAiTestOverrides(null));
 const post=(path:string,body:object)=>app.request(path,{method:"POST",headers:{Authorization:`Bearer ${user}`,"Content-Type":"application/json"},body:JSON.stringify(body)});
 const result=await post("/v1/learn/courses/generate",{requestKey:"generation-failure-test-001",topic:"Introduction to bookkeeping",learnerMode:"quick",includeImages:false,includeAudio:false,wait:true});
 const first=await result.json() as any;
 const status=await app.request(`/v1/learn/courses/${first.courseId}/status`,{headers:{Authorization:`Bearer ${user}`}});
 const statusText=await status.text();
 assert.ok(!statusText.includes("private-secret-test-value"));
 const failed=JSON.parse(statusText).job;
 assert.equal(failed.status,"failed");assert.equal(failed.retryEligible,true);
 assert.equal((await post(`/v1/learn/courses/${first.courseId}/generation/retry`,{confirm:true,wait:true})).status,200);
 const completed=await (await app.request(`/v1/learn/courses/${first.courseId}/status`,{headers:{Authorization:`Bearer ${user}`}})).json() as any;
 assert.equal(completed.job.id,first.jobId);assert.equal(completed.job.status,"completed");
 assert.equal(calls,2);
});
