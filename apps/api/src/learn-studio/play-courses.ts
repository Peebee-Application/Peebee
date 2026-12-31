import {Hono} from "hono";
import {z} from "zod";
import {db,executeBatch,requireChangedRow} from "../db/client.js";
import {hasTable,hasColumn} from "../lib/schema.js";
import {getPlatformEnvironment} from "../lib/settings.js";
import {getBoolSetting} from "./entitlements.js";
import {isCredentialsEncryptionConfigured,encryptSecret,decryptSecret} from "../lib/crypto.js";
import {newId} from "../lib/ids.js";
import {consume,tooManyRequests} from "../lib/ratelimit.js";
import {LearnStudioError,oneRow} from "./service.js";
import {
  createPlayPublisherClient,
  hashPlayToken,
  playAccountBinding,
  playPublisherCredentialsConfigured,
  validPurchaseToken,
  PEEBEE_PLAY_PACKAGE,
  type PlayPublisherClient,
  type VerifiedPlayCoursePurchase,
} from "./play-verifier.js";

type Row=Record<string,unknown>;
const DAY=86_400;
const reject=(status:400|403|404|409|503,code:string,message:string):never=>{throw new LearnStudioError(status,code,message);};
const TIER_RE=/^([1-9][0-9]{0,8}):([a-z0-9][a-z0-9._-]{0,119})$/;

let testCoursePublisher:PlayPublisherClient|null=null;
/** Synthetic test injection only; never selectable over HTTP. */
export function setLearnCoursePlayPublisherTestOverride(client:PlayPublisherClient|null){testCoursePublisher=client;}
const publisher=()=>testCoursePublisher??createPlayPublisherClient();

export type PlayPriceTier={maxPriceUgx:number;productId:string};
export function parsePlayPriceTiers(raw:unknown):PlayPriceTier[]{
  const list=Array.isArray(raw)?raw:typeof raw==="string"?(()=>{try{const p=JSON.parse(raw);return Array.isArray(p)?p:[];}catch{return raw.split(",").map(s=>s.trim()).filter(Boolean);}})():[];
  const out:PlayPriceTier[]=[];
  for(const item of list){
    if(typeof item!=="string")continue;
    const m=TIER_RE.exec(item.trim());
    if(!m)continue;
    out.push({maxPriceUgx:Number(m[1]),productId:m[2]});
  }
  return out.sort((a,b)=>a.maxPriceUgx-b.maxPriceUgx);
}
export function pickPlaySkuForPrice(priceUgx:number,tiers:PlayPriceTier[]):string|null{
  if(!Number.isFinite(priceUgx)||priceUgx<=0||tiers.length===0)return null;
  const match=tiers.find(t=>t.maxPriceUgx>=priceUgx);
  return match?.productId??null;
}

const schemaReady=async()=>await hasTable("learn_play_course_receipts")&&await hasColumn("learn_play_course_receipts","consume_lock_until");

async function configured(){
  if(process.env.LEARN_DEEP_PLAY_READY!=="true"||process.env.LEARN_DEEP_PLAY_NATIVE_READY!=="true"||!isCredentialsEncryptionConfigured()||(!testCoursePublisher&&!playPublisherCredentialsConfigured())||!await schemaReady()||await getPlatformEnvironment()!=="live")return null;
  return true;
}

async function enabledTiers():Promise<PlayPriceTier[]|null>{
  if(!await configured())return null;
  if(!await getBoolSetting("learn_course_play_enabled",false))return null;
  const row=await oneRow("SELECT value FROM settings WHERE key='learn_course_play_tiers' LIMIT 1");
  const tiers=parsePlayPriceTiers(row?.value??[]);
  return tiers.length>0?tiers:null;
}

type CourseTarget=
  |{kind:"learn";id:string;priceUgx:number;creatorId:string;certificatePrice:number}
  |{kind:"edu";id:string;priceUgx:number;schoolId:string};

async function findCourseTarget(courseId:string):Promise<CourseTarget|null>{
  if(await hasTable("learn_courses")){
    const row=await oneRow("SELECT id,creator_id,monetization_type,price_amount,certificate_price_amount,status,visibility FROM learn_courses WHERE id=? LIMIT 1",[courseId]);
    if(row&&String(row.status)==="published"&&String(row.visibility)==="public"){
      const priceUgx=String(row.monetization_type)==="paid"?Math.max(0,Number(row.price_amount??0)):0;
      return {kind:"learn",id:String(row.id),priceUgx,creatorId:String(row.creator_id??""),certificatePrice:Number(row.certificate_price_amount??0)};
    }
  }
  if(await hasTable("edu_courses")){
    const row=await oneRow("SELECT id,school_id,price_ugx,status FROM edu_courses WHERE id=? LIMIT 1",[courseId]);
    if(row&&String(row.status)==="published"){
      return {kind:"edu",id:String(row.id),priceUgx:Math.max(0,Number(row.price_ugx??0)),schoolId:String(row.school_id??"")};
    }
  }
  return null;
}

