import {getCourseDetail,oneRow} from "./service.js";
import {isCourseStaff} from "./entitlements.js";
import {signOriginalGrant,verifyOriginalGrant} from "./original-media.js";
import {narrationAssetId,narrationCourseScope} from "./narration-access.js";
type Row=Record<string,unknown>;
type Viewer=Parameters<typeof signOriginalGrant>[1];

export const isGeneratedVisual=(record:Row)=>["image","video"].includes(String(record.kind))&&record.provider_used!=="creator-upload";
const matches=(value:unknown,id:unknown)=>narrationAssetId(value)===id;
function stageReference(content:unknown,id:unknown){
  if(!content||typeof content!=="object")return false;
  const c=content as {slides?:unknown[];stageData?:{slides?:unknown[]}[]};
  const slides=[...(Array.isArray(c.slides)?c.slides:[]),...(Array.isArray(c.stageData)?c.stageData.flatMap(s=>Array.isArray(s?.slides)?s.slides:[]):[])];
  return slides.some(raw=>{
    if(!raw||typeof raw!=="object")return false;
    const slide=raw as {media?:{url?:string};items?:{imageUrl?:string}[]};
    return matches(slide.media?.url,id)||!!slide.items?.some(i=>matches(i?.imageUrl,id));
  });
}
export async function generatedVisualScope(record:Row,course?:string,lesson?:string){return narrationCourseScope(record,course,lesson);}
export async function canReadGeneratedVisual(record:Row,viewer:Viewer,scope:string):Promise<boolean>{
  if(!isGeneratedVisual(record)||record.removed_at||!scope||scope.length>200)return false;
  const row=await oneRow("SELECT * FROM learn_courses WHERE id=?",[scope]);
  if(!row)return false;
  const sameCourse=String(record.course_id??"")===scope;
  if(viewer&&sameCourse&&await isCourseStaff(row,viewer.sub,viewer.role==="admin"))return true;
  if(row.withdrawal_state==="access_revoked"||row.status!=="published"||row.visibility==="private")return false;
  // Public covers must be present in the approved edition, never an unpublished
  // provider replacement. Older generated cache references must be canonical.
  const explorer=String(row.origin_mode??"explorer")==="explorer";
  let live:Record<string,unknown>|null=null;
  try{live=row.live_snapshot_json?JSON.parse(String(row.live_snapshot_json)):null;}catch{return false;}
  if(!explorer&&!live&&row.review_status!=="approved")return false;
  if(matches(live?live.coverImageUrl:row.cover_image_url,record.id))return true;
  try{
    const detail=await getCourseDetail(scope,viewer?.sub??null,false,viewer?.role??null,{allowIncompleteForEditor:true,skipPreviewAnalytics:true});
    return detail.modules.some(m=>m.lessons.some(l=>!l.isLocked&&(
      matches(l.mediaUrl,record.id)||matches(l.videoUrl,record.id)||(sameCourse&&stageReference(l.content,record.id))
    )));
  }catch{return false;}
}
export async function signGeneratedVisual(record:Row,viewer:Viewer,scope:string){
 const grant=await signOriginalGrant({...record,course_id:scope},viewer);
 return `/v1/learn/media/${encodeURIComponent(String(record.id))}?scope=${encodeURIComponent(scope)}&grant=${encodeURIComponent(grant)}`;
}
export async function verifyGeneratedVisual(record:Row,viewer:Viewer,scope:string,grant:string){
 if(!scope||scope.length>200)return false;
 const ticket=await verifyOriginalGrant(grant,{...record,course_id:scope});
 return ticket.valid&&(!viewer||ticket.viewer?.sub===viewer.sub)&&await canReadGeneratedVisual(record,ticket.viewer,scope);
}
