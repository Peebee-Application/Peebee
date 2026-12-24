/** Original audio/video resumable sessions are private to the current account,
 * course and lesson. Keep only an opaque session and confirmed part ETags in
 * sessionStorage, never a filename, learner record or original file bytes. */
export const ORIGINAL_UPLOAD_SESSION_PREFIX="peebee_learn_original_upload_v1:";
export type ResumableUploadConfig={enabled:boolean;partBytes:number;maxBytes:number;sessionHours:number};
export type ResumableOriginalSession={assetId:string;sessionToken:string;partBytes:number;parts:number;expiresAt:string};
export type ResumableOriginalPart={partNumber:number;etag:string};
export type OriginalUploadResume={fingerprint:string;bytes:number;mimeType:string;session:ResumableOriginalSession;parts:ResumableOriginalPart[]};
type Store=Pick<Storage,"getItem"|"setItem"|"removeItem">;
export function originalResumeKey(viewerId:string|null|undefined,courseId:string,lessonId:string){
 return viewerId&&courseId&&lessonId?ORIGINAL_UPLOAD_SESSION_PREFIX+[viewerId,courseId,lessonId].map(encodeURIComponent).join(":"):null;
}
function localStore(){try{return typeof window!=="undefined"?window.sessionStorage:undefined;}catch{return undefined;}}
export function readOriginalResume(key:string|null,storage:Store|undefined=localStore()):OriginalUploadResume|null{
 if(!key||!storage)return null;
 try{
   const p=JSON.parse(storage.getItem(key)||"null");
   if(!p||typeof p.fingerprint!=="string"||!/^[a-f0-9]{64}$/.test(p.fingerprint)||!Number.isSafeInteger(p.bytes)||p.bytes<1||typeof p.mimeType!=="string"||
      typeof p.session?.assetId!=="string"||typeof p.session.sessionToken!=="string"||p.session.sessionToken.length>12000||p.session.partBytes!==8*1024*1024||!Number.isInteger(p.session.parts)||p.session.parts<2||p.session.parts>16||!Number.isFinite(Date.parse(p.session.expiresAt))||!Array.isArray(p.parts)||p.parts.length>16)return null;
   if(p.parts.some((x:ResumableOriginalPart)=>!Number.isInteger(x.partNumber)||x.partNumber<1||x.partNumber>p.session.parts||typeof x.etag!=="string"||x.etag.length>256)||new Set(p.parts.map((x:ResumableOriginalPart)=>x.partNumber)).size!==p.parts.length)return null;
   return p;
 }catch{return null;}
}
export function saveOriginalResume(key:string|null,value:OriginalUploadResume|null,storage:Store|undefined=localStore()){
 if(!key||!storage)return false;
 try{if(value)storage.setItem(key,JSON.stringify(value));else storage.removeItem(key);return true;}catch{return false;}
}
/** Whole-file fingerprint built by hashing bounded slices, then hashing their
 * ordered digests. A reselected file must match before uploaded parts are reused. */
export async function fingerprintOriginal(file:Blob,partBytes:number,progress:(percent:number)=>void=()=>{}){
 if(!Number.isSafeInteger(partBytes)||partBytes<=0||file.size<1||!crypto.subtle)throw new Error("File verification is unavailable.");
 const hashes=new Uint8Array(Math.ceil(file.size/partBytes)*32);
 for(let offset=0,i=0;offset<file.size;offset+=partBytes,i++){
  const slice=await file.slice(offset,Math.min(file.size,offset+partBytes)).arrayBuffer();
  hashes.set(new Uint8Array(await crypto.subtle.digest("SHA-256",slice)),i*32);
  progress(Math.round(Math.min(file.size,offset+partBytes)/file.size*100));
 }
 return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",hashes)),b=>b.toString(16).padStart(2,"0")).join("");
}
export function confirmedOriginalBytes(resume:OriginalUploadResume){
 return resume.parts.reduce((sum,p)=>sum+Math.min(resume.session.partBytes,resume.bytes-(p.partNumber-1)*resume.session.partBytes),0);
}