async function alreadyOwnsCourse(userId:string,target:CourseTarget):Promise<boolean>{
  if(target.kind==="learn"){
    if(target.creatorId===userId)return true;
    if(!await hasTable("learn_enrollments"))return false;
    const row=await oneRow("SELECT has_paid_course FROM learn_enrollments WHERE user_id=? AND course_id=? LIMIT 1",[userId,target.id]);
    return Boolean(row&&Number(row.has_paid_course)===1);
  }
  if(!await hasTable("edu_enrollments"))return false;
  const row=await oneRow("SELECT status FROM edu_enrollments WHERE user_id=? AND course_id=? LIMIT 1",[userId,target.id]);
  return Boolean(row&&String(row.status)==="active");
}

async function grantCourseEnrollment(userId:string,target:CourseTarget){
  if(target.kind==="learn"){
    const existing=await oneRow("SELECT id FROM learn_enrollments WHERE user_id=? AND course_id=? LIMIT 1",[userId,target.id]);
    if(existing){
      await db.execute({sql:"UPDATE learn_enrollments SET has_paid_course=1 WHERE user_id=? AND course_id=?",args:[userId,target.id]});
    }else{
      const freeCert=target.certificatePrice<=0?1:0;
      await db.execute({
        sql:"INSERT INTO learn_enrollments (id,user_id,course_id,progress_pct,has_paid_course,has_paid_certificate) VALUES (?,?,?,0,1,?)",
        args:[newId("lenr"),userId,target.id,freeCert],
      });
      await db.execute({sql:"UPDATE learn_courses SET enroll_count=enroll_count+1 WHERE id=?",args:[target.id]});
    }
    return;
  }
  await db.execute({
    sql:`INSERT INTO edu_enrollments (id,course_id,school_id,user_id,status,price_paid_ugx,commission_ugx,environment)
         VALUES (?,?,?,?,'active',0,0,'live')
         ON CONFLICT(course_id,user_id) DO UPDATE SET status='active',environment='live'`,
    args:[newId("enr"),target.id,target.schoolId,userId],
  });
}

async function existingReceipt(hash:string){return oneRow("SELECT * FROM learn_play_course_receipts WHERE token_hash=?",[hash]);}
function matchesReceipt(r:Row,proof:VerifiedPlayCoursePurchase,courseId:string){
  return String(r.course_id)===courseId&&String(r.order_id)===proof.orderId&&String(r.product_id)===proof.productId&&String(r.account_binding)===proof.accountBinding&&Date.parse(String(r.purchase_completed_at))===Date.parse(proof.completedAt);
}
async function markRevoked(row:Row){
  await db.execute({sql:"UPDATE learn_play_course_receipts SET status='revoked',verified_at=datetime('now'),consume_lock_until=NULL WHERE id=? AND status IN ('pending_consumption','active')",args:[String(row.id)]});
}
async function verifyWithClient(token:string,productId:string,binding:string,allowTestPurchases:boolean){
  const client=publisher();
  if(!client.verifyProduct)return {state:"unavailable" as const};
  return client.verifyProduct(token,productId,binding,{allowTestPurchases});
}
async function consumeWithClient(token:string,productId:string){
  const client=publisher();
  if(!client.consumeProduct)return false;
  return client.consumeProduct(token,productId);
}

/** Mounted under authenticated Learn Studio routes (/v1/learn/...).
 * Uses Google Play Developer API productsv2 + server-side consume.
 * Never trusts client price, SKU, or purchase state; never debits Peebee wallet. */
export const playCourseRoutes=new Hono();
playCourseRoutes.onError((err,c)=>err instanceof LearnStudioError?c.json({error:err.code,message:err.message},err.status):c.json({error:"play_receipt_unavailable",message:"Unable to confirm the Play receipt. Keep your receipt and retry; no extra purchase is needed."},503));

