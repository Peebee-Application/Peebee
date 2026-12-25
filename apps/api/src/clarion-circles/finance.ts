import { hasLiveAuthorization } from "../sacco-live/authorization.js";
import { checkoutSnapshot, checkoutGuard, acceptanceStatement, permits } from "../sacco-checkout/policy.js";
import { db, executeBatch, requireChangedRow, type DbStatement } from "../db/client.js";
import { inPractice } from "../db/practice-context.js";
import { getPlatformEnvironment, getSetting,getWalletSettings, type PlatformEnvironment } from "../lib/settings.js";
import { hasTable } from "../lib/schema.js";
import { newId } from "../lib/ids.js";
import { ledgerBalance, postLedgerTransaction, type LedgerAccountRef } from "../ledger/service.js";
import { getWalletCap, isAtomicAbort, primaryWalletMovementStatements } from "../wallet/service.js";
import { personalWalletIsActive } from "../wallet/personal-wallet.js";
import { walletIsFrozen } from "../wallet/freeze.js";
import { providerReturnUrl } from "../providers/scope.js";
import { appBaseUrl } from "../verify/service.js";
import { externalSaccoRailReady,checkSaccoCollectionStatus } from "../sacco-checkout/verification.js";
import { prepareWalletDispatch } from "../payments/service.js";
import type { CircleFineRuleInput } from "@peebee/shared";
import { loanSchedule,loanPortfolio } from "./installments.js";
import { isFinanceOfficer,requireFinanceOfficer,officerClause } from "./finance-governance.js";
import { requireActiveMembership, CircleMeetingError } from "./service.js";

type Row = Record<string, unknown>;
const reject = (status: 400|403|404|409|503, code: string, message: string): never => { throw new CircleMeetingError(status, code, message); };
const rows = async (sql: string, args: unknown[] = []) => (await db.execute({sql,args:args as never[]})).rows as Row[];
const first = async (sql: string, args: unknown[] = []) => (await rows(sql,args))[0];
const statement = (sql: string, ...args: unknown[]): DbStatement => ({sql,args});
const whole = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n > 0 && n <= 1_000_000_000;
const expectAmount = (n: unknown): number => { if (!whole(n)) reject(400,"invalid_amount","Enter a positive whole UGX amount."); return n as number; };
// Check membership again in the same transaction as financial mutations.
export const active = (cycleId: string, userId: string, admin=false): DbStatement[] => [
  statement(`SELECT CASE WHEN EXISTS(SELECT 1 FROM clarion_circle_members m JOIN clarion_circles c ON c.id=m.circle_id JOIN clarion_circle_cycles cy ON cy.circle_id=c.id WHERE cy.id=? AND m.user_id=? AND m.status='active' AND c.status='active' ${admin?"AND "+officerClause("m"):""}) THEN 1 ELSE json_extract('{}','abort_atomic_write') END`,cycleId,userId),
];
const circulation = (cycle: Row): LedgerAccountRef => ({ownerType:"platform",ownerId:"platform",purpose:"clarion-circle:"+String(cycle.id),environment:cycle.environment as PlatformEnvironment});
export const wallet = (userId:string, environment:PlatformEnvironment): LedgerAccountRef => ({ownerType:"customer",ownerId:userId,purpose:"wallet_payable",environment});
// Retained rights and liabilities survive a membership exit; no access to
// current group finances, meeting rooms, or new participation is conferred.
const personalHistory=(includeFines:boolean,alias:string="cy")=>`(EXISTS(SELECT 1 FROM clarion_circle_holdings h WHERE h.cycle_id=${alias}.id AND h.user_id=?) OR EXISTS(SELECT 1 FROM clarion_circle_loans l WHERE l.cycle_id=${alias}.id AND l.user_id=?) OR EXISTS(SELECT 1 FROM clarion_circle_collections p WHERE p.cycle_id=${alias}.id AND p.user_id=?) OR EXISTS(SELECT 1 FROM clarion_circle_payouts p WHERE p.cycle_id=${alias}.id AND p.user_id=?) ${includeFines?"OR EXISTS(SELECT 1 FROM clarion_circle_fines f WHERE f.cycle_id="+alias+".id AND f.member_id=?)":""})`;
const historyArgs=(userId:string,includeFines:boolean)=>[userId,userId,userId,userId,...(includeFines?[userId]:[])];
const fineSchema=async()=>await hasTable("clarion_circle_fines")&&await hasTable("clarion_circle_fine_rules")&&await hasTable("clarion_circle_fine_journal")&&await hasTable("clarion_circle_fine_collections");
export async function fineReserveSql(alias="clarion_circle_cycles") {return await fineSchema()?`-COALESCE((SELECT SUM(f.amount_ugx) FROM clarion_circle_fines f WHERE f.cycle_id=${alias}.id AND f.status IN ('paid_disputed','refund_authorized')),0)`:"";}
async function journalSource(){return await hasTable("clarion_circle_fine_journal")?"(SELECT id,cycle_id,user_id,kind,reference_id,amount,created_at FROM clarion_circle_finance_journal UNION ALL SELECT id,cycle_id,user_id,kind,reference_id,amount,created_at FROM clarion_circle_fine_journal)":"clarion_circle_finance_journal";}
async function collectionSource(){return await hasTable("clarion_circle_fine_collections")?"(SELECT cycle_id,user_id,status,amount FROM clarion_circle_collections UNION ALL SELECT cycle_id,user_id,status,amount FROM clarion_circle_fine_collections)":"clarion_circle_collections";}

async function financeEnvironment(){
  if(inPractice())reject(409,"practice_only","Simulated Practice cannot access financial records.");
  const environment=await getPlatformEnvironment();
  if(await getSetting(environment==="sandbox"?"clarion_circle_finance_enabled":"clarion_circle_finance_live_enabled")!=="1"||!(await hasTable("clarion_circle_cycles")))reject(503,"finance_unavailable","Circle finance is not enabled.");
  if(environment==="live"&&!await hasLiveAuthorization("circle_finance"))reject(503,"live_authorization_required","Live financial authorization is required.");
  return environment;
}
async function gate(circleId:string,userId:string,allowFormer=false){
 const environment=await financeEnvironment();
 const includeFines=await fineSchema();
 const membership=await first("SELECT m.status,c.status circle_status FROM clarion_circle_members m JOIN clarion_circles c ON c.id=m.circle_id WHERE m.circle_id=? AND m.user_id=?",[circleId,userId]);
 if(membership?.status==="active"&&membership.circle_status==="active"){
   const current=await requireActiveMembership(circleId,userId);
   return {member:{...current,role:await isFinanceOfficer(circleId,userId)?"admin" as const:"member" as const},environment,former:false};
 }
 if(allowFormer&&membership&&await first(`SELECT 1 FROM clarion_circle_cycles cy WHERE cy.circle_id=? AND cy.environment=? AND ${personalHistory(includeFines)}`,[circleId,environment,...historyArgs(userId,includeFines)])){
   return {member:{role:"member" as const},environment,former:true};
 }
 return reject(403,"circle_membership","No access to this Circle.");
}
export async function cycleFor(circleId:string,cycleId:string,userId:string,admin=false,allowFormer=false){
 const context=await gate(circleId,userId,allowFormer&&!admin);
 const includeFines=await fineSchema();
 if(admin)await requireFinanceOfficer(circleId,userId);
 const cycle=await first(`SELECT cy.* FROM clarion_circle_cycles cy WHERE cy.id=? AND cy.circle_id=? AND cy.environment=? ${context.former?"AND "+personalHistory(includeFines):""}`,[cycleId,circleId,context.environment,...(context.former?historyArgs(userId,includeFines):[])]);
 if(!cycle)return reject(404,"cycle_missing","Cycle not found.");
 return {...context,cycle};
}
export const retained=(cycleId:string,userId:string):DbStatement[]=>[
 statement(`SELECT CASE WHEN EXISTS(SELECT 1 FROM clarion_circle_members m JOIN clarion_circle_cycles cy ON cy.circle_id=m.circle_id WHERE cy.id=? AND m.user_id=?) THEN 1 ELSE json_extract('{}','abort_atomic_write') END`,cycleId,userId)
];
export async function formerCircles(userId:string){
 const environment=await financeEnvironment();
 const includeFines=await fineSchema();
 const items=await rows(`SELECT DISTINCT c.id,c.name,m.status membership_status FROM clarion_circle_members m JOIN clarion_circles c ON c.id=m.circle_id JOIN clarion_circle_cycles cy ON cy.circle_id=c.id WHERE m.user_id=? AND (m.status<>'active' OR c.status<>'active') AND cy.environment=? AND ${personalHistory(includeFines)} ORDER BY c.name`,[userId,environment,...historyArgs(userId,includeFines)]);
 return {circles:items};
}
function journal(cycleId:string,userId:string,kind:string,referenceId:string,amount:number) {
 return statement("INSERT INTO clarion_circle_finance_journal(id,cycle_id,user_id,kind,reference_id,amount) VALUES(?,?,?,?,?,?)",newId("cfj"),cycleId,userId,kind,referenceId,amount);
}
export async function atomic(statements:DbStatement[]) {
 try {await executeBatch(statements);} catch(err) {if(isAtomicAbort(err)) reject(409,"changed","The financial state changed. Refresh before retrying."); throw err;}
}
export async function post(cycle:Row,userId:string,id:string,kind:string,amount:number,account:LedgerAccountRef,statements:DbStatement[],reversalOf?:string) {
 const environment=cycle.environment as PlatformEnvironment;
 try {return await postLedgerTransaction({kind:"clarion_circle_"+kind, idempotencyKey:"circle:"+kind+":"+id,environment,referenceType:"clarion_circle_cycle",referenceId:String(cycle.id),actorId:userId,reversalOf,postings:[{...circulation(cycle),amount},{...account,amount:-amount}],additionalStatements:statements});}
 catch(err){if(isAtomicAbort(err)) reject(409,"changed","The financial state changed. Refresh before retrying.");throw err;}
}
export async function requireAccepted(cycleId:string,userId:string){
 if(!await first("SELECT 1 FROM clarion_circle_finance_acceptances WHERE cycle_id=? AND user_id=?",[cycleId,userId]))reject(409,"rules_not_accepted","Review and accept this cycle's rules before contributing or borrowing.");
}
/** A short-menu draft is not a commitment. If deliberately used in the
 * ordinary checkout, bind its exact immutable terms/owner/expiry to the
 * existing request key. Existing same-key receipts still replay after TTL. */
