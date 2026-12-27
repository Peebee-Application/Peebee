import { seedSyntheticAuthorization } from "../sacco-live/test-fixtures.js";
import assert from "node:assert/strict";
import test from "node:test";
import { setD1Binding } from "../db/client.js";
import { runInPractice } from "../db/practice-context.js";
import { resetSchemaCache } from "../lib/schema.js";
import { invalidateSettingsCache,setSetting } from "../lib/settings.js";
import { getPaymentAdapter,checkPaymentStatus } from "../payments/service.js";

import { setupTestDb } from "./finance-test-fixture.js";


test("SACCO wallet lifecycle is atomic, private, isolated, and idempotent",async()=>{
 const {client,call,tokens:{tAdmin,tHost,tMember,tOutsider,tRemoved:tokensForRemoved}}=await setupTestDb();
 try {
 await setSetting("platform_environment","sandbox");
 await setSetting("clarion_circle_finance_enabled","1");
 await setSetting("clarion_circle_invites_enabled","1");
 await client.execute("UPDATE users SET wallet_balance_sandbox=100000 WHERE id IN ('u_member','u_admin','u_host')");
 await client.execute("INSERT INTO personal_wallets(user_id,activated_by) VALUES ('u_member','u_member'),('u_admin','u_admin'),('u_host','u_host')");
 const res=await call("/clarion/circles","POST",tAdmin,{name:"Test savings circle"});
 assert.equal(res.status,201,await res.clone().text());const id=(await res.json()).circle.id;
 // A member and a finance officer both consent through private account-code invites.
 for(const [accountCode,role,token] of [["PB-U_HOST","admin",tHost],["PB-U_MEMBER","member",tMember]]){
 const r=await call("/clarion/circles/"+id+"/private-invitations","POST",tAdmin,{accountCode,role});assert.ok(r.ok,await r.clone().text());
 const invitation=(await r.json()).id;
 assert.equal((await call("/clarion/circle-invitations/"+invitation+"/respond","POST",tOutsider,{accept:true})).status,404);
 const response=await call("/clarion/circle-invitations/"+invitation+"/respond","POST",token,{accept:true});assert.ok(response.ok,await response.clone().text());
 }
 const extraOfficer=await call("/clarion/circles/"+id+"/private-invitations","POST",tAdmin,{accountCode:"PB-U_REMOVED",role:"admin"});assert.ok(extraOfficer.ok,await extraOfficer.clone().text());const officerInvite=(await extraOfficer.json()).id;
 assert.equal((await call("/clarion/circle-invitations/"+officerInvite+"/respond","POST",tokensForRemoved,{accept:true})).status,409);
 assert.ok((await call("/clarion/circles/"+id+"/private-invitations/"+officerInvite+"/approve","POST",tHost)).ok);
 assert.ok((await call("/clarion/circle-invitations/"+officerInvite+"/respond","POST",tokensForRemoved,{accept:true})).ok);
 // A legacy meeting admin cannot see finance admin records or approve a cycle.
 assert.ok((await call("/clarion/circles/"+id+"/members","POST",tAdmin,{userId:"u_outsider",role:"admin"})).ok);
 const base="/clarion/circles/"+id+"/finance";
 const proposal=await call(base,"POST",tAdmin,{name:"Discarded terms",sharePrice:1000,maxLoanMultiple:3,reserveAmount:1000});assert.ok(proposal.ok,await proposal.clone().text());const proposalId=(await proposal.json()).id;
 assert.ok((await call(base+"/"+proposalId+"/cancel-proposal","POST",tAdmin)).ok);
 const c=await call(base,"POST",tAdmin,{name:"Test cycle",sharePrice:1000,maxLoanMultiple:3,reserveAmount:1000,interestBps:1000,loanTermDays:45});
 assert.ok(c.ok,await c.clone().text());const cycle=base+"/"+(await c.json()).id;
 assert.ok((await call("/clarion/circles/"+id+"/members/u_removed","DELETE",tAdmin)).ok);
 assert.ok((await call("/clarion/circles/"+id+"/members","POST",tAdmin,{userId:"u_removed",role:"admin"})).ok);
 assert.equal((await call(cycle+"/open/vote","POST",tokensForRemoved)).status,403);
 const outsider=await call(cycle,"GET",tOutsider);assert.equal(outsider.status,200);assert.equal((await outsider.json()).role,"member");
 assert.equal((await call(cycle+"/open/vote","POST",tOutsider)).status,403);
 assert.equal((await call(cycle+"/accept","POST",tMember)).status,409);
 assert.ok((await call(cycle+"/open/vote","POST",tAdmin)).ok);assert.equal((await call(cycle+"/open","POST",tAdmin)).status,409);
 assert.ok((await call(cycle+"/open/vote","POST",tHost)).ok);assert.ok((await call(cycle+"/open","POST",tAdmin)).ok);
 assert.equal((await call(cycle+"/collections","POST",tMember,{kind:"shares",shares:1,method:"wallet",requestKey:"before_acceptance"})).status,409);
 for(const token of [tMember,tAdmin,tHost])assert.ok((await call(cycle+"/accept","POST",token)).ok);
 assert.equal((await runInPractice(()=>call(cycle,"GET",tMember))).status,409);
 assert.equal((await runInPractice(()=>call(cycle+"/collections","POST",tMember,{kind:"shares",shares:1,method:"wallet",requestKey:"practice-forbidden-charge"}))).status,409);
 const pay={kind:"shares",shares:10,method:"wallet",requestKey:"shares_member_001"};
 const p=await call(cycle+"/collections","POST",tMember,pay);assert.ok(p.ok,await p.clone().text()); assert.equal((await p.json()).status,"confirmed");
 const retry=await call(cycle+"/collections","POST",tMember,pay);assert.ok(retry.ok,await retry.clone().text());
 const p2=await call(cycle+"/collections","POST",tAdmin,{...pay,requestKey:"shares_admin_001"});
 assert.ok(p2.ok,await p2.clone().text());
 const bal=async(id:string)=>Number((await client.execute({sql:"SELECT wallet_balance_sandbox FROM users WHERE id=?",args:[id]})).rows[0].wallet_balance_sandbox);
 assert.equal(await bal("u_member"),90000);
 const extra=await call(cycle+"/collections","POST",tMember,{...pay,shares:2,requestKey:"shares_extra_001"});assert.ok(extra.ok,await extra.clone().text());const extraId=(await extra.json()).id;
 const extraJournal=(await (await call(cycle,"GET",tMember)).json()).journal.find((j:{reference_id:string})=>j.reference_id===extraId);
 const correction=await call(cycle+"/corrections","POST",tMember,{referenceId:extraJournal.id,note:"Duplicate contribution, request reversal"});assert.ok(correction.ok,await correction.clone().text());
 const adjustment=await call(cycle+"/corrections/"+(await correction.json()).id+"/adjustment","POST",tAdmin,{reason:"Confirmed wallet-only correction"});assert.ok(adjustment.ok,await adjustment.clone().text());const adjustmentPath=cycle+"/adjustments/"+(await adjustment.json()).id;
 assert.equal((await call(adjustmentPath+"/vote","POST",tMember)).status,403);
 assert.ok((await call(adjustmentPath+"/vote","POST",tAdmin)).ok);
 assert.equal((await call(adjustmentPath+"/release","POST",tAdmin)).status,409);
 assert.ok((await call(adjustmentPath+"/vote","POST",tHost)).ok);
 const adj=await call(adjustmentPath+"/release","POST",tHost);assert.ok(adj.ok,await adj.clone().text());
 assert.ok((await call(adjustmentPath+"/release","POST",tHost)).ok);
 assert.equal(await bal("u_member"),90000);
 assert.equal((await client.execute({sql:"SELECT status FROM clarion_circle_collections WHERE id=?",args:[extraId]})).rows[0].status,"confirmed");
 const adjustmentJournal=(await (await call(cycle,"GET",tMember)).json()).journal.find((j:{kind:string})=>j.kind==="adjustment");assert.equal(adjustmentJournal.amount,-2000);
 await assert.rejects(client.execute({sql:"DELETE FROM clarion_circle_finance_journal WHERE id=?",args:[adjustmentJournal.id]}));
 const l=await call(cycle+"/loans","POST",tMember,{amount:5000,reason:"Synthetic equipment",requestKey:"loan_001"});assert.ok(l.ok,await l.clone().text());
 const requested=await l.json();assert.equal(requested.interest_amount,500);assert.equal(requested.term_days,45);
 await assert.rejects(client.execute({sql:"UPDATE clarion_circle_loans SET interest_amount=0 WHERE id=?",args:[requested.id]}));
 const loan=cycle+"/loans/"+requested.id;
 assert.equal((await call(loan+"/vote","POST",tMember,{decision:"approve"})).status,403);
 assert.ok((await call(loan+"/vote","POST",tAdmin,{decision:"approve"})).ok);
 assert.equal((await call(loan+"/release","POST",tAdmin)).status,409);
 assert.ok((await call(loan+"/vote","POST",tHost,{decision:"approve"})).ok);
 const release=await call(loan+"/release","POST",tAdmin);assert.ok(release.ok,await release.clone().text());assert.ok((await release.json()).due_at);assert.equal(await bal("u_member"),95000);
 assert.ok((await call(loan+"/release","POST",tAdmin)).ok);assert.equal(await bal("u_member"),95000);
 const repayment=await call(cycle+"/collections","POST",tMember,{kind:"repayment",amount:5500,loanId:loan.split("/").at(-1),method:"wallet",requestKey:"repay_001"});
 assert.ok(repayment.ok,await repayment.clone().text());assert.equal(await bal("u_member"),89500);
 const recon=await call(cycle+"/reconciliation","POST",tAdmin,{period:"2026-12",note:"Synthetic month end"});assert.ok(recon.ok,await recon.clone().text());
 const memberView=await (await call(cycle,"GET",tMember)).json();assert.equal(memberView.holdings.length,1);assert.equal(memberView.reconciliation.balanced,true);
 const corr=await call(cycle+"/corrections","POST",tMember,{referenceId:memberView.journal[0].id,note:"Review this receipt"});assert.ok(corr.ok,await corr.clone().text());
 const corrId=(await corr.json()).id;
 assert.ok((await call(cycle+"/close/vote","POST",tAdmin)).ok);
 assert.equal((await call(cycle+"/close","POST",tAdmin)).status,409);
 assert.ok((await call(cycle+"/close/vote","POST",tHost)).ok);
 assert.equal((await call(cycle+"/close","POST",tAdmin)).status,409);
 assert.ok((await call(cycle+"/corrections/"+corrId+"/resolve","POST",tAdmin,{note:"Verified statement; no balance correction required"})).ok);
 const close=await call(cycle+"/close","POST",tAdmin);assert.ok(close.ok,await close.clone().text());
 for(const id of ["u_member","u_admin"]){const release=await call(cycle+"/payouts/"+id+"/release","POST",tHost);assert.ok(release.ok,await release.clone().text());}
 assert.equal(await bal("u_member"),99750);assert.equal(await bal("u_admin"),100250);
 const final=await (await call(cycle,"GET",tAdmin)).json();assert.equal(final.cycle.status,"closed");assert.equal(final.reconciliation.balanced,true);
 assert.equal((await client.execute("SELECT SUM(wallet_balance) s FROM users")).rows[0].s,0);
 await setSetting("platform_environment","live");assert.equal((await call(cycle,"GET",tMember)).status,503);
 await setSetting("clarion_circle_finance_live_enabled","1");assert.equal((await call(cycle,"GET",tMember)).status,503);
 await seedSyntheticAuthorization(client,"circle_finance");assert.equal((await call(cycle,"GET",tMember)).status,404);
 }finally{setD1Binding(undefined);client.close();invalidateSettingsCache();resetSchemaCache();}
});
test("sandbox external payment stays unconfirmed without provider proof, then settles exactly once", async()=>{
 const {client,call,tokens:{tAdmin,tMember,tHost}}=await setupTestDb();
 try{
 await setSetting("platform_environment","sandbox");await setSetting("clarion_circle_finance_enabled","1");
 await setSetting("clarion_circle_invites_enabled","1");
 const circle=(await (await call("/clarion/circles","POST",tAdmin,{name:"Sandbox external"})).json()).circle.id;
 assert.ok((await call("/clarion/circles/"+circle+"/members","POST",tAdmin,{userId:"u_member"})).ok);
 const invite=await call("/clarion/circles/"+circle+"/private-invitations","POST",tAdmin,{accountCode:"PB-U_HOST",role:"admin"});assert.ok(invite.ok,await invite.clone().text());
 assert.ok((await call("/clarion/circle-invitations/"+(await invite.json()).id+"/respond","POST",tHost,{accept:true})).ok);
 const base="/clarion/circles/"+circle+"/finance";
 const created=await call(base,"POST",tAdmin,{name:"External",sharePrice:1000,maxLoanMultiple:2,reserveAmount:0});assert.ok(created.ok,await created.clone().text());
 const cycle=base+"/"+(await created.json()).id;
 assert.ok((await call(cycle+"/open/vote","POST",tAdmin)).ok);assert.ok((await call(cycle+"/open/vote","POST",tHost)).ok);assert.ok((await call(cycle+"/open","POST",tAdmin)).ok);
 assert.ok((await call(cycle+"/accept","POST",tMember)).ok);
 const input={kind:"shares",shares:2,method:"mobile_money",msisdn:"+256770000001",requestKey:"mobile_001"};
 const payment=await call(cycle+"/collections","POST",tMember,input);assert.ok(payment.ok,await payment.clone().text());const p=await payment.json();assert.equal(p.status,"pending");
 const initial=await (await call(cycle,"GET",tMember)).json();assert.equal(initial.holdings.length,0);assert.equal(initial.cycle.pool_balance,0);
 const second=await call(cycle+"/collections","POST",tMember,{...input,requestKey:"mobile_002"});assert.equal(second.status,409);
 // The existing deterministic mock adapter settles successful references after its elapsed interval.
 const row=(await client.execute({sql:"SELECT provider,provider_ref FROM clarion_circle_collections WHERE id=?",args:[p.id]})).rows[0];
 assert.ok(String(row.provider).endsWith("_mock"));assert.ok(row.provider_ref);
 const adapter=getPaymentAdapter(String(row.provider))!, original=adapter.checkStatus;
 try {
   const ref=String(row.provider_ref);
   for(const proof of [{reference:ref,amount:1999,currency:"UGX"},{reference:ref,amount:2000,currency:"USD"},{reference:"wrong-reference",amount:2000,currency:"UGX"}]){
     adapter.checkStatus=async()=>({status:"SUCCEEDED",transactionReference:ref,verification:proof});
     const mismatch=await call(cycle+"/collections/"+p.id+"/check","POST",tMember);
     assert.ok(mismatch.ok,await mismatch.clone().text());assert.equal((await mismatch.json()).status,"review");
     assert.equal((await (await call(cycle,"GET",tMember)).json()).cycle.pool_balance,0);
   }
 }finally{adapter.checkStatus=original;}
 await client.execute({sql:"UPDATE clarion_circle_collections SET created_at=datetime('now','-10 minutes') WHERE id=?",args:[p.id]});
 const result=await call(cycle+"/collections/"+p.id+"/check","POST",tMember);assert.ok(result.ok,await result.clone().text());const status=(await result.json()).status;
 assert.ok(status==="failed"||status==="confirmed");
 assert.ok((await call(cycle+"/collections/"+p.id+"/check","POST",tMember)).ok);
 const final=await (await call(cycle,"GET",tMember)).json();assert.equal(final.cycle.pool_balance,status==="confirmed"?2000:0);assert.equal(final.reconciliation.balanced,true);
 assert.equal(final.journal.length,status==="confirmed"?1:0);
 }finally{setD1Binding(undefined);client.close();invalidateSettingsCache();resetSchemaCache();}
});

