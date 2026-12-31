import {Hono} from "hono";
import {z} from "zod";
import {db,executeBatch,requireChangedRow} from "../db/client.js";
import {hasTable,hasColumn} from "../lib/schema.js";
import {getPlatformEnvironment} from "../lib/settings.js";
import {getBoolSetting,getNumSetting} from "./entitlements.js";
import {isCredentialsEncryptionConfigured,encryptSecret,decryptSecret} from "../lib/crypto.js";
import {newId} from "../lib/ids.js";
import {consume,tooManyRequests} from "../lib/ratelimit.js";
import {LearnStudioError,oneRow} from "./service.js";
import {configuredPlayProduct,createPlayPublisherClient,hashPlayToken,playAccountBinding,playPublisherConfigured,validPurchaseToken,PEEBEE_PLAY_PACKAGE,type PlayPublisherClient,type PlayProduct,type VerifiedPlayPurchase} from "./play-verifier.js";

type Row=Record<string,unknown>;
const DAY=86_400;
const reject=(status:400|403|404|409|503,code:string,message:string):never=>{throw new LearnStudioError(status,code,message);};
let testPublisher:PlayPublisherClient|null=null;
/** Synthetic test injection only; never selectable over HTTP. */
export function setLearnPlayPublisherTestOverride(client:PlayPublisherClient|null){testPublisher=client;}
const publisher=()=>testPublisher??createPlayPublisherClient();
const schemaReady=async()=>await hasTable("learn_play_deep_pass_receipts")&&await hasColumn("learn_play_deep_pass_receipts","consume_lock_until")&&await hasTable("learn_deep_pass_receipts")&&await hasColumn("wallet_ledger","idempotency_key")&&await hasColumn("wallet_ledger","wallet_id");
async function configured(){
 const product=configuredPlayProduct();
 if(!product||process.env.LEARN_DEEP_PLAY_READY!=="true"||process.env.LEARN_DEEP_PLAY_NATIVE_READY!=="true"||!isCredentialsEncryptionConfigured()||(!testPublisher&&!playPublisherConfigured())||!await schemaReady()||await getPlatformEnvironment()!=="live")return null;
 return product;
}
async function purchaseEnabled(){
 const product=await configured();
 return product&&await getBoolSetting("learn_studio_deep_play_enabled",false)&&await getBoolSetting("learn_studio_deep_paid_enabled",false)&&await getNumSetting("learn_studio_deep_paid_generations_per_day",3)>0&&await getNumSetting("learn_studio_deep_paid_global_per_day",50)>0?product:null;
}
function publicReceipt(r:Row){
 return {id:String(r.id),source:"google_play" as const,amountUgx:null,durationDays:Number(r.duration_days),startsAt:String(r.starts_at),expiresAt:String(r.expires_at),status:String(r.status)};
}
export async function activeVerifiedPlayPass(userId:string){
 if(process.env.LEARN_DEEP_PLAY_READY!=="true"||!await hasTable("learn_play_deep_pass_receipts")||await getPlatformEnvironment()!=="live")return null;
 const r=await oneRow(`SELECT * FROM learn_play_deep_pass_receipts WHERE user_id=? AND status='active' AND consumed_at IS NOT NULL
   AND datetime(starts_at)<=datetime('now') AND datetime(expires_at)>datetime('now') AND datetime(verified_at)>datetime('now','-24 hours') ORDER BY expires_at DESC LIMIT 1`,[userId]);
 return r?publicReceipt(r):null;
}
// Pending consumption also reserves the fixed-term entitlement. Guard both
// the Play and wallet admission paths to avoid concurrent overlapping passes.
export async function playPassReserved(userId:string){
 if(!await hasTable("learn_play_deep_pass_receipts"))return false;
 return !!await oneRow("SELECT id FROM learn_play_deep_pass_receipts WHERE user_id=? AND status IN ('active','pending_consumption') AND datetime(expires_at)>datetime('now') LIMIT 1",[userId]);
}
const verifiedWallet=`EXISTS(SELECT 1 FROM wallet_ledger w WHERE w.user_id=p.user_id AND w.idempotency_key=p.ledger_key AND w.environment='live' AND w.type='order_payment' AND w.amount=-p.amount_ugx AND w.wallet_id IS NULL)`;
async function walletPassExists(userId:string){
 return !!await oneRow(`SELECT id FROM learn_deep_pass_receipts p WHERE user_id=? AND status='active' AND datetime(expires_at)>datetime('now') AND ${verifiedWallet}`,[userId]);
}
async function existing(hash:string){return oneRow("SELECT * FROM learn_play_deep_pass_receipts WHERE token_hash=?",[hash]);}
function matchesReceipt(r:Row,proof:VerifiedPlayPurchase){
 return String(r.order_id)===proof.orderId&&String(r.product_id)===proof.productId&&String(r.account_binding)===proof.accountBinding&&Date.parse(String(r.purchase_completed_at))===Date.parse(proof.completedAt);
}
async function confirmConsumed(r:Row,proof:VerifiedPlayPurchase){
 if(!proof.consumed||!proof.acknowledged||!matchesReceipt(r,proof))return false;
 const result=await db.execute({sql:`UPDATE learn_play_deep_pass_receipts SET status=CASE WHEN datetime(expires_at)>datetime('now') THEN 'active' ELSE 'expired' END,
   consumed_at=COALESCE(consumed_at,datetime('now')),verified_at=datetime('now'),consume_lock_until=NULL
   WHERE id=? AND status IN ('pending_consumption','active') AND token_hash=?`,args:[String(r.id),String(r.token_hash)]});
 return result.rowsAffected===1;
}
async function markRevoked(row:Row){
 await db.execute({sql:"UPDATE learn_play_deep_pass_receipts SET status='revoked',verified_at=datetime('now'),consume_lock_until=NULL WHERE id=? AND status IN ('pending_consumption','active')",args:[String(row.id)]});
}
function storedProduct(row:Row):PlayProduct{return {productId:String(row.product_id),durationDays:Number(row.duration_days)};}