async function preparedMenuGuard(circleId:string,cycleId:string,userId:string,requestKey:string,kind:"shares"|"repayment"|"loan",amount:number,shares=0,loanId?:string):Promise<DbStatement[]>{
 if(!requestKey.startsWith("menu:"))return [];
 if(!await hasTable("clarion_circle_short_intents"))reject(409,"prepared_intent_missing","Prepared intent is unavailable.");
 const id=requestKey.slice(5),params=[id,circleId,cycleId,userId,kind,amount,shares,loanId??null];
 const condition="id=? AND circle_id=? AND cycle_id=? AND user_id=? AND environment='sandbox' AND kind=? AND amount=? AND shares=? AND loan_id IS ? AND expires_at>CAST(strftime('%s','now') AS INTEGER)";
 if(!await first("SELECT 1 FROM clarion_circle_short_intents WHERE "+condition,params))reject(409,"prepared_intent_changed","Prepared intent expired, belongs to another account, or its exact terms changed. Prepare a new request.");
 return [statement("SELECT CASE WHEN EXISTS(SELECT 1 FROM clarion_circle_short_intents WHERE "+condition+") THEN 1 ELSE json_extract('{}','abort_atomic_write') END",...params)];
}
export async function acceptCycle(circleId:string,cycleId:string,userId:string){
 const {cycle}=await cycleFor(circleId,cycleId,userId);
 if(cycle.status!=="open")reject(409,"closed","Cycle not open.");
 await atomic([...active(cycleId,userId),statement("INSERT OR IGNORE INTO clarion_circle_finance_acceptances(cycle_id,user_id) VALUES(?,?)",cycleId,userId)]);
 return {accepted:true};
}
export async function listFinance(circleId:string,userId:string) {
 const {member,environment,former}=await gate(circleId,userId,true);
 const includeFines=await fineSchema();
 const cycles=await rows(`SELECT id,name,status,share_price,reserve_amount,max_loan_multiple,interest_bps,loan_term_days,${former?"NULL":"pool_balance"} AS pool_balance,created_at,closed_at FROM clarion_circle_cycles cy WHERE circle_id=? AND environment=? ${former?"AND "+personalHistory(includeFines):""} ORDER BY created_at DESC`,[circleId,environment,...(former?historyArgs(userId,includeFines):[])]);
 return {cycles,role:member.role,former,finePolicyAvailable:environment==="sandbox"&&await getSetting("clarion_circle_fines_enabled")==="1"&&await fineSchema(),installmentPolicyAvailable:environment==="sandbox"&&await getSetting("clarion_circle_installments_enabled")==="1"&&await hasTable("clarion_circle_cycle_installment_policy")&&await hasTable("clarion_circle_loan_installment_terms"),loanPolicyAvailable:environment==="sandbox"&&await getSetting("clarion_circle_loan_policy_enabled")==="1"&&await hasTable("clarion_circle_cycle_loan_policy")};
}
export async function createCycle(circleId:string,userId:string,input:{name:string;sharePrice:number;maxLoanMultiple:number;reserveAmount:number;interestBps?:number;loanTermDays?:number;loanApprovalCount?:number;requireLeadership?:boolean;maxInstallments?:number;fineRules?:CircleFineRuleInput[]}) {
 const {environment}=await gate(circleId,userId); await requireFinanceOfficer(circleId,userId);
 const interest=input.interestBps??0,term=input.loanTermDays??30;
 if(!Number.isSafeInteger(interest)||interest<0||interest>10000||!Number.isInteger(term)||term<1||term>365)reject(400,"loan_terms","Invalid interest or repayment term.");
 if (!whole(input.sharePrice)||!Number.isInteger(input.maxLoanMultiple)||input.maxLoanMultiple<1||input.maxLoanMultiple>10||!Number.isSafeInteger(input.reserveAmount)||input.reserveAmount<0) reject(400,"rules","Invalid cycle rules.");
 const fineRules=input.fineRules??[];
 if(fineRules.length>8||new Set(fineRules.map(r=>r.label.trim().toLowerCase())).size!==fineRules.length||fineRules.some(r=>r.label.trim().length<3||r.label.length>80||!Number.isInteger(r.amountUgx)||r.amountUgx<1||r.amountUgx>1000000))reject(400,"fine_rules","Choose up to eight distinct agreed fine rules with whole UGX amounts.");
 if(fineRules.length&&(!await fineSchema()||environment!=="sandbox"||await getSetting("clarion_circle_fines_enabled")!=="1"))reject(503,"fines_disabled","Fines are disabled for new cycle proposals.");
 const id=newId("cfc");
 const approvalCount=input.loanApprovalCount??2, leadership=input.requireLeadership??false;
 const maxInstallments=input.maxInstallments??1, installmentSchema=await hasTable("clarion_circle_cycle_installment_policy")&&await hasTable("clarion_circle_loan_installment_terms");
 if(!Number.isInteger(maxInstallments)||maxInstallments<1||maxInstallments>12||maxInstallments>term)reject(400,"installment_count","Choose up to twelve installments, no more than the repayment term in days.");
 if(maxInstallments>1&&(!installmentSchema||environment!=="sandbox"||await getSetting("clarion_circle_installments_enabled")!=="1"))reject(503,"installments_disabled","Installments are disabled for new cycle proposals.");
 if(!Number.isInteger(approvalCount)||approvalCount<2||approvalCount>6)reject(400,"approval_count","Choose two to six independent finance officers.");
 const policyAvailable=await hasTable("clarion_circle_cycle_loan_policy");
 if((approvalCount!==2||leadership)&&(!policyAvailable||environment!=="sandbox"||await getSetting("clarion_circle_loan_policy_enabled")!=="1"))reject(503,"policy_unavailable","The configured approval policy is not available.");
 if(approvalCount>2||leadership){
   const count=await first(`SELECT COUNT(*) n FROM clarion_circle_members m WHERE m.circle_id=? AND m.status='active' AND ${officerClause("m")}`,[circleId]);
   if(Number(count?.n)<approvalCount)reject(409,"officer_count","Appoint enough independent finance officers before proposing this policy.");
   if(leadership&&!await first(`SELECT 1 FROM clarion_circle_elected_offices o JOIN clarion_circle_members m ON m.circle_id=o.circle_id AND m.user_id=o.user_id AND m.status='active' AND ${officerClause("m")} WHERE o.circle_id=? AND o.environment=? AND o.revoked_at IS NULL AND o.office IN ('chair','vice_chair','treasurer')`,[circleId,environment]))reject(409,"leadership_required","Elect a leadership or treasury officer with a separate accepted finance mandate first.");
 }
 try {await atomic([
 ...(fineRules.length?[statement("SELECT CASE WHEN EXISTS(SELECT 1 FROM settings WHERE key='clarion_circle_fines_enabled' AND value='1') THEN 1 ELSE json_extract('{}','abort_atomic_write') END")]:[]),
 ...(maxInstallments>1?[statement("SELECT CASE WHEN EXISTS(SELECT 1 FROM settings WHERE key='clarion_circle_installments_enabled' AND value='1') THEN 1 ELSE json_extract('{}','abort_atomic_write') END")]:[]),
 ...((approvalCount!==2||leadership)?[statement("SELECT CASE WHEN EXISTS(SELECT 1 FROM settings WHERE key='clarion_circle_loan_policy_enabled' AND value='1') THEN 1 ELSE json_extract('{}','abort_atomic_write') END")]:[]),
 statement(`INSERT INTO clarion_circle_cycles(id,circle_id,environment,name,share_price,max_loan_multiple,reserve_amount,interest_bps,loan_term_days,created_by) SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM clarion_circle_members m WHERE m.circle_id=? AND m.user_id=? AND m.status='active' AND ${officerClause("m")})`,id,circleId,environment,input.name,input.sharePrice,input.maxLoanMultiple,input.reserveAmount,interest,term,userId,circleId,userId),requireChangedRow,
 ...(policyAvailable?[statement("INSERT INTO clarion_circle_cycle_loan_policy(cycle_id,approval_count,require_leadership) VALUES(?,?,?)",id,approvalCount,leadership?1:0)]:[]),
 ...(installmentSchema?[statement("INSERT INTO clarion_circle_cycle_installment_policy(cycle_id,max_installments) VALUES(?,?)",id,maxInstallments)]:[]),
 ...fineRules.map(r=>statement("INSERT INTO clarion_circle_fine_rules(id,cycle_id,label,amount_ugx) VALUES(?,?,?,?)",newId("cfrule"),id,r.label.trim(),r.amountUgx))
 ]);}catch(err){if(String(err).includes("UNIQUE"))reject(409,"cycle_exists","Close the existing cycle first.");throw err;}
 const cycle=await first("SELECT * FROM clarion_circle_cycles WHERE id=?",[id]);if(!cycle)reject(403,"member","Membership changed.");return cycle;
}
export async function cancelProposedCycle(circleId:string,cycleId:string,userId:string){
 await cycleFor(circleId,cycleId,userId,true);
 await atomic([...active(cycleId,userId,true),statement("UPDATE clarion_circle_cycles SET status='cancelled',closed_at=datetime('now') WHERE id=? AND status='proposed' AND pool_balance=0",cycleId),requireChangedRow]);
 return {status:"cancelled"};
}
export async function voteOpen(circleId:string,cycleId:string,userId:string){
 const {cycle}=await cycleFor(circleId,cycleId,userId,true);
 if(cycle.status!=="proposed")reject(409,"not_proposed","Cycle is no longer proposed.");
 await atomic([...active(cycleId,userId,true),statement("INSERT OR IGNORE INTO clarion_circle_open_votes(cycle_id,user_id) VALUES(?,?)",cycleId,userId)]);
 return {approved:true};
}
export async function openCycle(circleId:string,cycleId:string,userId:string){
 const {cycle}=await cycleFor(circleId,cycleId,userId,true);
 if(cycle.status==="open")return cycle;
 await atomic([...active(cycleId,userId,true),statement(`UPDATE clarion_circle_cycles SET status='open' WHERE id=? AND status='proposed' AND (SELECT COUNT(*) FROM clarion_circle_open_votes v JOIN clarion_circle_members m ON m.user_id=v.user_id AND m.circle_id=? AND m.status='active' AND ${officerClause("m")} WHERE v.cycle_id=?)>=2`,cycleId,circleId,cycleId),requireChangedRow]);
 return first("SELECT * FROM clarion_circle_cycles WHERE id=?",[cycleId]);
}
export async function cycleDetail(circleId:string,cycleId:string,userId:string) {
 const {cycle,member,former}=await cycleFor(circleId,cycleId,userId,false,true);
 const admin=member.role==="admin";
 const journalSql=await journalSource(),collectionSql=await collectionSource();
 const fineRules=await fineSchema()?await rows("SELECT id,label,amount_ugx FROM clarion_circle_fine_rules WHERE cycle_id=? ORDER BY label",[cycleId]):[];
 const fineReserved=former||!await fineSchema()?null:Number((await first("SELECT COALESCE(SUM(amount_ugx),0) n FROM clarion_circle_fines WHERE cycle_id=? AND status IN ('paid_disputed','refund_authorized')",[cycleId]))?.n??0);
 const [holdings,loans,collections,journalRows,payouts]=await Promise.all([
 rows("SELECT * FROM clarion_circle_holdings WHERE cycle_id=? AND (?=1 OR user_id=?)",[cycleId,admin?1:0,userId]),
 rows("SELECT * FROM clarion_circle_loans WHERE cycle_id=? AND (?=1 OR user_id=?) ORDER BY created_at DESC",[cycleId,admin?1:0,userId]),
 rows("SELECT id,kind,loan_id,amount,shares,status,created_at,confirmed_at,user_id FROM clarion_circle_collections WHERE cycle_id=? AND (?=1 OR user_id=?) ORDER BY created_at DESC",[cycleId,admin?1:0,userId]),
 rows(`SELECT * FROM ${journalSql} WHERE cycle_id=? AND (?=1 OR user_id=?) ORDER BY created_at DESC`,[cycleId,admin?1:0,userId]),
 rows("SELECT * FROM clarion_circle_payouts WHERE cycle_id=? AND (?=1 OR user_id=?)",[cycleId,admin?1:0,userId]),
 ]);
 const balance=await ledgerBalance(circulation(cycle));
 const pending=await first(`SELECT COUNT(*) n FROM ${collectionSql} WHERE cycle_id=? AND status IN ('pending','review') AND (?=0 OR user_id=?)`,[cycleId,former?1:0,userId]);
 const corrections=await rows("SELECT * FROM clarion_circle_correction_cases WHERE cycle_id=? AND (?=1 OR user_id=?) ORDER BY created_at DESC",[cycleId,admin?1:0,userId]);
 const reports=admin?await rows("SELECT * FROM clarion_circle_reconciliation_reports WHERE cycle_id=? ORDER BY created_at DESC",[cycleId]):[];
 const accepted=!!await first("SELECT 1 FROM clarion_circle_finance_acceptances WHERE cycle_id=? AND user_id=?",[cycleId,userId]);
 const adjustments=await rows("SELECT * FROM clarion_circle_wallet_adjustments WHERE cycle_id=? AND (?=1 OR beneficiary_id=?) ORDER BY created_at DESC",[cycleId,admin?1:0,userId]);
 const loanPolicy=await hasTable("clarion_circle_cycle_loan_policy")?await first("SELECT approval_count,require_leadership FROM clarion_circle_cycle_loan_policy WHERE cycle_id=?",[cycleId]):undefined;
 const installmentSchema=await hasTable("clarion_circle_cycle_installment_policy")&&await hasTable("clarion_circle_loan_installment_terms");
 const installmentPolicy=installmentSchema?await first("SELECT max_installments FROM clarion_circle_cycle_installment_policy WHERE cycle_id=?",[cycleId]):undefined;
 const installmentTerms=installmentSchema?await rows("SELECT t.loan_id,t.installment_count FROM clarion_circle_loan_installment_terms t JOIN clarion_circle_loans l ON l.id=t.loan_id WHERE l.cycle_id=? AND (?=1 OR l.user_id=?)",[cycleId,admin?1:0,userId]):[];
 const installmentsByLoan=new Map(installmentTerms.map(t=>[String(t.loan_id),Number(t.installment_count)]));
 const now=Date.now(),scheduledLoans=loans.map(l=>({ ...l,installmentCount:installmentsByLoan.get(String(l.id))??1,schedule:loanSchedule(l,installmentsByLoan.get(String(l.id))??1,now)}));
 const overdueLoans=scheduledLoans.filter(l=>Number(l.schedule?.overdueAmount)>0).length;
 const portfolio=admin&&cycle.environment==="sandbox"&&installmentSchema&&await getSetting("clarion_circle_portfolio_enabled")==="1"?loanPortfolio(scheduledLoans):null;
 const providerChecks=admin?await rows("SELECT id,collection_id,provider,expected_amount,currency,outcome,evidence_kind,created_at FROM clarion_circle_provider_checks WHERE cycle_id=? ORDER BY created_at DESC LIMIT 200",[cycleId]):[];
 return {checkoutPolicy:former?null:await checkoutSnapshot("circle",circleId,cycleId),fineRules,fineReserved,maxInstallments:Number(installmentPolicy?.max_installments??1),portfolio,loanPolicy:{approvalCount:Number(loanPolicy?.approval_count??2),requireLeadership:loanPolicy?.require_leadership===1},overdueLoans,cycle:former?{id:cycle.id,name:cycle.name,status:cycle.status,share_price:cycle.share_price,reserve_amount:cycle.reserve_amount,max_loan_multiple:cycle.max_loan_multiple,interest_bps:cycle.interest_bps,loan_term_days:cycle.loan_term_days,pool_balance:null,created_at:cycle.created_at,closed_at:cycle.closed_at}:cycle,former,accepted,holdings,loans:scheduledLoans,collections,journal:journalRows,payouts,corrections,reports,adjustments,providerChecks,role:member.role,reconciliation:{balanced:former?null:balance===Number(cycle.pool_balance),pending:Number(pending?.n||0)}};
}
async function finishCollection(cycle:Row,collection:Row) {
 const cycleId=String(cycle.id),userId=String(collection.user_id),id=String(collection.id),amount=Number(collection.amount);
 const environment=cycle.environment as PlatformEnvironment;
 const kind=String(collection.kind);
 const walletPayment=collection.method==="wallet";
 const debits=walletPayment?await primaryWalletMovementStatements({userId,amount,environment,type:"order_payment",note:"Circle "+kind,idempotencyKey:"circle:"+id}):[];
 if(!debits) reject(409,"wallet_inactive","Activate your personal wallet first.");
 const state:DbStatement[]=[
 ...(walletPayment&&kind==="shares"?active(cycleId,userId):retained(cycleId,userId)),
 ...(walletPayment?[statement("SELECT CASE WHEN EXISTS(SELECT 1 FROM personal_wallets WHERE user_id=?) THEN 1 ELSE json_extract('{}','abort_atomic_write') END",userId)]:[]),
 statement("UPDATE clarion_circle_collections SET status='confirmed',confirmed_at=datetime('now') WHERE id=? AND cycle_id=? AND status IN ('pending','review')",id,cycleId),requireChangedRow,
 statement("UPDATE clarion_circle_cycles SET pool_balance=pool_balance+? WHERE id=? AND status='open'",amount,cycleId),requireChangedRow,
 ...(kind==="shares"?[statement("INSERT INTO clarion_circle_holdings(cycle_id,user_id,shares,paid) VALUES(?,?,?,?) ON CONFLICT(cycle_id,user_id) DO UPDATE SET shares=shares+excluded.shares,paid=paid+excluded.paid",cycleId,userId,Number(collection.shares),amount)]:[
 statement("UPDATE clarion_circle_loans SET repaid=repaid+?,status=CASE WHEN repaid+?=amount+interest_amount THEN 'repaid' ELSE 'disbursed' END WHERE id=? AND cycle_id=? AND user_id=? AND status='disbursed' AND repaid+?<=amount+interest_amount",amount,amount,String(collection.loan_id),cycleId,userId,amount),requireChangedRow]),
 journal(cycleId,userId,kind,id,amount),...(debits??[])
 ];
 const external:LedgerAccountRef={ownerType:"platform",ownerId:"platform",purpose:"collections:"+String(collection.provider),environment};
 await post(cycle,userId,id,kind,amount,walletPayment?wallet(userId,environment):external,state);
 return first("SELECT id,kind,amount,shares,status,confirmed_at FROM clarion_circle_collections WHERE id=?",[id]);
}
export async function startCollection(circleId:string,cycleId:string,userId:string,input:{requestKey:string;kind:"shares"|"repayment";shares?:number;loanId?:string;amount?:number;method:"wallet"|"mobile_money";msisdn?:string;policyVersion?:string}) {
 const {cycle,environment,former}=await cycleFor(circleId,cycleId,userId,false,input.kind==="repayment");
 await requireAccepted(cycleId,userId);
 const existing=await first("SELECT * FROM clarion_circle_collections WHERE cycle_id=? AND user_id=? AND request_key=?",[cycleId,userId,input.requestKey]);
 const amount=input.kind==="shares"?expectAmount(Number(input.shares)*Number(cycle.share_price)):expectAmount(input.amount);
 if(input.kind==="shares"&&!whole(input.shares))reject(400,"invalid_shares","Choose a whole number of shares.");
 if(existing){if(existing.amount!==amount||existing.kind!==input.kind||existing.method!==input.method||String(existing.loan_id??"")!==String(input.loanId??""))reject(409,"idempotency_conflict","Use a new key for a different payment.");return collectionStatus(circleId,cycleId,userId,String(existing.id));}
 const preparedGuard=await preparedMenuGuard(circleId,cycleId,userId,input.requestKey,input.kind,amount,input.kind==="shares"?Number(input.shares):0,input.loanId);
 const checkout=input.kind==="shares"?await checkoutSnapshot("circle",circleId,cycleId):null;
 if(checkout&&!permits(checkout.mode,"digital"))reject(403,"checkout_mode","Digital shares are disabled for this Circle cycle.");
 if(checkout?.mode&&input.policyVersion!==checkout.version)reject(409,"checkout_policy_changed","Review and accept the exact current checkout policy before buying shares.");
 if(cycle.status!=="open")reject(409,"closed","Cycle not open.");
 if(input.kind==="repayment"){
 const loan=await first("SELECT * FROM clarion_circle_loans WHERE id=? AND cycle_id=? AND user_id=? AND status='disbursed'",[input.loanId,cycleId,userId]);
 if(!loan||amount>Number(loan.amount)+Number(loan.interest_amount)-Number(loan.repaid))reject(409,"loan_balance","Repayment exceeds unpaid loan.");
 }
 if(input.method==="wallet"&&!(await personalWalletIsActive(userId)))reject(409,"wallet_inactive","Activate your wallet.");
 if(input.method==="mobile_money"&&!externalSaccoRailReady(environment))reject(409,"provider_unverified","External live collections are not authorized until the provider proves the exact beneficiary and environment. Existing obligations remain on record.");
 if(input.method==="mobile_money"&&!input.msisdn)reject(400,"phone_required","Enter mobile money number.");
 const id=newId("ccl");
 if(input.method==="mobile_money"&&amount>(await getWalletSettings()).maxTopup)reject(400,"payment_limit","Amount exceeds the shared checkout single-payment limit.");
 const returnPath="/clarion/circles?circle="+encodeURIComponent(circleId)+"&finance="+encodeURIComponent(cycleId);
 const dispatch=input.method==="mobile_money"?await prepareWalletDispatch("collection",{referenceId:id,amount,currency:"UGX",msisdn:input.msisdn,forceMock:environment==="sandbox",narrative:"Peebee Circle payment",method:"mobile_money",returnUrl:providerReturnUrl(returnPath,appBaseUrl("customer")+returnPath)}):null;
 if(dispatch&&!externalSaccoRailReady(environment,dispatch.provider))reject(409,"provider_unverified","This provider cannot yet verify the collected amount. Use the shared wallet checkout instead.");
 // Reserve each repayment before dispatch so concurrent pushes cannot overcollect.
 const args=[id,cycleId,userId,input.requestKey,input.kind,input.loanId??null,input.shares??0,amount,input.method,dispatch?.provider??null,dispatch?.providerRef??null];
 try{await atomic([...(former&&input.kind==="repayment"?retained(cycleId,userId):active(cycleId,userId)),...preparedGuard,...checkoutGuard("circle",circleId,cycleId,checkout),
 statement(`INSERT INTO clarion_circle_collections(id,cycle_id,user_id,request_key,kind,loan_id,shares,amount,method,status,provider,provider_ref)
 SELECT ?,?,?,?,?,?,?,?,?,'pending',?,? WHERE EXISTS(SELECT 1 FROM clarion_circle_cycles WHERE id=? AND status='open') AND (?='shares' OR EXISTS(SELECT 1 FROM clarion_circle_loans l WHERE l.id=? AND l.cycle_id=? AND l.user_id=? AND l.status='disbursed' AND l.amount+l.interest_amount-l.repaid>=?+COALESCE((SELECT SUM(amount) FROM clarion_circle_collections WHERE loan_id=l.id AND status IN ('pending','review')),0)))`,...args,cycleId,input.kind,input.loanId??null,cycleId,userId,amount),requireChangedRow,...acceptanceStatement("circle",circleId,cycleId,userId,id,"digital",checkout)]);}
 catch(err){const raced=await first("SELECT * FROM clarion_circle_collections WHERE cycle_id=? AND user_id=? AND request_key=?",[cycleId,userId,input.requestKey]);if(raced){if(raced.amount!==amount||raced.kind!==input.kind||raced.method!==input.method||String(raced.loan_id??"")!==String(input.loanId??""))reject(409,"idempotency_conflict","Payment details changed.");return collectionStatus(circleId,cycleId,userId,String(raced.id));} if(String(err).includes("UNIQUE"))reject(409,"payment_pending","Check your existing pending collection before starting another.");throw err;}
 const row=(await first("SELECT * FROM clarion_circle_collections WHERE id=?",[id]))!;
 if(!dispatch){try{return await finishCollection(cycle,row);}catch(err){await db.execute({sql:"UPDATE clarion_circle_collections SET status='failed' WHERE id=? AND status='pending'",args:[id]});throw err;}}
 try {const result=await dispatch.start();await db.execute({sql:"UPDATE clarion_circle_collections SET provider_ref=?,redirect_url=? WHERE id=? AND status='pending'",args:[result.providerRef,result.redirectUrl??null,id]});}
 catch {await db.execute({sql:"UPDATE clarion_circle_collections SET status='review' WHERE id=? AND status='pending'",args:[id]});}
 return collectionStatus(circleId,cycleId,userId,id);
}
async function checkCollectionRow(cycle:Row,c:Row,actor:string,officer=false){
 const id=String(c.id),cycleId=String(cycle.id);
 if(c.status==="pending"||c.status==="review"){
  if(c.method==="wallet"){
   if(!officer)return finishCollection(cycle,c);
   // Officer reconciliation never initiates a member's wallet debit.
   return first("SELECT id,kind,amount,shares,status,confirmed_at FROM clarion_circle_collections WHERE id=?",[id]);
  }
  const provider=String(c.provider),sandbox=cycle.environment==="sandbox";
  const permitted=externalSaccoRailReady(cycle.environment as PlatformEnvironment,provider);
  let outcome:"pending"|"successful"|"failed"|"unknown"|"unavailable"|"unsupported"="unsupported";
  if(permitted){
   try{outcome=await checkSaccoCollectionStatus({environment:cycle.environment as PlatformEnvironment,provider,providerRef:c.provider_ref?String(c.provider_ref):null,createdAt:String(c.created_at),amount:Number(c.amount)});}
   catch{outcome="unavailable";}
  }
  // A failed local audit write blocks application of even a successful lookup.
  await db.execute({sql:"INSERT INTO clarion_circle_provider_checks(id,cycle_id,collection_id,checked_by,provider,lookup_reference,expected_amount,currency,outcome,evidence_kind) VALUES(?,?,?,?,?,?,?,'UGX',?,?)",args:[newId("cfcheck"),cycleId,id,actor,provider,String(c.provider_ref??id),Number(c.amount),outcome,permitted?(sandbox?"sandbox_mock":"live_verification"):"none"]});
  if(outcome==="successful"){
   try{return await finishCollection(cycle,c);}
   catch(err){await db.execute({sql:"UPDATE clarion_circle_collections SET status='review' WHERE id=? AND status IN ('pending','review')",args:[id]});throw err;}
  }
  if(outcome==="failed")await db.execute({sql:"UPDATE clarion_circle_collections SET status='failed' WHERE id=? AND status IN ('pending','review')",args:[id]});
  else if(outcome!=="pending")await db.execute({sql:"UPDATE clarion_circle_collections SET status='review' WHERE id=? AND status IN ('pending','review')",args:[id]});
 }
 return first(`SELECT id,kind,amount,shares,status,${officer?"NULL":"redirect_url"} AS redirect_url,confirmed_at FROM clarion_circle_collections WHERE id=?`,[id]);
}
export async function collectionStatus(circleId:string,cycleId:string,userId:string,id:string){
 const {cycle}=await cycleFor(circleId,cycleId,userId,false,true);
 const c=await first("SELECT * FROM clarion_circle_collections WHERE id=? AND cycle_id=? AND user_id=?",[id,cycleId,userId]);
 if(!c)return reject(404,"collection_missing","Payment not found.");
 return checkCollectionRow(cycle,c,userId);
}
export async function reconcileCollection(circleId:string,cycleId:string,actor:string,id:string){
 const {cycle}=await cycleFor(circleId,cycleId,actor,true);
 const c=await first("SELECT * FROM clarion_circle_collections WHERE id=? AND cycle_id=?",[id,cycleId]);
 if(!c)return reject(404,"collection_missing","Payment not found.");
 return checkCollectionRow(cycle,c,actor,true);
}
export async function requestLoan(circleId:string,cycleId:string,userId:string,input:{requestKey:string;amount:number;reason:string;installmentCount?:number}) {
 const {cycle}=await cycleFor(circleId,cycleId,userId);await requireAccepted(cycleId,userId);const amount=expectAmount(input.amount);
 const installmentSchema=await hasTable("clarion_circle_cycle_installment_policy")&&await hasTable("clarion_circle_loan_installment_terms");
 const policy=installmentSchema?await first("SELECT max_installments FROM clarion_circle_cycle_installment_policy WHERE cycle_id=?",[cycleId]):undefined;
 const installmentCount=input.installmentCount??1;
 const interest=Math.floor(amount*Number(cycle.interest_bps)/10000),term=Number(cycle.loan_term_days);
 if(!Number.isInteger(installmentCount)||installmentCount<1||installmentCount>Number(policy?.max_installments??1)||installmentCount>term||installmentCount>amount+interest)reject(400,"installment_count","Choose installment count within the accepted cycle terms and whole payment amounts.");
 const existing=await first("SELECT * FROM clarion_circle_loans WHERE cycle_id=? AND user_id=? AND request_key=?",[cycleId,userId,input.requestKey]);
 if(existing){
 const previous=installmentSchema?await first("SELECT installment_count FROM clarion_circle_loan_installment_terms WHERE loan_id=?",[existing.id]):undefined;
 if(existing.amount!==amount||existing.reason!==input.reason||Number(previous?.installment_count??1)!==installmentCount)reject(409,"idempotency_conflict","Use a new request key.");return {...existing,installmentCount};
 }
 const id=newId("cfl"),fineHold=await fineReserveSql("c"),preparedGuard=await preparedMenuGuard(circleId,cycleId,userId,input.requestKey,"loan",amount);
 try{await atomic([...active(cycleId,userId),...preparedGuard,statement(`INSERT INTO clarion_circle_loans(id,cycle_id,user_id,request_key,amount,reason,interest_amount,term_days,status)
 SELECT ?,?,?,?,?,?,?,?,'requested' WHERE EXISTS(SELECT 1 FROM clarion_circle_cycles c JOIN clarion_circle_holdings h ON h.cycle_id=c.id WHERE c.id=? AND c.status='open' AND h.user_id=? AND h.paid*c.max_loan_multiple>=? AND c.pool_balance-c.reserve_amount${fineHold}>=?)`,id,cycleId,userId,input.requestKey,amount,input.reason,interest,term,cycleId,userId,amount,amount),requireChangedRow,...(installmentSchema?[statement("INSERT INTO clarion_circle_loan_installment_terms(loan_id,installment_count) VALUES(?,?)",id,installmentCount)]:[])]);}
 catch(err){if(String(err).includes("UNIQUE"))reject(409,"active_loan","An active loan already exists.");throw err;}
 return {...await first("SELECT * FROM clarion_circle_loans WHERE id=?",[id]),installmentCount};
}
export async function withdrawLoan(circleId:string,cycleId:string,userId:string,loanId:string){
 await cycleFor(circleId,cycleId,userId);
 await atomic([...active(cycleId,userId),statement("UPDATE clarion_circle_loans SET status='withdrawn' WHERE id=? AND cycle_id=? AND user_id=? AND status='requested'",loanId,cycleId,userId),requireChangedRow]);
 return first("SELECT * FROM clarion_circle_loans WHERE id=?",[loanId]);
}
export async function voteLoan(circleId:string,cycleId:string,userId:string,loanId:string,decision:"approve"|"decline") {
 await cycleFor(circleId,cycleId,userId,true);
 const loan=await first("SELECT * FROM clarion_circle_loans WHERE id=? AND cycle_id=?",[loanId,cycleId]);if(!loan)return reject(404,"loan_missing","Loan not found.");
 if(loan.user_id===userId)reject(403,"self_approval","You cannot approve your own loan.");
 if(await hasTable("clarion_circle_loan_vote_revocations")&&await first("SELECT 1 FROM clarion_circle_loan_vote_revocations WHERE loan_id=? AND user_id=?",[loanId,userId]))reject(409,"vote_revoked","A previous mandate was revoked. The borrower can withdraw and submit a fresh request.");
 const prior=await first("SELECT decision FROM clarion_circle_loan_votes WHERE loan_id=? AND user_id=?",[loanId,userId]);if(prior){if(prior.decision!==decision)reject(409,"vote_locked","Vote cannot be changed.");return loan;}
 await atomic([...active(cycleId,userId,true),statement("INSERT INTO clarion_circle_loan_votes(loan_id,user_id,decision) SELECT id,?,? FROM clarion_circle_loans WHERE id=? AND cycle_id=? AND status='requested' AND user_id<>?",userId,decision,loanId,cycleId,userId),requireChangedRow,
 ...(decision==="decline"?[statement("UPDATE clarion_circle_loans SET status='declined' WHERE id=? AND status='requested'",loanId),requireChangedRow]:[])]);
 return first("SELECT * FROM clarion_circle_loans WHERE id=?",[loanId]);
}
export async function creditGuards(userId:string,environment:PlatformEnvironment,amount:number) {
 if(!(await personalWalletIsActive(userId))||await walletIsFrozen(userId))reject(409,"wallet_unavailable","Recipient wallet must be active and unfrozen.");
 const {cap}=await getWalletCap(userId);
 const col=environment==="sandbox"?"wallet_balance_sandbox":"wallet_balance";
 const walletCol=environment==="sandbox"?"balance_sandbox":"balance";
 return [statement(`SELECT CASE WHEN EXISTS(SELECT 1 FROM users WHERE id=? AND ${col}+?+COALESCE((SELECT SUM(${walletCol}) FROM wallets WHERE owner_id=?),0)+COALESCE((SELECT SUM(amount) FROM wallet_topups WHERE user_id=? AND environment=? AND status='pending'),0)<=? AND primary_wallet_frozen_at IS NULL AND EXISTS(SELECT 1 FROM personal_wallets WHERE user_id=?)) THEN 1 ELSE json_extract('{}','abort_atomic_write') END`,userId,amount,userId,userId,environment,cap,userId)];
}
export async function releaseLoan(circleId:string,cycleId:string,actor:string,loanId:string) {
 const {cycle,environment}=await cycleFor(circleId,cycleId,actor,true);
 const loan=await first("SELECT * FROM clarion_circle_loans WHERE id=? AND cycle_id=?",[loanId,cycleId]);if(!loan)return reject(404,"loan_missing","Loan not found.");
 const userId=String(loan.user_id),amount=Number(loan.amount);
 if(actor===userId)reject(403,"self_approval","Borrower cannot release own loan.");
 if(loan.status==="disbursed"||loan.status==="repaid")return loan;
 const credit=await primaryWalletMovementStatements({userId,amount,environment,type:"adjustment",note:"Circle loan",idempotencyKey:"circle:loan:"+loanId});
 const guards=await creditGuards(userId,environment,amount);
 const fineHold=await fineReserveSql();
 const policyAvailable=await hasTable("clarion_circle_cycle_loan_policy");
 const revocationAvailable=await hasTable("clarion_circle_loan_vote_revocations");
 const eligible=`SELECT v.user_id FROM clarion_circle_loan_votes v JOIN clarion_circle_members m ON m.user_id=v.user_id AND m.circle_id=? AND m.status='active' AND ${officerClause("m")} WHERE v.loan_id=? AND v.decision='approve' AND v.user_id<>? ${revocationAvailable?"AND NOT EXISTS(SELECT 1 FROM clarion_circle_loan_vote_revocations r WHERE r.loan_id=v.loan_id AND r.user_id=v.user_id)":""}`;
 const approvalFloor=policyAvailable?"COALESCE((SELECT approval_count FROM clarion_circle_cycle_loan_policy WHERE cycle_id=?),2)":"2";
 const leadershipGuard=policyAvailable?`AND (COALESCE((SELECT require_leadership FROM clarion_circle_cycle_loan_policy WHERE cycle_id=?),0)=0 OR EXISTS(SELECT 1 FROM clarion_circle_elected_offices o WHERE o.circle_id=? AND o.environment=? AND o.revoked_at IS NULL AND o.office IN ('chair','vice_chair','treasurer') AND o.user_id IN (${eligible})))`:"";
 await post(cycle,userId,loanId,"loan",-amount,wallet(userId,environment),[
 ...active(cycleId,actor,true),...active(cycleId,userId),...guards,
 statement(`UPDATE clarion_circle_loans SET status='disbursed',disbursed_at=datetime('now'),due_at=datetime('now','+'||term_days||' days') WHERE id=? AND cycle_id=? AND status='requested' AND (SELECT COUNT(*) FROM (${eligible}))>=${approvalFloor} ${leadershipGuard} AND EXISTS(SELECT 1 FROM clarion_circle_holdings h JOIN clarion_circle_cycles cy ON cy.id=h.cycle_id WHERE h.cycle_id=? AND h.user_id=? AND h.paid*cy.max_loan_multiple>=?)`,loanId,cycleId,circleId,loanId,userId,...(policyAvailable?[cycleId,cycleId,circleId,environment,circleId,loanId,userId]:[]),cycleId,userId,amount),requireChangedRow,
 statement(`UPDATE clarion_circle_cycles SET pool_balance=pool_balance-? WHERE id=? AND status='open' AND pool_balance-reserve_amount${fineHold}>=?`,amount,cycleId,amount),requireChangedRow,
 journal(cycleId,userId,"loan",loanId,-amount),...(credit??[])
 ]);
 return first("SELECT * FROM clarion_circle_loans WHERE id=?",[loanId]);
}
export async function voteClose(circleId:string,cycleId:string,userId:string) {
 const {cycle}=await cycleFor(circleId,cycleId,userId,true);
 if(cycle.status!=="open") reject(409,"closed","Cycle is not open.");
 const journalSql=await journalSource();
 await atomic([...active(cycleId,userId,true),statement(`INSERT INTO clarion_circle_close_votes(cycle_id,user_id,journal_count) VALUES(?,?,(SELECT COUNT(*) FROM ${journalSql} WHERE cycle_id=?)) ON CONFLICT(cycle_id,user_id) DO UPDATE SET journal_count=excluded.journal_count,created_at=datetime('now')`,cycleId,userId,cycleId)]);
 return {approved:true};
}
export async function closeCycle(circleId:string,cycleId:string,userId:string) {
 const {cycle}=await cycleFor(circleId,cycleId,userId,true);
 if(cycle.status!=="open")return {status:cycle.status};
 const balance=Number(cycle.pool_balance);
 const journalSql=await journalSource(),collectionsSql=await collectionSource();
 if(await fineSchema()&&await first("SELECT 1 FROM clarion_circle_fines WHERE cycle_id=? AND status NOT IN ('rejected','waived','paid','refunded')",[cycleId]))reject(409,"fine_unresolved","Resolve or independently waive all remaining fine assessments and disputes before closing.");
 const fineGuard=await fineSchema()?"AND NOT EXISTS(SELECT 1 FROM clarion_circle_fines WHERE cycle_id=clarion_circle_cycles.id AND status NOT IN ('rejected','waived','paid','refunded'))":"";
 const version=Number((await first(`SELECT COUNT(*) n FROM ${journalSql} WHERE cycle_id=?`,[cycleId]))?.n||0);
 const journalBalance=Number((await first(`SELECT COALESCE(SUM(amount),0) sum FROM ${journalSql} WHERE cycle_id=?`,[cycleId]))?.sum||0);
 if(await ledgerBalance(circulation(cycle))!==balance||journalBalance!==balance)reject(409,"unreconciled","Resolve ledger and journal differences before closing.");
 if(!await first("SELECT 1 FROM clarion_circle_reconciliation_reports WHERE cycle_id=? AND pool_balance=? AND ledger_balance=? AND journal_balance=? AND journal_count=? AND pending_collections=0 AND open_loans=0",[cycleId,balance,balance,balance,version]))reject(409,"snapshot_required","Record a current balanced reconciliation snapshot before closure.");
 const shares=await rows("SELECT user_id,shares FROM clarion_circle_holdings WHERE cycle_id=? AND shares>0 ORDER BY user_id",[cycleId]);
 const total=shares.reduce((n,s)=>n+BigInt(Number(s.shares)),0n);
 if(total===0n&&balance>0)reject(409,"no_shares","No eligible holdings.");
 let allocated=0;const payouts=shares.map((s,i)=>{const amount=i===shares.length-1?balance-allocated:Number(BigInt(balance)*BigInt(Number(s.shares))/total);allocated+=amount;return {userId:String(s.user_id),amount};});
 await atomic([...active(cycleId,userId,true),
 statement(`UPDATE clarion_circle_cycles SET status=?,closed_at=CASE WHEN pool_balance=0 THEN datetime('now') ELSE NULL END WHERE id=? AND status='open' AND pool_balance=? AND (SELECT COUNT(*) FROM clarion_circle_close_votes v JOIN clarion_circle_members m ON m.user_id=v.user_id AND m.circle_id=? AND m.status='active' AND ${officerClause("m")} WHERE v.cycle_id=? AND v.journal_count=?)>=2 AND (SELECT COUNT(*) FROM ${journalSql} WHERE cycle_id=?)=? AND NOT EXISTS(SELECT 1 FROM clarion_circle_loans WHERE cycle_id=? AND status IN ('requested','disbursed')) AND NOT EXISTS(SELECT 1 FROM ${collectionsSql} WHERE cycle_id=? AND status IN ('pending','review')) AND NOT EXISTS(SELECT 1 FROM clarion_circle_correction_cases WHERE cycle_id=? AND status='open') ${fineGuard}`,balance>0?"closing":"closed",cycleId,balance,circleId,cycleId,version,cycleId,version,cycleId,cycleId,cycleId),requireChangedRow,
 ...payouts.map(p=>statement("INSERT INTO clarion_circle_payouts(cycle_id,user_id,amount,paid_at) VALUES(?,?,?,CASE WHEN ?=0 THEN datetime('now') ELSE NULL END)",cycleId,p.userId,p.amount,p.amount))]);
 return {status:balance>0?"closing":"closed",total:balance};
}
export async function releaseShareout(circleId:string,cycleId:string,actor:string,memberId:string) {
 const {cycle,environment}=await cycleFor(circleId,cycleId,actor,true);
 const payout=await first("SELECT * FROM clarion_circle_payouts WHERE cycle_id=? AND user_id=?",[cycleId,memberId]);if(!payout)return reject(404,"payout_missing","Share-out not found.");
 if(payout.paid_at)return payout;
 const amount=Number(payout.amount);
 const guards=await creditGuards(memberId,environment,amount);
 const credit=await primaryWalletMovementStatements({userId:memberId,amount,environment,type:"adjustment",note:"Circle share-out",idempotencyKey:"circle:shareout:"+cycleId+":"+memberId});
 await post(cycle,memberId,cycleId+":"+memberId,"shareout",-amount,wallet(memberId,environment),[
 ...active(cycleId,actor,true),...guards,
 statement("UPDATE clarion_circle_payouts SET paid_at=datetime('now') WHERE cycle_id=? AND user_id=? AND paid_at IS NULL",cycleId,memberId),requireChangedRow,
 statement("UPDATE clarion_circle_cycles SET pool_balance=pool_balance-? WHERE id=? AND status='closing' AND pool_balance>=?",amount,cycleId,amount),requireChangedRow,
 journal(cycleId,memberId,"shareout",cycleId,-amount),...(credit??[]),
 statement("UPDATE clarion_circle_cycles SET status='closed',closed_at=datetime('now') WHERE id=? AND pool_balance=0 AND NOT EXISTS(SELECT 1 FROM clarion_circle_payouts WHERE cycle_id=? AND paid_at IS NULL)",cycleId,cycleId)]);
 return first("SELECT * FROM clarion_circle_payouts WHERE cycle_id=? AND user_id=?",[cycleId,memberId]);
}