test("provider proof mismatch never becomes a successful collection",async()=>{
 // Replace the adapter method in memory only; no provider credentials or network.
 for(const provider of ["mtn","yo","flutterwave"]){
 const adapter=getPaymentAdapter(provider)!;const original=adapter.checkStatus;
 try{
 const input={provider,provider_ref:"reference-test",created_at:"2026-12-22 00:00:00",type:"collection" as const,expectedAmount:1000,expectedCurrency:"UGX",walletExternalReference:"durable-request-test"};
 adapter.checkStatus=async()=>({status:"SUCCEEDED",transactionReference:"reference-test",verification:{reference:"different",amount:1000,currency:"UGX"}});
 assert.equal(await checkPaymentStatus(input),"unknown");
 adapter.checkStatus=async()=>({status:"SUCCEEDED",transactionReference:"reference-test",verification:{reference:"reference-test",amount:999,currency:"UGX"}});
 assert.equal(await checkPaymentStatus(input),"unknown");
 adapter.checkStatus=async()=>({status:"SUCCEEDED",transactionReference:"reference-test",verification:{reference:"reference-test",amount:1000,currency:"USD"}});
 assert.equal(await checkPaymentStatus(input),"unknown");
 adapter.checkStatus=async()=>({status:"SUCCEEDED",transactionReference:"reference-test",verification:{reference:"reference-test",amount:1000,currency:"UGX"}});
 assert.equal(await checkPaymentStatus(input),"successful");
 }finally{adapter.checkStatus=original;}
 }
});

