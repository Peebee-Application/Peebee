import {db,requireChangedRow} from "../db/client.js";
import {inPractice} from "../db/practice-context.js";
import {getPlatformEnvironment} from "../lib/settings.js";
import {getChannelsConfig} from "../channels/settings.js";
import {hasTable} from "../lib/schema.js";
import {ChannelsError} from "../channels/common.js";
import {findActiveUserWithRoleById} from "../auth/roles.js";
import {personalWalletIsActive} from "../wallet/personal-wallet.js";
import {getWalletCap,transferWallet} from "../wallet/service.js";
const denied=()=>new ChannelsError("group_refund_unavailable","This membership refund is unavailable.",404);
export async function refundsSchemaReady(){return !inPractice()&&await hasTable("clarion_group_refunds");}
async function gate(){if(!await refundsSchemaReady()||!(await getChannelsConfig()).groups.refundsEnabled)throw denied();return getPlatformEnvironment();}
export async function listRefunds(actor:string|null){
 const env=await gate();
 const r=await db.execute({sql:`SELECT r.membership_id,r.reason,r.status,r.requested_at,r.consented_at,r.refunded_at,r.review_reason,m.group_id,m.price_ugx,m.payer_id,m.beneficiary_id FROM clarion_group_refunds r JOIN clarion_group_paid_memberships m ON m.id=r.membership_id WHERE m.environment=? ${actor?"AND (m.payer_id=? OR m.beneficiary_id=?)":""} ORDER BY r.requested_at DESC LIMIT 100`,args:actor?[env,actor,actor]:[env]});
 return {refunds:actor?r.rows.map(({payer_id,beneficiary_id,...rest})=>({...rest,viewerRole:payer_id===actor?"payer":"beneficiary"})):r.rows};
}
export async function requestRefund(actor:string,id:string,reason:string){
 const env=await gate();
 const windowDays=(await getChannelsConfig()).groups.refundWindowDays ?? 30;
 const existingMembership=(await db.execute({sql:"SELECT id,starts_at FROM clarion_group_paid_memberships WHERE id=? AND payer_id=? AND environment=?",args:[id,actor,env]})).rows[0];
 if(!existingMembership)throw denied();
 const startedMs=Date.parse(String(existingMembership.starts_at));
 if(Number.isFinite(startedMs)&&Date.now()-startedMs>windowDays*86_400_000){
  const old=(await db.execute({sql:"SELECT r.status FROM clarion_group_refunds r WHERE r.membership_id=?",args:[id]})).rows[0];
  if(old)return {status:old.status};
  throw new ChannelsError("refund_window_expired",`Refund requests must be submitted within ${windowDays} days of payment.`,409);
 }
 const r=await db.execute({sql:"INSERT INTO clarion_group_refunds(membership_id,reason) SELECT id,? FROM clarion_group_paid_memberships WHERE id=? AND payer_id=? AND environment=? ON CONFLICT(membership_id) DO NOTHING",args:[reason,id,actor,env]});
 if(!r.rowsAffected){const old=await db.execute({sql:"SELECT r.status FROM clarion_group_refunds r JOIN clarion_group_paid_memberships m ON m.id=r.membership_id WHERE m.id=? AND m.payer_id=? AND m.environment=?",args:[id,actor,env]});if(!old.rows.length)throw denied();return {status:old.rows[0].status};}
 return {status:"requested"};
}
export async function consentRefund(actor:string,id:string,amount:number){
 const env=await gate();
 const r=await db.execute({sql:"UPDATE clarion_group_refunds SET status='consented',consented_at=CURRENT_TIMESTAMP WHERE membership_id=? AND status='requested' AND EXISTS(SELECT 1 FROM clarion_group_paid_memberships m WHERE m.id=membership_id AND m.beneficiary_id=? AND m.environment=? AND m.price_ugx=?)",args:[id,actor,env,amount]});if(!r.rowsAffected)throw denied();return {status:"consented"};
}
export async function executeGroupRefund(staff:string,id:string,reason:string){
 const env=await gate();
 const row=(await db.execute({sql:"SELECT m.*,r.status FROM clarion_group_paid_memberships m JOIN clarion_group_refunds r ON r.membership_id=m.id WHERE m.id=? AND m.environment=?",args:[id,env]})).rows[0];
 if(!row||row.status==="requested")throw denied();if(row.status==="refunded")return {status:"refunded",amountUgx:Number(row.price_ugx)};
 const owner=String(row.beneficiary_id),payer=String(row.payer_id),amount=Number(row.price_ugx);
 if(!await findActiveUserWithRoleById(owner,"customer")||!await findActiveUserWithRoleById(payer,"customer")||!await personalWalletIsActive(owner)||!await personalWalletIsActive(payer))throw denied();
 const {cap}=await getWalletCap(payer),bal=env==="sandbox"?"wallet_balance_sandbox":"wallet_balance",named=env==="sandbox"?"balance_sandbox":"balance";
 const moved=await transferWallet({fromUserId:owner,toUserId:payer,amount,environment:env,actorId:staff,note:"Clarion Group membership refund",idempotencyKey:"group-refund:"+id,beforeTransfer:[
 {sql:`UPDATE clarion_group_refunds SET status='refunded',reviewed_by=?,review_reason=?,refunded_at=CURRENT_TIMESTAMP WHERE membership_id=? AND status='consented' AND EXISTS(SELECT 1 FROM clarion_group_paid_memberships m JOIN users target ON target.id=m.payer_id JOIN users source ON source.id=m.beneficiary_id WHERE m.id=membership_id AND m.environment=? AND m.price_ugx=? AND source.status='active' AND target.status='active' AND EXISTS(SELECT 1 FROM personal_wallets WHERE user_id=source.id) AND EXISTS(SELECT 1 FROM personal_wallets WHERE user_id=target.id) AND target.${bal}+COALESCE((SELECT SUM(${named}) FROM wallets WHERE owner_id=target.id),0)+?<=?)`,args:[staff,reason,id,env,amount,amount,cap]},requireChangedRow
 ]});
 if(!moved){const old=(await db.execute({sql:"SELECT status FROM clarion_group_refunds WHERE membership_id=?",args:[id]})).rows[0];if(old?.status==="refunded")return {status:"refunded",amountUgx:amount};throw new ChannelsError("refund_not_completed","Refund remains consented. Check owner available balance, freeze and recipient limits.",409);}
 return {status:"refunded",amountUgx:amount};
}
