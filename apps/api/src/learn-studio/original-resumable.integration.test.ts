import assert from "node:assert/strict";
import test from "node:test";
import {createHash,randomUUID} from "node:crypto";
import {addAdmin,addUser,app,freshDatabase} from "../test-support/db.js";
import {setRawSetting,invalidateSettingsCache} from "../lib/settings.js";
import {setR2Binding,type R2Bucket,type R2MultipartUpload,type R2UploadedPart} from "../storage/r2.js";
import {setLearnAiTestOverrides} from "./ai/index.js";
import {buildFallbackCourse} from "./ai/curriculum-fallback.js";
import {sweepExpiredOriginalUploads} from "./original-resumable.js";
import {fingerprintOriginal,confirmedOriginalBytes,originalResumeKey,readOriginalResume,saveOriginalResume} from "@peebee/shared/learn-resumable-upload";

function fakeR2(){
 const objects=new Map<string,{bytes:Buffer;mimeType:string}>();
 const pending=new Map<string,{key:string;mimeType:string;parts:Map<number,{etag:string;bytes:Buffer}>}>();
 let creates=0,throwAfterComplete=false;
 const asBytes=async(v:any):Promise<Buffer>=>{
   if(typeof v==="string")return Buffer.from(v);
   if(v instanceof ReadableStream)return Buffer.from(new Uint8Array(await new Response(v).arrayBuffer()));
   if(v instanceof ArrayBuffer)return Buffer.from(new Uint8Array(v));
   return Buffer.from(new Uint8Array(v.buffer,v.byteOffset,v.byteLength));
 };
 const resume=(key:string,uploadId:string):R2MultipartUpload=>{
   const find=()=>{const record=pending.get(uploadId);if(!record||record.key!==key)throw Error("missing fake multipart");return record;};
   return {uploadId,
     uploadPart:async(partNumber,value)=>{const record=find(),bytes=await asBytes(value);const etag=createHash("sha256").update(bytes).digest("hex");record.parts.set(partNumber,{etag,bytes});return {partNumber,etag};},
     complete:async(parts:R2UploadedPart[])=>{const record=find(),out=parts.map(p=>{const part=record.parts.get(p.partNumber);if(part?.etag!==p.etag)throw Error("wrong fake etag");return part.bytes;});objects.set(key,{bytes:Buffer.concat(out),mimeType:record.mimeType});pending.delete(uploadId);if(throwAfterComplete){throwAfterComplete=false;throw Error("synthetic lost completion acknowledgment");}return {};},
     abort:async()=>{pending.delete(uploadId);},
   };
 };
 const bucket:R2Bucket={
   createMultipartUpload:async(key,opts)=>{const id=randomUUID();pending.set(id,{key,mimeType:opts?.httpMetadata?.contentType??"application/octet-stream",parts:new Map()});creates++;return resume(key,id);},
   resumeMultipartUpload:resume,
   put:async(key,value,opts)=>{objects.set(key,{bytes:await asBytes(value),mimeType:opts?.httpMetadata?.contentType??"application/octet-stream"});return {};},
   get:async(key,opts)=>{const obj=objects.get(key);if(!obj)return null;const r=opts?.range;const body=r?obj.bytes.subarray(r.offset,r.offset+(r.length??obj.bytes.length-r.offset)):obj.bytes;return {body:new Response(new Uint8Array(body)).body!,size:obj.bytes.length,range:r?{offset:r.offset,length:body.length}:undefined,httpMetadata:{contentType:obj.mimeType}};},
   head:async(key)=>objects.has(key)?{size:objects.get(key)!.bytes.length}:null,
   delete:async(key)=>{objects.delete(key);},
 };
 return {bucket,objects,pending,creates:()=>creates,loseCompleteAck:()=>{throwAfterComplete=true;}};
}

