import {Hono} from "hono";
import {z} from "zod";
import {requirePermission} from "../admin/permissions.js";
import {db,executeBatch,requireChangedRow,type DbStatement} from "../db/client.js";
import {newId} from "../lib/ids.js";
import {hasColumn,hasTable} from "../lib/schema.js";
import {getPlatformEnvironment} from "../lib/settings.js";
import {primaryWalletMovementStatements} from "../wallet/service.js";
import {getBoolSetting} from "./entitlements.js";
import {LearnStudioError,oneRow} from "./service.js";

type RefundKind="studio"|"deep-pass";
type Row=Record<string,unknown>;
const fail=(status:400|403|404|409|503,code:string,message:string):never=>{throw new LearnStudioError(status,code,message);};
const kindOf=(value:string):RefundKind=>{if(value!=="studio"&&value!=="deep-pass")fail(404,"refund_not_found","Choose a Learn Studio transaction or Deep Learn pass.");return value as RefundKind;};
const enabled=async()=>process.env.LEARN_STUDIO_REFUNDS_READY==="true"&&await getBoolSetting("learn_studio_wallet_refunds_enabled",false)&&await getPlatformEnvironment()==="live";
const schemaReady=async()=>await hasColumn("wallet_ledger","idempotency_key")&&await hasColumn("wallet_ledger","wallet_id")&&await hasTable("admin_activity_log");
const refundKey=(kind:RefundKind,id:string)=>`learn-${kind}-refund:${id}`;
const validAmount=(v:unknown)=>Number.isSafeInteger(Number(v))&&Number(v)>=0;
async function load(kind:RefundKind,id:string){
 if(kind==="deep-pass"&&!await hasTable("learn_deep_pass_receipts"))fail(409,"deep_pass_migration_pending","Deep Learn receipt storage is not enabled.");
 const tx=await oneRow(kind==="studio"?"SELECT t.*,c.title AS course_title FROM learn_transactions t JOIN learn_courses c ON c.id=t.course_id WHERE t.id=?":"SELECT * FROM learn_deep_pass_receipts WHERE id=?",[id]);
 if(!tx)fail(404,"refund_not_found","The requested Learn receipt was not found.");
 return tx!;
}
function details(kind:RefundKind,tx:Row){
 return {id:String(tx.id),kind,buyerId:String(kind==="studio"?tx.buyer_id:tx.user_id),courseId:kind==="studio"?String(tx.course_id):null,courseTitle:kind==="studio"?String(tx.course_title):"Deep Learn fixed-term pass",
  purchaseKind:kind==="studio"?String(tx.purchase_kind):"deep_pass",grossAmount:Number(kind==="studio"?tx.gross_amount:tx.amount_ugx),
  creatorNet:kind==="studio"?Number(tx.creator_net):0,platformFee:kind==="studio"?Number(tx.platform_fee):0,currency:kind==="studio"?String(tx.currency):"UGX",status:String(tx.status)};
}
async function originalProof(kind:RefundKind,tx:Row){
 const d=details(kind,tx);
 if(!validAmount(d.grossAmount)||d.grossAmount<=0||d.currency!=="UGX")return false;
 if(kind==="studio"){
   if(tx.payment_method!=="wallet"||tx.payment_rail!=="float"||!validAmount(d.creatorNet)||!validAmount(d.platformFee)||d.grossAmount!==d.creatorNet+d.platformFee)return false;
   return !!await oneRow("SELECT id FROM wallet_ledger WHERE id=? AND user_id=? AND type='order_payment' AND amount=? AND environment='live' AND wallet_id IS NULL",[`wl_${d.id}`,d.buyerId,-d.grossAmount]);
 }
 return !!await oneRow("SELECT id FROM wallet_ledger WHERE idempotency_key=? AND user_id=? AND type='order_payment' AND amount=? AND environment='live' AND wallet_id IS NULL",[String(tx.ledger_key),d.buyerId,-d.grossAmount]);
}
async function refundProof(kind:RefundKind,tx:Row){
 const d=details(kind,tx);
 return !!await oneRow("SELECT id FROM wallet_ledger WHERE idempotency_key=? AND user_id=? AND type='refund' AND amount=? AND environment='live' AND wallet_id IS NULL",[refundKey(kind,d.id),d.buyerId,d.grossAmount]);
}
// Same verified-earnings ceiling as payout admission, including reserved and
// paid payouts. A refund cannot quietly create a negative creator balance or
// take the platform's money if the original creator earnings are unavailable.
const availableGuard=`available_balance>=? AND total_earned>=? AND currency='UGX'
 AND ?>=0 AND ? <= COALESCE((SELECT SUM(t.creator_net) FROM learn_transactions t JOIN wallet_ledger w
   ON w.id='wl_'||t.id AND w.user_id=t.buyer_id AND w.amount=-t.gross_amount AND w.type='order_payment' AND w.environment='live' AND w.wallet_id IS NULL
   WHERE t.creator_id=? AND t.status='completed' AND t.payment_method='wallet' AND t.payment_rail='float' AND t.currency='UGX'),0)
 - COALESCE((SELECT SUM(amount) FROM learn_payout_requests WHERE user_id=? AND status IN ('pending','processing','paid')),0)`;
