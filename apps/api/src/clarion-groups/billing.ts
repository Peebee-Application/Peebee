import { z } from "zod";
import { db,executeBatch,requireChangedRow } from "../db/client.js";
import { inPractice } from "../db/practice-context.js";
import { hasTable,hasColumn } from "../lib/schema.js";
import { getChannelsConfig } from "../channels/settings.js";
import { ChannelsError } from "../channels/common.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { findActiveUserWithRoleById } from "../auth/roles.js";
import { personalWalletIsActive } from "../wallet/personal-wallet.js";
import { getWalletCap,transferWallet } from "../wallet/service.js";
import { refundsSchemaReady } from "./refunds.js";
import { newId } from "../lib/ids.js";
export const paidTier=z.enum(["standard","vip"]);
export const groupMembershipAccessSchema=z.object({groupId:z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),tier:paidTier,periodDays:z.number().int().positive()}).strict();
type Access=z.infer<typeof groupMembershipAccessSchema>;
export const planSchema=z.object({tier:paidTier,enabled:z.boolean(),priceUgx:z.number().int().positive(),periodDays:z.number().int().positive(),benefits:z.string().trim().max(600)}).strict();
const absent=()=>new ChannelsError("group_billing_unavailable","Group membership checkout is unavailable.",404);
const unavailable={status:404,body:{error:"group_billing_unavailable",message:"Group membership checkout is unavailable."}};
export async function billingSchemaReady(){
 return !inPractice()&&await hasTable("clarion_group_tier_plans")&&await hasTable("clarion_group_paid_memberships")&&await hasTable("clarion_group_profiles");
}
export async function paidGroupsReady(){
 const cfg=await getChannelsConfig();
 return cfg.groups.enabled&&cfg.groups.paidEnabled&&await billingSchemaReady()&&await hasTable("personal_wallets")&&await hasTable("wallets")&&await hasColumn("wallet_ledger","idempotency_key");
}
/** The paid entitlement is read from durable checkout receipts on every access; expiring it needs no background job. */
export async function groupTierSql(){
 if(!await billingSchemaReady())return "m.tier";
 const refunded=await refundsSchemaReady()?" AND NOT EXISTS(SELECT 1 FROM clarion_group_refunds r WHERE r.membership_id=x.id AND r.status='refunded')":"";
 const active=(t:string)=>`EXISTS(SELECT 1 FROM clarion_group_paid_memberships x WHERE x.group_id=m.group_id AND x.payer_id=m.user_id AND x.environment=COALESCE((SELECT environment FROM clarion_group_profiles WHERE group_id=m.group_id),'live') AND x.tier='${t}' AND datetime(x.current_period_end)>datetime('now')${refunded})`;
 return `CASE WHEN m.tier='vip' OR ${active("vip")} THEN 'vip' WHEN m.tier='standard' OR ${active("standard")} THEN 'standard' ELSE 'free' END`;
}
async function billingMember(groupId:string,actor:string){
 if(!await billingSchemaReady())throw absent();
 const env=await getPlatformEnvironment();
 const row=(await db.execute({sql:"SELECT g.id,g.owner_id,g.name,m.role,m.tier FROM clarion_groups g JOIN clarion_group_members m ON m.group_id=g.id LEFT JOIN clarion_group_profiles p ON p.group_id=g.id WHERE g.id=? AND m.user_id=? AND g.status='active' AND m.status='active' AND COALESCE(p.environment,'live')=?",args:[groupId,actor,env]})).rows[0];
 if(!row)throw absent();
 return {row,env};
}
/** Payer-only financial history survives leaving/removal and disabling Groups. Never return group or recipient profile data. */
export async function listOwnGroupReceipts(actor:string){
 if(!await billingSchemaReady())return {receipts:[]};
 const env=await getPlatformEnvironment();
 const status=await refundsSchemaReady()?"(SELECT status FROM clarion_group_refunds WHERE membership_id=m.id)":"NULL";
 const result=await db.execute({sql:`SELECT id,group_id,tier,price_ugx,period_days,starts_at,current_period_end,cancelled_at,${status} AS refund_status FROM clarion_group_paid_memberships m WHERE payer_id=? AND environment=? ORDER BY starts_at DESC LIMIT 100`,args:[actor,env]});
 return {receipts:result.rows,refundsEnabled:await refundsSchemaReady()&&(await getChannelsConfig()).groups.refundsEnabled};
}
export async function readGroupBilling(groupId:string,actor:string){
 const {row,env}=await billingMember(groupId,actor);
 const receiver=await findActiveUserWithRoleById(String(row.owner_id),"customer");
 const refundStatus=await refundsSchemaReady()?"(SELECT status FROM clarion_group_refunds WHERE membership_id=m.id)":"NULL";
 const [plans,receipts,ready]=await Promise.all([
   db.execute({sql:"SELECT tier,enabled,price_ugx,period_days,benefits FROM clarion_group_tier_plans WHERE group_id=? ORDER BY tier",args:[groupId]}),
   db.execute({sql:`SELECT id,tier,price_ugx,period_days,starts_at,current_period_end,cancelled_at,${refundStatus} AS refund_status,(datetime(current_period_end)>datetime('now') AND COALESCE(${refundStatus},'')!='refunded') AS is_active FROM clarion_group_paid_memberships m WHERE group_id=? AND payer_id=? AND environment=? ORDER BY starts_at DESC LIMIT 100`,args:[groupId,actor,env]}),
   paidGroupsReady(),
 ]);
 const cfg=(await getChannelsConfig()).groups;
 return {ready:ready&&!!receiver&&await personalWalletIsActive(String(row.owner_id)),recipientName:receiver?.name??null,owner:row.role==="owner",plans:plans.rows.filter(p=>row.role==="owner"||p.enabled),receipts:receipts.rows,limits:{maxPriceUgx:cfg.maxTierPriceUgx,minPeriodDays:cfg.minTierPeriodDays,maxPeriodDays:cfg.maxTierPeriodDays}};
}
export async function saveGroupPlan(groupId:string,actor:string,body:unknown){
 const {row}=await billingMember(groupId,actor);
 if(row.role!=="owner")throw absent();
 const parsed=planSchema.safeParse(body);
 if(!parsed.success)throw new ChannelsError("invalid_plan","Check the membership plan.",400);
 const b=parsed.data,cfg=(await getChannelsConfig()).groups;
 if(![30,90,365].includes(b.periodDays)||b.priceUgx>cfg.maxTierPriceUgx||b.periodDays<cfg.minTierPeriodDays||b.periodDays>Math.max(cfg.minTierPeriodDays,cfg.maxTierPeriodDays))throw new ChannelsError("plan_policy","The price or period exceeds Admin limits.",400);
 if(b.enabled&&(!await paidGroupsReady()||!await personalWalletIsActive(actor)))throw absent();
 await executeBatch([
   {sql:"INSERT INTO clarion_group_tier_plans(group_id,tier,enabled,price_ugx,period_days,benefits) VALUES(?,?,?,?,?,?) ON CONFLICT(group_id,tier) DO UPDATE SET enabled=excluded.enabled,price_ugx=excluded.price_ugx,period_days=excluded.period_days,benefits=excluded.benefits,updated_at=CURRENT_TIMESTAMP",args:[groupId,b.tier,b.enabled?1:0,b.priceUgx,b.periodDays,b.benefits]},
   {sql:"UPDATE clarion_group_tier_plans SET period_days=?,updated_at=CURRENT_TIMESTAMP WHERE group_id=? AND tier!=?",args:[b.periodDays,groupId,b.tier]},
   {sql:"INSERT INTO clarion_group_audit(id,group_id,actor_id,action) VALUES(?,?,?,?)",args:[newId("gaudit"),groupId,actor,"tier_plan_"+b.tier+"_changed"]},
 ]);
 return {ok:true};
}
export async function cancelGroupMembership(groupId:string,actor:string,id:string){
 const {env}=await billingMember(groupId,actor);
 const changed=await db.execute({sql:"UPDATE clarion_group_paid_memberships SET cancelled_at=COALESCE(cancelled_at,CURRENT_TIMESTAMP) WHERE id=? AND group_id=? AND payer_id=? AND environment=? AND datetime(current_period_end)>datetime('now')",args:[id,groupId,actor,env]});
 if(!changed.rowsAffected)throw absent();
 return {ok:true,message:"Your prepaid access lasts until the recorded end date, then you return to your complimentary/free tier. No automatic renewal."};
}
/** Actual payment uses the same authenticated Wallet transfer, frozen-wallet, cap and ledger path.
 * The receipt insertion and both wallet movements are in ONE write batch: a duplicate key, stale membership,
 * changed price, unavailable plan, expired access, or over-cap recipient cannot result in a second charge.
 */