// A valid tiny synthetic, silent MP4 padded with an MP4 free-space box,
// explicitly not real learner or protected video.
const sample=Buffer.from("AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAANhbW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAB9AAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAox0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAB9AAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAACAAAAAgAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAfQAABAAAABAAAAAAIEbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAABAAAAAgABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABr21pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAW9zdGJsAAAAv3N0c2QAAAAAAAAAAQAAAK9hdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAACAAIABIAAAASAAAAAAAAAABFUxhdmM2MS4xOS4xMDEgbGlieDI2NAAAAAAAAAAAAAAAGP//AAAANWF2Y0MBZAAK/+EAGGdkAAqs2UlsBEAAAAMAQAAAAwEDxIllgAEABmjr48siwP34+AAAAAAQcGFzcAAAAAEAAAABAAAAFGJ0cnQAAAAAAAALvAAAAAAAAAAYc3R0cwAAAAAAAAABAAAABAAAIAAAAAAUc3RzcwAAAAAAAAABAAAAAQAAAChjdHRzAAAAAAAAAAMAAAABAABAAAAAAAEAAIAAAAAAAgAAIAAAAAAcc3RzYwAAAAAAAAABAAAAAQAAAAQAAAABAAAAJHN0c3oAAAAAAAAAAAAAAAQAAALKAAAADQAAAAwAAAAMAAAAFHN0Y28AAAAAAAAAAQAAA5EAAABhdWR0YQAAAFltZXRhAAAAAAAAACFoZGxyAAAAAAAAAABtZGlyYXBwbAAAAAAAAAAAAAAAACxpbHN0AAAAJKl0b28AAAAcZGF0YQAAAAEAAAAATGF2ZjYxLjcuMTAzAAAACGZyZWUAAAL3bWRhdAAAAq0GBf//qdxF6b3m2Ui3lizYINkj7u94MjY0IC0gY29yZSAxNjQgcjMxMDggMzFlMTlmOSAtIEguMjY0L01QRUctNCBBVkMgY29kZWMgLSBDb3B5bGVmdCAyMDAzLTIwMjMgLSBodHRwOi8vd3d3LnZpZGVvbGFuLm9yZy94MjY0Lmh0bWwgLSBvcHRpb25zOiBjYWJhYz0xIHJlZj0zIGRlYmxvY2s9MTowOjAgYW5hbHlzZT0weDM6MHgxMTMgbWU9aGV4IHN1Ym1lPTcgcHN5PTEgcHN5X3JkPTEuMDA6MC4wMCBtaXhlZF9yZWY9MSBtZV9yYW5nZT0xNiBjaHJvbWFfbWU9MSB0cmVsbGlzPTEgOHg4ZGN0PTEgY3FtPTAgZGVhZHpvbmU9MjEsMTEgZmFzdF9wc2tpcD0xIGNocm9tYV9xcF9vZmZzZXQ9LTIgdGhyZWFkcz0xIGxvb2thaGVhZF90aHJlYWRzPTEgc2xpY2VkX3RocmVhZHM9MCBucj0wIGRlY2ltYXRlPTEgaW50ZXJsYWNlZD0wIGJsdXJheV9jb21wYXQ9MCBjb25zdHJhaW5lZF9pbnRyYT0wIGJmcmFtZXM9MyBiX3B5cmFtaWQ9MiBiX2FkYXB0PTEgYl9iaWFzPTAgZGlyZWN0PTEgd2VpZ2h0Yj0xIG9wZW5fZ29wPTAgd2VpZ2h0cD0yIGtleWludD0yNTAga2V5aW50X21pbj0yIHNjZW5lY3V0PTQwIGludHJhX3JlZnJlc2g9MCByY19sb29rYWhlYWQ9NDAgcmM9Y3JmIG1idHJlZT0xIGNyZj0yMy4wIHFjb21wPTAuNjAgcXBtaW49MCBxcG1heD02OSBxcHN0ZXA9NCBpcF9yYXRpbz0xLjQwIGFxPTE6MS4wMACAAAAAFWWIhAAV//73ye/Apuvb3rW/YAEA+QAAAAlBmiNsQS/+tcAAAAAIQZ5BeIJ/KWEAAAAIAZ5iakEvKOA=","base64");
const large=Buffer.alloc(9_000_008);sample.copy(large);
large.writeUInt32BE(large.length-sample.length,sample.length);
large.write("free",sample.length+4,"ascii");