playCourseRoutes.get("/courses/:id/play-config",async c=>{
  const user=c.get("user");c.header("Cache-Control","private, no-store");
  const courseId=c.req.param("id");
  const tiers=user.practice||user.guestOrderId?null:await enabledTiers();
  if(!tiers)return c.json({purchaseAvailable:false,recoveryAvailable:false,productId:null,accountBinding:null,alreadyEnrolled:false,autoRenews:false});
  const target=await findCourseTarget(courseId);
  if(!target||target.priceUgx<=0)return c.json({purchaseAvailable:false,recoveryAvailable:false,productId:null,accountBinding:null,alreadyEnrolled:false,autoRenews:false});
  const owned=await alreadyOwnsCourse(user.sub,target);
  const productId=pickPlaySkuForPrice(target.priceUgx,tiers);
  if(!productId)return c.json({purchaseAvailable:false,recoveryAvailable:false,productId:null,accountBinding:null,alreadyEnrolled:owned,autoRenews:false});
  const pendingRow=await oneRow("SELECT id FROM learn_play_course_receipts WHERE user_id=? AND course_id=? AND status IN ('pending_consumption','active') LIMIT 1",[user.sub,courseId]);
  return c.json({
    purchaseAvailable:!owned&&!pendingRow,
    recoveryAvailable:true,
    productId,
    accountBinding:await playAccountBinding(user.sub),
    alreadyEnrolled:owned,
    autoRenews:false,
    packageName:PEEBEE_PLAY_PACKAGE,
  });
});

playCourseRoutes.post("/courses/:id/play-verify",async c=>{
  const user=c.get("user");c.header("Cache-Control","private, no-store");
  const courseId=c.req.param("id");
  const tiers=user.practice||user.guestOrderId?null:await enabledTiers();
  if(!tiers)reject(403,"play_checkout_unavailable","Google Play course billing is not enabled.");
  const target=await findCourseTarget(courseId);
  if(!target||target.priceUgx<=0)reject(404,"course_not_available","This course is not available for Google Play purchase.");
  const parsed=z.object({purchaseToken:z.string().min(8).max(4096),confirm:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));
  if(!parsed.success||!validPurchaseToken(parsed.data.purchaseToken))reject(400,"invalid_play_receipt","Provide the purchase token from Google Play and confirm receipt verification.");
  const token=(parsed as {success:true;data:{purchaseToken:string}}).data.purchaseToken;
  const quota=await consume(`learn-play-course-verify:${user.sub}`,25,DAY);
  if(!quota.allowed)return tooManyRequests(c,quota,"Play receipt verification limit reached. Try later.");
  const cap=await consume("learn-play-course-verify:global",500,DAY);
  if(!cap.allowed)return tooManyRequests(c,cap,"Verification is at capacity. Retry the same receipt later.");

  const hash=await hashPlayToken(token);
  let row=await existingReceipt(hash);
  if(row&&(row.user_id!==user.sub||row.course_id!==courseId))reject(404,"play_receipt_not_found","This Play receipt does not belong to this course or account.");
  if(row?.status==="revoked"||row?.status==="expired")reject(409,"play_purchase_inactive","This Play receipt is no longer active.");

  const expectedSku=row?String(row.product_id):pickPlaySkuForPrice(target!.priceUgx,tiers!);
  if(!expectedSku)reject(409,"play_tier_missing","No Google Play price tier is configured for this course.");
  const binding=row?String(row.account_binding):await playAccountBinding(user.sub);
  const allowTestPurchases=await getBoolSetting("learn_play_allow_test_purchases",false);

  const result=await verifyWithClient(token,expectedSku!,binding,allowTestPurchases);
  if(result.state==="pending")return c.json({state:"pending",message:"Google Play has not completed this payment. Access is not granted yet."},202);
  if(result.state==="canceled"){if(row)await markRevoked(row);reject(409,"play_purchase_canceled","This Play purchase was canceled or refunded.");}
  if(result.state==="invalid")reject(409,"invalid_play_receipt","Google Play did not return a matching, eligible paid purchase.");
  if(result.state==="unavailable")reject(503,"play_verification_pending","Google Play could not be reached. Retry the same receipt.");

  const proof=(result as {state:"purchased";receipt:VerifiedPlayCoursePurchase}).receipt;
  if(row&&!matchesReceipt(row,proof,courseId))reject(409,"play_receipt_conflict","The verified Play purchase does not match the stored receipt. Contact support.");

  if(!row){
    if(proof.consumed)reject(409,"play_receipt_needs_review","This previously consumed receipt needs support review. No new enrollment was granted.");
    const encrypted=await encryptSecret(token),id=newId("lplayc");
    try{
      await executeBatch([{
        sql:`INSERT INTO learn_play_course_receipts(id,user_id,course_id,token_hash,token_ciphertext,product_id,order_id,account_binding,purchase_completed_at,status,verified_at)
             SELECT ?,?,?,?,?,?,?,?,?,'pending_consumption',datetime('now')
             WHERE NOT EXISTS(SELECT 1 FROM learn_play_course_receipts WHERE user_id=? AND course_id=? AND status IN ('pending_consumption','active'))`,
        args:[id,user.sub,courseId,hash,encrypted,expectedSku!,proof.orderId,binding,proof.completedAt,user.sub,courseId],
      },requireChangedRow]);
    }catch{
      row=await existingReceipt(hash);
      if(!row||row.user_id!==user.sub||row.course_id!==courseId)reject(409,"play_overlap_or_conflict","An existing receipt conflicts with this purchase. It has not been consumed.");
    }
    row=await existingReceipt(hash);
  }
  if(!row||row.user_id!==user.sub||!matchesReceipt(row,proof,courseId))reject(409,"play_receipt_conflict","This receipt could not be safely reserved.");

  if(!proof.consumed||!proof.acknowledged){
    if(row!.status!=="pending_consumption")reject(409,"play_receipt_needs_review","The saved receipt and Play acknowledgement state disagree. Contact support.");
    const lock=await db.execute({
      sql:`UPDATE learn_play_course_receipts SET consume_lock_until=datetime('now','+45 seconds')
           WHERE id=? AND status='pending_consumption' AND (consume_lock_until IS NULL OR consume_lock_until<=datetime('now'))`,
      args:[String(row!.id)],
    });
    if(lock.rowsAffected!==1)return c.json({state:"pending",message:"A receipt confirmation is already running. Retry the same receipt shortly."},202);
    if(!proof.consumed)await consumeWithClient(token,expectedSku!);
    const latest=await verifyWithClient(token,expectedSku!,binding,allowTestPurchases);
    if(latest.state==="canceled"){await markRevoked(row!);reject(409,"play_purchase_canceled","Google Play canceled this purchase.");}
    if(latest.state!=="purchased"||!latest.receipt.consumed||!latest.receipt.acknowledged){
      return c.json({state:"pending",message:"Receipt reserved. Google Play acknowledgement is not verified yet. Retry the same receipt; do not repurchase."},202);
    }
  }

  const upd=await db.execute({
    sql:`UPDATE learn_play_course_receipts SET status='active',consumed_at=COALESCE(consumed_at,datetime('now')),verified_at=datetime('now'),consume_lock_until=NULL
         WHERE id=? AND status IN ('pending_consumption','active') AND token_hash=?`,
    args:[String(row!.id),hash],
  });
  if(upd.rowsAffected!==1)reject(409,"play_receipt_conflict","The reserved receipt changed. Review it again.");

  await grantCourseEnrollment(user.sub,target!);
  return c.json({state:"active",courseId,productId:expectedSku!,source:"google_play",autoRenews:false});
});