test("former members retain only personal entitlements and repayment; provider exceptions and sandbox wallet returns close safely",async()=>{
 const {client,call,tokens:{tAdmin,tHost,tMember,tOutsider,tRemoved,tPlatformAdmin}}=await setupTestDb();
 type Adapter=NonNullable<ReturnType<typeof getPaymentAdapter>>;let adapter:Adapter|undefined,originalLookup:Adapter["checkStatus"]|undefined,originalWithdraw:Adapter["withdrawFunds"]|undefined;
 try{
 await setSetting("platform_environment","sandbox");await setSetting("clarion_circle_finance_enabled","1");await setSetting("clarion_circle_invites_enabled","1");
 await client.execute("UPDATE users SET wallet_balance_sandbox=100000 WHERE id IN ('u_member','u_admin','u_host','u_removed')");
 await client.execute("INSERT INTO personal_wallets(user_id,activated_by) VALUES ('u_member','u_member'),('u_admin','u_admin'),('u_host','u_host'),('u_removed','u_removed')");
 const createdCircle=await call("/clarion/circles","POST",tAdmin,{name:"Exit test"});assert.ok(createdCircle.ok);
 const circle=(await createdCircle.json()).circle.id,root="/clarion/circles/"+circle,base=root+"/finance";
 for(const userId of ["u_member","u_removed"])assert.ok((await call(root+"/members","POST",tAdmin,{userId})).ok);
 const invite=await call(root+"/private-invitations","POST",tAdmin,{accountCode:"PB-U_HOST",role:"admin"});assert.ok(invite.ok);assert.ok((await call("/clarion/circle-invitations/"+(await invite.json()).id+"/respond","POST",tHost,{accept:true})).ok);
 const proposed=await call(base,"POST",tAdmin,{name:"Cycle",sharePrice:1000,maxLoanMultiple:2,reserveAmount:0});assert.ok(proposed.ok,await proposed.clone().text());const cy=(await proposed.json()).id,cycle=base+"/"+cy;
 for(const token of [tAdmin,tHost])assert.ok((await call(cycle+"/open/vote","POST",token)).ok);
 assert.ok((await call(cycle+"/open","POST",tAdmin)).ok);
 for(const token of [tAdmin,tMember,tRemoved])assert.ok((await call(cycle+"/accept","POST",token)).ok);
 for(const [token,shares,key] of [[tAdmin,10,"admin-shares"],[tMember,10,"member-shares"],[tRemoved,1,"removed-shares"]] as const){
 const result=await call(cycle+"/collections","POST",token,{kind:"shares",shares,method:"wallet",requestKey:key});assert.ok(result.ok,await result.clone().text());
 }
 const pendingLoan=await call(cycle+"/loans","POST",tRemoved,{amount:500,reason:"exit before release",requestKey:"pending-loan"});assert.ok(pendingLoan.ok,await pendingLoan.clone().text());const removedLoan=(await pendingLoan.json()).id;
 assert.ok((await call(root+"/members/u_removed","DELETE",tAdmin)).ok);
 assert.equal((await client.execute({sql:"SELECT status FROM clarion_circle_loans WHERE id=?",args:[removedLoan]})).rows[0].status,"withdrawn");
 const loan=await call(cycle+"/loans","POST",tMember,{amount:4000,reason:"Already authorized before exit",requestKey:"issued-loan"});assert.ok(loan.ok);const loanId=(await loan.json()).id;
 for(const token of [tAdmin,tHost])assert.ok((await call(cycle+"/loans/"+loanId+"/vote","POST",token,{decision:"approve"})).ok);
 assert.ok((await call(cycle+"/loans/"+loanId+"/release","POST",tAdmin)).ok);
 const mobile=await call(cycle+"/collections","POST",tMember,{kind:"shares",shares:2,method:"mobile_money",msisdn:"+256770000001",requestKey:"external-before-exit"});assert.ok(mobile.ok,await mobile.clone().text());const payment=(await mobile.json()).id;
 const provider=(await client.execute({sql:"SELECT provider,provider_ref FROM clarion_circle_collections WHERE id=?",args:[payment]})).rows[0];assert.ok(String(provider.provider).endsWith("_mock"));
 adapter=getPaymentAdapter(String(provider.provider))!;originalLookup=adapter.checkStatus;originalWithdraw=adapter.withdrawFunds;
 let actualDisbursements=0;adapter.withdrawFunds=async()=>{actualDisbursements++;throw Error("No provider disbursement is permitted in this test");};
 const left=await call(root+"/leave","POST",tMember);assert.ok(left.ok,await left.clone().text());
 assert.equal((await call(root+"/meetings","GET",tMember)).status,403);
 assert.equal((await call(cycle+"/collections","POST",tMember,{kind:"shares",shares:1,method:"wallet",requestKey:"after-exit-shares"})).status,403);
 assert.equal((await call(cycle+"/loans","POST",tMember,{amount:1000,reason:"new loan after exit",requestKey:"after-exit-loan"})).status,403);
 assert.equal((await call(cycle,"GET",tOutsider)).status,403);
 const former=await (await call("/clarion/circle-finance/former","GET",tMember)).json();assert.equal(former.circles.length,1);
 const own=await (await call(cycle,"GET",tMember)).json();assert.equal(own.former,true);assert.equal(own.cycle.pool_balance,null);assert.equal(own.reconciliation.balanced,null);assert.equal(own.holdings.length,1);assert.equal(own.loans.length,1);assert.equal(own.reports.length,0);assert.equal(own.providerChecks.length,0);
 adapter.checkStatus=async()=>{throw Error("Synthetic provider temporarily unavailable");};
 let result=await call(cycle+"/collections/"+payment+"/reconcile","POST",tHost);assert.ok(result.ok,await result.clone().text());assert.equal((await result.json()).status,"review");
 const report=await call(cycle+"/reconciliation","POST",tAdmin,{period:"2026-12",note:"Unsettled exception"});assert.ok(report.ok,await report.clone().text());const r=await report.json();assert.equal(r.review_amount,2000);assert.equal(r.former_member_outstanding,4000);assert.equal(r.former_member_principal,11000);
 adapter.checkStatus=async()=>({status:"SUCCEEDED",transactionReference:String(provider.provider_ref)});
 result=await call(cycle+"/collections/"+payment+"/reconcile","POST",tHost);assert.ok(result.ok,await result.clone().text());assert.equal((await result.json()).status,"confirmed");
 assert.ok((await call(cycle+"/collections/"+payment+"/check","POST",tMember)).ok);
 const captured=await (await call(cycle,"GET",tMember)).json();assert.equal(captured.holdings[0].shares,12);
 const repayment=await call(cycle+"/collections","POST",tMember,{kind:"repayment",amount:4000,loanId,method:"wallet",requestKey:"repay-after-exit"});assert.ok(repayment.ok,await repayment.clone().text());
 const journal=captured.journal.find((j:{reference_id:string})=>j.reference_id===payment);
 const correction=await call(cycle+"/corrections","POST",tMember,{referenceId:journal.id,note:"Please return synthetic external contribution"});assert.ok(correction.ok,await correction.clone().text());
 const adjustment=await call(cycle+"/corrections/"+(await correction.json()).id+"/adjustment","POST",tAdmin,{reason:"Sandbox wallet return only"});assert.ok(adjustment.ok,await adjustment.clone().text());const adj=await adjustment.json();assert.equal(adj.method,"sandbox_external_wallet_return");
 for(const token of [tAdmin,tHost])assert.ok((await call(cycle+"/adjustments/"+adj.id+"/vote","POST",token)).ok);
 const refund=await call(cycle+"/adjustments/"+adj.id+"/release","POST",tHost);assert.ok(refund.ok,await refund.clone().text());assert.ok((await call(cycle+"/adjustments/"+adj.id+"/release","POST",tHost)).ok);assert.equal(actualDisbursements,0);
 for(const token of [tAdmin,tHost])assert.ok((await call(cycle+"/close/vote","POST",token)).ok);
 const noSnapshot=await call(cycle+"/close","POST",tHost);assert.equal(noSnapshot.status,409);assert.equal((await noSnapshot.json()).code,"snapshot_required");
 const reconciled=await call(cycle+"/reconciliation","POST",tAdmin,{period:"2026-12",note:"Resolved"});assert.ok(reconciled.ok,await reconciled.clone().text());const done=await reconciled.json();assert.equal(done.pool_balance,21000);assert.equal(done.journal_balance,21000);assert.equal(done.ledger_balance,21000);assert.equal(done.review_amount,0);assert.equal(done.former_member_outstanding,0);
 for(const token of [tAdmin,tHost])assert.ok((await call(cycle+"/close/vote","POST",token)).ok);
 const close=await call(cycle+"/close","POST",tHost);assert.ok(close.ok,await close.clone().text());
 for(const userId of ["u_admin","u_member","u_removed"])assert.ok((await call(cycle+"/payouts/"+userId+"/release","POST",tHost)).ok);
 const formerClosed=await (await call(cycle,"GET",tMember)).json();assert.equal(formerClosed.cycle.status,"closed");assert.equal(formerClosed.payouts[0].amount,10000);assert.ok(formerClosed.payouts[0].paid_at);assert.equal(formerClosed.holdings[0].shares,10);
 const balances=await client.execute("SELECT wallet_balance_sandbox,wallet_balance FROM users WHERE id='u_member'");assert.equal(balances.rows[0].wallet_balance_sandbox,102000);assert.equal(balances.rows[0].wallet_balance,0);
 }finally{if(adapter&&originalLookup)adapter.checkStatus=originalLookup;if(adapter&&originalWithdraw)adapter.withdrawFunds=originalWithdraw;setD1Binding(undefined);client.close();invalidateSettingsCache();resetSchemaCache();}
});

