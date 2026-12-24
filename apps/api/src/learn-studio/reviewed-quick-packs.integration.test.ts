import test from "node:test";
import assert from "node:assert/strict";
import {addAdmin,addUser,app,freshDatabase} from "../test-support/db.js";
import {setLearnAiTestOverrides} from "./ai/index.js";
import {invalidateSettingsCache} from "../lib/settings.js";
import {matchReviewedQuickPack} from "@peebee/shared/reviewed-quick-packs";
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