function availableArgs(creator:string,net:number){return [net,net,net,net,creator,creator];}
async function issuedCertificate(tx:Row){
 return tx.purchase_kind==="certificate"&&!!await oneRow("SELECT id FROM learn_certificates WHERE user_id=? AND course_id=? LIMIT 1",[String(tx.buyer_id),String(tx.course_id)]);
}
async function eligibility(kind:RefundKind,tx:Row){
 const d=details(kind,tx),ready=await schemaReady();
 if(!ready)return {eligible:false,replayed:false,reason:"Required wallet receipt and audit schema is unavailable. Reconcile manually."};
 if(tx.status==="refunded")return await refundProof(kind,tx)?{eligible:false,replayed:true,reason:"Refund already credited to the original wallet."}:{eligible:false,replayed:false,reason:"A legacy refunded record has no matching refund ledger entry. Reconcile manually."};
 if((kind==="studio"&&tx.status!=="completed")||(kind==="deep-pass"&&tx.status!=="active"))return {eligible:false,replayed:false,reason:"Only a settled Studio wallet purchase or active pass can be refunded."};
 if(!await originalProof(kind,tx))return {eligible:false,replayed:false,reason:"Original live wallet debit could not be verified. No refund can be credited."};
 if(await refundProof(kind,tx))return {eligible:false,replayed:false,reason:"A refund ledger entry already exists with inconsistent receipt status. Reconcile manually."};
 if(kind==="studio"){
   if(await issuedCertificate(tx))return {eligible:false,replayed:false,reason:"An issued certificate needs manual review; no automatic credential revocation is allowed."};
   if(d.creatorNet>0&&!await oneRow(`SELECT user_id FROM learn_creator_wallets WHERE user_id=? AND ${availableGuard}`,[String(tx.creator_id),...availableArgs(String(tx.creator_id),d.creatorNet)]))return {eligible:false,replayed:false,reason:"Verified creator earnings are not available after pending/paid payouts. Support must reconcile the settlement first."};
 }
 return {eligible:true,replayed:false,reason:"Original live wallet debit and available settlement evidence verified. Explicit finance approval is required."};
}
const refundRequest=z.object({confirm:z.literal(true),expectedAmountUgx:z.number().int().positive(),reason:z.string().trim().min(10).max(500)}).strict();

