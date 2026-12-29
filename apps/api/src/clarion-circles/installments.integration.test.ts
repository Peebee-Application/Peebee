import test from "node:test";
import assert from "node:assert/strict";
import { setupTestDb } from "./finance-test-fixture.js";
import { setSetting,invalidateSettingsCache } from "../lib/settings.js";
import { setD1Binding } from "../db/client.js";
import { resetSchemaCache } from "../lib/schema.js";
import { loanSchedule,loanPortfolio } from "./installments.js";
test("installment allocation uses confirmed payments, exact integer sum and immutable timestamps",()=>{
 const l={status:"disbursed",amount:1000,interest_amount:100,repaid:500,term_days:30,disbursed_at:"2026-01-01 00:00:00",due_at:"2026-01-31 00:00:00"};
 const schedule=loanSchedule(l,3,Date.parse("2026-01-25T00:00:00Z"));
 assert.ok(schedule);assert.deepEqual(schedule.installments.map(i=>[i.amount,i.paid,i.remaining,i.state]),[[366,366,0,"paid"],[366,134,232,"overdue"],[368,0,368,"upcoming"]]);assert.equal(schedule.overdueAmount,232);assert.equal(schedule.remaining,600);
 assert.equal(schedule.installments[2].dueAt,"2026-01-31T00:00:00.000Z");
 assert.equal(loanSchedule({...l,status:"requested"},3),null);
});
test("portfolio cohorts use UTC origination and cumulative confirmed repayment, not collection month",()=>{
 const januaryLocal={status:"disbursed",amount:1000,interest_amount:100,repaid:250,disbursed_at:"2026-01-01T01:00:00+03:00",schedule:null};
 const januaryUtc={status:"repaid",amount:2000,interest_amount:200,repaid:2200,disbursed_at:"2026-01-01T00:00:00Z",schedule:null};
 const portfolio=loanPortfolio([januaryLocal,januaryUtc]);
 assert.deepEqual(portfolio.months,[
  {month:"2025-12",originatedCount:1,principal:1000,contractualInterest:100,confirmedRepayments:250,outstandingAmount:850},
  {month:"2026-01",originatedCount:1,principal:2000,contractualInterest:200,confirmedRepayments:2200,outstandingAmount:0},
 ]);
 assert.equal(portfolio.confirmedRepayments,2450);
 assert.equal(portfolio.outstandingPrincipal+portfolio.outstandingInterest,850);
 const later=loanPortfolio([{...januaryLocal,repaid:500},januaryUtc]);
 assert.equal(later.months[0]?.month,"2025-12");
 assert.equal(later.months[0]?.confirmedRepayments,500);
 assert.equal(later.months[0]?.outstandingAmount,600);
});
test("optional installments and portfolio preserve agreed rules after switch off and keep private balances",async()=>{
 const {client,call,tokens:{tAdmin,tHost,tMember,tOutsider,tPlatformAdmin}}=await setupTestDb();
 const ok=async(p:Response|Promise<Response>)=>{const r=await p;assert.ok(r.ok,await r.clone().text());return r.json();};
 try{
  await setSetting("platform_environment","sandbox");await setSetting("clarion_circle_finance_enabled","1");await setSetting("clarion_circle_invites_enabled","1");
  await client.execute("UPDATE users SET wallet_balance_sandbox=100000 WHERE id='u_member'");
  await client.execute("INSERT INTO personal_wallets(user_id,activated_by) VALUES('u_member','u_member')");
  const c=(await ok(call("/clarion/circles","POST",tAdmin,{name:"Installments"}))).circle.id;
  const base="/clarion/circles/"+c,fp=base+"/finance",admin="/admin/clarion/circle-finance/governance";
  await ok(call(base+"/members","POST",tAdmin,{userId:"u_member"}));
  const i=(await ok(call(base+"/private-invitations","POST",tAdmin,{accountCode:"PB-U_HOST",role:"admin"}))).id;await ok(call("/clarion/circle-invitations/"+i+"/respond","POST",tHost,{accept:true}));
  const proposal={name:"Installment cycle",sharePrice:1000,maxLoanMultiple:2,reserveAmount:0,interestBps:1000,loanTermDays:30,maxInstallments:3};
  assert.equal((await call(fp,"POST",tAdmin,proposal)).status,503);
  assert.equal((await call(admin,"PUT",tMember,{feature:"installments",enabled:true})).status,403);
  await ok(call(admin,"PUT",tPlatformAdmin,{feature:"installments",enabled:true}));
  assert.equal((await call(fp,"POST",tAdmin,{...proposal,loanTermDays:2})).status,400);
  const cycle=(await ok(call(fp,"POST",tAdmin,proposal))).id,cy=fp+"/"+cycle;
  assert.equal((await ok(call(cy,"GET",tMember))).maxInstallments,3);
  await assert.rejects(client.execute({sql:"UPDATE clarion_circle_cycle_installment_policy SET max_installments=1 WHERE cycle_id=?",args:[cycle]}));
  for(const t of [tAdmin,tHost])await ok(call(cy+"/open/vote","POST",t));await ok(call(cy+"/open","POST",tAdmin));await ok(call(cy+"/accept","POST",tMember));
  await ok(call(admin,"PUT",tPlatformAdmin,{feature:"installments",enabled:false}));
  assert.equal((await ok(call(fp,"GET",tAdmin))).installmentPolicyAvailable,false);assert.equal((await ok(call(cy,"GET",tMember))).maxInstallments,3);
  await ok(call(cy+"/collections","POST",tMember,{kind:"shares",shares:5,method:"wallet",requestKey:"installment-wallet-001"}));
  const request={amount:1000,reason:"Synthetic equipment",requestKey:"installment-loan-001",installmentCount:3};
  assert.equal((await call(cy+"/loans","POST",tMember,{...request,installmentCount:4})).status,400);
  const l=await ok(call(cy+"/loans","POST",tMember,request));assert.equal(l.installmentCount,3);
  assert.equal((await call(cy+"/loans","POST",tMember,{...request,installmentCount:1})).status,409);
  await assert.rejects(client.execute({sql:"UPDATE clarion_circle_loan_installment_terms SET installment_count=1 WHERE loan_id=?",args:[l.id]}));
  const lp=cy+"/loans/"+l.id;for(const t of [tAdmin,tHost])await ok(call(lp+"/vote","POST",t,{decision:"approve"}));await ok(call(lp+"/release","POST",tAdmin));
  let detail=await ok(call(cy,"GET",tMember));assert.equal(detail.loans[0].schedule.count,3);assert.equal(detail.loans[0].schedule.remaining,1100);assert.equal(detail.portfolio,null);
  await ok(call(cy+"/collections","POST",tMember,{kind:"repayment",amount:500,loanId:l.id,method:"wallet",requestKey:"installment-repay-001"}));
  // Simulated historic disbursement for a deterministic past-due view.
  await client.execute({sql:"UPDATE clarion_circle_loans SET disbursed_at='2000-01-01 00:00:00',due_at='2000-01-31 00:00:00' WHERE id=?",args:[l.id]});
  detail=await ok(call(cy,"GET",tMember));assert.equal(detail.overdueLoans,1);assert.equal(detail.loans[0].schedule.overdueAmount,600);assert.deepEqual(detail.loans[0].schedule.installments.map((x:{paid:number})=>x.paid),[366,134,0]);
  assert.equal((await call(cy,"GET",tOutsider)).status,403);
  assert.equal((await ok(call(cy,"GET",tAdmin))).portfolio,null);
  await ok(call(admin,"PUT",tPlatformAdmin,{feature:"portfolio",enabled:true}));
  const p=(await ok(call(cy,"GET",tAdmin))).portfolio;
  assert.equal(p.originatedCount,1);assert.equal(p.overdueAmount,600);assert.equal(p.confirmedRepayments,500);assert.equal(p.outstandingPrincipal,500);assert.equal(p.outstandingInterest,100);
  assert.equal((await ok(call(cy,"GET",tMember))).portfolio,null);
  await ok(call(admin,"PUT",tPlatformAdmin,{feature:"portfolio",enabled:false}));
  const result=await ok(call(cy,"GET",tAdmin));assert.equal(result.portfolio,null);assert.equal(result.loans[0].schedule.remaining,600);
  assert.equal((await client.execute("SELECT wallet_balance_sandbox n FROM users WHERE id='u_member'")).rows[0].n,95500);
  assert.equal((await client.execute("SELECT SUM(wallet_balance) n FROM users")).rows[0].n,0);
 }finally{setD1Binding(undefined);client.close();invalidateSettingsCache();resetSchemaCache();}
});