export async function payGroupMembership(input:{payerId:string;amount:number;requestKey:string;access:Access}):Promise<{status:number;body:Record<string,unknown>}>{
 if(!Number.isSafeInteger(input.amount)||input.amount<=0||!/^gmem_[a-zA-Z0-9_-]{12,64}$/.test(input.requestKey))return {status:400,body:{error:"invalid_membership_payment",message:"A valid payment reference and whole UGX amount are required."}};
 if(!await billingSchemaReady())return unavailable;
 const env=await getPlatformEnvironment();
 const receipt=async()=>(await db.execute({sql:"SELECT id,group_id,tier,price_ugx,period_days,current_period_end FROM clarion_group_paid_memberships WHERE payer_id=? AND environment=? AND request_key=?",args:[input.payerId,env,input.requestKey]})).rows[0];
 const replay=(r:Record<string,unknown>)=>r.group_id===input.access.groupId&&r.tier===input.access.tier&&Number(r.price_ugx)===input.amount&&Number(r.period_days)===input.access.periodDays?{status:200,body:{membershipId:r.id,status:"successful",amountUgx:input.amount,currentPeriodEnd:r.current_period_end,replay:true}}:{status:409,body:{error:"membership_reference_reused",message:"This reference belongs to a different membership payment."}};
 const old=await receipt();if(old)return replay(old);
 if(!await paidGroupsReady())return unavailable;
 const member=await billingMember(input.access.groupId,input.payerId).catch(()=>null);
 if(!member||member.row.owner_id===input.payerId)return unavailable;
 const receiver=await findActiveUserWithRoleById(String(member.row.owner_id),"customer");
 if(!receiver||!await personalWalletIsActive(receiver.id)||!await personalWalletIsActive(input.payerId))return unavailable;
 const plan=(await db.execute({sql:"SELECT price_ugx,period_days FROM clarion_group_tier_plans WHERE group_id=? AND tier=? AND enabled=1",args:[input.access.groupId,input.access.tier]})).rows[0];
 const cfg=(await getChannelsConfig()).groups;
 if(!plan||Number(plan.price_ugx)!==input.amount||Number(plan.period_days)!==input.access.periodDays||input.amount>cfg.maxTierPriceUgx||Number(plan.period_days)<cfg.minTierPeriodDays||Number(plan.period_days)>Math.max(cfg.minTierPeriodDays,cfg.maxTierPeriodDays))return {status:409,body:{error:"membership_price_changed",message:"Membership price or period changed. Review checkout again."}};
 const {cap}=await getWalletCap(receiver.id),id=newId("gmem");
 const userBalance=env==="sandbox"?"wallet_balance_sandbox":"wallet_balance",namedBalance=env==="sandbox"?"balance_sandbox":"balance";
 const refunded=await refundsSchemaReady()?" AND NOT EXISTS(SELECT 1 FROM clarion_group_refunds r WHERE r.membership_id=x.id AND r.status='refunded')":"";
 const conflictFilter=input.access.tier==="vip"?" AND x.tier='vip'":"";
 const moved=await transferWallet({fromUserId:input.payerId,toUserId:receiver.id,amount:input.amount,environment:env,note:"Clarion Group membership",idempotencyKey:"group-membership:"+id,beforeTransfer:[
   {sql:`INSERT INTO clarion_group_paid_memberships(id,group_id,payer_id,beneficiary_id,tier,environment,price_ugx,period_days,request_key,starts_at,current_period_end)
         SELECT ?,g.id,m.user_id,g.owner_id,t.tier,?,t.price_ugx,t.period_days,?,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now','+'||t.period_days||' days')
         FROM clarion_groups g JOIN clarion_group_members m ON m.group_id=g.id JOIN clarion_group_tier_plans t ON t.group_id=g.id
         JOIN users target ON target.id=g.owner_id JOIN users sender ON sender.id=m.user_id LEFT JOIN clarion_group_profiles p ON p.group_id=g.id
         WHERE g.id=? AND g.owner_id=? AND g.status='active' AND m.user_id=? AND m.status='active' AND t.tier=? AND t.enabled=1 AND t.price_ugx=? AND t.period_days=?
          AND COALESCE(p.environment,'live')=? AND target.status='active' AND sender.status='active' AND EXISTS(SELECT 1 FROM personal_wallets WHERE user_id=target.id) AND EXISTS(SELECT 1 FROM personal_wallets WHERE user_id=sender.id)
          AND target.${userBalance}+COALESCE((SELECT SUM(${namedBalance}) FROM wallets WHERE owner_id=target.id),0)+?<=?
          AND NOT EXISTS(SELECT 1 FROM clarion_group_paid_memberships x WHERE x.group_id=g.id AND x.payer_id=m.user_id AND x.environment=? AND datetime(x.current_period_end)>datetime('now')${conflictFilter}${refunded})
         ON CONFLICT(payer_id,environment,request_key) DO NOTHING`,
      args:[id,env,input.requestKey,input.access.groupId,receiver.id,input.payerId,input.access.tier,input.amount,Number(plan.period_days),env,input.amount,cap,env]},requireChangedRow,
 ]});
 if(!moved){const duplicate=await receipt();if(duplicate)return replay(duplicate);return {status:409,body:{error:"membership_not_completed",message:"No membership payment was recorded. Check active membership, balance and account limits."}};}
 const completed=await receipt();
 return {status:201,body:{membershipId:id,status:"successful",amountUgx:input.amount,currentPeriodEnd:completed?.current_period_end}};
}
