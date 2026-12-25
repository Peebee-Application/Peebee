import { db,requireChangedRow,type DbStatement } from "../db/client.js";
import { getSetting,getWalletSettings } from "../lib/settings.js";
import { hasTable } from "../lib/schema.js";
import { newId } from "../lib/ids.js";
import { primaryWalletMovementStatements } from "../wallet/service.js";
import { personalWalletIsActive } from "../wallet/personal-wallet.js";
import { checkSaccoCollectionStatus } from "../sacco-checkout/verification.js";
import { prepareWalletDispatch } from "../payments/service.js";
import { appBaseUrl } from "../verify/service.js";
import { providerReturnUrl } from "../providers/scope.js";
import { CircleMeetingError } from "./service.js";
import { officerClause } from "./finance-governance.js";
import { cycleFor,active,retained,atomic,post,wallet,creditGuards,requireAccepted } from "./finance.js";
type Row=Record<string,unknown>;
const fail=(status:400|403|404|409|503,code:string,message:string):never=>{throw new CircleMeetingError(status,code,message);};
const rows=async(sql:string,args:unknown[]) => (await db.execute({sql,args:args as never[]})).rows as Row[];
const first=async(sql:string,args:unknown[]) => (await rows(sql,args))[0];
const st=(sql:string,...args:unknown[]):DbStatement=>({sql,args});
export async function fineSchemaReady(){return await hasTable("clarion_circle_fine_rules")&&await hasTable("clarion_circle_fines")&&await hasTable("clarion_circle_fine_votes")&&await hasTable("clarion_circle_fine_vote_revocations")&&await hasTable("clarion_circle_fine_disputes")&&await hasTable("clarion_circle_fine_collections")&&await hasTable("clarion_circle_fine_provider_checks")&&await hasTable("clarion_circle_fine_journal");}
async function scope(circleId:string,cycleId:string,actor:string,admin=false,former=false){
 const ctx=await cycleFor(circleId,cycleId,actor,admin,former);
 if(!await fineSchemaReady())fail(503,"fine_unavailable","Optional fine management requires fine migrations.");
 return ctx;
}
const openGuard=(cycleId:string)=>st("SELECT CASE WHEN EXISTS(SELECT 1 FROM clarion_circle_cycles WHERE id=? AND status='open') THEN 1 ELSE json_extract('{}','abort_atomic_write') END",cycleId);
const noPending=(id:string)=>st("SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM clarion_circle_fine_collections WHERE fine_id=? AND status IN ('pending','review')) THEN 1 ELSE json_extract('{}','abort_atomic_write') END",id);
const acceptedGuard=(cycleId:string,member:string)=>st("SELECT CASE WHEN EXISTS(SELECT 1 FROM clarion_circle_finance_acceptances WHERE cycle_id=? AND user_id=?) THEN 1 ELSE json_extract('{}','abort_atomic_write') END",cycleId,member);
const journal=(cycle:string,user:string,kind:"fine"|"fine_refund",reference:string,amount:number)=>st("INSERT INTO clarion_circle_fine_journal(id,cycle_id,user_id,kind,reference_id,amount) VALUES(?,?,?,?,?,?)",newId("cfj"),cycle,user,kind,reference,amount);
const countVotes=(alias:string,decision:string)=>`(SELECT COUNT(*) FROM clarion_circle_fine_votes v JOIN clarion_circle_members m ON m.user_id=v.user_id AND m.circle_id=(SELECT circle_id FROM clarion_circle_cycles WHERE id=${alias}.cycle_id) AND m.status='active' AND ${officerClause("m")} WHERE v.fine_id=${alias}.id AND v.review_round=${alias}.review_round AND v.user_id<>${alias}.member_id AND v.decision='${decision}' AND NOT EXISTS(SELECT 1 FROM clarion_circle_fine_vote_revocations x WHERE x.fine_id=v.fine_id AND x.review_round=v.review_round AND x.user_id=v.user_id))`;
async function record(cycleId:string,id:string){
 const f=await first("SELECT * FROM clarion_circle_fines WHERE id=? AND cycle_id=?",[id,cycleId]);if(!f)return fail(404,"fine_missing","Fine case not found.");return f;
}
export async function view(circleId:string,cycleId:string,actor:string){
 const {member,former,cycle}=await scope(circleId,cycleId,actor,false,true),admin=member.role==="admin";
 const rules=await rows("SELECT id,label,amount_ugx FROM clarion_circle_fine_rules WHERE cycle_id=? ORDER BY label",[cycleId]);
 const cases=await rows(`SELECT f.id,f.member_id,f.rule_id,r.label,f.amount_ugx,f.created_by,f.case_reference,f.evidence,f.review_round,f.status,f.created_at,
 (SELECT note FROM clarion_circle_fine_disputes d WHERE d.fine_id=f.id AND d.review_round=f.review_round) dispute_note,
 (SELECT id FROM clarion_circle_fine_collections p WHERE p.fine_id=f.id AND p.status IN ('pending','review','confirmed') ORDER BY p.created_at DESC LIMIT 1) payment_id,
 (SELECT status FROM clarion_circle_fine_collections p WHERE p.fine_id=f.id AND p.status IN ('pending','review','confirmed') ORDER BY p.created_at DESC LIMIT 1) payment_status,
 (SELECT COUNT(*) FROM clarion_circle_fine_votes v JOIN clarion_circle_members m ON m.user_id=v.user_id AND m.circle_id=? AND m.status='active' AND ${officerClause("m")} WHERE v.fine_id=f.id AND v.review_round=f.review_round AND v.user_id<>f.member_id AND NOT EXISTS(SELECT 1 FROM clarion_circle_fine_vote_revocations x WHERE x.fine_id=v.fine_id AND x.review_round=v.review_round AND x.user_id=v.user_id)) vote_count
 FROM clarion_circle_fines f JOIN clarion_circle_fine_rules r ON r.id=f.rule_id WHERE f.cycle_id=? AND (?=1 OR f.member_id=?) ORDER BY f.created_at DESC`,[circleId,cycleId,admin?1:0,actor]);
 return {rules,cases,canPropose:admin&&cycle.status==="open"&&await getSetting("clarion_circle_fines_enabled")==="1",admin,former};
}
export async function propose(circleId:string,cycleId:string,actor:string,input:{memberId:string;ruleId:string;caseReference:string;evidence:string;requestKey:string}){
 await scope(circleId,cycleId,actor,true);
 if(actor===input.memberId)fail(403,"self_assessment","Another finance officer must propose an assessment about you.");
 const existing=await first("SELECT * FROM clarion_circle_fines WHERE cycle_id=? AND created_by=? AND request_key=?",[cycleId,actor,input.requestKey]);
 if(existing){if(existing.member_id!==input.memberId||existing.rule_id!==input.ruleId||existing.case_reference!==input.caseReference||existing.evidence!==input.evidence)fail(409,"fine_request_changed","Use a fresh request key for changed evidence.");return existing;}
 if(await getSetting("clarion_circle_fines_enabled")!=="1")fail(403,"fines_disabled","New fine assessments are disabled.");
 const rule=await first("SELECT amount_ugx FROM clarion_circle_fine_rules WHERE id=? AND cycle_id=?",[input.ruleId,cycleId]);if(!rule)return fail(404,"fine_rule_missing","The member did not agree to that fine rule.");
 const id=newId("cfn");
 try{await atomic([...active(cycleId,actor,true),...active(cycleId,input.memberId),acceptedGuard(cycleId,input.memberId),openGuard(cycleId),
 st("SELECT CASE WHEN EXISTS(SELECT 1 FROM settings WHERE key='clarion_circle_fines_enabled' AND value='1') THEN 1 ELSE json_extract('{}','abort_atomic_write') END"),
 st("INSERT INTO clarion_circle_fines(id,cycle_id,member_id,rule_id,created_by,request_key,case_reference,evidence,amount_ugx) VALUES(?,?,?,?,?,?,?,?,?)",id,cycleId,input.memberId,input.ruleId,actor,input.requestKey,input.caseReference,input.evidence,rule.amount_ugx)]);}
 catch(err){const prior=await first("SELECT * FROM clarion_circle_fines WHERE cycle_id=? AND created_by=? AND request_key=?",[cycleId,actor,input.requestKey]);if(prior&&prior.member_id===input.memberId&&prior.rule_id===input.ruleId&&prior.case_reference===input.caseReference&&prior.evidence===input.evidence)return prior;if(String(err).includes("UNIQUE"))fail(409,"fine_duplicate","That rule and case reference was already recorded for this member.");throw err;}
 return record(cycleId,id);
}
type Decision="approve"|"reject"|"uphold"|"waive"|"refund"|"deny";
export async function vote(circleId:string,cycleId:string,actor:string,id:string,decision:Decision){
 await scope(circleId,cycleId,actor,true);const f=await record(cycleId,id);
 if(f.member_id===actor)fail(403,"self_assessment","You cannot vote on your own fine or refund.");
 const allowed:Decision[]=f.status==="proposed"?["approve","reject"]:f.status==="disputed"?["uphold","waive"]:f.status==="paid_disputed"?["refund","deny"]:f.status==="refund_authorized"?["refund"]:[];
 if(!allowed.includes(decision))fail(409,"fine_state","That review is not open.");
 if(await first("SELECT 1 FROM clarion_circle_fine_vote_revocations WHERE fine_id=? AND review_round=? AND user_id=?",[id,f.review_round,actor]))fail(409,"fine_vote_revoked","Your previous vote was revoked. Open a fresh review round.");
 const prior=await first("SELECT decision FROM clarion_circle_fine_votes WHERE fine_id=? AND review_round=? AND user_id=?",[id,f.review_round,actor]);
 if(prior){if(prior.decision!==decision)fail(409,"fine_vote_locked","A vote cannot be changed.");return f;}
 const state=decision==="approve"?"assessed":decision==="reject"?"rejected":decision==="uphold"?"assessed":decision==="waive"?"waived":decision==="refund"?"refund_authorized":"paid";
 // A rejection may stop a proposed charge immediately; money-moving or
 // affirmative decisions always need two distinct currently mandated officers.
 try{await atomic([...active(cycleId,actor,true),openGuard(cycleId),
 ...(f.status==="proposed"&&decision==="approve"?[...active(cycleId,String(f.member_id)),acceptedGuard(cycleId,String(f.member_id))]:[]),
 st("INSERT INTO clarion_circle_fine_votes(fine_id,review_round,user_id,decision) SELECT id,review_round,?,? FROM clarion_circle_fines WHERE id=? AND cycle_id=? AND status=? AND review_round=? AND member_id<>?",actor,decision,id,cycleId,f.status,f.review_round,actor),requireChangedRow,
 st(`UPDATE clarion_circle_fines AS f SET status=?,updated_at=datetime('now') WHERE id=? AND cycle_id=? AND status=? AND review_round=? AND ${countVotes("f",decision)}>=?`,state,id,cycleId,f.status,f.review_round,decision==="reject"?1:2)]);}
 catch(err){const prior=await first("SELECT decision FROM clarion_circle_fine_votes WHERE fine_id=? AND review_round=? AND user_id=?",[id,f.review_round,actor]);if(prior?.decision===decision)return record(cycleId,id);throw err;}
 return record(cycleId,id);
}
export async function dispute(circleId:string,cycleId:string,actor:string,id:string,note:string){
 const {member,former}=await scope(circleId,cycleId,actor,false,true),f=await record(cycleId,id);
 if(f.member_id!==actor&&member.role!=="admin")fail(403,"fine_private","Only the affected member or authorized finance officer can request review.");
 if(!["assessed","paid","refund_authorized"].includes(String(f.status)))fail(409,"fine_state","Only assessed or paid fines can enter a fresh review.");
 const status=f.status==="assessed"?"disputed":"paid_disputed";
 await atomic([...(former?retained(cycleId,actor):active(cycleId,actor,member.role==="admin"&&f.member_id!==actor)),openGuard(cycleId),noPending(id),
 st("UPDATE clarion_circle_fines SET status=?,review_round=review_round+1,updated_at=datetime('now') WHERE id=? AND cycle_id=? AND status=? AND review_round=?",status,id,cycleId,f.status,f.review_round),requireChangedRow,
 st("INSERT INTO clarion_circle_fine_disputes(id,fine_id,review_round,raised_by,note) VALUES(?,?,?,?,?)",newId("fdisp"),id,Number(f.review_round)+1,actor,note)]);
 return record(cycleId,id);
}
async function receipt(id:string,hideRedirect=false){return first(`SELECT id,status,amount,method,${hideRedirect?"NULL":"redirect_url"} redirect_url,confirmed_at FROM clarion_circle_fine_collections WHERE id=?`,[id]);}
async function finish(cycle:Row,c:Row){
 const cycleId=String(c.cycle_id),payer=String(c.user_id),id=String(c.id),amount=Number(c.amount),fineId=String(c.fine_id),direct=c.method==="wallet";
 const environment=(cycle.environment==="live"?"live":"sandbox") as "sandbox"|"live";
 const debits=direct?await primaryWalletMovementStatements({userId:payer,amount,environment,type:"order_payment",note:"Consented Circle fine",idempotencyKey:"circle:fine:"+id}):[];
 if(!debits)fail(409,"wallet_inactive","An active personal wallet is required.");
 await post(cycle,payer,id,"fine",amount,direct?wallet(payer,environment):{ownerType:"platform",ownerId:"platform",purpose:"collections:"+String(c.provider),environment},[
 ...retained(cycleId,payer),acceptedGuard(cycleId,payer),...(!direct?[
 st("SELECT CASE WHEN EXISTS(SELECT 1 FROM clarion_circle_fine_provider_checks p WHERE p.payment_id=? AND p.outcome='successful' AND p.expected_amount=? AND p.currency='UGX' AND p.provider=? AND p.provider_ref=?) THEN 1 ELSE json_extract('{}','abort_atomic_write') END",id,amount,c.provider,String(c.provider_ref??id))
 ]:[st("SELECT CASE WHEN EXISTS(SELECT 1 FROM personal_wallets WHERE user_id=?) THEN 1 ELSE json_extract('{}','abort_atomic_write') END",payer)]),
 st("UPDATE clarion_circle_fine_collections SET status='confirmed',confirmed_at=datetime('now') WHERE id=? AND cycle_id=? AND status IN ('pending','review')",id,cycleId),requireChangedRow,
 st("UPDATE clarion_circle_fines SET status='paid',updated_at=datetime('now') WHERE id=? AND cycle_id=? AND member_id=? AND status='assessed' AND amount_ugx=?",fineId,cycleId,payer,amount),requireChangedRow,
 st("UPDATE clarion_circle_cycles SET pool_balance=pool_balance+? WHERE id=? AND environment=? AND status='open'",amount,cycleId,environment),requireChangedRow,journal(cycleId,payer,"fine",id,amount),...(debits??[])]);
 return receipt(id);
}
async function check(cycle:Row,c:Row,actor:string,officer=false){
 const id=String(c.id);
 if(c.status!=="pending"&&c.status!=="review")return receipt(id,officer);
 if(c.method==="wallet"){if(!officer)return finish(cycle,c);return receipt(id,true);}
 const provider=String(c.provider);
 let outcome:"pending"|"successful"|"failed"|"unknown"|"unavailable"|"unsupported"="unsupported";
 if(provider.endsWith("_mock")){try{outcome=await checkSaccoCollectionStatus({environment:"sandbox",provider,providerRef:c.provider_ref?String(c.provider_ref):null,createdAt:String(c.created_at),amount:Number(c.amount)});}catch{outcome="unavailable";}}
 await db.execute({sql:"INSERT INTO clarion_circle_fine_provider_checks(id,payment_id,actor_id,provider,provider_ref,expected_amount,currency,outcome) VALUES(?,?,?,?,?,?,'UGX',?)",args:[newId("fcheck"),id,actor,provider,String(c.provider_ref??id),Number(c.amount),outcome]});
 if(outcome==="successful"){try{return await finish(cycle,c);}catch(e){await db.execute({sql:"UPDATE clarion_circle_fine_collections SET status='review' WHERE id=? AND status IN ('pending','review')",args:[id]});throw e;}}
 if(outcome==="failed")await db.execute({sql:"UPDATE clarion_circle_fine_collections SET status='failed' WHERE id=? AND status IN ('pending','review')",args:[id]});
 else if(outcome!=="pending")await db.execute({sql:"UPDATE clarion_circle_fine_collections SET status='review' WHERE id=? AND status IN ('pending','review')",args:[id]});
 return receipt(id,officer);
}
export async function checkPayment(circleId:string,cycleId:string,actor:string,id:string,officer=false){
 const {cycle}=await scope(circleId,cycleId,actor,officer,!officer);
 const c=await first("SELECT * FROM clarion_circle_fine_collections WHERE id=? AND cycle_id=? AND (?=1 OR user_id=?)",[id,cycleId,officer?1:0,actor]);
 if(!c)return fail(404,"fine_payment_missing","Payment not found.");return check(cycle,c,actor,officer);
}
export async function pay(circleId:string,cycleId:string,actor:string,id:string,input:{method:"wallet"|"mobile_money";msisdn?:string;requestKey:string}){
 const {cycle}=await scope(circleId,cycleId,actor,false,true),f=await record(cycleId,id);
 if(f.member_id!==actor)fail(403,"fine_private","Only the assessed member can confirm their own payment.");
 await requireAccepted(cycleId,actor);
 const previous=await first("SELECT * FROM clarion_circle_fine_collections WHERE cycle_id=? AND user_id=? AND request_key=?",[cycleId,actor,input.requestKey]);
 if(previous){if(previous.fine_id!==id||previous.method!==input.method)fail(409,"fine_payment_changed","Use a fresh request key for changed payment.");return check(cycle,previous,actor);}
 if(f.status!=="assessed"||cycle.status!=="open")fail(409,"fine_state","Only an undisputed approved assessment can be paid.");
 const amount=Number(f.amount_ugx);
 if(input.method==="wallet"&&!await personalWalletIsActive(actor))fail(409,"wallet_inactive","Activate your personal wallet.");
 if(input.method==="mobile_money"&&(!input.msisdn||amount>(await getWalletSettings()).maxTopup))fail(400,"fine_payment_limit","Supply a mobile number and use the shared checkout limit.");
 const payment=newId("cfpay"),returnPath="/clarion/circles?circle="+encodeURIComponent(circleId)+"&finance="+encodeURIComponent(cycleId);
 const dispatch=input.method==="mobile_money"?await prepareWalletDispatch("collection",{referenceId:payment,amount,currency:"UGX",msisdn:input.msisdn,forceMock:true,narrative:"Peebee Circle fine",method:"mobile_money",returnUrl:providerReturnUrl(returnPath,appBaseUrl("customer")+returnPath)}):null;
 if(dispatch&&!dispatch.provider.endsWith("_mock"))fail(409,"provider_unverified","Only a sandbox mock adapter is permitted.");
 try{await atomic([...retained(cycleId,actor),openGuard(cycleId),
 st(`INSERT INTO clarion_circle_fine_collections(id,cycle_id,fine_id,user_id,request_key,amount,method,status,provider,provider_ref)
 SELECT ?,?,?,?,?,?,?,'pending',?,? WHERE EXISTS(SELECT 1 FROM clarion_circle_fines WHERE id=? AND cycle_id=? AND member_id=? AND status='assessed')`,payment,cycleId,id,actor,input.requestKey,amount,input.method,dispatch?.provider??null,dispatch?.providerRef??null,id,cycleId,actor),requireChangedRow]);}
 catch(err){const prior=await first("SELECT * FROM clarion_circle_fine_collections WHERE cycle_id=? AND user_id=? AND request_key=?",[cycleId,actor,input.requestKey]);if(prior&&prior.fine_id===id&&prior.method===input.method)return check(cycle,prior,actor);if(String(err).includes("UNIQUE"))fail(409,"fine_payment_pending","Check the existing payment before trying again.");throw err;}
 const c=(await first("SELECT * FROM clarion_circle_fine_collections WHERE id=?",[payment]))!;
 if(!dispatch){try{return await finish(cycle,c);}catch(e){await db.execute({sql:"UPDATE clarion_circle_fine_collections SET status='failed' WHERE id=? AND status='pending'",args:[payment]});throw e;}}
 try{const result=await dispatch.start();await db.execute({sql:"UPDATE clarion_circle_fine_collections SET provider_ref=?,redirect_url=? WHERE id=? AND status='pending'",args:[result.providerRef,result.redirectUrl??null,payment]});}
 catch{await db.execute({sql:"UPDATE clarion_circle_fine_collections SET status='review' WHERE id=? AND status='pending'",args:[payment]});}
 return checkPayment(circleId,cycleId,actor,payment);
}
export async function refund(circleId:string,cycleId:string,actor:string,id:string){
 const {cycle}=await scope(circleId,cycleId,actor,true),f=await record(cycleId,id);
 if(f.member_id===actor)fail(403,"self_refund","You cannot release your own refund.");
 if(f.status==="refunded")return f;
 const payment=await first("SELECT * FROM clarion_circle_fine_collections WHERE fine_id=? AND cycle_id=? AND status='confirmed'",[id,cycleId]);if(!payment)return fail(409,"fine_original","Confirmed original fine receipt not found.");
 const payer=String(f.member_id),amount=Number(f.amount_ugx),paymentId=String(payment.id);
 const original=await first("SELECT id FROM ledger_transactions WHERE environment='sandbox' AND idempotency_key=?",["circle:fine:"+paymentId]);if(!original)return fail(409,"fine_original","Original balanced ledger entry is missing.");
 if(payment.method!=="wallet"&&!await first("SELECT 1 FROM clarion_circle_fine_provider_checks WHERE payment_id=? AND outcome='successful' AND expected_amount=? AND currency='UGX' AND provider=? AND provider_ref=? AND provider LIKE '%_mock'",[paymentId,amount,payment.provider,String(payment.provider_ref??paymentId)]))fail(409,"fine_refund_provider","Synthetic provider evidence required. No real external refund is supported.");
 const guards=await creditGuards(payer,"sandbox",amount),credits=await primaryWalletMovementStatements({userId:payer,amount,environment:"sandbox",type:"adjustment",note:payment.method==="wallet"?"Approved Circle fine refund":"Synthetic fine return to original wallet",idempotencyKey:"circle:fine_refund:"+paymentId});
 if(!credits)fail(409,"wallet_inactive","Recipient needs an active wallet.");
 await post(cycle,payer,paymentId,"fine_refund",-amount,wallet(payer,"sandbox"),[
 ...active(cycleId,actor,true),...guards,
 st(`UPDATE clarion_circle_fines AS f SET status='refunded',updated_at=datetime('now') WHERE id=? AND cycle_id=? AND status='refund_authorized' AND ${countVotes("f","refund")}>=2`,id,cycleId),requireChangedRow,
 st(`UPDATE clarion_circle_cycles SET pool_balance=pool_balance-? WHERE id=? AND status='open' AND environment='sandbox' AND pool_balance-reserve_amount-COALESCE((SELECT SUM(f.amount_ugx) FROM clarion_circle_fines f WHERE f.cycle_id=clarion_circle_cycles.id AND f.status IN ('paid_disputed','refund_authorized')),0)>=?`,amount,cycleId,amount),requireChangedRow,
 journal(cycleId,payer,"fine_refund",paymentId,-amount),...(credits??[])
 ],payment.method==="wallet"?String(original.id):undefined);
 return record(cycleId,id);
}
