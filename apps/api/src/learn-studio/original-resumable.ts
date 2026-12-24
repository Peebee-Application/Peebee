import {Hono} from "hono";
import {z} from "zod";
import {SignJWT,jwtVerify} from "jose";
import type {LessonAttachment} from "@peebee/shared";
import {db,executeBatch,requireChangedRow} from "../db/client.js";
import {newId} from "../lib/ids.js";
import {consume,tooManyRequests} from "../lib/ratelimit.js";
import {getPlatformEnvironment} from "../lib/settings.js";
import {getR2Bucket,r2IsReady,type R2UploadedPart} from "../storage/r2.js";
import {getBoolSetting,getNumSetting,isCourseStaff,requireProviderStudioAccess} from "./entitlements.js";
import {LearnStudioError,oneRow} from "./service.js";
import {originalMime} from "./original-upload.js";

const PART_BYTES=8*1024*1024;
const SMALL_LIMIT=9_000_000;
const ONE_DAY=86_400;
const audience="peebee-learn-original-upload";
const secret=()=>{if(!process.env.JWT_SECRET)throw new Error("Upload signing unavailable");return new TextEncoder().encode(process.env.JWT_SECRET);};
const mediaMime=z.enum(["video/mp4","video/webm","video/quicktime","audio/mpeg","audio/mp4","audio/webm","audio/wav","audio/x-wav","audio/ogg"]);
const beginSchema=z.object({lessonId:z.string().min(1).max(160),title:z.string().trim().min(1).max(180),kind:z.enum(["video","audio"]),mimeType:mediaMime,bytes:z.number().int().min(SMALL_LIMIT+1).max(128*1024*1024),fingerprint:z.string().regex(/^[a-f0-9]{64}$/),rightsConfirmed:z.literal(true)}).strict();
const sessionSchema=beginSchema.extend({courseId:z.string().min(1).max(160),assetId:z.string().min(1).max(160),ownerId:z.string().min(1).max(160),r2Key:z.string().min(1).max(256),uploadId:z.string().min(1).max(3000),partBytes:z.literal(PART_BYTES)}).strict();
type Session=z.infer<typeof sessionSchema>;
type Row=Record<string,unknown>;
type Staff={sub:string;role:string;practice?:boolean;guestOrderId?:string|null};
const stop=(status:400|402|403|404|409|429|503,code:string,message:string):never=>{throw new LearnStudioError(status,code,message);};
const r2=()=>getR2Bucket();
const bounded=(value:number,lo:number,hi:number,fallback:number)=>Number.isFinite(value)?Math.max(lo,Math.min(hi,Math.floor(value))):fallback;
async function config(){
 const maxMiB=bounded(await getNumSetting("learn_studio_resumable_upload_max_mib",64),10,128,64);
 const ready=process.env.LEARN_RESUMABLE_UPLOAD_READY==="true"&&r2IsReady()&&!!r2().createMultipartUpload&&!!r2().resumeMultipartUpload&&!!r2().head;
 const enabled=ready&&await getBoolSetting("learn_studio_resumable_upload_enabled",false)&&await getPlatformEnvironment()==="live";
 return {enabled,partBytes:PART_BYTES,maxBytes:enabled?maxMiB*1024*1024:SMALL_LIMIT,sessionHours:24};
}
async function staff(courseId:string,user:Staff){
 if(user.practice||user.guestOrderId||await getPlatformEnvironment()!=="live")stop(403,"resumable_unavailable","Large files are unavailable in Practice or non-live environments.");
 await requireProviderStudioAccess(user as Parameters<typeof requireProviderStudioAccess>[0]);
 const course=await oneRow("SELECT * FROM learn_courses WHERE id=?",[courseId]);
 if(!course||String(course.origin_mode??"explorer")==="explorer"||!await isCourseStaff(course,user.sub,user.role==="admin"))stop(404,"course_not_found","Choose an authorized Provider Studio course.");
 return course!;
}
async function verifySession(token:string|undefined,courseId:string,assetId:string,user:Staff,allowExpiredAbort=false){
 if(!token||token.length>12000)stop(404,"upload_not_found","The upload session is unavailable.");
 let session:Session;
 try{
  // A token alone does not authorize this object. Verify current staff and
  // account/lesson scope on every request, including cancel/finalize.
  const result=await jwtVerify(token!,secret(),{algorithms:["HS256"],issuer:"peebee-api",audience,clockTolerance:allowExpiredAbort?ONE_DAY:0});
  const parsed=sessionSchema.safeParse(result.payload.session);
  if(!parsed.success||result.payload.sub!==user.sub)throw Error("scope");
  session=parsed.data;
  if(session.courseId!==courseId||session.assetId!==assetId||session.ownerId!==user.sub||session.r2Key!==`learn-studio/original-resumable/${assetId}`)throw Error("scope");
 }catch{return stop(404,"upload_not_found","The upload session expired or does not belong to this account.");}
 const row=await oneRow("SELECT * FROM learn_media_assets WHERE id=? AND course_id=? AND owner_id=? AND uploaded_by=?",[assetId,courseId,user.sub,user.sub]);
 if(!row||row.provider_used!=="creator-upload"||String(row.r2_key)!==session.r2Key||Number(row.size_bytes)!==session.bytes||String(row.asset_kind)!==session.kind||String(row.cache_key)!==`resumable-original:${assetId}`)stop(404,"upload_not_found","The original upload is unavailable.");
 return {session,row:row!};
}
async function attached(session:Session,row:Row){
 if(Number(row.rights_confirmed)!==1||row.removed_at)return null;
 const lesson=await oneRow("SELECT attachments_json FROM learn_lessons WHERE id=? AND course_id=?",[session.lessonId,session.courseId]);
 try{const records=JSON.parse(String(lesson?.attachments_json??"[]"));return Array.isArray(records)?records.find(a=>a?.assetId===session.assetId)??null:null;}catch{return null;}
}
function checkPending(row:Row){if(row.removed_at||Number(row.rights_confirmed)!==0)stop(409,"upload_not_pending","The upload is canceled or already finalized.");}
function partLength(s:Session,n:number){
 const count=Math.ceil(s.bytes/s.partBytes);
 if(!Number.isSafeInteger(n)||n<1||n>count)stop(400,"invalid_part","Select a valid upload part.");
 return n<count?s.partBytes:s.bytes-(n-1)*s.partBytes;
}
async function readExactPart(req:Request,length:number){
 const header=req.headers.get("content-length");
 if(header!==null&&Number(header)!==length)stop(400,"invalid_part_size","This upload part is the wrong size.");
 if(!req.body)stop(400,"invalid_part_size","Select the original file again to resume.");
 const output=new Uint8Array(length);const reader=req.body!.getReader();let offset=0;
 try{
   while(true){const next=await reader.read();if(next.done)break;if(offset+next.value.byteLength>length){await reader.cancel();stop(400,"invalid_part_size","The upload part is too large.");}output.set(next.value,offset);offset+=next.value.byteLength;}
 }finally{reader.releaseLock();}
 if(offset!==length)stop(400,"invalid_part_size","This upload part was incomplete. Retry the same part.");
 return output;
}
async function validateCompleted(s:Session){
 const head=await r2().head?.(s.r2Key);
 if(!head||head.size!==s.bytes)stop(409,"upload_incomplete","The saved original does not have the expected size. Resume or cancel.");
 const first=await r2().get(s.r2Key,{range:{offset:0,length:Math.min(64,s.bytes)}});
 if(!first)stop(409,"upload_incomplete","The saved original could not be verified.");
 const reader=first!.body.getReader(),prefix=new Uint8Array(Math.min(64,s.bytes));let offset=0;
 try{while(offset<prefix.length){const piece=await reader.read();if(piece.done)break;const length=Math.min(piece.value.byteLength,prefix.length-offset);prefix.set(piece.value.subarray(0,length),offset);offset+=length;}await reader.cancel();}finally{reader.releaseLock();}
 if(offset<Math.min(64,s.bytes))stop(409,"upload_incomplete","The original media header could not be verified.");
 const mime=originalMime(prefix,s.kind,s.mimeType);
 if(!mime)stop(400,"unsupported_asset","The saved original does not match the selected media type.");
 return mime!;
}
const completionSchema=z.object({parts:z.array(z.object({partNumber:z.number().int().min(1).max(16),etag:z.string().min(1).max(256).regex(/^[\x21-\x7E]+$/)}).strict()).min(2).max(16)}).strict();