/** Parent Deep Learn routes already require auth. No direct client access to
 * Google Publisher credentials, no direct wallet or provider ledger posting. */
export const playPassRoutes=new Hono();
playPassRoutes.onError((err,c)=>err instanceof LearnStudioError?c.json({error:err.code,message:err.message},err.status):c.json({error:"play_receipt_unavailable",message:"Unable to confirm the Play receipt. Keep your receipt and retry; no extra purchase is needed."},503));
playPassRoutes.get("/deep-pass/play-config",async c=>{
 const user=c.get("user");c.header("Cache-Control","private, no-store");
 const product=user.practice||user.guestOrderId?null:await purchaseEnabled();
 if(!product)return c.json({purchaseAvailable:false,recoveryAvailable:false,productId:null,accountBinding:null,durationDays:null,autoRenews:false});
 const unavailable=await walletPassExists(user.sub)||await playPassReserved(user.sub);
 return c.json({purchaseAvailable:!unavailable,recoveryAvailable:true,productId:product.productId,accountBinding:await playAccountBinding(user.sub),durationDays:product.durationDays,autoRenews:false,packageName:PEEBEE_PLAY_PACKAGE});
});
playPassRoutes.post("/deep-pass/play-verify",async c=>{
 const user=c.get("user");c.header("Cache-Control","private, no-store");
 const configuredProduct=user.practice||user.guestOrderId?null:await purchaseEnabled();
 if(!configuredProduct)reject(403,"play_checkout_unavailable","Google Play verification is not enabled.");
 const parsed=z.object({purchaseToken:z.string().min(8).max(4096),confirm:z.literal(true)}).strict().safeParse(await c.req.json().catch(()=>null));
 if(!parsed.success||!validPurchaseToken(parsed.data.purchaseToken))reject(400,"invalid_play_receipt","Provide the purchase token from Google Play and confirm receipt verification.");
 const token=(parsed as {success:true;data:{purchaseToken:string}}).data.purchaseToken;
 const quota=await consume(`learn-play-verify:${user.sub}`,25,DAY);
 if(!quota.allowed)return tooManyRequests(c,quota,"Play receipt verification limit reached. Try later.");
 const cap=await consume("learn-play-verify:global",500,DAY);
 if(!cap.allowed)return tooManyRequests(c,cap,"Verification is at capacity. Retry the same receipt later.");
 const hash=await hashPlayToken(token);
 let row=await existing(hash);
 if(row&&row.user_id!==user.sub)reject(404,"play_receipt_not_found","This Play receipt does not belong to this account.");
 if(row?.status==="revoked"||row?.status==="expired")reject(409,"play_pass_inactive","This Play receipt is no longer active.");
 const product=row?storedProduct(row):configuredProduct!;
 const binding=row?String(row.account_binding):await playAccountBinding(user.sub);
 const allowTestPurchases=await getBoolSetting("learn_play_allow_test_purchases",false);
 const result=await publisher().verify(token,product,binding,{allowTestPurchases});
 if(result.state==="pending")return c.json({state:"pending",message:"Google Play has not completed this payment. Access is not granted yet."},202);
 if(result.state==="canceled"){if(row)await markRevoked(row);reject(409,"play_purchase_canceled","This Play purchase was canceled or refunded.");}
 if(result.state==="invalid")reject(409,"invalid_play_receipt","Google Play did not return a matching, eligible paid purchase.");
 if(result.state==="unavailable")reject(503,"play_verification_pending","Play could not be reached. Retry the same receipt.");
 const proof=(result as {state:"purchased";receipt:VerifiedPlayPurchase}).receipt;
 if(row&&!matchesReceipt(row,proof))reject(409,"play_receipt_conflict","The verified Play purchase does not match the stored receipt. Contact support.");
 if(!row){
   if(proof.consumed||Date.parse(proof.expiresAt)<=Date.now())reject(409,"play_receipt_needs_review","This previously consumed or expired receipt needs support review. No new pass was granted.");
   const encrypted=await encryptSecret(token),id=newId("lplay");
   try{
     await executeBatch([{sql:`INSERT INTO learn_play_deep_pass_receipts(id,user_id,token_hash,token_ciphertext,product_id,order_id,account_binding,purchase_completed_at,duration_days,starts_at,expires_at,status,verified_at)
       SELECT ?,?,?,?,?,?,?,?,?,?,?,'pending_consumption',datetime('now') WHERE NOT EXISTS(SELECT 1 FROM learn_play_deep_pass_receipts WHERE user_id=? AND status IN ('active','pending_consumption') AND datetime(expires_at)>datetime('now'))
        AND NOT EXISTS(SELECT 1 FROM learn_deep_pass_receipts p WHERE user_id=? AND status='active' AND datetime(expires_at)>datetime('now') AND ${verifiedWallet})`,
       args:[id,user.sub,hash,encrypted,product.productId,proof.orderId,binding,proof.completedAt,product.durationDays,proof.startsAt,proof.expiresAt,user.sub,user.sub]},requireChangedRow]);
   }catch{
     row=await existing(hash);
     if(!row||row.user_id!==user.sub)reject(409,"play_overlap_or_conflict","An existing or overlapping pass needs support review. This receipt has not been consumed.");
   }
   row=await existing(hash);
 }
 if(!row||row.user_id!==user.sub||!matchesReceipt(row,proof))reject(409,"play_receipt_conflict","This receipt could not be safely reserved.");
 let confirmed=proof;
 if(!proof.consumed||!proof.acknowledged){
   if(row!.status!=="pending_consumption")reject(409,"play_receipt_needs_review","The saved pass and Play acknowledgement state disagree. Contact support.");
   // Only one request may perform consumption for this pending reservation.
   const lock=await db.execute({sql:`UPDATE learn_play_deep_pass_receipts SET consume_lock_until=datetime('now','+45 seconds')
     WHERE id=? AND status='pending_consumption' AND (consume_lock_until IS NULL OR consume_lock_until<=datetime('now'))`,args:[String(row!.id)]});
   if(lock.rowsAffected!==1)return c.json({state:"pending",message:"A receipt confirmation is already running. Retry the same receipt shortly."},202);
   if(!proof.consumed)await publisher().consume(token,product);
   const latest=await publisher().verify(token,product,binding,{allowTestPurchases});
   if(latest.state==="canceled"){await markRevoked(row!);reject(409,"play_purchase_canceled","Google Play canceled this purchase.");}
   if(latest.state!=="purchased"||!latest.receipt.consumed||!latest.receipt.acknowledged){
     return c.json({state:"pending",message:"Receipt reserved. Google Play acknowledgement is not verified yet. Retry the same receipt; do not repurchase."},202);
   }
   confirmed=latest.receipt;
 }
 if(!await confirmConsumed(row!,confirmed))reject(409,"play_receipt_conflict","The reserved receipt changed. Review it again.");
 const fresh=await existing(hash);
 if(fresh?.status!=="active")reject(409,"play_pass_expired","This Play receipt is not currently active.");
 return c.json({state:"active",receipt:publicReceipt(fresh!),autoRenews:false});
});

