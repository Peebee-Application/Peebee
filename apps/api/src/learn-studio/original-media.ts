import { SignJWT, jwtVerify } from "jose";
import { isCourseStaff } from "./entitlements.js";
import { getCourseDetail, oneRow } from "./service.js";

type Viewer = { sub: string; role: string; jti?: string; iat?: number } | null;
type Row = Record<string, unknown>;
const audience="peebee-learn-original-media";
const key=()=>{ if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET is not configured");return new TextEncoder().encode(process.env.JWT_SECRET); };

export async function canReadOriginal(record: Row, viewer: Viewer): Promise<boolean> {
  const courseId=String(record.course_id ?? "");
  if (!courseId || record.provider_used!=="creator-upload" || Number(record.rights_confirmed)!==1) return false;
  const course=await oneRow("SELECT * FROM learn_courses WHERE id=?", [courseId]);
  if(!course) return false;
  if(viewer && await isCourseStaff(course,viewer.sub,viewer.role==="admin")) return true;
  // Students can view only materials referenced by a readable lesson in the
  // reviewed live edition, never assets only in a school/provider draft.
  if(course.status!=="published" || course.visibility==="private" || !course.live_snapshot_json || course.withdrawal_state==="access_revoked") return false;
  try {
    const detail=await getCourseDetail(courseId,viewer?.sub??null,false,viewer?.role??null);
    return detail.modules.some(m=>m.lessons.some(l=>!l.isLocked && l.attachments?.some(a=>a.assetId===record.id && a.rightsConfirmed)));
  } catch {return false;}
}

export async function signOriginalGrant(record: Row, viewer: Viewer): Promise<string> {
  return new SignJWT({asset:String(record.id),course:String(record.course_id),role:viewer?.role??"anonymous",sessionId:viewer?.jti,sessionIssuedAt:viewer?.iat})
    .setProtectedHeader({alg:"HS256"}).setIssuer("peebee-api").setAudience(audience)
    .setSubject(viewer?.sub??"anonymous").setIssuedAt().setExpirationTime("5m").sign(key());
}

export async function verifyOriginalGrant(token: string, record: Row): Promise<{valid:boolean;viewer:Viewer}> {
  try {
    const {payload}=await jwtVerify(token,key(),{algorithms:["HS256"],issuer:"peebee-api",audience});
    if(payload.asset!==record.id || payload.course!==record.course_id || typeof payload.sub!=="string") return {valid:false,viewer:null};
    if(payload.sub==="anonymous") return {valid:payload.role==="anonymous",viewer:null};
    // Recheck that the selected account still exists and do not elevate a
    // former administrator from an already-issued media ticket.
    if(typeof payload.sessionId!=="string" || typeof payload.sessionIssuedAt!=="number") return {valid:false,viewer:null};
    const account=await oneRow("SELECT id,role,status,sessions_valid_from,force_password_change,(SELECT 1 FROM revoked_sessions WHERE jti=?) AS revoked FROM users WHERE id=?",[payload.sessionId,payload.sub]);
    if(!account || account.status==="suspended" || account.revoked || account.force_password_change || (account.sessions_valid_from && payload.sessionIssuedAt < Date.parse(String(account.sessions_valid_from).replace(" ","T")+"Z")/1000)) return {valid:false,viewer:null};
    return {valid:true,viewer:{sub:payload.sub,role:payload.role==="admin" && account.role==="admin"?"admin":"customer"}};
  } catch{return {valid:false,viewer:null};}
}