/** Routes mounted below Provider Studio; no separate media platform, no third-party API. */
export const originalResumableRoutes=new Hono();
originalResumableRoutes.onError((err,c)=>{
 if(err instanceof LearnStudioError)return c.json({error:err.code,message:err.message},err.status);
 // Do not leak R2 upload IDs, keys, filenames or provider error bodies.
 return c.json({error:"original_upload_unavailable",message:"The upload could not finish. Keep your file and retry the same session."},503);
});
originalResumableRoutes.get("/courses/:id/resumable-assets/config",async c=>{
 const user=c.get("user");c.header("Cache-Control","private, no-store");
 if(user.practice||user.guestOrderId)return c.json({enabled:false,partBytes:PART_BYTES,maxBytes:SMALL_LIMIT,sessionHours:24});
 await staff(c.req.param("id"),user);
 return c.json(await config());
});
originalResumableRoutes.post("/courses/:id/resumable-assets",async c=>{
 const user=c.get("user"),courseId=c.req.param("id");await staff(courseId,user);
 const cfg=await config();if(!cfg.enabled)stop(403,"resumable_unavailable","Original files over 9 MB are not currently enabled.");
 const parsed=beginSchema.safeParse(await c.req.json().catch(()=>null));if(!parsed.success)stop(400,"invalid_upload","Choose a supported original audio or video and confirm rights.");
 const data=(parsed as {success:true;data:z.infer<typeof beginSchema>}).data;
 if(data.bytes>cfg.maxBytes||!data.mimeType.startsWith(data.kind+"/"))stop(400,"invalid_upload","The selected original media is too large or unsupported.");
 if(!await oneRow("SELECT id FROM learn_lessons WHERE id=? AND course_id=?",[data.lessonId,courseId]))stop(404,"lesson_not_found","Choose a lesson in this course.");
 const per=bounded(await getNumSetting("learn_studio_resumable_upload_starts_per_day",4),0,20,0),global=bounded(await getNumSetting("learn_studio_resumable_upload_global_per_day",30),0,200,0);
 if(per<=0||global<=0)stop(503,"upload_capacity_unavailable","Large upload admission is paused.");
 const quota=await consume(`learn-resumable-start:${user.sub}`,Math.min(20,Math.floor(per)),ONE_DAY);
 if(!quota.allowed)return tooManyRequests(c,quota,"Daily large original upload limit reached.");
 const cap=await consume("learn-resumable-start:global",Math.min(200,Math.floor(global)),ONE_DAY);
 if(!cap.allowed)return tooManyRequests(c,cap,"Large upload capacity reached. Try again later.");
 const assetId=newId("lma"),r2Key=`learn-studio/original-resumable/${assetId}`;
 // Rights are NOT granted until after verified completion and attached draft.
 const upload=await r2().createMultipartUpload!(r2Key,{httpMetadata:{contentType:data.mimeType==="audio/x-wav"?"audio/wav":data.mimeType}});
 const session:Session={...data,courseId,assetId,ownerId:user.sub,r2Key,uploadId:upload.uploadId,partBytes:PART_BYTES};
 try{
   const token=await new SignJWT({session}).setProtectedHeader({alg:"HS256"}).setIssuer("peebee-api").setAudience(audience).setSubject(user.sub).setIssuedAt().setExpirationTime("24h").sign(secret());
   await db.execute({sql:`INSERT INTO learn_media_assets
     (id,cache_key,course_id,owner_id,kind,mime_type,r2_key,provider_used,size_bytes,uploaded_by,rights_confirmed,original_filename,asset_kind)
     VALUES(?,?,?,?,?,?,?,'creator-upload',?,?,0,?,?)`,args:[assetId,`resumable-original:${assetId}`,courseId,user.sub,data.kind,data.mimeType,r2Key,data.bytes,user.sub,data.title,data.kind]});
   c.header("Cache-Control","private, no-store");
   return c.json({assetId,sessionToken:token,partBytes:PART_BYTES,parts:Math.ceil(data.bytes/PART_BYTES),expiresAt:new Date(Date.now()+ONE_DAY*1000).toISOString()},201);
 }catch{try{await upload.abort();}catch{/* R2 expires incomplete uploads. */}throw new Error("Could not reserve original upload");}
});
originalResumableRoutes.put("/courses/:id/resumable-assets/:assetId/parts/:number",async c=>{
 const user=c.get("user"),courseId=c.req.param("id"),assetId=c.req.param("assetId");await staff(courseId,user);
 if(!(await config()).enabled)stop(403,"resumable_unavailable","Large upload admission is paused.");
 const {session,row}=await verifySession(c.req.header("X-Learn-Upload-Session"),courseId,assetId,user);
 checkPending(row);
 const n=Number(c.req.param("number")),length=partLength(session,n);
 const quota=await consume(`learn-resumable-part:${user.sub}`,450,ONE_DAY);
 if(!quota.allowed)return tooManyRequests(c,quota,"Daily upload-part retry allowance reached.");
 const global=bounded(await getNumSetting("learn_studio_resumable_parts_global_per_day",1500),0,10000,0);
 if(global<=0)stop(503,"upload_capacity_unavailable","Large upload transfers are paused.");
 const cap=await consume("learn-resumable-part:global",global,ONE_DAY);
 if(!cap.allowed)return tooManyRequests(c,cap,"Large upload transfer capacity reached. Resume later.");
 const bytes=await readExactPart(c.req.raw,length);
 if(n===1&&!originalMime(bytes,session.kind,session.mimeType))stop(400,"unsupported_asset","The original media does not match the selected format.");
 const upload=r2().resumeMultipartUpload!(session.r2Key,session.uploadId);
 const part=await upload.uploadPart(n,bytes);
 if(part.partNumber!==n||!part.etag)stop(503,"upload_part_unconfirmed","Retry the same upload part.");
 c.header("Cache-Control","private, no-store");return c.json({partNumber:n,etag:part.etag});
});
originalResumableRoutes.post("/courses/:id/resumable-assets/:assetId/complete",async c=>{
 const user=c.get("user"),courseId=c.req.param("id"),assetId=c.req.param("assetId");await staff(courseId,user);
 if(!(await config()).enabled)stop(403,"resumable_unavailable","Large upload finalization is paused.");
 const {session,row}=await verifySession(c.req.header("X-Learn-Upload-Session"),courseId,assetId,user);
 const existing=await attached(session,row);
 if(existing)return c.json({ok:true,assetId,attachment:existing,replay:true});
 checkPending(row);
 if(!await oneRow("SELECT id FROM learn_lessons WHERE id=? AND course_id=?",[session.lessonId,courseId]))stop(404,"lesson_not_found","The lesson is no longer available. Cancel the upload.");
 const parsed=completionSchema.safeParse(await c.req.json().catch(()=>null));
 if(!parsed.success)stop(400,"invalid_parts","Submit all confirmed part identifiers.");
 const parts=(parsed as {success:true;data:{parts:R2UploadedPart[]}}).data.parts;
 if(parts.length!==Math.ceil(session.bytes/session.partBytes)||parts.some((p,i)=>p.partNumber!==i+1))stop(400,"upload_incomplete","Confirm all parts in order before completing.");
 // A connection can drop after R2 completes but before the draft commit.
 // Retry checks the same object and never creates a second attachment.
 let head=await r2().head?.(session.r2Key);
 if(!head){
   try{await r2().resumeMultipartUpload!(session.r2Key,session.uploadId).complete(parts);}catch{
     head=await r2().head?.(session.r2Key);
     if(!head)stop(409,"upload_incomplete","One or more uploaded parts could not be confirmed. Retry the missing part.");
   }
 }
 const mime=await validateCompleted(session);
 const attachment:LessonAttachment={id:`latt_${assetId}`,assetId,kind:session.kind,title:session.title,url:`/v1/learn/media/${encodeURIComponent(assetId)}`,mimeType:mime,rightsConfirmed:true};
 try{
   await executeBatch([
    {sql:"UPDATE learn_media_assets SET rights_confirmed=1,rights_confirmed_at=datetime('now'),mime_type=? WHERE id=? AND course_id=? AND owner_id=? AND rights_confirmed=0 AND removed_at IS NULL",args:[mime,assetId,courseId,user.sub]},requireChangedRow,
    {sql:"UPDATE learn_lessons SET attachments_json=json_insert(COALESCE(attachments_json,'[]'),'$[#]',json(?)) WHERE id=? AND course_id=?",args:[JSON.stringify(attachment),session.lessonId,courseId]},requireChangedRow,
    {sql:"UPDATE learn_courses SET current_revision=current_revision+1,review_status='draft',updated_at=datetime('now') WHERE id=?",args:[courseId]},requireChangedRow,
   ]);
 }catch{
   const fresh=await oneRow("SELECT * FROM learn_media_assets WHERE id=?",[assetId]);
   const replay=fresh&&await attached(session,fresh);
   if(replay)return c.json({ok:true,assetId,attachment:replay,replay:true});
   // If an explicit cancellation won the race, the pending object can never
   // become a published resource; remove the completed orphan if present.
   if(fresh?.removed_at&&Number(fresh.rights_confirmed)===0){try{await r2().delete(session.r2Key);}catch{}}
   stop(409,"upload_finalize_pending","Original bytes were not attached to the draft. Retry the same session; do not create another upload.");
 }
 c.header("Cache-Control","private, no-store");return c.json({ok:true,assetId,attachment,replay:false},201);
});
originalResumableRoutes.post("/courses/:id/resumable-assets/:assetId/cancel",async c=>{
 const user=c.get("user"),courseId=c.req.param("id"),assetId=c.req.param("assetId");await staff(courseId,user);
 const {session,row}=await verifySession(c.req.header("X-Learn-Upload-Session"),courseId,assetId,user,true);
 if(Number(row.rights_confirmed)===1)stop(409,"upload_finalized","The original is already attached. Use the normal resource review process.");
 const updated=await db.execute({sql:"UPDATE learn_media_assets SET removed_at=datetime('now'),removed_by=?,removal_reason='Uploader canceled incomplete original' WHERE id=? AND course_id=? AND owner_id=? AND rights_confirmed=0 AND removed_at IS NULL",args:[user.sub,assetId,courseId,user.sub]});
 if(updated.rowsAffected!==1&&!row.removed_at)stop(409,"upload_changed","The upload completed or changed. Refresh the draft.");
 if(r2IsReady()){
   try{await r2().resumeMultipartUpload?.(session.r2Key,session.uploadId).abort();}catch{}
   try{await r2().delete(session.r2Key);}catch{}
 }
 c.header("Cache-Control","private, no-store");return c.json({ok:true,canceled:true});
});

