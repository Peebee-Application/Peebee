import {db,executeBatch,requireChangedRow} from "../db/client.js";
import {hasTable} from "../lib/schema.js";
import {getCreditConfig,getOffersConfig} from "./config.js";
import {creditAvailable} from "./credit.js";

const invalidOrder = "EXISTS(SELECT 1 FROM orders o WHERE o.id=invite_reward_holds.order_id AND o.stage<>'Settle') OR EXISTS(SELECT 1 FROM payments p WHERE p.order_id=invite_reward_holds.order_id AND p.type='refund' AND p.status='successful')";
export async function sweepInviteRewards(){
 if(!(await hasTable("invite_reward_holds"))||!(await creditAvailable()))return {released:0,reversed:0};
 await db.execute({sql:"UPDATE invite_reward_holds SET state='void' WHERE state='pending' AND ("+invalidOrder+" OR NOT EXISTS(SELECT 1 FROM users WHERE id=invite_reward_holds.referrer_id AND status='active') OR NOT EXISTS(SELECT 1 FROM users WHERE id=invite_reward_holds.invitee_id AND status='active'))",args:[]});
 let released=0,reversed=0;
 const reversedRows=await db.execute({sql:"SELECT invitee_id,referrer_id,environment,amount_ugx FROM invite_reward_holds WHERE state='released' AND ("+invalidOrder+") LIMIT 100",args:[]});
 for(const h of reversedRows.rows){
  const id=String(h.invitee_id),user=String(h.referrer_id),env=String(h.environment),lot="invite_"+env+"_"+id,col=env==="sandbox"?"credit_balance_sandbox":"credit_balance";
  const campaign="invite_reward:"+lot;
  const rows=(await db.execute({sql:"SELECT id,remaining FROM credit_lots WHERE campaign=? AND user_id=? AND environment=?",args:[campaign,user,env]})).rows;
  if(!rows.length)continue;
  const left=rows.reduce((n,r)=>n+Number(r.remaining),0),amount=Number(h.amount_ugx);
  const expiry=(await db.execute({sql:"SELECT COALESCE(SUM(-c.amount),0) n FROM credit_ledger c JOIN credit_lots l ON l.id=c.lot_id WHERE l.campaign=? AND l.user_id=? AND l.environment=? AND c.type='expiry'",args:[campaign,user,env]})).rows[0];
  const spent=Math.max(0,amount-left-Number(expiry?.n??0));
  // A spent portion is tracked for manual programme review; never debit cash.
  try{
   await executeBatch([
    {sql:"UPDATE invite_reward_holds SET state='reversed',reversed_spent_ugx=? WHERE invitee_id=? AND environment=? AND state='released' AND ("+invalidOrder+") AND (SELECT COUNT(*) FROM credit_lots WHERE campaign=? AND user_id=? AND environment=?)=? AND (SELECT COALESCE(SUM(remaining),0) FROM credit_lots WHERE campaign=? AND user_id=? AND environment=?)=?",args:[spent,id,env,campaign,user,env,rows.length,campaign,user,env,left]},requireChangedRow,
    ...rows.flatMap(r=>[{sql:"UPDATE credit_lots SET remaining=0 WHERE id=? AND remaining=? AND campaign=? AND user_id=? AND environment=?",args:[String(r.id),Number(r.remaining),campaign,user,env]},requireChangedRow]),
    {sql:"UPDATE users SET "+col+"="+col+"-? WHERE id=? AND "+col+">=?",args:[left,user,left]},requireChangedRow,
    {sql:"INSERT INTO credit_ledger(id,user_id,type,amount,balance_after,lot_id,note,environment) SELECT ?,id,'clawback',-?,"+col+",?,'Invite reward reversed after refund',? FROM users WHERE id=?",args:["invite_reversed_"+env+"_"+id,left,lot,env,user]},
   ]);
   reversed++;
  }catch(error){console.error("Invite reward reversal deferred",error);}
 }
 const settings=await getOffersConfig();
 if(!settings.referral.releaseEnabled||!(await getCreditConfig()).enabled)return {released,reversed};
 const pending=await db.execute({sql:"SELECT invitee_id,referrer_id,environment,amount_ugx,order_id,expires_days FROM invite_reward_holds WHERE state='pending' AND release_after<=datetime('now') LIMIT 100",args:[]});
 for(const h of pending.rows){
  const id=String(h.invitee_id),user=String(h.referrer_id),env=String(h.environment),amount=Number(h.amount_ugx),lot="invite_"+env+"_"+id,col=env==="sandbox"?"credit_balance_sandbox":"credit_balance";
  try{
   await executeBatch([
    {sql:`UPDATE invite_reward_holds SET state='released',released_at=datetime('now') WHERE invitee_id=? AND environment=? AND state='pending' AND release_after<=datetime('now')
      AND EXISTS(SELECT 1 FROM orders o WHERE o.id=invite_reward_holds.order_id AND o.stage='Settle' AND o.environment=invite_reward_holds.environment)
      AND NOT EXISTS(SELECT 1 FROM payments p WHERE p.order_id=invite_reward_holds.order_id AND p.type='refund' AND p.status IN ('pending','successful'))
      AND EXISTS(SELECT 1 FROM users WHERE id=invite_reward_holds.referrer_id AND status='active' AND (email_verified_at IS NOT NULL OR phone_verified_at IS NOT NULL))
      AND NOT EXISTS(SELECT 1 FROM invite_reward_holds debt WHERE debt.referrer_id=invite_reward_holds.referrer_id AND debt.environment=invite_reward_holds.environment AND debt.reversed_spent_ugx>0)`,args:[id,env]},requireChangedRow,
    {sql:"INSERT INTO credit_lots(id,user_id,amount,remaining,source,campaign,environment,expires_at) VALUES(?,?,?,?,'offer',?,?,datetime('now',?))",args:[lot,user,amount,amount,"invite_reward:"+lot,env,"+"+Number(h.expires_days)+" days"]},
    {sql:"UPDATE users SET "+col+"="+col+"+? WHERE id=?",args:[amount,user]},requireChangedRow,
    {sql:"INSERT INTO credit_ledger(id,user_id,type,amount,balance_after,lot_id,order_id,note,environment) SELECT ?,id,'offer',?,"+col+",?,?,'Invite reward released',? FROM users WHERE id=?",args:["invite_grant_"+env+"_"+id,amount,lot,String(h.order_id),env,user]},
   ]);
   released++;
  }catch(error){console.error("Invite reward release deferred",error);}
 }
 return {released,reversed};
}
