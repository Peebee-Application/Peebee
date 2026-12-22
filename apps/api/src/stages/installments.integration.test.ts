import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync,readdirSync} from "node:fs";
import {join} from "node:path";
import {createClient,type Client,type InArgs} from "@libsql/client/node";
import {Hono} from "hono";
import {setD1Binding,type D1Database} from "../db/client.js";
import {splitSqlStatements} from "../db/split-sql.js";
import {resetSchemaCache} from "../lib/schema.js";
import {invalidateSettingsCache,setSetting} from "../lib/settings.js";
import {runInPractice} from "../db/practice-context.js";
import {dueMonth,makeTerms,scheduleView} from './installments.js';
import {signToken} from "../auth/jwt.js";
import {stageRoutes,stageAdminRoutes} from "./routes.js";
function bind(client:Client){
 const prepare=(sql:string)=>({sql,args:[] as unknown[],bind(...args:unknown[]){this.args=args;return(this);},async all(){const r=await client.execute({sql,args:this.args as InArgs});return {results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:Number(r.lastInsertRowid??0)}};}});
 setD1Binding({prepare,async batch(statements:ReturnType<typeof prepare>[]){return (await client.batch(statements.map(({sql,args})=>({sql,args:args as InArgs})),"write")).map(r=>({results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:Number(r.lastInsertRowid??0)}}));}} as unknown as D1Database);resetSchemaCache();invalidateSettingsCache();
}
test("Rider installment consent is prospective, immutable, private and reconciled",async()=>{
 process.env.JWT_SECRET="rsla-offline-test-secret";const client=createClient({url:"file::memory:"});
 try{
  const folder=join(process.cwd(),"src/db/migrations");
  for(const file of readdirSync(folder).filter(f=>f.endsWith(".sql")).sort())for(const sql of splitSqlStatements(readFileSync(join(folder,file),"utf8")))await client.execute(sql);
  bind(client);await setSetting("platform_environment","sandbox");
  const people=["prac_chair","prac_treasurer","prac_member","prac_target","prac_wrong_stage","prac_unverified","prac_target2","prac_customer","admin"];
  for(let i=0;i<people.length;i++){
   const id=people[i],role=id==="admin"?"admin":id==="prac_customer"?"customer":"rider";
   await client.execute({sql:"INSERT INTO users(id,phone,name,password_hash,role,admin_role,account_code,phone_verified_at,wallet_balance) VALUES(?,?,?,?,?,?,?,datetime('now'),0)",args:[id,`07721000${i+10}`,id,"x",role,role==="admin"?"super_admin":null,"PB-"+id.replace(/[A-Z_]/gi,"").toUpperCase()+i+"TEST"]});
   if(role==="rider")await client.execute({sql:"INSERT INTO riders(user_id,verified,wallet_balance) VALUES(?,?,100000)",args:[id,id==="prac_unverified"?0:1]});
  }
  await client.execute("UPDATE users SET account_code='PB-TARGET1' WHERE id='prac_target'");
  await client.execute("UPDATE users SET account_code='PB-TARGET2' WHERE id='prac_target2'");
  await client.execute("UPDATE users SET account_code='PB-WRONG1' WHERE id='prac_wrong_stage'");
  await client.execute("UPDATE users SET account_code='PB-UNVERIFY' WHERE id='prac_unverified'");
  await client.execute("INSERT INTO users(id,phone,name,password_hash,role) VALUES('system','0772999999','System','x','customer')");
  const stage="prac_stage_offline_test";
  await client.execute({sql:"INSERT INTO stages(id,name,status,approval_status,rsla_launched_at,group_admin_id) VALUES(?,'Synthetic offline stage','active','approved',datetime('now'),'prac_chair'),('prac_other_stage','Other test stage','active','approved',datetime('now'),NULL)",args:[stage]});
  await client.execute("UPDATE riders SET stage_id='prac_other_stage' WHERE user_id='prac_wrong_stage'");
  await client.execute({sql:"INSERT INTO stage_members(id,stage_id,rider_id,role) VALUES ('o1',?,'prac_member','member'),('o2',?,'prac_chair','chairman'),('o3',?,'prac_treasurer','treasurer')",args:[stage,stage,stage]});
  await client.execute({sql:"INSERT INTO stage_cycles(id,stage_id,start_date,end_date,share_price,interest_rate) VALUES('offline-cycle',?,'2026-01-01','2027-01-01',1000,10)",args:[stage]});

  const app=new Hono().route("/v1",stageRoutes).route("/v1",stageAdminRoutes);
  const tokens=new Map<string,string>();for(const id of people)tokens.set(id,await signToken({sub:id,role:id==="admin"?"admin":id==="prac_customer"?"customer":"rider"}));
  async function call(id:string,path:string,method="GET",body?:unknown){const res=await app.request("/v1"+path,{method,headers:{Authorization:"Bearer "+tokens.get(id),"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body)});const t=await res.text();let v:Record<string,any>;try{v=JSON.parse(t);}catch{assert.fail(`${method} ${path}: ${res.status}: ${t}`);}return {status:res.status,body:v};}
  const n=async(sql:string)=>Number((await client.execute(sql)).rows[0].n);

  const path="/stages/"+stage,kind="/admin/stages/installments/settings";
  await client.execute("UPDATE stage_cycles SET max_loan_duration_months=3 WHERE id='offline-cycle'");
  await client.execute("INSERT INTO stage_loan_approval_workflow(id,cycle_id,role,approvals_required,rejections_required) VALUES('wf1','offline-cycle','chairman',1,1),('wf2','offline-cycle','treasurer',1,1)");
  const off=await call("prac_member",path+"/installments/options");assert.equal(off.body.flags.schedule,false);
  assert.equal((await call("prac_member",path+"/installments/preview","POST",{amount:1000,count:3})).status,403);
  assert.equal((await call("admin",kind,"PUT",{schedule:true,reminders:true})).status,200);
  const contribution=await call("prac_member",path+"/contributions","POST",{shares:5,method:"cash",idempotencyKey:"installment-cash-0001"});assert.equal(contribution.status,200,JSON.stringify(contribution));
  assert.equal((await call("prac_treasurer","/stages/contributions/"+contribution.body.contributionId+"/confirm","POST")).status,200);
  const preview=await call("prac_member",path+"/installments/preview","POST",{amount:1000,count:3});
  assert.equal(preview.status,200,JSON.stringify(preview));assert.deepEqual(preview.body.terms.items,[{month:1,amount:367},{month:2,amount:367},{month:3,amount:366}]);
  const req={amount:1000,numberOfInstallments:3,idempotencyKey:"installment-loan-0001",scheduleConsent:preview.body.consent};
  assert.equal((await call("prac_member",path+"/loans","POST",{...req,amount:1100})).status,409);
  await client.execute({sql:"UPDATE stages SET status='archived' WHERE id=?",args:[stage]});
  assert.equal((await call("prac_member",path+"/loans","POST",req)).status,409);
  await client.execute({sql:"UPDATE stages SET status='active' WHERE id=?",args:[stage]});
  const loan=await call("prac_member",path+"/loans","POST",req);assert.equal(loan.status,200,JSON.stringify(loan));const id=loan.body.loanId;
  assert.equal((await call("prac_member",path+"/loans","POST",req)).body.loanId,id);
  assert.equal((await call("prac_member",path+"/loans","POST",{...req,scheduleConsent:undefined})).status,409);
  assert.equal((await call("prac_member","/stages/loans/"+id+"/vote","POST",{status:"approved"})).status,403);
  assert.equal((await call("prac_chair","/stages/loans/"+id+"/vote","POST",{status:"approved"})).status,200);
  assert.equal((await call("prac_treasurer","/stages/loans/"+id+"/vote","POST",{status:"approved"})).status,200);
  assert.equal((await call("prac_treasurer","/stages/loans/"+id+"/handover","POST")).status,200);
  assert.equal((await call("prac_member","/stages/loans/"+id+"/disbursement-confirm","POST")).status,200);
  const read=(await call("prac_member",path+"/loans")).body.loans[0];assert.equal(read.installmentSchedule.items[0].due,dueMonth(new Date().toISOString(),1));
  assert.equal(read.due_date,dueMonth(new Date().toISOString(),3));assert.equal(read.confirmed_repaid,0);
  await assert.rejects(client.execute({sql:"UPDATE stage_loans SET total_repayment=0 WHERE id=?",args:[id]}));
  await assert.rejects(client.execute({sql:"UPDATE stage_loans SET due_date='2000-01-01' WHERE id=?",args:[id]}));
  const repay=await call("prac_member","/stages/loans/"+id+"/repayments","POST",{amount:400,method:"cash",idempotencyKey:"installment-repay-0001"});assert.equal(repay.status,200,JSON.stringify(repay));
  assert.equal((await call("prac_treasurer","/stages/repayments/"+repay.body.repaymentId+"/confirm","POST")).status,200);
  const updated=(await call("prac_member",path+"/loans")).body.loans[0];assert.equal(updated.installmentSchedule.items[0].remaining,0);assert.equal(updated.installmentSchedule.items[1].remaining,334);
  // Historical repaid loan cannot subtract its repayments from active borrowing.
  await client.execute({sql:"INSERT INTO stage_loans(id,stage_id,cycle_id,member_id,amount,interest_rate,total_repayment,status) VALUES('legacy',?,'offline-cycle','prac_chair',1000,10,1100,'repaid'),('defaulted',?,'offline-cycle','prac_chair',500,10,550,'defaulted')",args:[stage,stage]});
  await client.execute("INSERT INTO stage_repayments(id,loan_id,amount,method,status) VALUES('legacy-pay','legacy',1100,'cash','confirmed'),('default-pay','defaulted',100,'cash','confirmed')");
  const report=await call("prac_member",path+"/reports");assert.equal(report.status,200,JSON.stringify(report));assert.equal(report.body.outstandingLoans,1150);assert.equal(report.body.loanPortfolio.defaultedOutstanding,450);
  const priv=(await call("prac_member",path+"/loans")).body.loans;assert.equal(priv.length,1);assert.equal(priv[0].id,id);
  assert.equal((await call("prac_member",path+"/installments/reminder-preview","PUT",{enabled:true,leadDays:3})).status,200);
  const reminders=await call("prac_member",path+"/installments/reminder-preview");assert.equal(reminders.body.delivery,"none");assert.deepEqual(reminders.body.preview,[]);
  const past=makeTerms({id:"offline-cycle",interest_rate:10,max_loan_duration_months:3},1000,3)!;
  assert.equal(scheduleView(JSON.stringify(past),"2026-01-31",400,"2026-04-01")?.items[1].state,"overdue");
  assert.equal(dueMonth("2026-01-31",1),"2026-02-28");
  assert.equal((await call("admin",kind,"PUT",{schedule:false,reminders:false})).status,200);
  assert.equal((await call("prac_member",path+"/loans","POST",req)).body.loanId,id);
  assert.equal((await call("prac_member",path+"/installments/preview","POST",{amount:200,count:1})).status,403);
  assert.equal((await call("prac_member",path+"/installments/reminder-preview","PUT",{enabled:false,leadDays:3})).status,200);
  assert.equal(await n("SELECT wallet_balance n FROM riders WHERE user_id='prac_member'"),100000);
 }finally{setD1Binding(undefined);resetSchemaCache();invalidateSettingsCache();client.close();}
});