/** Clean ONLY expired/canceled, never-attached resumable originals. The
 * default R2 lifecycle handles incomplete multipart sessions. Without the
 * explicit deployment readiness flag there is no production cleanup. */
export async function sweepExpiredOriginalUploads(){
 if(process.env.LEARN_RESUMABLE_UPLOAD_READY!=="true"||!r2IsReady()||await getPlatformEnvironment()!=="live")return {cleaned:0};
 const rows=await db.execute({sql:`SELECT id,r2_key,removed_at,removal_reason FROM learn_media_assets
   WHERE provider_used='creator-upload' AND rights_confirmed=0 AND cache_key='resumable-original:'||id
   AND r2_key='learn-studio/original-resumable/'||id
   AND ((removed_at IS NULL AND created_at<=datetime('now','-2 days'))
      OR (removed_at IS NOT NULL AND removal_reason IN ('Uploader canceled incomplete original','Expired incomplete original')))
   ORDER BY created_at LIMIT 20`,args:[]});
 let cleaned=0;
 for(const row of rows.rows){
   const assetId=String(row.id),path=String(row.r2_key);
   const reserved=await db.execute({sql:`UPDATE learn_media_assets SET removed_at=COALESCE(removed_at,datetime('now')),removal_reason='Expired incomplete original'
    WHERE id=? AND provider_used='creator-upload' AND rights_confirmed=0 AND cache_key='resumable-original:'||id AND r2_key=?
      AND ((removed_at IS NULL AND created_at<=datetime('now','-2 days')) OR removal_reason IN ('Uploader canceled incomplete original','Expired incomplete original'))`,args:[assetId,path]});
   if(reserved.rowsAffected!==1)continue;
   try{
     await r2().delete(path);
     await db.execute({sql:"UPDATE learn_media_assets SET removal_reason='Incomplete original storage cleared' WHERE id=? AND rights_confirmed=0 AND removed_at IS NOT NULL AND removal_reason='Expired incomplete original'",args:[assetId]});
     cleaned++;
   }catch{/* Retry only this unpublished original on a later bounded sweep. */}
 }
 return {cleaned};
}
