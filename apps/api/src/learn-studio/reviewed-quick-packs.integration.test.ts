import test from "node:test";
import assert from "node:assert/strict";
import {addAdmin,addUser,app,freshDatabase} from "../test-support/db.js";
import {setLearnAiTestOverrides} from "./ai/index.js";
import {invalidateSettingsCache} from "../lib/settings.js";
import {matchReviewedQuickPack,matchReviewedPhysicsPreview} from "@peebee/shared/reviewed-quick-packs";
import {generatedCourseSchema} from "./ai/text-provider.js";

test("reviewed sponge pack is complete and only matches general English sponge requests",()=>{
 const pack=matchReviewedQuickPack("How do I bake a sponge cake?","English");
 assert.ok(pack);assert.equal(pack.modules.length,3);
 const parsed=generatedCourseSchema.parse(pack);
 const all=JSON.stringify(parsed);
 for(const item of ["200 g self-raising flour","4 medium eggs","190°C conventional / 170°C fan","20 cm","about 20 minutes","wet batter","Sources & Further Reading:"])assert.ok(all.includes(item),item);
 assert.ok(parsed.modules[0].lessons[0].slides[0].checklist?.length===6);
 for(const topic of ["How do I bake an eggless cake?","bake a chocolate cake","cake for a wheat allergy","prepare a cake for exam"])assert.equal(matchReviewedQuickPack(topic,"English"),null);
 assert.equal(matchReviewedQuickPack("How do I bake a sponge cake?","Luganda"),null);
});

test("free Quick Learn creates actual reviewed cook-along content with no text model or payment",async t=>{
 const db=await freshDatabase();invalidateSettingsCache();
 const learner=await addUser(db,"cake_learner"),admin=await addAdmin(db,"cake_admin");
 await admin.call("/admin/learn-settings","PATCH",{requireCompleteNarration:false});
 let calls=0;setLearnAiTestOverrides({text:async()=>{calls++;throw Error("reviewed pack should not call model");}});
 t.after(()=>setLearnAiTestOverrides(null));
 const res=await app.request("/v1/learn/courses/generate",{method:"POST",headers:{Authorization:`Bearer ${learner}`,"Content-Type":"application/json"},body:JSON.stringify({topic:"How do I bake a sponge cake?",learnerMode:"quick",language:"English",includeImages:false,includeAudio:false,includeVideo:false})});
 const data=await res.json() as any;assert.equal(res.status,201,JSON.stringify(data));
 assert.equal(calls,0);assert.equal(data.course.llmProviderUsed,"reviewed-pack");assert.equal(data.course.originMode,"explorer");assert.equal(data.course.priceAmount,0);
 const resp=await app.request(`/v1/learn/courses/${data.courseId}`,{headers:{Authorization:`Bearer ${learner}`}});assert.equal(resp.status,200);
 const detail=(await resp.json() as any).course;
 assert.equal(detail.modules.length,3);assert.ok(JSON.stringify(detail.modules).includes("190°C"));assert.ok(JSON.stringify(detail.modules).includes("Ingredients for two layers"));
 assert.equal((await db.execute("SELECT * FROM learn_transactions")).rows.length,0);
});