export async function reconciliationReport(circleId:string,cycleId:string,userId:string,period:string,note:string) {
 const {cycle}=await cycleFor(circleId,cycleId,userId,true);
 const ledger=await ledgerBalance(circulation(cycle));
 const journalSql=await journalSource(),collectionsSql=await collectionSource();
 const count=await first(`SELECT COUNT(*) n FROM ${journalSql} WHERE cycle_id=?`,[cycleId]);
 const id=newId("cfr");
 // As-of observation, not retroactive month-end calculation. Principal-first
 // display allocation never changes contractual total due.
 await atomic([...active(cycleId,userId,true),statement(`INSERT INTO clarion_circle_reconciliation_reports(id,cycle_id,user_id,period,pool_balance,ledger_balance,journal_count,journal_balance,pending_collections,pending_amount,review_amount,open_loans,outstanding_principal,outstanding_interest,unpaid_shareout,former_member_principal,former_member_outstanding,unresolved_corrections,note)
 SELECT ?,cy.id,?,?,?,?,?,
 (SELECT COALESCE(SUM(amount),0) FROM ${journalSql} WHERE cycle_id=cy.id),
 (SELECT COUNT(*) FROM ${collectionsSql} WHERE cycle_id=cy.id AND status IN ('pending','review')),
 (SELECT COALESCE(SUM(amount),0) FROM ${collectionsSql} WHERE cycle_id=cy.id AND status='pending'),
 (SELECT COALESCE(SUM(amount),0) FROM ${collectionsSql} WHERE cycle_id=cy.id AND status='review'),
 (SELECT COUNT(*) FROM clarion_circle_loans WHERE cycle_id=cy.id AND status IN ('requested','disbursed')),
 (SELECT COALESCE(SUM(MAX(amount-repaid,0)),0) FROM clarion_circle_loans WHERE cycle_id=cy.id AND status='disbursed'),
 (SELECT COALESCE(SUM(amount+interest_amount-repaid-MAX(amount-repaid,0)),0) FROM clarion_circle_loans WHERE cycle_id=cy.id AND status='disbursed'),
 (SELECT COALESCE(SUM(amount),0) FROM clarion_circle_payouts WHERE cycle_id=cy.id AND paid_at IS NULL),
 (SELECT COALESCE(SUM(h.paid),0) FROM clarion_circle_holdings h JOIN clarion_circle_members m ON m.user_id=h.user_id AND m.circle_id=cy.circle_id WHERE h.cycle_id=cy.id AND m.status<>'active'),
 (SELECT COALESCE(SUM(l.amount+l.interest_amount-l.repaid),0) FROM clarion_circle_loans l JOIN clarion_circle_members m ON m.user_id=l.user_id AND m.circle_id=cy.circle_id WHERE l.cycle_id=cy.id AND l.status='disbursed' AND m.status<>'active'),
 (SELECT COUNT(*) FROM clarion_circle_correction_cases WHERE cycle_id=cy.id AND status='open'),?
 FROM clarion_circle_cycles cy WHERE cy.id=? AND cy.pool_balance=? AND (SELECT COUNT(*) FROM ${journalSql} WHERE cycle_id=cy.id)=?`,id,userId,period,Number(cycle.pool_balance),ledger,Number(count?.n||0),note,cycleId,Number(cycle.pool_balance),Number(count?.n||0)),requireChangedRow]);
 return first("SELECT * FROM clarion_circle_reconciliation_reports WHERE id=?",[id]);
}
export async function reportCorrection(circleId:string,cycleId:string,userId:string,referenceId:string,note:string) {
 const {member,former}=await cycleFor(circleId,cycleId,userId,false,true);
 const original=await first("SELECT * FROM clarion_circle_finance_journal WHERE cycle_id=? AND id=? AND (?=1 OR user_id=?)",[cycleId,referenceId,member.role==="admin"?1:0,userId]);if(!original)reject(404,"journal_missing","Entry not found.");
 const id=newId("cfcorr");
 await atomic([...(former?retained(cycleId,userId):active(cycleId,userId)),statement("INSERT INTO clarion_circle_correction_cases(id,cycle_id,user_id,reference_id,note) VALUES(?,?,?,?,?)",id,cycleId,userId,referenceId,note)]);
 return first("SELECT * FROM clarion_circle_correction_cases WHERE id=?",[id]);
}
export async function resolveCorrection(circleId:string,cycleId:string,userId:string,id:string,note:string) {
 await cycleFor(circleId,cycleId,userId,true);
 // Reconciled reasons only; no implicit balance edit or refund is permitted.
 await atomic([...active(cycleId,userId,true),statement("UPDATE clarion_circle_correction_cases SET status='resolved',resolved_by=?,resolution=?,resolved_at=datetime('now') WHERE id=? AND cycle_id=? AND status='open' AND user_id<>? AND NOT EXISTS(SELECT 1 FROM clarion_circle_wallet_adjustments a WHERE a.correction_id=clarion_circle_correction_cases.id AND a.status<>'cancelled')",userId,note,id,cycleId,userId),requireChangedRow]);
 return first("SELECT * FROM clarion_circle_correction_cases WHERE id=?",[id]);
}

