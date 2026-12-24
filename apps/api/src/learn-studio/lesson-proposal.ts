import {z} from "zod";
import {SignJWT,jwtVerify} from "jose";
import {sha256Hex} from "./ai/media-store.js";

const chart=z.object({
  type:z.enum(["bar","pie","donut","line"]),title:z.string().min(1).max(160),unit:z.string().max(40).optional(),
  source:z.string().max(300),isIllustrative:z.literal(true),showLegend:z.boolean().optional(),
  accessibleSummary:z.string().min(1).max(1000),
  series:z.array(z.object({label:z.string().min(1).max(80),value:z.number().finite().min(-1e12).max(1e12)})).min(2).max(20),
}).refine(c=>!["pie","donut"].includes(c.type)||(c.series.every(p=>p.value>=0)&&c.series.some(p=>p.value>0)),"Invalid pie data")
  .transform(c=>({...c,source:"Illustrative example — not measured data",isIllustrative:true as const}));
const appendSlide=z.object({
  id:z.string().min(1).max(160),heading:z.string().trim().min(1).max(200),template:z.enum(["chart_visual","text_image_split"]),
  bullets:z.array(z.string().trim().min(1).max(400)).min(1).max(6),takeaway:z.string().trim().min(1).max(400),chart:chart.optional(),
}).strict().refine(s=>s.template==="chart_visual"?!!s.chart:!s.chart,"Chart matches template");
const snapshot=z.record(z.string(),z.unknown()).refine(s=>JSON.stringify(s).length<=1_500_000,"Undo snapshot is too large");
export const lessonProposalEditSchema=z.object({
  expectedRevision:z.number().int().positive(),appendSlide:appendSlide.optional(),appendStudyNotes:z.string().trim().min(1).max(4000).optional(),
  restoreContent:snapshot.optional(),undoGrant:z.string().max(4000).optional(),
}).strict().refine(b=>b.restoreContent?!!b.undoGrant&&!b.appendSlide&&!b.appendStudyNotes:!b.undoGrant&&!!(b.appendSlide||b.appendStudyNotes),"Select an append or a valid undo");
type Scope={courseId:string;lessonId:string;userId:string;revision:number};
const key=()=>{if(!process.env.JWT_SECRET)throw Error("JWT_SECRET is not configured");return new TextEncoder().encode(process.env.JWT_SECRET);};
const audience="peebee-lesson-draft-undo";
export async function issueLessonUndo(scope:Scope,content:unknown){
  return new SignJWT({course:scope.courseId,lesson:scope.lessonId,revision:scope.revision,digest:await sha256Hex(JSON.stringify(content))})
    .setProtectedHeader({alg:"HS256"}).setIssuer("peebee-api").setAudience(audience).setSubject(scope.userId).setIssuedAt().setExpirationTime("30m").sign(key());
}
export async function verifyLessonUndo(scope:Scope,content:unknown,grant:string){
  try{
    const {payload}=await jwtVerify(grant,key(),{algorithms:["HS256"],issuer:"peebee-api",audience});
    return payload.sub===scope.userId&&payload.course===scope.courseId&&payload.lesson===scope.lessonId&&payload.revision===scope.revision&&
      payload.digest===await sha256Hex(JSON.stringify(content));
  }catch{return false;}
}