/** Refresh existing active Play proofs. No provider request without explicit
 * deployment readiness and encrypted receipt schema. Invalid/unavailable
 * responses never refresh access; confirmed cancellation revokes the pass. */
export async function sweepPlayPassVerification(){
 if(!await configured())return {checked:0,revoked:0};
 const rows=await db.execute("SELECT * FROM learn_play_deep_pass_receipts WHERE status IN ('active','pending_consumption') AND datetime(expires_at)>datetime('now') AND ((status='active' AND datetime(verified_at)<=datetime('now','-12 hours')) OR (status='pending_consumption' AND (consume_lock_until IS NULL OR consume_lock_until<=datetime('now')) AND datetime(verified_at)<=datetime('now','-1 minute'))) ORDER BY CASE WHEN status='active' THEN 0 ELSE 1 END, verified_at LIMIT 15");
 let checked=0,revoked=0;
 for(const row of rows.rows){
   try{
     const token=await decryptSecret(String(row.token_ciphertext));
     const result=await publisher().verify(token,storedProduct(row),String(row.account_binding));checked++;
     if(result.state==="canceled"){await markRevoked(row);revoked++;}
     else if(result.state==="purchased"&&result.receipt.consumed&&result.receipt.acknowledged&&matchesReceipt(row,result.receipt))await confirmConsumed(row,result.receipt);
   }catch{/* Do not refresh an unverified receipt or log credential material. */}
 }
 return {checked,revoked};
}
