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
import { prepareWalletDispatch, checkPaymentStatus } from "../payments/service.js";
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
const active = (cycleId: string, userId: string, admin=false): DbStatement[] => [
  statement(`SELECT CASE WHEN EXISTS(SELECT 1 FROM clarion_circle_members m JOIN clarion_circles c ON c.id=m.circle_id JOIN clarion_circle_cycles cy ON cy.circle_id=c.id WHERE cy.id=? AND m.user_id=? AND m.status='active' AND c.status='active' ${admin?"AND "+officerClause("m"):""}) THEN 1 ELSE json_extract('{}','abort_atomic_write') END`,cycleId,userId),
];
const circulation = (cycle: Row): LedgerAccountRef => ({ownerType:"platform",ownerId:"platform",purpose:"clarion-circle:"+String(cycle.id),environment:cycle.environment as PlatformEnvironment});
const wallet = (userId:string, environment:PlatformEnvironment): LedgerAccountRef => ({ownerType:"customer",ownerId:userId,purpose:"wallet_payable",environment});
async function gate(circleId: string,userId: string) {
  if (inPractice()) reject(409,"practice_only","Simulated Practice cannot access financial records.");
  const environment=await getPlatformEnvironment();
  if (await getSetting(environment==="sandbox"?"clarion_circle_finance_enabled":"clarion_circle_finance_live_enabled") !== "1" || !(await hasTable("clarion_circle_cycles"))) reject(503,"finance_unavailable","Circle finance is not enabled.");
  const membership=await requireActiveMembership(circleId,userId);
  const member={...membership,role:await isFinanceOfficer(circleId,userId)?"admin" as const:"member" as const};
  return {member,environment};
}
async function cycleFor(circleId:string,cycleId:string,userId:string,admin=false) {
  const context=await gate(circleId,userId);
  if(admin) await requireFinanceOfficer(circleId,userId);
  const cycle=await first("SELECT * FROM clarion_circle_cycles WHERE id=? AND circle_id=? AND environment=?", [cycleId,circleId,context.environment]);
  if(!cycle) return reject(404,"cycle_missing","Cycle not found.");
  return {...context,cycle};
}
function journal(cycleId:string,userId:string,kind:string,referenceId:string,amount:number) {
 return statement("INSERT INTO clarion_circle_finance_journal(id,cycle_id,user_id,kind,reference_id,amount) VALUES(?,?,?,?,?,?)",newId("cfj"),cycleId,userId,kind,referenceId,amount);
}
async function atomic(statements:DbStatement[]) {
 try {await executeBatch(statements);} catch(err) {if(isAtomicAbort(err)) reject(409,"changed","The financial state changed. Refresh before retrying."); throw err;}
}
async function post(cycle:Row,userId:string,id:string,kind:string,amount:number,account:LedgerAccountRef,statements:DbStatement[],reversalOf?:string) {
 const environment=cycle.environment as PlatformEnvironment;
 try {return await postLedgerTransaction({kind:"clarion_circle_"+kind, idempotencyKey:"circle:"+kind+":"+id,environment,referenceType:"clarion_circle_cycle",referenceId:String(cycle.id),actorId:userId,reversalOf,postings:[{...circulation(cycle),amount},{...account,amount:-amount}],additionalStatements:statements});}
 catch(err){if(isAtomicAbort(err)) reject(409,"changed","The financial state changed. Refresh before retrying.");throw err;}
}
async function requireAccepted(cycleId:string,userId:string){
 if(!await first("SELECT 1 FROM clarion_circle_finance_acceptances WHERE cycle_id=? AND user_id=?",[cycleId,userId]))reject(409,"rules_not_accepted","Review and accept this cycle's rules before contributing or borrowing.");
}
export async function acceptCycle(circleId:string,cycleId:string,userId:string){
 const {cycle}=await cycleFor(circleId,cycleId,userId);
 if(cycle.status!=="open")reject(409,"closed","Cycle not open.");
 await atomic([...active(cycleId,userId),statement("INSERT OR IGNORE INTO clarion_circle_finance_acceptances(cycle_id,user_id) VALUES(?,?)",cycleId,userId)]);
 return {accepted:true};
}
export async function listFinance(circleId:string,userId:string) {
 const {member,environment}=await gate(circleId,userId);
 const cycles=await rows("SELECT id,name,status,share_price,reserve_amount,max_loan_multiple,interest_bps,loan_term_days,pool_balance,created_at,closed_at FROM clarion_circle_cycles WHERE circle_id=? AND environment=? ORDER BY created_at DESC",[circleId,environment]);
 return {cycles,role:member.role};
}
export async function createCycle(circleId:string,userId:string,input:{name:string;sharePrice:number;maxLoanMultiple:number;reserveAmount:number;interestBps?:number;loanTermDays?:number}) {
 const {environment}=await gate(circleId,userId); await requireFinanceOfficer(circleId,userId);
 const interest=input.interestBps??0,term=input.loanTermDays??30;
 if(!Number.isSafeInteger(interest)||interest<0||interest>10000||!Number.isInteger(term)||term<1||term>365)reject(400,"loan_terms","Invalid interest or repayment term.");
 if (!whole(input.sharePrice)||!Number.isInteger(input.maxLoanMultiple)||input.maxLoanMultiple<1||input.maxLoanMultiple>10||!Number.isSafeInteger(input.reserveAmount)||input.reserveAmount<0) reject(400,"rules","Invalid cycle rules.");
 const id=newId("cfc");
 try {await db.execute({sql:`INSERT INTO clarion_circle_cycles(id,circle_id,environment,name,share_price,max_loan_multiple,reserve_amount,interest_bps,loan_term_days,created_by) SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM clarion_circle_members m WHERE m.circle_id=? AND m.user_id=? AND m.status='active' AND ${officerClause("m")})`,args:[id,circleId,environment,input.name,input.sharePrice,input.maxLoanMultiple,input.reserveAmount,interest,term,userId,circleId,userId]});}catch(err){if(String(err).includes("UNIQUE"))reject(409,"cycle_exists","Close the existing cycle first.");throw err;}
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
 const {cycle,member}=await cycleFor(circleId,cycleId,userId);
 const admin=member.role==="admin";
 const [holdings,loans,collections,journalRows,payouts]=await Promise.all([
 rows("SELECT * FROM clarion_circle_holdings WHERE cycle_id=? AND (?=1 OR user_id=?)",[cycleId,admin?1:0,userId]),
 rows("SELECT * FROM clarion_circle_loans WHERE cycle_id=? AND (?=1 OR user_id=?) ORDER BY created_at DESC",[cycleId,admin?1:0,userId]),
 rows("SELECT id,kind,loan_id,amount,shares,status,created_at,confirmed_at,user_id FROM clarion_circle_collections WHERE cycle_id=? AND (?=1 OR user_id=?) ORDER BY created_at DESC",[cycleId,admin?1:0,userId]),
 rows("SELECT * FROM clarion_circle_finance_journal WHERE cycle_id=? AND (?=1 OR user_id=?) ORDER BY created_at DESC",[cycleId,admin?1:0,userId]),
 rows("SELECT * FROM clarion_circle_payouts WHERE cycle_id=? AND (?=1 OR user_id=?)",[cycleId,admin?1:0,userId]),
 ]);
 const balance=await ledgerBalance(circulation(cycle));
 const pending=await first("SELECT COUNT(*) n FROM clarion_circle_collections WHERE cycle_id=? AND status IN ('pending','review')",[cycleId]);
 const corrections=await rows("SELECT * FROM clarion_circle_correction_cases WHERE cycle_id=? AND (?=1 OR user_id=?) ORDER BY created_at DESC",[cycleId,admin?1:0,userId]);
 const reports=await rows("SELECT * FROM clarion_circle_reconciliation_reports WHERE cycle_id=? ORDER BY created_at DESC",[cycleId]);
 const accepted=!!await first("SELECT 1 FROM clarion_circle_finance_acceptances WHERE cycle_id=? AND user_id=?",[cycleId,userId]);
 const adjustments=await rows("SELECT * FROM clarion_circle_wallet_adjustments WHERE cycle_id=? AND (?=1 OR beneficiary_id=?) ORDER BY created_at DESC",[cycleId,admin?1:0,userId]);
 return {cycle,accepted,holdings,loans,collections,journal:journalRows,payouts,corrections,reports,adjustments,role:member.role,reconciliation:{balanced:balance===Number(cycle.pool_balance),pending:Number(pending?.n||0)}};
}
async function finishCollection(cycle:Row,collection:Row) {
 const cycleId=String(cycle.id),userId=String(collection.user_id),id=String(collection.id),amount=Number(collection.amount);
 const environment=cycle.environment as PlatformEnvironment;
 const kind=String(collection.kind);
 const walletPayment=collection.method==="wallet";
 const debits=walletPayment?await primaryWalletMovementStatements({userId,amount,environment,type:"order_payment",note:"Circle "+kind,idempotencyKey:"circle:"+id}):[];
 if(!debits) reject(409,"wallet_inactive","Activate your personal wallet first.");
 const state:DbStatement[]=[
 ...active(cycleId,userId),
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
export async function startCollection(circleId:string,cycleId:string,userId:string,input:{requestKey:string;kind:"shares"|"repayment";shares?:number;loanId?:string;amount?:number;method:"wallet"|"mobile_money";msisdn?:string}) {
 const {cycle,environment}=await cycleFor(circleId,cycleId,userId);
 await requireAccepted(cycleId,userId);
 const existing=await first("SELECT * FROM clarion_circle_collections WHERE cycle_id=? AND user_id=? AND request_key=?",[cycleId,userId,input.requestKey]);
 const amount=input.kind==="shares"?expectAmount(Number(input.shares)*Number(cycle.share_price)):expectAmount(input.amount);
 if(input.kind==="shares"&&!whole(input.shares))reject(400,"invalid_shares","Choose a whole number of shares.");
 if(existing){if(existing.amount!==amount||existing.kind!==input.kind||existing.method!==input.method||String(existing.loan_id??"")!==String(input.loanId??""))reject(409,"idempotency_conflict","Use a new key for a different payment.");return collectionStatus(circleId,cycleId,userId,String(existing.id));}
 if(cycle.status!=="open")reject(409,"closed","Cycle not open.");
 if(input.kind==="repayment"){
 const loan=await first("SELECT * FROM clarion_circle_loans WHERE id=? AND cycle_id=? AND user_id=? AND status='disbursed'",[input.loanId,cycleId,userId]);
 if(!loan||amount>Number(loan.amount)+Number(loan.interest_amount)-Number(loan.repaid))reject(409,"loan_balance","Repayment exceeds unpaid loan.");
 }
 if(input.method==="wallet"&&!(await personalWalletIsActive(userId)))reject(409,"wallet_inactive","Activate your wallet.");
 if(input.method==="mobile_money"&&!input.msisdn)reject(400,"phone_required","Enter mobile money number.");
 const id=newId("ccl");
 if(input.method==="mobile_money"&&amount>(await getWalletSettings()).maxTopup)reject(400,"payment_limit","Amount exceeds the shared checkout single-payment limit.");
 const returnPath="/clarion/circles?circle="+encodeURIComponent(circleId)+"&finance="+encodeURIComponent(cycleId);
 const dispatch=input.method==="mobile_money"?await prepareWalletDispatch("collection",{referenceId:id,amount,currency:"UGX",msisdn:input.msisdn,forceMock:environment==="sandbox",narrative:"Peebee Circle payment",method:"mobile_money",returnUrl:providerReturnUrl(returnPath,appBaseUrl("customer")+returnPath)}):null;
 if(dispatch && (environment==="sandbox"?!dispatch.provider.endsWith("_mock"):!["mtn","yo","flutterwave"].includes(dispatch.provider)))reject(409,"provider_unverified","This provider cannot yet verify the collected amount. Use the shared wallet checkout instead.");
 // Reserve each repayment before dispatch so concurrent pushes cannot overcollect.
 const args=[id,cycleId,userId,input.requestKey,input.kind,input.loanId??null,input.shares??0,amount,input.method,dispatch?.provider??null,dispatch?.providerRef??null];
 try{await atomic([...active(cycleId,userId),
 statement(`INSERT INTO clarion_circle_collections(id,cycle_id,user_id,request_key,kind,loan_id,shares,amount,method,status,provider,provider_ref)
 SELECT ?,?,?,?,?,?,?,?,?,'pending',?,? WHERE EXISTS(SELECT 1 FROM clarion_circle_cycles WHERE id=? AND status='open') AND (?='shares' OR EXISTS(SELECT 1 FROM clarion_circle_loans l WHERE l.id=? AND l.cycle_id=? AND l.user_id=? AND l.status='disbursed' AND l.amount+l.interest_amount-l.repaid>=?+COALESCE((SELECT SUM(amount) FROM clarion_circle_collections WHERE loan_id=l.id AND status IN ('pending','review')),0)))`,...args,cycleId,input.kind,input.loanId??null,cycleId,userId,amount),requireChangedRow]);}
 catch(err){const raced=await first("SELECT * FROM clarion_circle_collections WHERE cycle_id=? AND user_id=? AND request_key=?",[cycleId,userId,input.requestKey]);if(raced){if(raced.amount!==amount||raced.kind!==input.kind||raced.method!==input.method||String(raced.loan_id??"")!==String(input.loanId??""))reject(409,"idempotency_conflict","Payment details changed.");return collectionStatus(circleId,cycleId,userId,String(raced.id));} if(String(err).includes("UNIQUE"))reject(409,"payment_pending","Check your existing pending collection before starting another.");throw err;}
 const row=(await first("SELECT * FROM clarion_circle_collections WHERE id=?",[id]))!;
 if(!dispatch){try{return await finishCollection(cycle,row);}catch(err){await db.execute({sql:"UPDATE clarion_circle_collections SET status='failed' WHERE id=? AND status='pending'",args:[id]});throw err;}}
 try {const result=await dispatch.start();await db.execute({sql:"UPDATE clarion_circle_collections SET provider_ref=?,redirect_url=? WHERE id=? AND status='pending'",args:[result.providerRef,result.redirectUrl??null,id]});}
 catch {await db.execute({sql:"UPDATE clarion_circle_collections SET status='review' WHERE id=? AND status='pending'",args:[id]});}
 return collectionStatus(circleId,cycleId,userId,id);
}
export async function collectionStatus(circleId:string,cycleId:string,userId:string,id:string) {
 const {cycle}=await cycleFor(circleId,cycleId,userId);
 const c=await first("SELECT * FROM clarion_circle_collections WHERE id=? AND cycle_id=? AND user_id=?",[id,cycleId,userId]);
 if(!c)return reject(404,"collection_missing","Payment not found.");
 if(c.status==="pending"||c.status==="review"){
 if(c.method==="wallet"){return finishCollection(cycle,c);}
 // Airtel does not currently prove amount/currency in the common adapter.
 if(cycle.environment==="sandbox"?!String(c.provider).endsWith("_mock"):!["mtn","yo","flutterwave"].includes(String(c.provider))) {
 await db.execute({sql:"UPDATE clarion_circle_collections SET status='review' WHERE id=? AND status='pending'",args:[id]});
 }else{
 const status=await checkPaymentStatus({provider:String(c.provider),provider_ref:c.provider_ref?String(c.provider_ref):null,created_at:String(c.created_at),type:"collection",expectedAmount:Number(c.amount),expectedCurrency:"UGX",walletExternalReference:id});
 if(status==="successful"){try{return await finishCollection(cycle,c);}catch(err){await db.execute({sql:"UPDATE clarion_circle_collections SET status='review' WHERE id=? AND status IN ('pending','review')",args:[id]});throw err;}}
 if(status==="failed"||status==="unknown")await db.execute({sql:"UPDATE clarion_circle_collections SET status=? WHERE id=? AND status IN ('pending','review')",args:[status==="failed"?"failed":"review",id]});
 }}
 return first("SELECT id,kind,amount,shares,status,redirect_url,confirmed_at FROM clarion_circle_collections WHERE id=?",[id]);
}
export async function requestLoan(circleId:string,cycleId:string,userId:string,input:{requestKey:string;amount:number;reason:string}) {
 const {cycle}=await cycleFor(circleId,cycleId,userId);await requireAccepted(cycleId,userId);const amount=expectAmount(input.amount);
 const existing=await first("SELECT * FROM clarion_circle_loans WHERE cycle_id=? AND user_id=? AND request_key=?",[cycleId,userId,input.requestKey]);
 if(existing){if(existing.amount!==amount||existing.reason!==input.reason)reject(409,"idempotency_conflict","Use a new request key.");return existing;}
 const id=newId("cfl");
 const interest=Math.floor(amount*Number(cycle.interest_bps)/10000);
 const term=Number(cycle.loan_term_days);
 try{await atomic([...active(cycleId,userId),statement(`INSERT INTO clarion_circle_loans(id,cycle_id,user_id,request_key,amount,reason,interest_amount,term_days,status)
 SELECT ?,?,?,?,?,?,?,?,'requested' WHERE EXISTS(SELECT 1 FROM clarion_circle_cycles c JOIN clarion_circle_holdings h ON h.cycle_id=c.id WHERE c.id=? AND c.status='open' AND h.user_id=? AND h.paid*c.max_loan_multiple>=? AND c.pool_balance-c.reserve_amount>=?)`,id,cycleId,userId,input.requestKey,amount,input.reason,interest,term,cycleId,userId,amount,amount),requireChangedRow]);}
 catch(err){if(String(err).includes("UNIQUE"))reject(409,"active_loan","An active loan already exists.");throw err;}
 return first("SELECT * FROM clarion_circle_loans WHERE id=?",[id]);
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
 const prior=await first("SELECT decision FROM clarion_circle_loan_votes WHERE loan_id=? AND user_id=?",[loanId,userId]);if(prior){if(prior.decision!==decision)reject(409,"vote_locked","Vote cannot be changed.");return loan;}
 await atomic([...active(cycleId,userId,true),statement("INSERT INTO clarion_circle_loan_votes(loan_id,user_id,decision) SELECT id,?,? FROM clarion_circle_loans WHERE id=? AND cycle_id=? AND status='requested' AND user_id<>?",userId,decision,loanId,cycleId,userId),requireChangedRow,
 ...(decision==="decline"?[statement("UPDATE clarion_circle_loans SET status='declined' WHERE id=? AND status='requested'",loanId),requireChangedRow]:[])]);
 return first("SELECT * FROM clarion_circle_loans WHERE id=?",[loanId]);
}
async function creditGuards(userId:string,environment:PlatformEnvironment,amount:number) {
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
 await post(cycle,userId,loanId,"loan",-amount,wallet(userId,environment),[
 ...active(cycleId,actor,true),...active(cycleId,userId),...guards,
 statement(`UPDATE clarion_circle_loans SET status='disbursed',disbursed_at=datetime('now'),due_at=datetime('now','+'||term_days||' days') WHERE id=? AND cycle_id=? AND status='requested' AND (SELECT COUNT(*) FROM clarion_circle_loan_votes v JOIN clarion_circle_members m ON m.user_id=v.user_id AND m.circle_id=? AND m.status='active' AND ${officerClause("m")} WHERE v.loan_id=? AND v.decision='approve' AND v.user_id<>?)>=2`,loanId,cycleId,circleId,loanId,userId),requireChangedRow,
 statement("UPDATE clarion_circle_cycles SET pool_balance=pool_balance-? WHERE id=? AND status='open' AND pool_balance-reserve_amount>=?",amount,cycleId,amount),requireChangedRow,
 journal(cycleId,userId,"loan",loanId,-amount),...(credit??[])
 ]);
 return first("SELECT * FROM clarion_circle_loans WHERE id=?",[loanId]);
}
export async function voteClose(circleId:string,cycleId:string,userId:string) {
 const {cycle}=await cycleFor(circleId,cycleId,userId,true);
 if(cycle.status!=="open") reject(409,"closed","Cycle is not open.");
 await atomic([...active(cycleId,userId,true),statement("INSERT INTO clarion_circle_close_votes(cycle_id,user_id,journal_count) VALUES(?,?,(SELECT COUNT(*) FROM clarion_circle_finance_journal WHERE cycle_id=?)) ON CONFLICT(cycle_id,user_id) DO UPDATE SET journal_count=excluded.journal_count,created_at=datetime('now')",cycleId,userId,cycleId)]);
 return {approved:true};
}
export async function closeCycle(circleId:string,cycleId:string,userId:string) {
 const {cycle}=await cycleFor(circleId,cycleId,userId,true);
 if(cycle.status!=="open")return {status:cycle.status};
 const balance=Number(cycle.pool_balance);
 const version=Number((await first("SELECT COUNT(*) n FROM clarion_circle_finance_journal WHERE cycle_id=?",[cycleId]))?.n||0);
 if(await ledgerBalance(circulation(cycle))!==balance)reject(409,"unreconciled","Resolve ledger differences before closing.");
 const shares=await rows("SELECT user_id,shares FROM clarion_circle_holdings WHERE cycle_id=? AND shares>0 ORDER BY user_id",[cycleId]);
 const total=shares.reduce((n,s)=>n+BigInt(Number(s.shares)),0n);
 if(total===0n&&balance>0)reject(409,"no_shares","No eligible holdings.");
 let allocated=0;const payouts=shares.map((s,i)=>{const amount=i===shares.length-1?balance-allocated:Number(BigInt(balance)*BigInt(Number(s.shares))/total);allocated+=amount;return {userId:String(s.user_id),amount};});
 await atomic([...active(cycleId,userId,true),
 statement(`UPDATE clarion_circle_cycles SET status=?,closed_at=CASE WHEN pool_balance=0 THEN datetime('now') ELSE NULL END WHERE id=? AND status='open' AND pool_balance=? AND (SELECT COUNT(*) FROM clarion_circle_close_votes v JOIN clarion_circle_members m ON m.user_id=v.user_id AND m.circle_id=? AND m.status='active' AND ${officerClause("m")} WHERE v.cycle_id=? AND v.journal_count=?)>=2 AND (SELECT COUNT(*) FROM clarion_circle_finance_journal WHERE cycle_id=?)=? AND NOT EXISTS(SELECT 1 FROM clarion_circle_loans WHERE cycle_id=? AND status IN ('requested','disbursed')) AND NOT EXISTS(SELECT 1 FROM clarion_circle_collections WHERE cycle_id=? AND status IN ('pending','review')) AND NOT EXISTS(SELECT 1 FROM clarion_circle_correction_cases WHERE cycle_id=? AND status='open')`,balance>0?"closing":"closed",cycleId,balance,circleId,cycleId,version,cycleId,version,cycleId,cycleId,cycleId),requireChangedRow,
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
 const count=await first("SELECT COUNT(*) n FROM clarion_circle_finance_journal WHERE cycle_id=?",[cycleId]);
 const id=newId("cfr");
 await atomic([...active(cycleId,userId,true),statement(`INSERT INTO clarion_circle_reconciliation_reports(id,cycle_id,user_id,period,pool_balance,ledger_balance,journal_count,pending_collections,open_loans,note)
 SELECT ?,id,?,?,?,?,?,(SELECT COUNT(*) FROM clarion_circle_collections WHERE cycle_id=? AND status IN ('pending','review')),(SELECT COUNT(*) FROM clarion_circle_loans WHERE cycle_id=? AND status IN ('requested','disbursed')),? FROM clarion_circle_cycles WHERE id=? AND pool_balance=? AND (SELECT COUNT(*) FROM clarion_circle_finance_journal WHERE cycle_id=?)=?`,id,userId,period,Number(cycle.pool_balance),ledger,Number(count?.n||0),cycleId,cycleId,note,cycleId,Number(cycle.pool_balance),cycleId,Number(count?.n||0)),requireChangedRow]);
 return first("SELECT * FROM clarion_circle_reconciliation_reports WHERE id=?",[id]);
}
export async function reportCorrection(circleId:string,cycleId:string,userId:string,referenceId:string,note:string) {
 const {member}=await cycleFor(circleId,cycleId,userId);
 const original=await first("SELECT * FROM clarion_circle_finance_journal WHERE cycle_id=? AND id=? AND (?=1 OR user_id=?)",[cycleId,referenceId,member.role==="admin"?1:0,userId]);if(!original)reject(404,"journal_missing","Entry not found.");
 const id=newId("cfcorr");
 await atomic([...active(cycleId,userId),statement("INSERT INTO clarion_circle_correction_cases(id,cycle_id,user_id,reference_id,note) VALUES(?,?,?,?,?)",id,cycleId,userId,referenceId,note)]);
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
 if(!entry||entry.status!=="open"||entry.method!=="wallet"||entry.payment_status!=="confirmed"||!["shares","repayment"].includes(String(entry.kind)))reject(409,"adjustment_ineligible","Only a confirmed wallet contribution or repayment is eligible. External refunds need provider proof.");
 if(entry!.beneficiary_id===actor)reject(403,"self_adjustment","The beneficiary cannot propose their own refund.");
 const id=newId("cfadj");
 try{await atomic([...active(cycleId,actor,true),sAdjustmentInsert(id,cycleId,caseId,String(entry!.collection_id),String(entry!.beneficiary_id),Number(entry!.amount),actor,reason),requireChangedRow]);}catch(err){if(String(err).includes("UNIQUE"))reject(409,"adjustment_exists","An adjustment already exists for this original collection.");throw err;}
 return first("SELECT * FROM clarion_circle_wallet_adjustments WHERE id=?",[id]);
}
function sAdjustmentInsert(id:string,cycleId:string,caseId:string,collectionId:string,beneficiary:string,amount:number,actor:string,reason:string){return statement(`INSERT INTO clarion_circle_wallet_adjustments(id,cycle_id,correction_id,collection_id,beneficiary_id,amount,proposed_by,reason)
 SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM clarion_circle_correction_cases WHERE id=? AND cycle_id=? AND status='open') AND EXISTS(SELECT 1 FROM clarion_circle_cycles WHERE id=? AND status='open')`,id,cycleId,caseId,collectionId,beneficiary,amount,actor,reason,caseId,cycleId,cycleId);}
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
 const original=await first("SELECT * FROM clarion_circle_collections WHERE id=? AND cycle_id=? AND user_id=? AND method='wallet' AND status='confirmed'",[adjustment.collection_id,cycleId,beneficiary]);if(!original)return reject(409,"adjustment_ineligible","Original confirmed wallet payment not found.");
 const transaction=await first("SELECT id FROM ledger_transactions WHERE environment=? AND idempotency_key=?",[environment,"circle:"+String(original.kind)+":"+String(original.id)]);
 if(!transaction)return reject(409,"original_ledger_missing","Original balanced ledger entry not found.");
 const credit=await primaryWalletMovementStatements({userId:beneficiary,amount,environment,type:"adjustment",note:"Circle approved wallet reversal",idempotencyKey:"circle:adjustment:"+id});
 const guards=await creditGuards(beneficiary,environment,amount);
 const ledgerChanges:DbStatement[]=original.kind==="shares"?[
 statement(`UPDATE clarion_circle_holdings SET shares=shares-?,paid=paid-? WHERE cycle_id=? AND user_id=? AND shares>=? AND paid>=? AND NOT EXISTS(SELECT 1 FROM clarion_circle_loans WHERE cycle_id=? AND user_id=? AND status IN ('requested','disbursed'))`,original.shares,amount,cycleId,beneficiary,original.shares,amount,cycleId,beneficiary),requireChangedRow
 ]:[
 statement(`UPDATE clarion_circle_loans SET repaid=repaid-?,status='disbursed' WHERE id=? AND cycle_id=? AND user_id=? AND status IN ('disbursed','repaid') AND repaid>=? AND NOT EXISTS(SELECT 1 FROM clarion_circle_loans other WHERE other.cycle_id=? AND other.user_id=? AND other.id<>? AND other.status IN ('requested','disbursed')) AND NOT EXISTS(SELECT 1 FROM clarion_circle_collections WHERE loan_id=? AND status IN ('pending','review'))`,amount,original.loan_id,cycleId,beneficiary,amount,cycleId,beneficiary,original.loan_id,original.loan_id),requireChangedRow
 ];
 await post(cycle,beneficiary,id,"adjustment",-amount,wallet(beneficiary,environment),[
 ...active(cycleId,actor,true),...guards,
 statement(`UPDATE clarion_circle_wallet_adjustments SET status='released',released_at=datetime('now') WHERE id=? AND cycle_id=? AND status='proposed' AND (SELECT COUNT(*) FROM clarion_circle_adjustment_votes v JOIN clarion_circle_members m ON m.user_id=v.officer_id AND m.circle_id=? AND m.status='active' AND ${officerClause("m")} WHERE v.adjustment_id=? AND v.officer_id<>?)>=2`,id,cycleId,circleId,id,beneficiary),requireChangedRow,
 statement("UPDATE clarion_circle_cycles SET pool_balance=pool_balance-? WHERE id=? AND status='open' AND pool_balance-reserve_amount>=?",amount,cycleId,amount),requireChangedRow,
 ...ledgerChanges,
 statement("UPDATE clarion_circle_correction_cases SET status='resolved',resolved_by=?,resolution=?,resolved_at=datetime('now') WHERE id=? AND cycle_id=? AND status='open'",actor,"Approved wallet reversal "+id,adjustment.correction_id,cycleId),requireChangedRow,
 journal(cycleId,beneficiary,"adjustment",id,-amount),...(credit??[])
 ],String(transaction.id));
 return first("SELECT * FROM clarion_circle_wallet_adjustments WHERE id=?",[id]);
}
