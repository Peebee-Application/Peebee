import test from "node:test";
import assert from "node:assert/strict";
import {parseOriginalAccessibility,originalCaptionVtt} from "@peebee/shared/learn-original-captions";
import {addAdmin,addUser,app,freshDatabase} from "../test-support/db.js";
import {invalidateSettingsCache} from "../lib/settings.js";
import {clearMemoryMediaForTests} from "./ai/media-store.js";
import {setLearnAiTestOverrides} from "./ai/index.js";
import {buildFallbackCourse} from "./ai/curriculum-fallback.js";

const captions="WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nMeasure the flour & sugar.\n\n00:00:01.000 --> 00:00:02.000\nCheck the scale.";
test("caption import and display are bounded and plain text",()=>{
 const parsed=parseOriginalAccessibility({transcript:"Recipe notes.",captionLanguage:"en",captionsVtt:captions});
 assert.ok(parsed);assert.equal(parsed.captions.length,2);
 assert.match(originalCaptionVtt(parsed.captions,true),/&amp;/);
 assert.deepEqual(parseOriginalAccessibility({transcript:"Recipe notes.",captionLanguage:"en",captionsVtt:originalCaptionVtt(parsed.captions)})?.captions,parsed.captions);
 for(const invalid of [captions.replace("Measure","<script>"),captions.replace("00:00:01.000 --> 00:00:02.000","00:00:00.500 --> 00:00:02.000"),captions.replace("00:00:02.000","00:00:01.000"),"WEBVTT\n\nSTYLE\n::cue {color:red;}","WEBVTT\n\nNOTE secret","WEBVTT\n\n00:00:00.000 --> 00:00:02.000 position:0%\nText"]){
   assert.equal(parseOriginalAccessibility({transcript:"",captionLanguage:"en",captionsVtt:invalid}),null,invalid);
 }
 assert.equal(parseOriginalAccessibility({transcript:"",captionLanguage:"https://evil.example",captionsVtt:""}),null);
 assert.deepEqual(parseOriginalAccessibility({transcript:"Plain transcript",captionLanguage:"lg",captionsVtt:""})?.captions,[]);
});