export const controlledLearnRefundRoutes=new Hono();
controlledLearnRefundRoutes.onError((err,c)=>err instanceof LearnStudioError?c.json({error:err.code,message:err.message},err.status):c.json({error:"refund_review_unavailable",message:"Refund review is unavailable. No additional payment has been authorized; check the same receipt."},503));
controlledLearnRefundRoutes.get("/refunds/:kind/:id",requirePermission("merchant_finance.manage"),async c=>{
 const user=c.get("user");if(user.practice||user.guestOrderId)fail(403,"refund_unavailable","Practice and guest sessions cannot perform live finance operations.");
 const kind=kindOf(c.req.param("kind")??""),tx=await load(kind,c.req.param("id")??"");
 c.header("Cache-Control","private, no-store");
 return c.json({receipt:details(kind,tx),...await eligibility(kind,tx),executionEnabled:await enabled()});
});
controlledLearnRefundRoutes.post("/refunds/:kind/:id",requirePermission("merchant_finance.manage"),async c=>{
 const user=c.get("user");if(user.practice||user.guestOrderId||!await enabled())fail(403,"refund_unavailable","Controlled Learn wallet refunds are not enabled.");
 const kind=kindOf(c.req.param("kind")??""),id=c.req.param("id")??"",tx=await load(kind,id),d=details(kind,tx);
 const parsed=refundRequest.safeParse(await c.req.json().catch(()=>null));
 if(!parsed.success)fail(400,"refund_confirmation_required","Confirm the exact amount and record the support reason.");
 const body=(parsed as {success:true;data:z.infer<typeof refundRequest>}).data;
 if(body.expectedAmountUgx!==d.grossAmount)fail(409,"refund_quote_changed","Review the exact original amount before refunding.");
 const check=await eligibility(kind,tx);
 if(check.replayed)return c.json({ok:true,replay:true,receipt:d});
 if(!check.eligible)fail(409,"refund_reconciliation_required",check.reason);
 const writes:DbStatement[]=[];
 if(kind==="studio"){
   if(d.creatorNet>0)writes.push({sql:`UPDATE learn_creator_wallets SET available_balance=available_balance-?,total_earned=total_earned-?,updated_at=datetime('now')
       WHERE user_id=? AND ${availableGuard}`,args:[d.creatorNet,d.creatorNet,String(tx.creator_id),...availableArgs(String(tx.creator_id),d.creatorNet)]},requireChangedRow);
   const issuedGuard=tx.purchase_kind==="certificate"?"AND NOT EXISTS(SELECT 1 FROM learn_certificates WHERE user_id=learn_transactions.buyer_id AND course_id=learn_transactions.course_id)":"";
   writes.push({sql:`UPDATE learn_transactions SET status='refunded' WHERE id=? AND status='completed' AND buyer_id=? AND gross_amount=? AND creator_id=? AND creator_net=? AND platform_fee=? AND course_id=? AND purchase_kind=? AND payment_method='wallet' AND payment_rail='float' AND currency='UGX'
       AND EXISTS(SELECT 1 FROM wallet_ledger w WHERE w.id='wl_'||learn_transactions.id AND w.user_id=learn_transactions.buyer_id AND w.type='order_payment' AND w.amount=-learn_transactions.gross_amount AND w.environment='live' AND w.wallet_id IS NULL) ${issuedGuard}`,
       args:[id,d.buyerId,d.grossAmount,String(tx.creator_id),d.creatorNet,d.platformFee,String(tx.course_id),String(tx.purchase_kind)]},requireChangedRow);
   // Preserve independent course/certificate purchases, school assignments
   // and free access. Keep all historical attempts/progress and credentials.
   const flag=tx.purchase_kind==="certificate"?"has_paid_certificate":"has_paid_course";
   writes.push({sql:`UPDATE learn_enrollments SET ${flag}=CASE WHEN EXISTS(SELECT 1 FROM learn_transactions t
           WHERE t.buyer_id=learn_enrollments.user_id AND t.course_id=learn_enrollments.course_id AND t.purchase_kind=? AND t.status='completed') THEN 1 ELSE 0 END
           WHERE user_id=? AND course_id=?`,args:[String(tx.purchase_kind),d.buyerId,String(tx.course_id)]});
 }else{
   writes.push({sql:`UPDATE learn_deep_pass_receipts SET status='refunded' WHERE id=? AND status='active' AND user_id=? AND amount_ugx=? AND ledger_key=?
       AND EXISTS(SELECT 1 FROM wallet_ledger w WHERE w.idempotency_key=learn_deep_pass_receipts.ledger_key AND w.user_id=learn_deep_pass_receipts.user_id AND w.amount=-learn_deep_pass_receipts.amount_ugx AND w.type='order_payment' AND w.environment='live' AND w.wallet_id IS NULL)`,
       args:[id,d.buyerId,d.grossAmount,String(tx.ledger_key)]},requireChangedRow);
 }
 const credit=await primaryWalletMovementStatements({userId:d.buyerId,amount:d.grossAmount,environment:"live",type:"refund",note:`Learn wallet refund ${id}`,actorId:user.sub,idempotencyKey:refundKey(kind,id)});
 if(!credit)fail(503,"refund_wallet_unavailable","The original wallet is unavailable.");
 writes.push(...credit!);
 writes.push({sql:`INSERT INTO admin_activity_log(id,actor_id,actor_name,actor_role,action,entity_type,entity_id,summary,before_json,after_json,revertible)
      VALUES(?,?,?,?,?,?,?,?,?,?,0)`,args:[newId("act"),user.sub,String(user.name??"Finance admin"),user.adminRole??null,"learning.wallet_refunded",kind,id,"Controlled Learn refund credited to original wallet",JSON.stringify({status:d.status,amountUgx:d.grossAmount}),JSON.stringify({status:"refunded",reason:body.reason,amountUgx:d.grossAmount})]});
 try{await executeBatch(writes);}catch{
   const fresh=await load(kind,id);
   if(fresh.status==="refunded"&&await refundProof(kind,fresh))return c.json({ok:true,replay:true,receipt:details(kind,fresh)});
   fail(409,"refund_changed","Receipt, creator settlement or credential changed. No extra refund was credited. Review again.");
 }
 c.header("Cache-Control","private, no-store");
 return c.json({ok:true,replay:false,receipt:{...d,status:"refunded"}});
});
