import { z } from "zod";
import { db,requireChangedRow } from "../db/client.js";
import { inPractice } from "../db/practice-context.js";
import { getChannelsConfig } from "../channels/settings.js";
import { hasTable,hasColumn } from "../lib/schema.js";
import { normalizePhone } from "../lib/validation.js";
import { proofIsValid } from "../lib/phone-proof.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { findActiveUserWithRoleById } from "../auth/roles.js";
import { personalWalletIsActive } from "../wallet/personal-wallet.js";
import { getWalletCap,transferWallet } from "../wallet/service.js";
import { newId } from "../lib/ids.js";

export const celebrationGiftAccessSchema=z.object({
  eventId:z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
  invite:z.string().min(20).max(200),
  phone:z.string().min(6).max(30),
  proof:z.string().min(10).max(1500),
}).strict();
type Access=z.infer<typeof celebrationGiftAccessSchema>;

export async function celebrationGiftsReady() {
  const cfg=await getChannelsConfig();
  return !inPractice() && cfg.celebrations.enabled && cfg.celebrations.giftsEnabled
    && await hasTable("clarion_celebration_gifts") && await hasTable("clarion_celebration_gift_settings")
    && await hasTable("wallets") && await hasTable("personal_wallets")
    && await hasColumn("wallet_ledger","idempotency_key");
}
export const GIFT_RECIPIENT_BASIS = "event_owner_wallet" as const;
export const GIFT_RECIPIENT_DISCLOSURE = "Wallet gifts go directly to the verified event owner's personal wallet (which may differ from the celebrant). Cancelling an RSVP does not automatically reverse a completed gift.";

export async function giftRecipient(eventId:string) {
  if (!(await celebrationGiftsReady())) return null;
  const row=(await db.execute({sql:"SELECT e.owner_id FROM clarion_celebrations e JOIN clarion_celebration_gift_settings s ON s.event_id=e.id WHERE e.id=? AND e.status='published' AND s.enabled=1",args:[eventId]})).rows[0];
  if (!row) return null;
  const owner=await findActiveUserWithRoleById(String(row.owner_id),"customer");
  return owner && await personalWalletIsActive(owner.id)
    ? {id:owner.id,name:owner.name,recipientBasis:GIFT_RECIPIENT_BASIS,recipientDisclosure:GIFT_RECIPIENT_DISCLOSURE}
    : null;
}
const unavailable={status:404,body:{error:"celebration_gift_unavailable",message:"This celebration is not accepting wallet gifts."}};
const hash=async(value:string)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value)))).map(b=>b.toString(16).padStart(2,"0")).join("");

/** Uses exactly the standard Wallet transfer, including both existing ledger entries.
 * The receipt row and all event/guest/cap predicates commit in the same batch as both wallet movements.
 * A caller must already pass the normal Wallet transfer authentication, payment step-up and quota.
 */
export async function payCelebrationGift(input:{payerId:string;amount:number;requestKey:string;access:Access}):Promise<{status:number;body:Record<string,unknown>}> {
  if (!(await celebrationGiftsReady())) return unavailable;
  if (!Number.isSafeInteger(input.amount)||input.amount<=0||!/^cgift_[a-zA-Z0-9_-]{12,64}$/.test(input.requestKey)) {
    return {status:400,body:{error:"invalid_gift",message:"A whole positive amount and a valid gift reference are required."}};
  }
  const environment=await getPlatformEnvironment();
  const phone=normalizePhone(input.access.phone);
  const payer=await findActiveUserWithRoleById(input.payerId,"customer");
  if (!phone||!payer||normalizePhone(payer.phone??"")!==phone||!(await proofIsValid(input.access.proof,phone,"celebration_guest"))||!(await personalWalletIsActive(input.payerId))) return unavailable;
  const inviteHash=await hash(input.access.invite);
  const guest=(await db.execute({sql:"SELECT g.id,g.invite_version,e.owner_id FROM clarion_celebration_guests g JOIN clarion_celebrations e ON e.id=g.event_id WHERE g.event_id=? AND g.phone=? AND g.invite_hash=? AND g.status!='revoked' AND e.status='published'",args:[input.access.eventId,phone,inviteHash]})).rows[0];
  if (!guest) return unavailable;
  const findReceipt=async()=>(await db.execute({sql:"SELECT id,event_id,guest_id,beneficiary_id,amount_ugx FROM clarion_celebration_gifts WHERE payer_id=? AND environment=? AND request_key=?",args:[input.payerId,environment,input.requestKey]})).rows[0];
  const receiptResult=(row:Record<string,unknown>)=>row.event_id===input.access.eventId&&row.guest_id===guest.id&&Number(row.amount_ugx)===input.amount&&row.beneficiary_id===guest.owner_id
    ? {status:200,body:{giftId:row.id,status:"successful",amountUgx:input.amount,recipientBasis:GIFT_RECIPIENT_BASIS,recipientDisclosure:GIFT_RECIPIENT_DISCLOSURE,replay:true}}
    : {status:409,body:{error:"gift_reference_reused",message:"That reference belongs to a different gift."}};
  const existing=await findReceipt();
  if(existing) return receiptResult(existing);
  const recipient=await giftRecipient(input.access.eventId);
  if(!recipient||recipient.id===payer.id||recipient.id!==guest.owner_id) return unavailable;
  const {cap}=await getWalletCap(recipient.id);
  const userBalance=environment==="sandbox"?"wallet_balance_sandbox":"wallet_balance";
  const namedBalance=environment==="sandbox"?"balance_sandbox":"balance";
  const giftId=newId("cgift");
  const moved=await transferWallet({fromUserId:payer.id,toUserId:recipient.id,amount:input.amount,environment,note:"Celebration gift",idempotencyKey:"celebration:"+giftId,beforeTransfer:[
    {sql:`INSERT INTO clarion_celebration_gifts(id,event_id,guest_id,payer_id,beneficiary_id,environment,amount_ugx,request_key)
       SELECT ?,e.id,g.id,?,e.owner_id,?,?,? FROM clarion_celebrations e
       JOIN clarion_celebration_gift_settings s ON s.event_id=e.id
       JOIN clarion_celebration_guests g ON g.event_id=e.id
       JOIN users target ON target.id=e.owner_id
       JOIN users sender ON sender.id=?
       WHERE e.id=? AND e.owner_id=? AND e.status='published' AND s.enabled=1
         AND g.id=? AND g.invite_hash=? AND g.invite_version=? AND g.status!='revoked'
         AND sender.status='active' AND target.status='active'
         AND EXISTS(SELECT 1 FROM personal_wallets WHERE user_id=target.id)
         AND target.${userBalance} + COALESCE((SELECT SUM(${namedBalance}) FROM wallets WHERE owner_id=target.id),0)+?<=?
       ON CONFLICT(payer_id,environment,request_key) DO NOTHING`,
       args:[giftId,payer.id,environment,input.amount,input.requestKey,payer.id,input.access.eventId,recipient.id,String(guest.id),inviteHash,Number(guest.invite_version),input.amount,cap]},
    requireChangedRow,
  ]});
  if (!moved) {
    const replay=await findReceipt();
    if(replay) return receiptResult(replay);
    return {status:409,body:{error:"gift_not_completed",message:"No gift was recorded. Check wallet balance, account limits, and invitation status before retrying."}};
  }
  return {status:201,body:{giftId,status:"successful",amountUgx:input.amount,recipientBasis:GIFT_RECIPIENT_BASIS,recipientDisclosure:GIFT_RECIPIENT_DISCLOSURE}};
}
