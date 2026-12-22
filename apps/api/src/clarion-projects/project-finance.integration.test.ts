import assert from "node:assert/strict";
import { readFileSync,readdirSync } from "node:fs";
import test from "node:test";
import { createClient,type InArgs } from "@libsql/client/node";
import { Hono } from "hono";
import { signToken } from "../auth/jwt.js";
import { setD1Binding,type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";
import { invalidateSettingsCache,setPlatformEnvironment } from "../lib/settings.js";
import { saveChannelsConfig } from "../channels/settings.js";
import { clarionProjectsRoutes } from "./routes.js";
import { getPaymentAdapter } from "../payments/service.js";
import { projectFinanceRoutes } from "./finance-routes.js";

test("Pooled synthetic wallet project: consent, restricted funds, reservations, two independent votes, dispute, payment and proportional refund",async()=>{
 process.env.JWT_SECRET="synthetic-project-funds-only";
 const db=createClient({url:"file::memory:"}),folder=new URL("../db/migrations/",import.meta.url);
 for(const file of readdirSync(folder).filter(f=>f.endsWith(".sql")).sort())for(const sql of splitSqlStatements(readFileSync(new URL(file,folder),"utf8")))await db.execute(sql);
 setD1Binding({
  prepare(sql:string){return{bind(...args:unknown[]){return{sql,args,async all(){const r=await db.execute({sql,args:args as InArgs});return{results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:0}};}}}}},
  async batch(statements:{sql:string;args:InArgs}[]){const rows=await db.batch(statements,"write");return rows.map(r=>({results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:0}}));}
 } as unknown as D1Database);
 resetSchemaCache();invalidateSettingsCache();const users=["owner","manager","app1","app2","payer1","payer2","supplier","outsider","inspector"],tokens:Record<string,string>={};
 for(const [i,u] of users.entries()){await db.execute({sql:"INSERT INTO users(id,phone,name,password_hash,role,wallet_balance_sandbox,wallet_balance) VALUES(?,?,?,?,?,100000,0)",args:[u,"+25670076500"+i,u,"h","customer"]});await db.execute({sql:"INSERT INTO personal_wallets(user_id,activated_by) VALUES(?,?)",args:[u,u]});tokens[u]=await signToken({sub:u,role:"customer"});}
 const app=new Hono().route("/v1",clarionProjectsRoutes).route("/v1",projectFinanceRoutes);
 const call=(path:string,user:string,body?:unknown)=>app.request("/v1/clarion/projects"+path,{method:body===undefined?"GET":"POST",headers:{Authorization:"Bearer "+tokens[user],"Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const result=async(res:Response,status:number)=>{const data=await res.json();assert.equal(res.status,status,JSON.stringify(data));return data;};
 const balance=async(u:string)=>Number((await db.execute({sql:"SELECT wallet_balance_sandbox AS n FROM users WHERE id=?",args:[u]})).rows[0].n);
 try{
  await setPlatformEnvironment("sandbox");await saveChannelsConfig({projects:{sandboxEnabled:true,sandboxWalletEnabled:false}});
  const p="/"+(await result(await call("","owner",{title:"Family roof construction",objective:"Finish safe roof",audience:"private",financeMode:"pooled",complexity:"advanced"}),201)).id, f=p+"/finance";
  assert.equal((await call(f,"owner")).status,404);await saveChannelsConfig({projects:{sandboxWalletEnabled:true}});
  for(const [u,role] of [["manager","manager"],["app1","approver"],["app2","approver"],["payer1","member"],["payer2","member"],["inspector","inspector"]]){
   await result(await call(p+"/invite","owner",{userId:u,role}),200);await result(await call(p+"/invite/accept",u,{}),200);
  }
  await result(await call(f,"outsider"),404);
  const config=await result(await call(f+"/rules","owner",{terms:"Voluntary sandbox contribution. Return unused amounts proportionately to each restriction's contributors. No live transfer. Confirm independent spending approval.",thresholdUgx:5000,disposition:"proportional_return",categories:[{label:"Roof",cap:12000},{label:"Furniture",cap:3000}]}),201);
  await result(await call(f+"/open","owner",{}),409);
  for(const u of ["manager","app1","app2","payer1","payer2"])await result(await call(f+"/accept",u,{ruleId:config.id,confirmed:true}),200);
  await result(await call(f+"/open","owner",{}),200);
  const inspected=(await result(await call(p+"/milestones","manager",{title:"Roof installation"}),201)).id;
  await result(await call(p+"/milestones/"+inspected,"manager",{status:"done",evidence:"Synthetic installer evidence"}),200);
  await result(await call(p+"/invite","owner",{userId:"outsider",role:"approver"}),409);
  await result(await call(p+"/revoke","owner",{userId:"app1"}),409);
  const snap=await result(await call(f,"owner"),200),roof=snap.budgets.find((x:{label:string})=>x.label==="Roof").id,furniture=snap.budgets.find((x:{label:string})=>x.label==="Furniture").id;
  const rev=p+"/revisions";
  const approveAll=async(r:string)=>{for(const u of ["owner","manager","app1","app2","payer1","payer2","inspector"])await result(await call(rev+"/"+r+"/vote",u,{decision:"approve"}),200);};
  await result(await call(rev,"outsider"),404);
  const capRev=(await result(await call(rev,"owner",{kind:"budget_cap",targetId:roof,cap:13000,reason:"Approved revision"}),201)).id;
  await result(await call(rev+"/"+capRev+"/apply","owner",{}),409);
  await approveAll(capRev);await result(await call(rev+"/"+capRev+"/apply","owner",{}),200);
  assert.equal((await result(await call(f,"owner"),200)).budgets.find((x:{id:string})=>x.id===roof).cap,13000);
  const restore=(await result(await call(rev,"owner",{kind:"budget_cap",targetId:roof,cap:12000,reason:"Return to original cap"}),201)).id;
  await approveAll(restore);await result(await call(rev+"/"+restore+"/apply","owner",{}),200);
  const roleRev=(await result(await call(rev,"owner",{kind:"member_role",targetId:"app1",role:"member",reason:"Would remove necessary approver"}),201)).id;
  await approveAll(roleRev);await result(await call(rev+"/"+roleRev+"/apply","owner",{}),409);
  await result(await call(rev+"/"+roleRev+"/cancel","owner",{}),200);
  const roleChange=(await result(await call(rev,"owner",{kind:"member_role",targetId:"payer2",role:"treasurer",reason:"Appoint consenting treasurer"}),201)).id;
  await approveAll(roleChange);await result(await call(rev+"/"+roleChange+"/apply","owner",{}),200);
  assert.equal((await result(await call(f,"payer2"),200)).role,"treasurer");
  const pledge=(await result(await call(f+"/pledges","payer1",{amount:12000,restriction:roof,requestKey:"pledge-one"}),201)).id;
  assert.equal((await result(await call(f,"owner"),200)).available,0,"Pledge is not available funds");
  const contribution={amount:12000,restriction:roof,ruleId:config.id,requestKey:"roof-one",method:"wallet",confirm:true,pledgeId:pledge};
  await result(await call(f+"/contribute","payer1",contribution),201);
  await result(await call(f+"/contribute","payer1",contribution),200);
  assert.equal(await balance("payer1"),88000);
  await result(await call(f+"/contribute","payer1",{...contribution,amount:11000}),409);
  await result(await call(f+"/contribute","payer2",{...contribution,amount:8000,requestKey:"roof-two",pledgeId:null}),201);
  assert.equal(await balance("payer2"),92000);
  assert.equal((await result(await call(f,"owner"),200)).available,20000);
  const request={purpose:"Buy roofing materials",categoryId:roof,restriction:roof,amount:8000,payee:"supplier",requestType:"supplier",disclosure:"No disclosed relationship",requestKey:"spend-one",milestoneId:inspected,requiresInspection:true};
  await result(await call(f+"/spending","manager",{...request,categoryId:furniture}),400);
  const spend=(await result(await call(f+"/spending","manager",request),201)).id,sp=f+"/spending/"+spend;
  assert.equal((await result(await call(f+"/spending","manager",request),200)).id,spend);
  const vote={decision:"approve",reason:"Independent review",conflictFree:true};
  await result(await call(sp+"/vote","manager",vote),404);
  await result(await call(sp+"/vote","app1",vote),200);
  assert.equal((await result(await call(f,"owner"),200)).committed,0,"First large approval does not reserve");
  await result(await call(sp+"/vote","app2",vote),200);
  let report=await result(await call(f,"owner"),200);assert.equal(report.available,12000);assert.equal(report.committed,8000);
  const tooMuch=(await result(await call(f+"/spending","manager",{...request,amount:5000,requestKey:"spend-too-much"}),201)).id;
  await result(await call(f+"/spending/"+tooMuch+"/vote","app1",vote),200);
  await result(await call(f+"/spending/"+tooMuch+"/vote","app2",vote),409);
  await result(await call(f+"/spending/"+tooMuch+"/cancel","owner",{reason:"Revise budget later"}),200);
  await result(await call(sp+"/dispute","app1",{action:"open",reason:"Review supplier"}),200);
  await result(await call(sp+"/pay","owner",{confirm:true}),409);
  await result(await call(sp+"/dispute","app2",{action:"resolve",reason:"Synthetic verification complete"}),200);
  await result(await call(sp+"/pay","owner",{confirm:true}),409);
  await result(await call(p+"/milestones/"+inspected+"/inspect","inspector",{result:"accepted",evidence:"Independent synthetic inspection"}),201);
  await result(await call(sp+"/pay","owner",{confirm:true}),200);
  await result(await call(sp+"/pay","owner",{confirm:true}),200);
  assert.equal(await balance("supplier"),108000);
  report=await result(await call(f,"owner"),200);assert.equal(report.spent,8000);assert.equal(report.ledger,12000);assert.equal(report.balanced,true);
  const payerReport=await result(await call(f,"payer1"),200);
  assert.equal(payerReport.contributions.length,1);assert.equal(payerReport.spending[0].payee,undefined,"No payee identity leaked to a contributor");
  await result(await call(f+"/prepare-close","owner",{outcome:"completed",reason:"Early close rejected"}),409);
  for(const u of ["app1","app2"])await result(await call(f+"/close-vote",u,{outcome:"completed"}),200);
  await result(await call(f+"/prepare-close","owner",{outcome:"completed",reason:"Synthetic closeout",assetOwner:"Family",maintenance:"Annual check"}),200);
  report=await result(await call(f,"owner"),200);
  assert.equal(report.refunds.length,2);assert.deepEqual(report.refunds.map((x:{amount:number})=>Number(x.amount)).sort((a:number,b:number)=>a-b),[4800,7200]);
  await result(await call(f+"/finish-close","owner",{}),409);
  for(const refund of report.refunds){await result(await call(f+"/refunds/"+refund.id+"/settle","owner",{confirm:true}),200);await result(await call(f+"/refunds/"+refund.id+"/settle","owner",{confirm:true}),200);}
  await result(await call(f+"/finish-close","owner",{}),200);
  report=await result(await call(f,"owner"),200);assert.equal(report.available,0);assert.equal(report.refunded,12000);assert.equal(report.balanced,true);assert.equal(report.ledger,0);assert.equal(await balance("payer1"),95200);assert.equal(await balance("payer2"),96800);
  assert.equal(Number((await db.execute("SELECT SUM(wallet_balance) n FROM users")).rows[0].n),0);
  assert.equal(Number((await db.execute("SELECT SUM(amount) n FROM ledger_entries")).rows[0].n),0);
  // Staged supplier contract: approved quote, exact installment binding, contract-level threshold and sequential payments.
  const stageRoot="/"+(await result(await call("","owner",{title:"Synthetic staged house",objective:"Roof delivery",financeMode:"pooled",complexity:"advanced"}),201)).id, sf=stageRoot+"/finance";
  for(const [u,role] of [["manager","manager"],["app1","approver"],["app2","approver"],["inspector","inspector"],["payer1","member"]]){await result(await call(stageRoot+"/invite","owner",{userId:u,role}),200);await result(await call(stageRoot+"/invite/accept",u,{}),200);}
  const stageRules=(await result(await call(sf+"/rules","owner",{terms:"Synthetic staged supplier agreement",thresholdUgx:5000,disposition:"proportional_return",categories:[{label:"Roof",cap:9000}]}),201)).id;
  for(const u of ["manager","app1","app2","payer1"])await result(await call(sf+"/accept",u,{ruleId:stageRules,confirmed:true}),200);
  await result(await call(sf+"/open","owner",{}),200);
  const stageBudget=(await result(await call(sf,"owner"),200)).budgets[0].id;
  const milestone=(await result(await call(stageRoot+"/milestones","manager",{title:"Install roof"}),201)).id;
  const purchase=(await result(await call(stageRoot+"/procurement","manager",{purpose:"Roof",quantity:2,unit:"sections"}),201)).id;
  const quote=(await result(await call(stageRoot+"/procurement/"+purchase+"/quotes","manager",{supplier:"Synthetic roofer",unitPriceUgx:4000,validUntil:"2099-12-31",terms:"Deposit and balance"}),201)).id;
  await result(await call(stageRoot+"/procurement/"+purchase+"/select","owner",{quoteId:quote,reason:"Fair quote",noConflict:true}),200);
  const contract={procurementId:purchase,payeeId:"supplier",categoryId:stageBudget,restriction:stageBudget,terms:"Deposit and completion",conflictFree:true,installments:[{label:"Deposit",amount:4000},{label:"Final",amount:4000,milestoneId:milestone,requiresInspection:true}]};
  await result(await call(stageRoot+"/contracts","manager",contract),404);
  await result(await call(stageRoot+"/contracts","owner",{...contract,installments:[{label:"Wrong total",amount:1}]}),400);
  const contractId=(await result(await call(stageRoot+"/contracts","owner",contract),201)).id;
  await result(await call(stageRoot+"/contracts/"+contractId+"/cancel","owner",{reason:"No votes yet"}),409);
  await result(await call(sf+"/close-vote","app1",{outcome:"cancelled"}),409);
  const stages=(await result(await call(stageRoot+"/contracts","manager"),200)).stages;
  await result(await call(sf+"/contribute","payer1",{amount:8000,restriction:stageBudget,ruleId:stageRules,requestKey:"staged-funding",method:"wallet",confirm:true}),201);
  const stageSpend=(i:number)=>({purpose:stages[i].label,categoryId:stageBudget,restriction:stageBudget,amount:4000,payee:"supplier",requestType:"supplier",disclosure:"No relationship",requestKey:"stage-"+i,milestoneId:stages[i].milestone_id,requiresInspection:!!stages[i].requires_inspection,installmentId:stages[i].id});
  await result(await call(sf+"/spending","manager",{...stageSpend(0),payee:"outsider"}),409);
  const first=await result(await call(sf+"/spending","manager",stageSpend(0)),201),last=await result(await call(sf+"/spending","manager",stageSpend(1)),201);
  assert.equal(first.requiredApprovals,2);assert.equal(last.requiredApprovals,2,"Installments cannot evade whole contract threshold");
  await result(await call(sf+"/spending","manager",{...stageSpend(0),requestKey:"new-duplicate"}),409);
  for(const stage of [first,last])for(const u of ["app1","app2"])await result(await call(sf+"/spending/"+stage.id+"/vote",u,vote),200);
  await result(await call(stageRoot+"/milestones/"+milestone,"manager",{status:"done",evidence:"Synthetic roof"}),200);
  await result(await call(stageRoot+"/milestones/"+milestone+"/inspect","inspector",{result:"accepted",evidence:"Independent synthetic inspection"}),201);
  await result(await call(sf+"/spending/"+last.id+"/pay","owner",{confirm:true}),409);
  for(const u of ["app1","app2"])await result(await call(stageRoot+"/contracts/"+contractId+"/cancel-vote",u,{reason:"Review cancellation",noConflict:true}),409);
  await result(await call(stageRoot+"/contracts/"+contractId+"/cancel","owner",{reason:"Pending obligations prevent cancellation"}),409);
  await result(await call(sf+"/spending/"+first.id+"/pay","owner",{confirm:true}),200);
  await result(await call(sf+"/spending/"+last.id+"/pay","owner",{confirm:true}),200);
  assert.equal((await result(await call(sf,"owner"),200)).spent,8000);
  assert.equal((await result(await call(stageRoot+"/contracts","payer1"),200)).contracts[0].payee_id,null);
  // Separate mock-provider project, no mobile dispatch/network. Proof inquiry controls availability and duplicate attempts.
  await saveChannelsConfig({projects:{sandboxProviderEnabled:true}});
  const p2="/"+(await result(await call("","owner",{title:"Mock wedding payment",objective:"Venue booking",audience:"private",financeMode:"pooled",template:"events"}),201)).id,f2=p2+"/finance";
  for(const [u,role] of [["app1","approver"],["app2","approver"],["payer1","member"]]){
   await result(await call(p2+"/invite","owner",{userId:u,role}),200);await result(await call(p2+"/invite/accept",u,{}),200);
  }
  const rr=(await result(await call(f2+"/rules","owner",{terms:"Mock mobile-money payment only, synthetic return to Peebee sandbox wallet.",thresholdUgx:1000,disposition:"proportional_return",categories:[{label:"Venue",cap:100000}],allowMockProvider:true}),201)).id;
  for(const u of ["app1","app2","payer1"])await result(await call(f2+"/accept",u,{ruleId:rr,confirmed:true}),200);
  await result(await call(f2+"/open","owner",{}),200);
  const beforeMock=await balance("payer1");
  const providerBody={amount:2000,restriction:"",ruleId:rr,requestKey:"mock-collection-1",method:"mobile_money",msisdn:"+256770000001",confirm:true};
  const external=await result(await call(f2+"/provider-collections","payer1",providerBody),201);
  assert.equal(external.status,"pending");assert.ok(external.provider.endsWith("_mock"));
  assert.equal((await result(await call(f2+"/provider-collections","payer1",providerBody),200)).id,external.id);
  await result(await call(f2+"/provider-collections","payer1",{...providerBody,requestKey:"mock-collection-2"}),409);
  await result(await call(f2+"/contribute","payer1",{amount:2000,restriction:"",ruleId:rr,requestKey:providerBody.requestKey,method:"wallet",confirm:true}),409);
  assert.equal((await result(await call(f2,"owner"),200)).available,0);
  await result(await call(f2+"/close-vote","app1",{outcome:"completed"}),409);
  const adapter=getPaymentAdapter(external.provider)!;
  const check=adapter.checkStatus;
  try{
   adapter.checkStatus=async()=>{throw Error("Synthetic unavailable");};
   assert.equal((await result(await call(f2+"/provider-collections/"+external.id+"/check","payer1",{}),200)).status,"review");
   assert.equal((await result(await call(f2,"owner"),200)).available,0);
   adapter.checkStatus=async ref=>({status:"SUCCEEDED",transactionReference:ref});
   assert.equal((await result(await call(f2+"/provider-collections/"+external.id+"/check","owner",{}),200)).status,"settled");
   assert.equal((await result(await call(f2+"/provider-collections/"+external.id+"/check","payer1",{}),200)).status,"settled");
   const settled=await result(await call(f2,"owner"),200);
   assert.equal(settled.available,2000);assert.equal(settled.balanced,true);assert.equal(await balance("payer1"),beforeMock,"Mock provider collection is not also a wallet debit");
   assert.equal(Number((await db.execute({sql:"SELECT COUNT(*) n FROM clarion_project_finance_journal WHERE project_id=?",args:[p2.slice(1)]})).rows[0].n),1);
   await result(await call(f2+"/contribute","payer1",{amount:2000,restriction:"",ruleId:rr,requestKey:providerBody.requestKey,method:"wallet",confirm:true}),409);
  }finally{adapter.checkStatus=check;}
  await setPlatformEnvironment("live");assert.equal((await call(f,"owner")).status,404);
 }finally{setD1Binding(undefined);resetSchemaCache();invalidateSettingsCache();db.close();}
});
