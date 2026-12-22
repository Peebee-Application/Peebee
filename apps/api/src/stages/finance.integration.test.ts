import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { createClient, type Client, type InArgs } from "@libsql/client/node";
import { Hono } from "hono";
import { signToken } from "../auth/jwt.js";
import { setD1Binding, type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";
import { stageRoutes } from "./routes.js";

function bindDatabase(client:Client) {
  const prepare = (sql:string) => ({sql,args:[] as unknown[],bind(...args:unknown[]){this.args=args;return this;},async all(){
    const result=await client.execute({sql:this.sql,args:this.args as InArgs});
    return {results:result.rows,success:true,meta:{changes:result.rowsAffected,last_row_id:Number(result.lastInsertRowid??0)}};
  }});
  setD1Binding({prepare,async batch(statements:ReturnType<typeof prepare>[]){
    const rs=await client.batch(statements.map(({sql,args})=>({sql,args:args as InArgs})),"write");
    return rs.map(result=>({results:result.rows,success:true,meta:{changes:result.rowsAffected,last_row_id:Number(result.lastInsertRowid??0)}}));
  }} as unknown as D1Database);
  resetSchemaCache();
}
test("RSLA: independent review, current quorum, reserved funds and private records",async()=>{
  process.env.JWT_SECRET="stage-finance-test-secret";
  const client=createClient({url:"file::memory:"});
  try {
    const dir=join(process.cwd(),"src/db/migrations");
    for(const file of readdirSync(dir).filter(f=>f.endsWith(".sql")).sort()) {
      for(const sql of splitSqlStatements(readFileSync(join(dir,file),"utf8"))) await client.execute(sql);
    }
    bindDatabase(client);
    const app=new Hono();
    app.route("/v1",stageRoutes);
    const people=["alice","bob","chair","treasurer","secretary","outsider","system","customer"];
    for(let i=0;i<people.length;i++){
      const id=people[i];
      const role=id==="customer"||id==="system"?"customer":"rider";
      await client.execute({sql:"INSERT INTO users(id,phone,email,name,password_hash,role,wallet_balance) VALUES(?,?,?,?,?,?,?)",args:[id,`07720000${i+10}`,id+"@example.test",id,"x",role,50000]});
      if(role==="rider")await client.execute({sql:"INSERT INTO riders(user_id,verified,wallet_balance) VALUES(?,1,?)",args:[id,44000]});
    }
    await client.execute("INSERT INTO stages(id,name,approval_status,rsla_launched_at,group_admin_id) VALUES('stage','Synthetic Stage','approved',datetime('now'),'chair')");
    await client.execute("INSERT INTO stage_members(id,stage_id,rider_id,role) VALUES ('a','stage','alice','member'),('b','stage','bob','member'),('c','stage','chair','chairman'),('t','stage','treasurer','treasurer'),('s','stage','secretary','secretary')");
    await client.execute("INSERT INTO stage_cycles(id,stage_id,start_date,end_date,interest_rate,loanable_contribution_multiple,share_price) VALUES('cycle','stage','2026-01-01','2027-01-01',10,2,1000)");
    await client.execute("INSERT INTO stage_loan_approval_workflow(id,cycle_id,role,approvals_required,rejections_required) VALUES('wf1','cycle','chairman',1,1),('wf2','cycle','treasurer',1,1)");
    await client.execute("INSERT OR REPLACE INTO settings(key,value) VALUES('vsla_cash_double_check_required','1'),('vsla_contribution_recorder_role','treasurer_only')");
    const tokens=new Map<string,string>();
    for(const id of people.filter(id=>id!=="system"))tokens.set(id,await signToken({sub:id,role:id==="customer"?"customer":"rider",phone:"0772000000"}));
    async function call(who:string,path:string,method="GET",body?:unknown){
      const res=await app.request("/v1"+path,{method,headers:{Authorization:"Bearer "+tokens.get(who),"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body)});
      const raw=await res.text(); let parsed:Record<string,unknown>={};
      try{parsed=JSON.parse(raw);}catch{assert.fail(`${method} ${path}: ${res.status}: ${raw}`);}
      return {status:res.status,body:parsed};
    }
    const amount=async(sql:string)=>Number((await client.execute(sql)).rows[0]?.n);
    assert.equal((await call("customer","/stages/stage/contributions")).status,403);
    assert.equal((await call("outsider","/stages/stage/finance/review")).status,403);
    const create=await call("alice","/stages/stage/contributions","POST",{shares:5,method:"cash",idempotencyKey:"synthetic-request-0001"});
    assert.equal(create.status,200,JSON.stringify(create.body));const ca=String(create.body.contributionId);
    const retried=await call("alice","/stages/stage/contributions","POST",{shares:5,method:"cash",idempotencyKey:"synthetic-request-0001"});
    assert.equal(retried.body.contributionId,ca);assert.equal(retried.body.alreadyRecorded,true);
    assert.equal((await call("alice","/stages/stage/contributions","POST",{shares:7,method:"cash",idempotencyKey:"synthetic-request-0001"})).status,409);
    assert.equal((await call("alice",`/stages/contributions/${ca}/confirm`,"POST")).status,403);
    const first=await call("chair",`/stages/contributions/${ca}/confirm`,"POST");
    assert.equal(first.body.awaitingReview,true,JSON.stringify(first));
    assert.equal((await call("chair",`/stages/contributions/${ca}/confirm`,"POST")).body.awaitingReview,true);
    assert.equal(await amount("SELECT COUNT(*) n FROM stage_transactions"),0);
    // configured Treasurer must participate; a second independent officer alone is insufficient
    assert.equal((await call("secretary",`/stages/contributions/${ca}/confirm`,"POST")).body.awaitingReview,true);
    assert.equal((await call("treasurer",`/stages/contributions/${ca}/confirm`,"POST")).status,200);
    assert.equal((await call("treasurer",`/stages/contributions/${ca}/confirm`,"POST")).status,200);
    assert.equal(await amount("SELECT COUNT(*) n FROM stage_transactions WHERE type='contribution'"),1);
    assert.equal(await amount("SELECT SUM(amount) n FROM stage_transactions"),5000);
    assert.equal((await call("bob","/stages/stage/contributions")).body.contributions instanceof Array,true);
    assert.equal(((await call("bob","/stages/stage/contributions")).body.contributions as unknown[]).length,0);
    // Treasurer's own deposit needs another eligible officer; switch existing recorder policy
    await client.execute("UPDATE settings SET value='any_officer' WHERE key='vsla_contribution_recorder_role'");
    const td=await call("treasurer","/stages/stage/contributions","POST",{shares:2,method:"cash",idempotencyKey:"synthetic-request-0002"});
    const tc=String(td.body.contributionId);
    assert.equal((await call("treasurer",`/stages/contributions/${tc}/confirm`,"POST")).status,403);
    await call("chair",`/stages/contributions/${tc}/confirm`,"POST");await call("secretary",`/stages/contributions/${tc}/confirm`,"POST");
    assert.equal(await amount("SELECT SUM(amount) n FROM stage_transactions"),7000);
    // Unpaid scheduled fine is not funds; cannot authorize unbacked cash.
    await client.execute("INSERT INTO stage_transactions(id,stage_id,cycle_id,type,amount,narrative) VALUES('fine-due','stage','cycle','fine',9000,'Unpaid fine')");
    const over=await call("alice","/stages/stage/loans","POST",{amount:8000,idempotencyKey:"synthetic-loan-00001"});
    assert.equal(over.status,400,JSON.stringify(over));
    const l=await call("alice","/stages/stage/loans","POST",{amount:6000,reason:"Private reason",idempotencyKey:"synthetic-loan-00002"});
    assert.equal(l.status,200,JSON.stringify(l));const lid=String(l.body.loanId);
    assert.equal((await call("alice",`/stages/loans/${lid}/vote`,"POST",{status:"approved"})).status,403);
    assert.equal((await call("bob",`/stages/loans/${lid}/vote`,"POST",{status:"approved"})).status,403);
    assert.equal((await call("chair","/stages/stage/cycles/cycle/workflow","PUT",{workflow:[{role:"chairman",approvalsRequired:2,rejectionsRequired:1}]})).status,409);
    assert.equal((await call("chair","/stages/stage/cycles/cycle","PUT",{sharePrice:2})).status,409);
    assert.equal((await call("chair",`/stages/loans/${lid}/vote`,"POST",{status:"approved"})).status,200);
    await client.execute("UPDATE stage_members SET status='left' WHERE rider_id='chair' AND stage_id='stage'");
    assert.equal((await call("treasurer",`/stages/loans/${lid}/vote`,"POST",{status:"approved"})).status,200);
    assert.equal((await client.execute("SELECT status FROM stage_loans WHERE id='"+lid+"'")).rows[0].status,"pending");
    await client.execute("UPDATE stage_members SET status='active' WHERE rider_id='chair' AND stage_id='stage'");
    assert.equal((await call("chair",`/stages/loans/${lid}/vote`,"POST",{status:"approved"})).status,200);
    assert.equal((await client.execute("SELECT status FROM stage_loans WHERE id='"+lid+"'")).rows[0].status,"approved");
    assert.equal((await call("treasurer","/stages/stage/loans","POST",{amount:2000})).status,400,"approved commitments reserve available funds");
    assert.equal(((await call("bob","/stages/stage/loans")).body.loans as unknown[]).length,0);
    assert.equal((await call("alice",`/stages/loans/${lid}/disbursement-confirm`,"POST")).status,409);
    assert.equal((await call("alice",`/stages/loans/${lid}/handover`,"POST")).status,403);
    assert.equal((await call("treasurer",`/stages/loans/${lid}/handover`,"POST")).status,200);
    assert.equal((await call("alice",`/stages/loans/${lid}/disbursement-confirm`,"POST")).status,200);
    assert.equal((await call("alice",`/stages/loans/${lid}/disbursement-confirm`,"POST")).status,200);
    assert.equal(await amount("SELECT COUNT(*) n FROM stage_transactions WHERE type='loan_disbursement'"),1);
    const repayment=await call("alice",`/stages/loans/${lid}/repayments`,"POST",{amount:6600,method:"cash",idempotencyKey:"synthetic-repay-001"});
    assert.equal(repayment.status,200,JSON.stringify(repayment));const rid=String(repayment.body.repaymentId);
    assert.equal((await call("alice",`/stages/loans/${lid}/repayments`,"POST",{amount:6600,method:"cash",idempotencyKey:"synthetic-repay-001"})).body.repaymentId,rid);
    assert.equal((await call("alice",`/stages/loans/${lid}/repayments`,"POST",{amount:1,method:"cash"})).status,409);
    assert.equal((await call("chair",`/stages/repayments/${rid}/confirm`,"POST")).body.awaitingReview,true);
    assert.equal((await call("treasurer",`/stages/repayments/${rid}/confirm`,"POST")).status,200);
    assert.equal((await client.execute("SELECT status FROM stage_loans WHERE id='"+lid+"'")).rows[0].status,"repaid");
    assert.equal(await amount("SELECT COUNT(*) n FROM stage_transactions WHERE type='repayment'"),1);
    assert.equal((await call("chair","/stages/stage/transactions","POST",{type:"contribution",amount:50000,narrative:"Fake positive"})).status,409);
    const adjustment=await call("chair","/stages/stage/transactions","POST",{type:"expense",amount:-1000,narrative:"Actual paper and stationery"});
    assert.equal(adjustment.status,200,JSON.stringify(adjustment));const adj=String(adjustment.body.transactionId);
    assert.equal(adjustment.body.awaitingReview,true);
    assert.equal(await amount("SELECT COUNT(*) n FROM stage_transactions WHERE type='expense'"),0);
    assert.equal((await call("chair",`/stages/stage/finance/adjustments/${adj}/decision`,"POST",{approve:true})).status,403);
    assert.equal((await call("treasurer",`/stages/stage/finance/adjustments/${adj}/decision`,"POST",{approve:true})).status,200);
    assert.equal(await amount("SELECT COUNT(*) n FROM stage_transactions WHERE type='expense'"),1);
    assert.equal(await amount("SELECT wallet_balance n FROM riders WHERE user_id='alice'"),44000);
    assert.equal(await amount("SELECT wallet_balance n FROM users WHERE id='alice'"),50000);
    const detail=await call("bob","/stages/stage");
    assert.equal(detail.body.pot,6600,"7000 - 6000 + 6600 - 1000; unpaid fine is excluded");
    const messages=await call("bob","/stages/stage/messages");
    assert(!JSON.stringify(messages.body).includes("Private reason"));
    assert(!JSON.stringify(messages.body).includes("UGX"));
    await client.execute("UPDATE stage_members SET status='left' WHERE rider_id='alice' AND stage_id='stage'");
    assert.equal((await call("alice","/stages/stage")).status,403);
    const history=await call("alice","/stages/finance/history");
    assert.equal(history.status,200);
    assert.equal((history.body.contributions as unknown[]).length,1);
    assert.equal((history.body.loans as unknown[]).length,1);
    assert.equal((history.body.repayments as unknown[]).length,1);
    assert(!JSON.stringify(history.body).includes("Synthetic Treasurer"));

  } finally {setD1Binding(undefined); resetSchemaCache();client.close();}
});
