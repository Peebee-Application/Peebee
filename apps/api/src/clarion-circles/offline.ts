import { checkoutSnapshot, checkoutGuard, acceptanceStatement, permits } from "../sacco-checkout/policy.js";
import { db,executeBatch,requireChangedRow,type DbStatement } from "../db/client.js";
import { inPractice } from "../db/practice-context.js";
import { getPlatformEnvironment,getSetting } from "../lib/settings.js";
import { hasTable,hasColumn } from "../lib/schema.js";
import { newId } from "../lib/ids.js";
import { hasPeebeeRole } from "../auth/roles.js";
import { requireActiveMembership,requireCircleAdmin,CircleMeetingError } from "./service.js";
import { requireFinanceOfficer,isFinanceOfficer,officerClause } from "./finance-governance.js";
import { isAtomicAbort } from "../wallet/service.js";
import type { CircleOfflineIntent,CircleOfflineFeature } from "@peebee/shared";
type Row=Record<string,unknown>;
const fail=(status:400|403|404|409|503,code:string,message:string):never=>{throw new CircleMeetingError(status,code,message);};
const rows=async(sql:string,args:unknown[]) => (await db.execute({sql,args:args as never[]})).rows as Row[];
const first=async(sql:string,args:unknown[]) => (await rows(sql,args))[0];
const st=(sql:string,...args:unknown[]):DbStatement=>({sql,args});
export const offlineSetting={cash_contribution:"clarion_circle_offline_contribution_enabled",cash_repayment:"clarion_circle_offline_repayment_enabled",enrollment:"clarion_circle_offline_enrollment_enabled"} as const;
export async function offlineSchemaReady(){return await hasTable("clarion_circle_offline_cash_intents")&&await hasTable("clarion_circle_offline_enrollments")&&await hasTable("clarion_circle_finance_acceptances")&&await hasColumn("clarion_circle_cash_entries","environment");}
async function scope() {
 if(inPractice()||await getPlatformEnvironment()!=="sandbox"||!await offlineSchemaReady())fail(503,"offline_unavailable","Offline Circle sync is available only in a migrated Sandbox.");
}
async function cashConfig(){try{const c=JSON.parse(await getSetting("clarion_circle_cash_config"));return {enabled:c.enabled===true,maxCashUgx:Number(c.maxCashUgx)||0};}catch{return {enabled:false,maxCashUgx:0};}}
async function featureEnabled(kind:CircleOfflineFeature) {
 if(await getSetting(offlineSetting[kind])!=="1"||await getSetting("clarion_circle_finance_enabled")!=="1")return false;
 return kind==="enrollment"?await getSetting("clarion_circle_invites_enabled")==="1":(await cashConfig()).enabled;
}
const memberGuard=(circle:string,user:string,admin=false,finance=false)=>st(`SELECT CASE WHEN EXISTS(SELECT 1 FROM clarion_circle_members m JOIN clarion_circles c ON c.id=m.circle_id WHERE m.circle_id=? AND m.user_id=? AND m.status='active' AND c.status='active' ${finance?"AND "+officerClause("m"):admin?"AND m.role='admin'":""}) THEN 1 ELSE json_extract('{}','abort_atomic_write') END`,circle,user);
const cycleGuard=(circle:string,cycle:string,user?:string)=>st(`SELECT CASE WHEN EXISTS(SELECT 1 FROM clarion_circle_cycles cy WHERE cy.id=? AND cy.circle_id=? AND cy.environment='sandbox' AND cy.status='open' ${user?"AND EXISTS(SELECT 1 FROM clarion_circle_finance_acceptances a WHERE a.cycle_id=cy.id AND a.user_id=?)":""}) THEN 1 ELSE json_extract('{}','abort_atomic_write') END`,cycle,circle,...(user?[user]:[]));
const toggleGuard=(kind:CircleOfflineFeature)=>st(`SELECT CASE WHEN EXISTS(SELECT 1 FROM settings WHERE key=? AND value='1') AND EXISTS(SELECT 1 FROM settings WHERE key='clarion_circle_finance_enabled' AND value='1') ${kind==="enrollment"?"AND EXISTS(SELECT 1 FROM settings WHERE key='clarion_circle_invites_enabled' AND value='1')":"AND EXISTS(SELECT 1 FROM settings WHERE key='clarion_circle_cash_config' AND json_extract(value,'$.enabled')=1)"} THEN 1 ELSE json_extract('{}','abort_atomic_write') END`,offlineSetting[kind]);
async function atomic(statements:DbStatement[]){try{await executeBatch(statements);}catch(e){if(isAtomicAbort(e)||String(e).includes("UNIQUE"))fail(409,"offline_changed","The Circle, cycle, receipt or authorization changed. Review before retrying.");throw e;}}