// A wallet reversal is allowed only for a still-open cycle and a confirmed
// wallet contribution. External corrections require provider refund evidence;
// recording an explanation never edits a financial balance.
export async function proposeAdjustment(circleId:string,cycleId:string,actor:string,caseId:string,reason:string){
 const {cycle}=await cycleFor(circleId,cycleId,actor,true);
 if(cycle.status!=="open")reject(409,"closed","Financial adjustments require an open cycle.");
 const entry=await first(`SELECT j.reference_id collection_id,j.user_id beneficiary_id,j.amount,j.kind,c.user_id reporter,c.status, pay.method,pay.status payment_status
 FROM clarion_circle_correction_cases c JOIN clarion_circle_finance_journal j ON j.id=c.reference_id AND j.cycle_id=c.cycle_id
 JOIN clarion_circle_collections pay ON pay.id=j.reference_id AND pay.cycle_id=c.cycle_id
 WHERE c.id=? AND c.cycle_id=?`,[caseId,cycleId]);
 if(!entry||entry.status!=="open"||entry.payment_status!=="confirmed"||!["shares","repayment"].includes(String(entry.kind)))reject(409,"adjustment_ineligible","Only confirmed contributions or repayments are eligible.");
 const external=entry!.method==="mobile_money";
 if(external&&(cycle.environment!=="sandbox"||!await first("SELECT 1 FROM clarion_circle_provider_checks WHERE collection_id=? AND cycle_id=? AND outcome='successful' AND evidence_kind='sandbox_mock' AND expected_amount=? AND currency='UGX'",[entry!.collection_id,cycleId,entry!.amount])))reject(409,"external_refund_review","External returns require verified settlement/refund evidence. Only synthetic wallet-return testing is supported.");
 if(entry!.beneficiary_id===actor)reject(403,"self_adjustment","The beneficiary cannot propose their own refund.");
 const id=newId("cfadj");
 try{await atomic([...active(cycleId,actor,true),sAdjustmentInsert(id,cycleId,caseId,String(entry!.collection_id),String(entry!.beneficiary_id),Number(entry!.amount),actor,reason,external?"sandbox_external_wallet_return":"wallet_reversal"),requireChangedRow]);}catch(err){if(String(err).includes("UNIQUE"))reject(409,"adjustment_exists","An adjustment already exists for this original collection.");throw err;}
 return first("SELECT * FROM clarion_circle_wallet_adjustments WHERE id=?",[id]);
}
function sAdjustmentInsert(id:string,cycleId:string,caseId:string,collectionId:string,beneficiary:string,amount:number,actor:string,reason:string,method:string){return statement(`INSERT INTO clarion_circle_wallet_adjustments(id,cycle_id,correction_id,collection_id,beneficiary_id,amount,proposed_by,reason,method)
 SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM clarion_circle_correction_cases WHERE id=? AND cycle_id=? AND status='open') AND EXISTS(SELECT 1 FROM clarion_circle_cycles WHERE id=? AND status='open')`,id,cycleId,caseId,collectionId,beneficiary,amount,actor,reason,method,caseId,cycleId,cycleId);}