test("whole-file resumption fingerprint changes with a middle byte; storage is account/lesson scoped",async()=>{
 const a=new Blob([new Uint8Array([1,2,3,4,5,6])]),b=new Blob([new Uint8Array([1,2,9,4,5,6])]);
 assert.notEqual(await fingerprintOriginal(a,2),await fingerprintOriginal(b,2));
 const map=new Map<string,string>();const storage={getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>{map.set(k,v);},removeItem:(k:string)=>{map.delete(k);}};
 const key=originalResumeKey("u1","course","lesson");
 const value={fingerprint:"a".repeat(64),bytes:9_000_008,mimeType:"video/mp4",session:{assetId:"asset",sessionToken:"opaque.token",parts:2,partBytes:8*1024*1024,expiresAt:new Date(Date.now()+60_000).toISOString()},parts:[{partNumber:1,etag:"etag"}]};
 assert.equal(saveOriginalResume(key,value,storage),true);assert.equal(confirmedOriginalBytes(readOriginalResume(key,storage)!),8*1024*1024);
 assert.equal(readOriginalResume(originalResumeKey("u2","course","lesson"),storage),null);
 assert.equal(readOriginalResume(originalResumeKey("u1","course","other"),storage),null);
 assert.doesNotMatch(map.get(key!)!,/fileName|private notes/);
});