test("reviewed French history supports distinct chronological and evidence routes with consistent core facts",()=>{
 const chron=matchReviewedQuickPack("French Revolution and Napoleon","English","b");
 const evidence=matchReviewedQuickPack("French Revolution and Napoleon","English","a");
 assert.ok(chron&&evidence);assert.notEqual(chron.version,evidence.version);
 for(const variant of [chron,evidence]){
   const content=generatedCourseSchema.parse(variant);
   const serialized=JSON.stringify(content);
   for(const phrase of ["1789","1792","1799","1804","1815","Civil Code","Waterloo","assemblee-nationale.fr","vie-publique.fr","napoleon.org"])assert.ok(serialized.includes(phrase),phrase);
   assert.equal(variant.finalExam.length,4);
 }
 assert.notEqual(chron.modules[0].lessons[0].title,evidence.modules[0].lessons[0].title);
 assert.ok(evidence.modules.flatMap(m=>m.lessons).flatMap(l=>l.slides).some(s=>s.checklist?.length));
 assert.ok(chron.modules.flatMap(m=>m.lessons).flatMap(l=>l.slides).some(s=>s.template==="timeline_story"));
 for(const topic of ["French Revolution and Napoleon essay exam","Napoleon's military strategy","French Revolution and Napoleon in French"])assert.equal(matchReviewedQuickPack(topic,"English","a"),null);
 assert.equal(matchReviewedQuickPack("French Revolution and Napoleon","French","a"),null);
});

test("two free history learners get separate grounded course records and can share without a paid entitlement",async t=>{
 const db=await freshDatabase();invalidateSettingsCache();
 const a=await addUser(db,"history_learner_a"),b=await addUser(db,"history_learner_b"),admin=await addAdmin(db,"history_admin");
 await admin.call("/admin/learn-settings","PATCH",{requireCompleteNarration:false});
 let calls=0;setLearnAiTestOverrides({text:async()=>{calls++;throw Error("reviewed history must not call model");}});
 t.after(()=>setLearnAiTestOverrides(null));
 const post=(token:string,path:string,body:object)=>app.request(path,{method:"POST",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},body:JSON.stringify(body)});
 const body={topic:"French Revolution and Napoleon",learnerMode:"quick",language:"English",includeImages:false,includeAudio:false,includeVideo:false};
 const first=await post(a,"/v1/learn/courses/generate",body),second=await post(b,"/v1/learn/courses/generate",body);
 assert.equal(first.status,201);assert.equal(second.status,201);
 const one=await first.json() as any,two=await second.json() as any;
 assert.notEqual(one.courseId,two.courseId);assert.equal(calls,0);
 assert.equal(one.course.llmProviderUsed,"reviewed-pack");assert.equal(two.course.llmProviderUsed,"reviewed-pack");
 const get=(token:string,id:string)=>app.request(`/v1/learn/courses/${id}`,{headers:{Authorization:`Bearer ${token}`}});
 for(const [token,id] of [[a,one.courseId],[b,two.courseId]]){
   const res=await get(token,id);assert.equal(res.status,200);
   const detail=(await res.json() as any).course;const contents=JSON.stringify(detail.modules);
   assert.match(contents,/1799/);assert.match(contents,/Waterloo/);assert.match(contents,/assemblee-nationale\.fr/);
   assert.equal(detail.priceAmount,0);
 }
 const share=await post(a,`/v1/learn/courses/${one.courseId}/share`,{channel:"peebee_friend"});
 assert.equal(share.status,200,await share.clone().text());
 const enrolled=await post(b,`/v1/learn/courses/${one.courseId}/enroll`,{});
 assert.equal(enrolled.status,200,await enrolled.clone().text());
 const view=(await(await get(b,one.courseId)).json() as any).course;
 assert.equal(view.id,one.courseId);assert.ok(view.modules.every((m:any)=>m.lessons.every((l:any)=>!l.isCompleted)));
 assert.equal((await db.execute("SELECT * FROM learn_transactions")).rows.length,0);
});