/** Periodically recovers pending course receipts and checks active ones for refunds. */
export async function sweepPlayCourseVerification(){
  if(!await configured()||!await getBoolSetting("learn_course_play_enabled",false))return {checked:0,revoked:0};
  const allowTestPurchases=await getBoolSetting("learn_play_allow_test_purchases",false);
  const rows=await db.execute("SELECT * FROM learn_play_course_receipts WHERE status IN ('active','pending_consumption') AND ((status='active' AND datetime(verified_at)<=datetime('now','-24 hours')) OR (status='pending_consumption' AND (consume_lock_until IS NULL OR consume_lock_until<=datetime('now')) AND datetime(verified_at)<=datetime('now','-1 minute'))) ORDER BY CASE WHEN status='pending_consumption' THEN 0 ELSE 1 END, verified_at LIMIT 15");
  let checked=0,revoked=0;
  for(const row of rows.rows){
    try{
      const token=await decryptSecret(String(row.token_ciphertext));
      const result=await verifyWithClient(token,String(row.product_id),String(row.account_binding),allowTestPurchases);checked++;
      if(result.state==="canceled"){await markRevoked(row);revoked++;}
      else if(result.state==="purchased"&&result.receipt.consumed&&result.receipt.acknowledged&&matchesReceipt(row,result.receipt,String(row.course_id))){
        await db.execute({
          sql:"UPDATE learn_play_course_receipts SET status='active',consumed_at=COALESCE(consumed_at,datetime('now')),verified_at=datetime('now'),consume_lock_until=NULL WHERE id=? AND status IN ('pending_consumption','active')",
          args:[String(row.id)],
        });
        if(String(row.status)==="pending_consumption"){
          const target=await findCourseTarget(String(row.course_id));
          if(target)await grantCourseEnrollment(String(row.user_id),target);
        }
      }
    }catch{/* Never log receipt tokens or credentials. */}
  }
  return {checked,revoked};
}