export async function bootstrap(circleId:string,actor:string){
 await scope();
 const member=await requireActiveMembership(circleId,actor);
 const cycle=await first("SELECT c.id,c.name,EXISTS(SELECT 1 FROM clarion_circle_finance_acceptances a WHERE a.cycle_id=c.id AND a.user_id=?) accepted FROM clarion_circle_cycles c WHERE c.circle_id=? AND c.environment='sandbox' AND c.status='open'",[actor,circleId]);
 const circle=await first("SELECT name FROM clarion_circles WHERE id=?",[circleId]);
 const checkout=cycle?await checkoutSnapshot("circle",circleId,String(cycle.id)):null;
 const flags={cash_contribution:!!cycle&&cycle.accepted===1&&permits(checkout?.mode??null,"cash")&&await featureEnabled("cash_contribution"),cash_repayment:!!cycle&&cycle.accepted===1&&await featureEnabled("cash_repayment"),enrollment:!!cycle&&member.role==="admin"&&await featureEnabled("enrollment")};
 const loans=flags.cash_repayment?await rows("SELECT id FROM clarion_circle_loans WHERE cycle_id=? AND user_id=? AND status='disbursed' AND repaid<amount+interest_amount",[cycle!.id,actor]):[];
 const financeOfficer=await isFinanceOfficer(circleId,actor);
 // Review history remains available after disabling new submissions.
 const enrollments=member.role==="admin"?await rows(`SELECT e.id,e.status,e.created_at,e.reviewed_at,COALESCE(u.name,'Peebee member') target_name, e.submitted_by=? submitted_by_me,e.review_note,i.status invitation_status,CASE WHEN u.phone_verified_at IS NOT NULL OR u.email_verified_at IS NOT NULL THEN 1 ELSE 0 END contact_verified
 FROM clarion_circle_offline_enrollments e JOIN users u ON u.id=e.target_id LEFT JOIN clarion_circle_member_invitations i ON i.id=e.invitation_id WHERE e.circle_id=? AND e.environment='sandbox' AND (e.submitted_by=? OR ?=1) ORDER BY e.created_at DESC LIMIT 100`,[actor,circleId,actor,financeOfficer?1:0]):[];
 return {environment:"sandbox" as const,circleId,circleName:String(circle?.name??"Circle"),ownerUserId:actor,cycleId:cycle?.id??null,cycleName:cycle?.name??null,checkoutPolicy:checkout,flags,loans:loans.map(l=>String(l.id)),maxCash:(await cashConfig()).maxCashUgx,canReview:financeOfficer,enrollments};
}
async function cashReplay(circle:string,actor:string,input:Extract<CircleOfflineIntent,{kind:"cash_contribution"|"cash_repayment"}>){
 const prior=await first(`SELECT i.*,e.delta_ugx,e.handover_reference,r.decision FROM clarion_circle_offline_cash_intents i JOIN clarion_circle_cash_entries e ON e.id=i.cash_entry_id LEFT JOIN clarion_circle_cash_reviews r ON r.entry_id=e.id WHERE i.circle_id=? AND i.environment='sandbox' AND i.user_id=? AND i.client_uuid=?`,[circle,actor,input.uuid]);
 if(!prior)return null;
 if(prior.cycle_id!==input.cycleId||prior.kind!==input.kind||prior.delta_ugx!==input.amountUgx||prior.handover_reference!==input.handoverReference||String(prior.loan_id??"")!==String(input.kind==="cash_repayment"?input.loanId:""))fail(409,"offline_conflict","Offline request ID was already used with different data.");
 return {id:String(prior.cash_entry_id),state:String(prior.decision??"recorded"),replay:true};
}
async function syncCash(circleId:string,actor:string,input:Extract<CircleOfflineIntent,{kind:"cash_contribution"|"cash_repayment"}>){
 const replay=await cashReplay(circleId,actor,input);if(replay)return replay;
 const checkout=input.kind==="cash_contribution"?await checkoutSnapshot("circle",circleId,input.cycleId):null;
 if(checkout&&!permits(checkout.mode,"cash"))fail(403,"checkout_mode","New physical contribution claims are disabled for this Circle cycle.");
 if(checkout?.mode&&(input.kind!=="cash_contribution"||input.policyVersion!==checkout.version))fail(409,"checkout_policy_changed","Checkout policy changed; review the current policy online before submitting a new claim.");
 if(!await featureEnabled(input.kind))fail(403,"offline_feature_off","This offline cash option is disabled. No record was created.");
 await requireActiveMembership(circleId,actor);
 const cfg=await cashConfig();if(input.amountUgx>cfg.maxCashUgx)fail(400,"amount_limit","Cash record exceeds the configured limit.");
 const entry=newId("cash"),intent=newId("cio"),loanId=input.kind==="cash_repayment"?input.loanId:null;
 const note=input.kind==="cash_contribution"?"Offline physical cash contribution; not digital shares.":"Offline physical cash repayment claim; loan reference "+loanId+". Digital obligation is not reduced by cash review.";
 try{
 await atomic([memberGuard(circleId,actor),cycleGuard(circleId,input.cycleId,actor),toggleGuard(input.kind),...checkoutGuard("circle",circleId,input.cycleId,checkout),
 st("SELECT CASE WHEN EXISTS(SELECT 1 FROM settings WHERE key='clarion_circle_cash_config' AND json_extract(value,'$.maxCashUgx')>=?) THEN 1 ELSE json_extract('{}','abort_atomic_write') END",input.amountUgx),
 ...(loanId?[st("SELECT CASE WHEN EXISTS(SELECT 1 FROM clarion_circle_loans WHERE id=? AND cycle_id=? AND user_id=? AND status='disbursed' AND amount+interest_amount-repaid>=?+COALESCE((SELECT SUM(e.delta_ugx) FROM clarion_circle_offline_cash_intents i JOIN clarion_circle_cash_entries e ON e.id=i.cash_entry_id LEFT JOIN clarion_circle_cash_reviews r ON r.entry_id=e.id WHERE i.loan_id=clarion_circle_loans.id AND i.environment='sandbox' AND (r.decision IS NULL OR r.decision='confirmed')),0)) THEN 1 ELSE json_extract('{}','abort_atomic_write') END",loanId,input.cycleId,actor,input.amountUgx)]:[]),
 st("INSERT INTO clarion_circle_cash_entries(id,circle_id,member_id,submitted_by,kind,delta_ugx,idempotency_key,note,environment,handover_reference) VALUES(?,?,?,?,'record',?,?,?,'sandbox',?)",entry,circleId,actor,actor,input.amountUgx,"sandbox:offline:"+input.uuid,note,input.handoverReference),
 st("INSERT INTO clarion_circle_offline_cash_intents(id,circle_id,cycle_id,user_id,environment,client_uuid,kind,loan_id,cash_entry_id) VALUES(?,?,?,?,'sandbox',?,?,?,?)",intent,circleId,input.cycleId,actor,input.uuid,input.kind,loanId,entry),...acceptanceStatement("circle",circleId,input.cycleId,actor,entry,"cash",checkout)]);
 }catch(err){const winner=await cashReplay(circleId,actor,input);if(winner)return winner;throw err;}
 return {id:entry,state:"recorded",replay:false};
}
async function syncEnrollment(circleId:string,actor:string,input:Extract<CircleOfflineIntent,{kind:"enrollment"}>){
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(input.accountCode))),n=>n.toString(16).padStart(2,"0")).join("");
 const prior=await first("SELECT id,cycle_id,target_id,status,account_code_hash FROM clarion_circle_offline_enrollments WHERE circle_id=? AND environment='sandbox' AND submitted_by=? AND client_uuid=?",[circleId,actor,input.uuid]);
 if(prior){if(prior.cycle_id!==input.cycleId||prior.account_code_hash!==hash)fail(409,"offline_conflict","Offline request ID already used with different data.");return {id:String(prior.id),state:String(prior.status),replay:true};}
 await requireCircleAdmin(circleId,actor);
 if(!await featureEnabled("enrollment"))fail(403,"offline_feature_off","Offline prospective enrollment is disabled.");
 const target=await first("SELECT id FROM users WHERE account_code=? AND status='active'",[input.accountCode]);
 if(!target||target.id===actor||!await hasPeebeeRole(String(target.id),"customer"))fail(404,"prospect_missing","No eligible Peebee account found. No invitation was created.");
 const id=newId("cien");
 try {await atomic([memberGuard(circleId,actor,true),cycleGuard(circleId,input.cycleId),toggleGuard("enrollment"),
 st(`INSERT INTO clarion_circle_offline_enrollments(id,circle_id,cycle_id,environment,submitted_by,target_id,client_uuid,account_code_hash)
 SELECT ?,?,?,'sandbox',?,?,?,? WHERE EXISTS(SELECT 1 FROM users WHERE id=? AND status='active') AND NOT EXISTS(SELECT 1 FROM clarion_circle_members WHERE circle_id=? AND user_id=? AND status='active')`,id,circleId,input.cycleId,actor,target!.id,input.uuid,hash,target!.id,circleId,target!.id),requireChangedRow]);}
 catch(err){const winner=await first("SELECT id,status,cycle_id,account_code_hash FROM clarion_circle_offline_enrollments WHERE circle_id=? AND environment='sandbox' AND submitted_by=? AND client_uuid=?",[circleId,actor,input.uuid]);if(winner&&winner.cycle_id===input.cycleId&&winner.account_code_hash===hash)return {id:String(winner.id),state:String(winner.status),replay:true};throw err;}
 return {id,state:"pending_identity",replay:false};
}
export async function syncIntent(circleId:string,actor:string,input:CircleOfflineIntent){
 await scope();
 if(input.ownerUserId!==actor||input.circleId!==circleId)fail(403,"offline_scope","This draft belongs to another account or Circle.");
 return input.kind==="enrollment"?syncEnrollment(circleId,actor,input):syncCash(circleId,actor,input);
}
export async function reviewEnrollment(circleId:string,id:string,actor:string,input:{decision:"invite"|"reject";identityReviewed:boolean;note:string}){
 await scope();await requireFinanceOfficer(circleId,actor);
 const e=await first("SELECT * FROM clarion_circle_offline_enrollments WHERE id=? AND circle_id=? AND environment='sandbox' AND status='pending_identity'",[id,circleId]);
 if(!e)return fail(404,"prospect_missing","Pending prospect not found.");
 if(e.submitted_by===actor||e.target_id===actor)fail(403,"independent_review","Another current finance officer must review the prospective enrollment.");
 if(input.decision==="reject"){
  await atomic([memberGuard(circleId,actor,false,true),st("UPDATE clarion_circle_offline_enrollments SET status='rejected',reviewed_by=?,reviewed_at=datetime('now'),review_note=? WHERE id=? AND status='pending_identity'",actor,input.note,id),requireChangedRow]);return {state:"rejected"};
 }
 if(await getSetting("clarion_circle_invites_enabled")!=="1"||await getSetting("clarion_circle_finance_enabled")!=="1")fail(403,"invite_disabled","Private invitation or Circle finance is unavailable.");
 if(!input.identityReviewed)fail(400,"identity_review_required","Confirm the independent identity review. Contact verification alone does not prove identity.");
 if(!await hasPeebeeRole(String(e.target_id),"customer"))fail(409,"prospect_missing","Recipient is not an eligible customer account.");
 const invite=newId("cfi");
 await atomic([memberGuard(circleId,actor,false,true),memberGuard(circleId,String(e.submitted_by),true),cycleGuard(circleId,String(e.cycle_id)),
 st("SELECT CASE WHEN EXISTS(SELECT 1 FROM settings WHERE key='clarion_circle_invites_enabled' AND value='1') AND EXISTS(SELECT 1 FROM settings WHERE key='clarion_circle_finance_enabled' AND value='1') THEN 1 ELSE json_extract('{}','abort_atomic_write') END"),
 st("SELECT CASE WHEN EXISTS(SELECT 1 FROM users WHERE id=? AND status='active' AND (phone_verified_at IS NOT NULL OR email_verified_at IS NOT NULL)) THEN 1 ELSE json_extract('{}','abort_atomic_write') END",e.target_id),
 st(`INSERT INTO clarion_circle_member_invitations(id,circle_id,inviter_id,target_id,role) SELECT ?,?,?,?,'member' WHERE NOT EXISTS(SELECT 1 FROM clarion_circle_members WHERE circle_id=? AND user_id=? AND status='active')`,invite,circleId,e.submitted_by,e.target_id,circleId,e.target_id),requireChangedRow,
 st("UPDATE clarion_circle_offline_enrollments SET status='invited',reviewed_by=?,reviewed_at=datetime('now'),review_note=?,invitation_id=? WHERE id=? AND status='pending_identity'",actor,input.note,invite,id),requireChangedRow]);
 return {state:"invited",invitationId:invite};
}
