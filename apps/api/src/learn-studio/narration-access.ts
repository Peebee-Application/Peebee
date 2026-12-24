import { getCourseDetail, oneRow } from "./service.js";
import { signOriginalGrant, verifyOriginalGrant } from "./original-media.js";

type Row=Record<string,unknown>;
type Viewer=Parameters<typeof signOriginalGrant>[1];
const PREVIEW_SCOPE="~tts-preview";

// Only compare server-owned canonical lesson recording links, not arbitrary
// caller-editable Studio slide JSON. Canonical AI cache entries may be reused
// across courses; a valid lesson reference in THIS course is what grants access.
export function narrationAssetId(url:unknown):string|null{
  if(typeof url!=="string")return null;
  try{
    const path=new URL(url,"https://local.invalid").pathname;
    const match=/^\/(?:v1|api)\/learn\/media\/([^/]+)$/.exec(path);
    return match?decodeURIComponent(match[1]):null;
  }catch{return null;}
}

export async function narrationCourseScope(record:Row,course?:string,lesson?:string):Promise<string|null>{
  if(lesson){
    const row=await oneRow("SELECT course_id FROM learn_lessons WHERE id=?",[lesson]);
    if(course){
      // A previously approved snapshot can contain a lesson removed in the
      // working draft. The selected approved course reference is checked below.
      if(row&&row.course_id!==course)return null;
      return course.length<=200&&course!==PREVIEW_SCOPE?course:null;
    }
    if(!row)return null;
    return String(row.course_id);
  }
  const id=course||String(record.course_id??"");
  return id && id.length<=200 && id!==PREVIEW_SCOPE?id:null;
}

export async function canReadNarration(record:Row,viewer:Viewer,courseId:string):Promise<boolean>{
  if(record.kind!=="audio"||record.provider_used==="creator-upload"||record.removed_at||courseId===PREVIEW_SCOPE)return false;
  try{
    const detail=await getCourseDetail(courseId,viewer?.sub??null,false,viewer?.role??null,{allowIncompleteForEditor:true});
    if(detail.withdrawalState==="access_revoked"&&!detail.isOwner)return false;
    return detail.modules.some(m=>m.lessons.some(l=>!l.isLocked && narrationAssetId(l.audioUrl)===record.id));
  }catch{return false;}
}

export async function signNarrationUrl(record:Row,viewer:Viewer,courseId:string):Promise<string>{
  const ticket=await signOriginalGrant({...record,course_id:courseId},viewer);
  return `/v1/learn/media/${encodeURIComponent(String(record.id))}?scope=${encodeURIComponent(courseId)}&grant=${encodeURIComponent(ticket)}`;
}

// A preview-only clip is authorised by the authenticated synthesis request,
// not by a caller claiming that the clip belongs to a lesson.
export async function signSynthesizedPreview(url:string,viewer:Viewer):Promise<string|null>{
  if(!viewer)return null;
  const id=narrationAssetId(url);if(!id)return null;
  const record=await oneRow("SELECT * FROM learn_media_assets WHERE id=?",[id]);
  if(!record||record.kind!=="audio"||record.provider_used==="creator-upload"||record.removed_at)return null;
  return signNarrationUrl(record,viewer,PREVIEW_SCOPE);
}

export async function verifyNarrationUrl(record:Row,scope:string,grant:string,auth:Viewer):Promise<boolean>{
  if(!scope||scope.length>200)return false;
  const ticket=await verifyOriginalGrant(grant,{...record,course_id:scope});
  if(!ticket.valid || (auth && ticket.viewer?.sub!==auth.sub))return false;
  if(scope===PREVIEW_SCOPE)return Boolean(ticket.viewer);
  return canReadNarration(record,ticket.viewer,scope);
}