test("RSLA-inspired election is private, roster-bound and never grants finance authority; stricter loan rules are enforced",async()=>{
 const {client,call,tokens:{tAdmin,tHost,tMember,tOutsider,tRemoved,tPlatformAdmin}}=await setupTestDb();
 const ok=async(p:Response|Promise<Response>)=>{const r=await p;assert.ok(r.ok,await r.clone().text());return r.json();};
 try{
  await setSetting("platform_environment","sandbox");await setSetting("clarion_circle_finance_enabled","1");await setSetting("clarion_circle_invites_enabled","1");
  await client.execute("UPDATE users SET wallet_balance_sandbox=100000 WHERE id IN ('u_member','u_admin','u_host','u_removed')");
  await client.execute("INSERT INTO personal_wallets(user_id,activated_by) VALUES ('u_member','u_member'),('u_admin','u_admin'),('u_host','u_host'),('u_removed','u_removed')");
  const circle=(await ok(call("/clarion/circles","POST",tAdmin,{name:"Elected finance leadership"}))).circle.id;
  const cp="/clarion/circles/"+circle,elections=cp+"/elections",finance=cp+"/finance";
  await ok(call(cp+"/members","POST",tAdmin,{userId:"u_member"}));
  const invite=(await ok(call(cp+"/private-invitations","POST",tAdmin,{accountCode:"PB-U_HOST",role:"admin"}))).id;
  await ok(call("/clarion/circle-invitations/"+invite+"/respond","POST",tHost,{accept:true}));
  const invite2=(await ok(call(cp+"/private-invitations","POST",tAdmin,{accountCode:"PB-U_REMOVED",role:"admin"}))).id;
  await ok(call(cp+"/private-invitations/"+invite2+"/approve","POST",tHost));
  await ok(call("/clarion/circle-invitations/"+invite2+"/respond","POST",tRemoved,{accept:true}));
  const gov="/admin/clarion/circle-finance/governance";
  assert.equal((await ok(call("/admin/clarion/circle-finance/config","GET",tPlatformAdmin))).electionsEnabled,false);
  assert.equal((await call(elections,"POST",tAdmin,{office:"chair"})).status,503);
  assert.equal((await call(gov,"PUT",tMember,{feature:"elections",enabled:true})).status,403);
  await ok(call(gov,"PUT",tPlatformAdmin,{feature:"elections",enabled:true}));
  await ok(call(gov,"PUT",tPlatformAdmin,{feature:"loan_policy",enabled:true}));
  assert.equal((await call(elections,"GET",tOutsider)).status,403);
  assert.equal((await runInPractice(()=>call(elections,"GET",tMember))).status,503);
  assert.equal((await call(elections,"POST",tMember,{office:"chair"})).status,403);
  const proposal={name:"Role-bound cycle",sharePrice:1000,maxLoanMultiple:3,reserveAmount:1000,loanApprovalCount:3,requireLeadership:true};
  assert.equal((await call(finance,"POST",tAdmin,proposal)).status,409);
  assert.equal((await call(finance,"POST",tAdmin,{...proposal,loanApprovalCount:1})).status,400);
  const firstElection=elections+"/"+(await ok(call(elections,"POST",tAdmin,{office:"chair"}))).id;
  await ok(call(firstElection+"/nominate","POST",tHost,{statement:"I will coordinate review."}));
  await ok(call(firstElection+"/nominate","POST",tMember,{statement:"I can convene meetings."}));
  assert.equal((await call(firstElection+"/nominate","POST",tOutsider,{statement:"Not a member"})).status,403);
  assert.equal((await call(firstElection+"/vote","POST",tMember,{candidateId:"u_host"})).status,409);
  await ok(call(firstElection+"/start","POST",tAdmin));
  await ok(call(gov,"PUT",tPlatformAdmin,{feature:"elections",enabled:false}));
  assert.equal((await call(firstElection+"/finish","POST",tMember)).status,409);
  for(const token of [tAdmin,tHost,tMember])await ok(call(firstElection+"/vote","POST",token,{candidateId:"u_host"}));
  await ok(call(firstElection+"/vote","POST",tMember,{candidateId:"u_host"}));
  assert.equal((await call(firstElection+"/vote","POST",tMember,{candidateId:"u_member"})).status,409);
  const voting=await ok(call(elections,"GET",tAdmin));
  assert.equal(voting.election.cast,3);
  assert.equal(voting.election.electorate,4);
  assert.equal(voting.election.candidates.some((c:Record<string,unknown>)=>"votes" in c),false);
  assert.equal("ballots" in voting.election,false);
  assert.equal((await ok(call(firstElection+"/finish","POST",tMember))).winnerId,"u_host");
  assert.equal((await ok(call(elections,"GET",tMember))).offices[0].user_id,"u_host");
  assert.equal((await call(elections,"POST",tAdmin,{office:"secretary"})).status,503);
  await ok(call(gov,"PUT",tPlatformAdmin,{feature:"elections",enabled:true}));
  // Elect a member to a social role; their financial role must remain member.
  const secretary=elections+"/"+(await ok(call(elections,"POST",tAdmin,{office:"secretary"}))).id;
  await ok(call(secretary+"/nominate","POST",tMember,{statement:"I maintain minutes."}));
  assert.equal((await call(secretary+"/nominate","POST",tHost,{statement:"Already holds office"})).status,409);
  await ok(call(secretary+"/start","POST",tAdmin));
  for(const token of [tAdmin,tHost,tMember])await ok(call(secretary+"/vote","POST",token,{candidateId:"u_member"}));
  await ok(call(secretary+"/finish","POST",tRemoved));
  assert.equal((await ok(call(finance,"GET",tMember))).role,"member");
  // Frozen electorate invalidates upon membership change, including a late join.
  const invalid=elections+"/"+(await ok(call(elections,"POST",tAdmin,{office:"mobilizer"}))).id;
  await ok(call(invalid+"/nominate","POST",tRemoved,{statement:"Mobilize members."}));
  await ok(call(cp+"/members","POST",tAdmin,{userId:"u_outsider"}));
  assert.equal((await call(invalid+"/start","POST",tAdmin)).status,409);
  assert.ok((await ok(call(elections,"GET",tAdmin))).history.some((h:Record<string,unknown>)=>h.status==="invalidated"));
  await ok(call(cp+"/members/u_outsider","DELETE",tAdmin));
  const extraMandate=(await ok(call(cp+"/private-invitations","POST",tAdmin,{accountCode:"PB-U_OUTSIDER",role:"admin"}))).id;
  await ok(call(cp+"/private-invitations/"+extraMandate+"/approve","POST",tHost));
  await ok(call("/clarion/circle-invitations/"+extraMandate+"/respond","POST",tOutsider,{accept:true}));
  const cycleId=(await ok(call(finance,"POST",tAdmin,proposal))).id,cy=finance+"/"+cycleId;
  assert.equal((await call(cy+"/open/vote","POST",tMember)).status,403);
  await ok(call(cy+"/open/vote","POST",tAdmin));await ok(call(cy+"/open/vote","POST",tHost));await ok(call(cy+"/open","POST",tAdmin));
  await ok(call(gov,"PUT",tPlatformAdmin,{feature:"loan_policy",enabled:false}));
  assert.equal((await ok(call(finance,"GET",tAdmin))).loanPolicyAvailable,false);
  const policy=(await ok(call(cy,"GET",tMember))).loanPolicy;assert.deepEqual(policy,{approvalCount:3,requireLeadership:true});
  await assert.rejects(client.execute({sql:"UPDATE clarion_circle_cycle_loan_policy SET approval_count=2 WHERE cycle_id=?",args:[cycleId]}));
  for(const t of [tMember,tAdmin]){await ok(call(cy+"/accept","POST",t));await ok(call(cy+"/collections","POST",t,{kind:"shares",shares:10,method:"wallet",requestKey:"elected_shares_001"}));}
  const firstLoan=(await ok(call(cy+"/loans","POST",tMember,{amount:5000,reason:"Synthetic loan",requestKey:"elected_loan_001"}))).id;
  const lp=cy+"/loans/"+firstLoan;
  await ok(call(lp+"/vote","POST",tAdmin,{decision:"approve"}));
  await ok(call(lp+"/vote","POST",tRemoved,{decision:"approve"}));
  assert.equal((await call(lp+"/release","POST",tAdmin)).status,409);
  // Reaching the numeric quorum is not sufficient without the role rule.
  await ok(call(lp+"/vote","POST",tOutsider,{decision:"approve"}));
  assert.equal((await call(lp+"/release","POST",tAdmin)).status,409);
  await ok(call(lp+"/vote","POST",tHost,{decision:"approve"}));
  await ok(call(cp+"/members/u_host","DELETE",tAdmin));
  const reinvite=(await ok(call(cp+"/private-invitations","POST",tAdmin,{accountCode:"PB-U_HOST",role:"admin"}))).id;
  await ok(call(cp+"/private-invitations/"+reinvite+"/approve","POST",tRemoved));
  await ok(call("/clarion/circle-invitations/"+reinvite+"/respond","POST",tHost,{accept:true}));
  assert.equal((await call(lp+"/vote","POST",tHost,{decision:"approve"})).status,409);
  assert.equal((await call(lp+"/release","POST",tAdmin)).status,409);
  // A fresh election reinstates the social office, not the old financial vote.
  const nextElection=elections+"/"+(await ok(call(elections,"POST",tAdmin,{office:"chair"}))).id;
  await ok(call(nextElection+"/nominate","POST",tHost,{statement:"Fresh term."}));
  await ok(call(nextElection+"/start","POST",tAdmin));
  for(const token of [tAdmin,tHost,tMember])await ok(call(nextElection+"/vote","POST",token,{candidateId:"u_host"}));
  await ok(call(nextElection+"/finish","POST",tMember));
  assert.equal((await call(lp+"/release","POST",tAdmin)).status,409);
  await ok(call(lp+"/withdraw","POST",tMember));
  const nextLoan=(await ok(call(cy+"/loans","POST",tMember,{amount:5000,reason:"Fresh request",requestKey:"elected_loan_002"}))).id;
  const np=cy+"/loans/"+nextLoan;
  for(const t of [tHost,tAdmin,tRemoved])await ok(call(np+"/vote","POST",t,{decision:"approve"}));
  await ok(call(np+"/release","POST",tAdmin));await ok(call(np+"/release","POST",tAdmin));
  assert.equal(Number((await client.execute("SELECT wallet_balance_sandbox FROM users WHERE id='u_member'")).rows[0].wallet_balance_sandbox),95000);
  await client.execute({sql:"UPDATE clarion_circle_loans SET due_at='2000-01-01 00:00:00' WHERE id=?",args:[nextLoan]});
  assert.equal((await ok(call(cy,"GET",tMember))).overdueLoans,1);
  assert.equal((await client.execute("SELECT SUM(wallet_balance) s FROM users")).rows[0].s,0);
  await setSetting("platform_environment","live");
  assert.equal((await call(elections,"GET",tMember)).status,503);
 }finally{setD1Binding(undefined);client.close();invalidateSettingsCache();resetSchemaCache();}
});