test("private multipart originals resume interrupted parts, finalize once, and require reviewed publication; cancellation/expiry are bounded",async t=>{
 const db=await freshDatabase();invalidateSettingsCache();
 const owner=await addUser(db,"resumable_provider"),other=await addUser(db,"resumable_other"),student=await addUser(db,"resumable_student"),admin=await addAdmin(db,"resumable_admin");
 await db.execute("INSERT INTO edu_schools(id,owner_id,name,slug,kind,streams,status) VALUES ('resumable_school','resumable_provider','Test school','resumable-school','academy','skills','active'),('resumable_other_school','resumable_other','Other school','resumable-other-school','academy','skills','active')");
 const fake=fakeR2();setR2Binding(fake.bucket);const previous=process.env.LEARN_RESUMABLE_UPLOAD_READY;process.env.LEARN_RESUMABLE_UPLOAD_READY="true";
 setLearnAiTestOverrides({text:async prompt=>buildFallbackCourse(JSON.parse(prompt))});
 t.after(()=>{setR2Binding(undefined);setLearnAiTestOverrides(null);if(previous===undefined)delete process.env.LEARN_RESUMABLE_UPLOAD_READY;else process.env.LEARN_RESUMABLE_UPLOAD_READY=previous;});
 const req=(token:string|null,path:string,method="GET",body?:object,session?:string)=>app.request(path,{method,headers:{...(token?{Authorization:`Bearer ${token}`}:{}),...(body?{"Content-Type":"application/json"}:{}),...(session?{"X-Learn-Upload-Session":session}:{})},body:body?JSON.stringify(body):undefined});
 await req(admin.token,"/v1/admin/learning-ai","PUT",{providerStudioSubscription:{required:false,priceUgx:40000,durationDays:30}});
 await admin.call("/admin/learn-settings","PATCH",{requireCompleteNarration:false});
 const bp=await req(owner,"/v1/learn/studio/blueprint","POST",{topic:"Catering basics",outcome:"Measure ingredients and prepare a recipe"});
 assert.equal(bp.status,201,await bp.clone().text());const courseId=(await bp.json() as any).courseId,root=`/v1/learn/studio/courses/${courseId}`,coursePath=`/v1/learn/courses/${courseId}`;
 const exp=await req(owner,root+"/expand","POST",{includeImages:false,includeAudio:false});assert.equal(exp.status,200,await exp.clone().text());
 const lessonId=(await exp.json() as any).course.modules[0].lessons[0].id;
 const start=root+"/resumable-assets";
 const body={lessonId,kind:"video",title:"Synthetic original demonstration.mp4",mimeType:"video/mp4",bytes:large.length,fingerprint:"b".repeat(64),rightsConfirmed:true};
 assert.equal((await(await req(owner,start+"/config")).json() as any).enabled,false);
 assert.equal((await req(owner,start,"POST",body)).status,403);assert.equal(fake.creates(),0);
 await setRawSetting("learn_studio_resumable_upload_enabled","1");
 assert.equal((await(await req(owner,start+"/config")).json() as any).enabled,true);
 assert.equal((await req(other,start,"POST",body)).status,404);
 assert.equal((await req(owner,start,"POST",{...body,rightsConfirmed:false})).status,400);
 const begun=await req(owner,start,"POST",body);assert.equal(begun.status,201,await begun.clone().text());
 const session=await begun.json() as any;const path=start+"/"+session.assetId;
 assert.equal(session.parts,2);
 assert.equal((await req(owner,`/v1/learn/media/${session.assetId}/access`)).status,404,"pending object not readable even by creator");
 const sendPart=(token:string|null,n:number,bytes:Buffer,grant=session.sessionToken)=>app.request(path+"/parts/"+n,{method:"PUT",headers:{...(token?{Authorization:`Bearer ${token}`}:{}),"X-Learn-Upload-Session":grant,"Content-Type":"application/octet-stream"},body:new Uint8Array(bytes)});
 assert.equal((await sendPart(other,1,large.subarray(0,session.partBytes))).status,404);
 assert.equal((await sendPart(null,1,large.subarray(0,session.partBytes))).status,401);
 assert.equal((await sendPart(owner,1,large.subarray(0,10))).status,400);
 assert.equal((await sendPart(owner,1,Buffer.alloc(session.partBytes))).status,400);
 // Last part may arrive first and the client can disconnect/reselect before resuming.
 const last=await sendPart(owner,2,large.subarray(session.partBytes));assert.equal(last.status,200,await last.clone().text());const p2=await last.json() as any;
 const partial=await req(owner,path+"/complete","POST",{parts:[p2,p2]},session.sessionToken);assert.equal(partial.status,400);
 const first=await sendPart(owner,1,large.subarray(0,session.partBytes));assert.equal(first.status,200,await first.clone().text());const p1=await first.json() as any;
 const wrong=await req(owner,path+"/complete","POST",{parts:[{...p1,etag:"wrong"},p2]},session.sessionToken);assert.equal(wrong.status,409);
 fake.loseCompleteAck();
 const done=await req(owner,path+"/complete","POST",{parts:[p1,p2]},session.sessionToken);assert.equal(done.status,201,await done.clone().text());
 const replay=await req(owner,path+"/complete","POST",{parts:[p1,p2]},session.sessionToken);assert.equal(replay.status,200,await replay.clone().text());assert.equal((await replay.json() as any).replay,true);
 const draft=(await(await req(owner,coursePath)).json() as any).course;
 assert.equal(draft.modules.flatMap((m:any)=>m.lessons).flatMap((l:any)=>l.attachments??[]).filter((a:any)=>a.assetId===session.assetId).length,1);
 assert.equal((await req(student,`/v1/learn/media/${session.assetId}/access`)).status,404);
 assert.equal((await req(owner,root+"/submit-review","POST",{})).status,200);
 assert.equal((await req(owner,root+"/review","POST",{decision:"approved",reviewerName:"Test Provider"})).status,200);
 const pub=await req(owner,root+"/publish","POST",{monetizationType:"free",priceAmount:0,visibility:"public"});assert.equal(pub.status,200,await pub.clone().text());
 assert.equal((await req(student,coursePath+"/enroll","POST",{})).status,200);
 const grant=await req(student,`/v1/learn/media/${session.assetId}/access`);assert.equal(grant.status,200,await grant.clone().text());
 const served=await app.request((await grant.json() as any).url,{headers:{Range:"bytes=0-63"}});assert.equal(served.status,206);
 assert.deepEqual(Buffer.from(await served.arrayBuffer()),large.subarray(0,64));
 assert.equal((await req(owner,path+"/cancel","POST",{},session.sessionToken)).status,409,"completed media cannot be canceled through the pending upload route");
 const extra=await req(owner,start,"POST",body);assert.equal(extra.status,201);const e=await extra.json() as any;
 assert.equal((await req(owner,start+"/"+e.assetId+"/cancel","POST",{},e.sessionToken)).status,200);
 assert.equal((await req(owner,start+"/"+e.assetId+"/cancel","POST",{},e.sessionToken)).status,200);
 const abandoned=await req(owner,start,"POST",body);assert.equal(abandoned.status,201);const ab=await abandoned.json() as any;
 await db.execute({sql:"UPDATE learn_media_assets SET created_at=datetime('now','-3 days') WHERE id=?",args:[ab.assetId]});
 await fake.bucket.put("learn-studio/original-resumable/"+ab.assetId,new Uint8Array(large));
 const clean=await sweepExpiredOriginalUploads();assert.ok(clean.cleaned>=1);
 assert.ok(!fake.objects.has("learn-studio/original-resumable/"+ab.assetId));assert.ok(fake.objects.has("learn-studio/original-resumable/"+session.assetId));
 assert.equal((await db.execute("SELECT id FROM learn_transactions")).rows.length,0);
});