// Original synthetic, silent, tiny 32x32 video (no user or licensed media).
const videoFixture="AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAANhbW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAB9AAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAox0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAB9AAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAACAAAAAgAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAfQAABAAAABAAAAAAIEbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAABAAAAAgABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABr21pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAW9zdGJsAAAAv3N0c2QAAAAAAAAAAQAAAK9hdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAACAAIABIAAAASAAAAAAAAAABFUxhdmM2MS4xOS4xMDEgbGlieDI2NAAAAAAAAAAAAAAAGP//AAAANWF2Y0MBZAAK/+EAGGdkAAqs2UlsBEAAAAMAQAAAAwEDxIllgAEABmjr48siwP34+AAAAAAQcGFzcAAAAAEAAAABAAAAFGJ0cnQAAAAAAAALvAAAAAAAAAAYc3R0cwAAAAAAAAABAAAABAAAIAAAAAAUc3RzcwAAAAAAAAABAAAAAQAAAChjdHRzAAAAAAAAAAMAAAABAABAAAAAAAEAAIAAAAAAAgAAIAAAAAAcc3RzYwAAAAAAAAABAAAAAQAAAAQAAAABAAAAJHN0c3oAAAAAAAAAAAAAAAQAAALKAAAADQAAAAwAAAAMAAAAFHN0Y28AAAAAAAAAAQAAA5EAAABhdWR0YQAAAFltZXRhAAAAAAAAACFoZGxyAAAAAAAAAABtZGlyYXBwbAAAAAAAAAAAAAAAACxpbHN0AAAAJKl0b28AAAAcZGF0YQAAAAEAAAAATGF2ZjYxLjcuMTAzAAAACGZyZWUAAAL3bWRhdAAAAq0GBf//qdxF6b3m2Ui3lizYINkj7u94MjY0IC0gY29yZSAxNjQgcjMxMDggMzFlMTlmOSAtIEguMjY0L01QRUctNCBBVkMgY29kZWMgLSBDb3B5bGVmdCAyMDAzLTIwMjMgLSBodHRwOi8vd3d3LnZpZGVvbGFuLm9yZy94MjY0Lmh0bWwgLSBvcHRpb25zOiBjYWJhYz0xIHJlZj0zIGRlYmxvY2s9MTowOjAgYW5hbHlzZT0weDM6MHgxMTMgbWU9aGV4IHN1Ym1lPTcgcHN5PTEgcHN5X3JkPTEuMDA6MC4wMCBtaXhlZF9yZWY9MSBtZV9yYW5nZT0xNiBjaHJvbWFfbWU9MSB0cmVsbGlzPTEgOHg4ZGN0PTEgY3FtPTAgZGVhZHpvbmU9MjEsMTEgZmFzdF9wc2tpcD0xIGNocm9tYV9xcF9vZmZzZXQ9LTIgdGhyZWFkcz0xIGxvb2thaGVhZF90aHJlYWRzPTEgc2xpY2VkX3RocmVhZHM9MCBucj0wIGRlY2ltYXRlPTEgaW50ZXJsYWNlZD0wIGJsdXJheV9jb21wYXQ9MCBjb25zdHJhaW5lZF9pbnRyYT0wIGJmcmFtZXM9MyBiX3B5cmFtaWQ9MiBiX2FkYXB0PTEgYl9iaWFzPTAgZGlyZWN0PTEgd2VpZ2h0Yj0xIG9wZW5fZ29wPTAgd2VpZ2h0cD0yIGtleWludD0yNTAga2V5aW50X21pbj0yIHNjZW5lY3V0PTQwIGludHJhX3JlZnJlc2g9MCByY19sb29rYWhlYWQ9NDAgcmM9Y3JmIG1idHJlZT0xIGNyZj0yMy4wIHFjb21wPTAuNjAgcXBtaW49MCBxcG1heD02OSBxcHN0ZXA9NCBpcF9yYXRpbz0xLjQwIGFxPTE6MS4wMACAAAAAFWWIhAAV//73ye/Apuvb3rW/YAEA+QAAAAlBmiNsQS/+tcAAAAAIQZ5BeIJ/KWEAAAAIAZ5iakEvKOA=";
test("provider reviews an original video and caption revision; students see approved text only and takedown removes it",async t=>{
 const db=await freshDatabase();invalidateSettingsCache();clearMemoryMediaForTests();
 const owner=await addUser(db,"caption_caterer"),other=await addUser(db,"caption_other"),student=await addUser(db,"caption_student"),admin=await addAdmin(db,"caption_admin");
 await db.execute("INSERT INTO edu_schools(id,owner_id,name,slug,kind,streams,status) VALUES ('caption_school','caption_caterer','Test Catering Academy','caption-school','academy','skills','active'),('caption_other_school','caption_other','Other school','caption-other-school','academy','skills','active')");
 const req=(token:string,path:string,method="GET",body?:object)=>app.request(path,{method,headers:{Authorization:`Bearer ${token}`,...(body?{"Content-Type":"application/json"}:{})},body:body?JSON.stringify(body):undefined});
 await req(admin.token,"/v1/admin/learning-ai","PUT",{providerStudioSubscription:{required:false,priceUgx:40000,durationDays:30}});
 await admin.call("/admin/learn-settings","PATCH",{requireCompleteNarration:false});
 setLearnAiTestOverrides({text:async prompt=>buildFallbackCourse(JSON.parse(prompt))});t.after(()=>{setLearnAiTestOverrides(null);clearMemoryMediaForTests();});
 const bp=await req(owner,"/v1/learn/studio/blueprint","POST",{topic:"Catering basics",outcome:"Measure and prepare a simple recipe"});
 assert.equal(bp.status,201,await bp.clone().text());const courseId=(await bp.json() as any).courseId;
 const root=`/v1/learn/studio/courses/${courseId}`,coursePath=`/v1/learn/courses/${courseId}`;
 const exp=await req(owner,root+"/expand","POST",{includeImages:false,includeAudio:false});
 assert.equal(exp.status,200,await exp.clone().text());const lessonId=(await exp.json() as any).course.modules[0].lessons[0].id;
 const up=await req(owner,root+"/assets","POST",{lessonId,kind:"video",title:"Original demo.mp4",mimeType:"video/mp4",dataBase64:videoFixture,rightsConfirmed:true});
 assert.equal(up.status,201,await up.clone().text());const {assetId,attachment}=await up.json() as any;
 const route=`${root}/lessons/${lessonId}/assets/${attachment.id}/accessibility`;
 const detail=async(token:string)=>(await(await req(token,coursePath)).json() as any).course;
 const current=await detail(owner);
 const body={expectedRevision:current.currentRevision,transcript:"Approved recipe transcript",captionsVtt:captions,captionLanguage:"en"};
 assert.equal((await req(other,route,"PATCH",body)).status,404);
 assert.equal((await req(owner,route,"PATCH",{...body,captionsVtt:captions.replace("Measure","<b>")})).status,400);
 const saved=await req(owner,route,"PATCH",body);assert.equal(saved.status,200,await saved.clone().text());
 const savedData=await saved.json() as any;
 assert.equal(savedData.attachment.accessibility.captions.length,2);
 assert.equal((await req(owner,route,"PATCH",body)).status,409);
 assert.equal((await req(student,`/v1/learn/media/${assetId}/access`)).status,404);
 const publish=async()=>{const sub=await req(owner,root+"/submit-review","POST",{});assert.equal(sub.status,200,await sub.clone().text());const rev=await req(owner,root+"/review","POST",{decision:"approved",reviewerName:"Test Provider"});assert.equal(rev.status,200,await rev.clone().text());const pub=await req(owner,root+"/publish","POST",{monetizationType:"free",priceAmount:0,visibility:"public"});assert.equal(pub.status,200,await pub.clone().text());};
 await publish();
 assert.equal((await req(student,coursePath+"/enroll","POST",{})).status,200);
 assert.match(JSON.stringify(await detail(student)),/Approved recipe transcript/);
 const media=await req(student,`/v1/learn/media/${assetId}/access`);assert.equal(media.status,200);
 const grant=(await media.json() as any).url;
 const served=await app.request(grant);assert.equal(served.status,200);assert.equal(Buffer.from(await served.arrayBuffer()).toString("base64"),videoFixture);
 const ownerNow=await detail(owner);
 assert.equal((await req(owner,route,"PATCH",{...body,expectedRevision:ownerNow.currentRevision,transcript:"Unpublished corrected transcript"})).status,200);
 assert.doesNotMatch(JSON.stringify(await detail(student)),/Unpublished corrected transcript/);
 assert.match(JSON.stringify(await detail(student)),/Approved recipe transcript/);
 await publish();
 assert.match(JSON.stringify(await detail(student)),/Unpublished corrected transcript/);
 await req(admin.token,`/v1/admin/learn-studio/assets/${assetId}/remove`,"POST",{reason:"Test rights takedown"});
 assert.equal((await req(student,`/v1/learn/media/${assetId}/access`)).status,404);
 assert.doesNotMatch(JSON.stringify(await detail(student)),/Unpublished corrected transcript|Measure the flour/);
 assert.equal((await db.execute("SELECT * FROM learn_transactions")).rows.length,0);
});