test("reviewed S4 physics preview is scoped, adaptive to prior knowledge, and uses original worked examples",()=>{
 const common={topic:"Physics exam revision",language:"English",curriculum:"Uganda UCE S4 Physics"};
 const intro=matchReviewedPhysicsPreview({...common,priorKnowledge:"Starting from scratch; private learner note 1323",studyTime:"10 minutes"});
 const revision=matchReviewedPhysicsPreview({...common,priorKnowledge:"Already studied the basics"});
 assert.ok(intro&&revision);assert.notEqual(intro.version,revision.version);
 assert.match(intro.modules[0].title,/concepts/);assert.match(revision.modules[0].title,/understanding/);
 const validated=generatedCourseSchema.parse(intro);
 const all=JSON.stringify(validated);
 assert.match(all,/Short study session/);assert.doesNotMatch(all,/private learner note 1323/);
 for(const phrase of ["20 Ω","10 Ω","5 Ω","page=48","Illustrative example","uneb.ac.ug","focused preview"])assert.ok(all.includes(phrase),phrase);
 assert.ok(validated.modules.flatMap(m=>m.lessons).flatMap(l=>l.slides).some(s=>s.chart?.isIllustrative));
 for(const curriculum of ["Uganda UCE Physics","Uganda S3 Physics","Uganda S4 Physics old curriculum","GCSE S4 Physics"])assert.equal(matchReviewedPhysicsPreview({...common,curriculum}),null);
 assert.equal(matchReviewedPhysicsPreview({...common,topic:"Physics exam revision on motion"}),null);
});

test("a free Deep physics preview uses reviewed material without a model or paid entitlement",async t=>{
 const db=await freshDatabase();invalidateSettingsCache();
 const learner=await addUser(db,"physics_preview_owner"),admin=await addAdmin(db,"physics_preview_admin");
 await admin.call("/admin/learn-settings","PATCH",{requireCompleteNarration:false});
 let calls=0;setLearnAiTestOverrides({text:async()=>{calls++;throw Error("reviewed physics must not call model");}});
 t.after(()=>setLearnAiTestOverrides(null));
 const payload={topic:"Physics exam revision",learnerMode:"deep_trial",language:"English",curriculum:"Uganda UCE S4 Physics",priorKnowledge:"Already studied the basics",includeImages:false,includeAudio:false,includeVideo:false};
 const request=()=>app.request("/v1/learn/courses/generate",{method:"POST",headers:{Authorization:`Bearer ${learner}`,"Content-Type":"application/json"},body:JSON.stringify(payload)});
 const res=await request(),d=await res.json() as any;assert.equal(res.status,201,JSON.stringify(d));
 assert.equal(calls,0);assert.equal(d.course.llmProviderUsed,"reviewed-pack");assert.equal(d.course.priceAmount,0);
 const detail=(await(await app.request(`/v1/learn/courses/${d.courseId}`,{headers:{Authorization:`Bearer ${learner}`}})).json() as any).course;
 assert.match(detail.description,/focused preview/);
 assert.match(detail.modules[0].title,/Test your current understanding/);
 assert.ok(JSON.stringify(detail.modules).includes("page=48"));
 assert.equal((await request()).status,429,"preview allowance remains enforced");
 assert.equal((await db.execute("SELECT * FROM learn_transactions")).rows.length,0);
});

test("reviewed S4 preview accepts natural subject-qualified intake only with compatible curriculum",()=>{
 const input={topic:"S4 physics voltage and resistance",language:"English",curriculum:"Uganda NCDC S4",priorKnowledge:"I know the definition of voltage but struggle with calculations.",studyTime:"25 minutes"};
 const reviewed=matchReviewedPhysicsPreview(input);
 assert.ok(reviewed);assert.equal(reviewed.category,"Physics");assert.match(reviewed.description,/focused preview/);
 for(const curriculum of ["Uganda NCDC S4 Mathematics","Uganda NCDC S3 Physics","Uganda NCDC S4 Physics old curriculum","Cambridge S4 Physics","Uganda NCDC"])assert.equal(matchReviewedPhysicsPreview({...input,curriculum}),null,curriculum);
 assert.equal(matchReviewedPhysicsPreview({...input,topic:"S4 physics voltage and resistance and motion"}),null);
 assert.equal(matchReviewedPhysicsPreview({...input,topic:"voltage and resistance"}),null);
 assert.equal(matchReviewedPhysicsPreview({...input,language:"Luganda"}),null);
});