export async function cancelAdjustment(circleId:string,cycleId:string,actor:string,id:string){
 await cycleFor(circleId,cycleId,actor,true);
 await atomic([...active(cycleId,actor,true),statement("UPDATE clarion_circle_wallet_adjustments SET status='cancelled' WHERE id=? AND cycle_id=? AND proposed_by=? AND status='proposed' AND NOT EXISTS(SELECT 1 FROM clarion_circle_adjustment_votes WHERE adjustment_id=?)",id,cycleId,actor,id),requireChangedRow]);
 return {status:"cancelled"};
}
export async function voteAdjustment(circleId:string,cycleId:string,actor:string,id:string){
 await cycleFor(circleId,cycleId,actor,true);
 const adjustment=await first("SELECT * FROM clarion_circle_wallet_adjustments WHERE id=? AND cycle_id=?",[id,cycleId]);if(!adjustment)return reject(404,"adjustment_missing","Adjustment not found.");
 if(adjustment.beneficiary_id===actor)reject(403,"self_adjustment","The beneficiary cannot approve their own refund.");
 if(adjustment.status!=="proposed")return adjustment;
 await atomic([...active(cycleId,actor,true),statement("INSERT OR IGNORE INTO clarion_circle_adjustment_votes(adjustment_id,officer_id) VALUES(?,?)",id,actor)]);
 return {approved:true};
}
export async function releaseAdjustment(circleId:string,cycleId:string,actor:string,id:string){
 const {cycle,environment}=await cycleFor(circleId,cycleId,actor,true);
 const adjustment=await first("SELECT * FROM clarion_circle_wallet_adjustments WHERE id=? AND cycle_id=?",[id,cycleId]);if(!adjustment)return reject(404,"adjustment_missing","Adjustment not found.");
 const beneficiary=String(adjustment.beneficiary_id),amount=Number(adjustment.amount);
 if(actor===beneficiary)reject(403,"self_adjustment","Beneficiary cannot release their own refund.");
 if(adjustment.status==="released")return adjustment;
 const external=adjustment.method==="sandbox_external_wallet_return";
 if(external&&environment!=="sandbox")reject(409,"sandbox_required","External wallet-return simulation is sandbox only.");
 const original=await first("SELECT * FROM clarion_circle_collections WHERE id=? AND cycle_id=? AND user_id=? AND method=? AND status='confirmed'",[adjustment.collection_id,cycleId,beneficiary,external?"mobile_money":"wallet"]);if(!original)return reject(409,"adjustment_ineligible","Original confirmed wallet payment not found.");
 const transaction=await first("SELECT id FROM ledger_transactions WHERE environment=? AND idempotency_key=?",[environment,"circle:"+String(original.kind)+":"+String(original.id)]);
 if(!transaction)return reject(409,"original_ledger_missing","Original balanced ledger entry not found.");
 const credit=await primaryWalletMovementStatements({userId:beneficiary,amount,environment,type:"adjustment",note:"Circle approved wallet reversal",idempotencyKey:"circle:adjustment:"+id});
 const guards=await creditGuards(beneficiary,environment,amount);
 const fineHold=await fineReserveSql();
 const ledgerChanges:DbStatement[]=original.kind==="shares"?[
 statement(`UPDATE clarion_circle_holdings SET shares=shares-?,paid=paid-? WHERE cycle_id=? AND user_id=? AND shares>=? AND paid>=? AND NOT EXISTS(SELECT 1 FROM clarion_circle_loans WHERE cycle_id=? AND user_id=? AND status IN ('requested','disbursed'))`,original.shares,amount,cycleId,beneficiary,original.shares,amount,cycleId,beneficiary),requireChangedRow
 ]:[
 statement(`UPDATE clarion_circle_loans SET repaid=repaid-?,status='disbursed' WHERE id=? AND cycle_id=? AND user_id=? AND status IN ('disbursed','repaid') AND repaid>=? AND NOT EXISTS(SELECT 1 FROM clarion_circle_loans other WHERE other.cycle_id=? AND other.user_id=? AND other.id<>? AND other.status IN ('requested','disbursed')) AND NOT EXISTS(SELECT 1 FROM clarion_circle_collections WHERE loan_id=? AND status IN ('pending','review'))`,amount,original.loan_id,cycleId,beneficiary,amount,cycleId,beneficiary,original.loan_id,original.loan_id),requireChangedRow
 ];
 await post(cycle,beneficiary,id,"adjustment",-amount,wallet(beneficiary,environment),[
 ...active(cycleId,actor,true),...guards,
 statement(`UPDATE clarion_circle_wallet_adjustments SET status='released',released_at=datetime('now') WHERE id=? AND cycle_id=? AND status='proposed' AND (SELECT COUNT(*) FROM clarion_circle_adjustment_votes v JOIN clarion_circle_members m ON m.user_id=v.officer_id AND m.circle_id=? AND m.status='active' AND ${officerClause("m")} WHERE v.adjustment_id=? AND v.officer_id<>?)>=2`,id,cycleId,circleId,id,beneficiary),requireChangedRow,
 statement(`UPDATE clarion_circle_cycles SET pool_balance=pool_balance-? WHERE id=? AND status='open' AND pool_balance-reserve_amount${fineHold}>=?`,amount,cycleId,amount),requireChangedRow,
 ...ledgerChanges,
 statement("UPDATE clarion_circle_correction_cases SET status='resolved',resolved_by=?,resolution=?,resolved_at=datetime('now') WHERE id=? AND cycle_id=? AND status='open'",actor,"Approved wallet reversal "+id,adjustment.correction_id,cycleId),requireChangedRow,
 journal(cycleId,beneficiary,"adjustment",id,-amount),...(credit??[])
 ],external?undefined:String(transaction.id));
 return first("SELECT * FROM clarion_circle_wallet_adjustments WHERE id=?",[id]);
}
