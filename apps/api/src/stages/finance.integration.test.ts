import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { createClient, type Client, type InArgs } from "@libsql/client/node";
import { Hono } from "hono";
import bcrypt from "bcryptjs";
import { signToken } from "../auth/jwt.js";
import { setD1Binding, type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { runInPractice } from "../db/practice-context.js";
import { setPlatformEnvironment,setVslaSettings } from "../lib/settings.js";
import { resetSchemaCache } from "../lib/schema.js";
import { saccoCheckoutAdmin } from "../sacco-checkout/admin.js";
import { stageRoutes } from "./routes.js";
import { sweepElectionSessions, sweepStageEscalations, sweepStageFines } from "./escalation.js";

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
for(const upgrade of [false,true])test("RSLA: independent review, current quorum, reserved funds and private records ("+(upgrade?"upgrade existing stage":"fresh schema")+")",async()=>{
  process.env.JWT_SECRET="stage-finance-test-secret";
  const client=createClient({url:"file::memory:"});
  try {
    const dir=join(process.cwd(),"src/db/migrations");
    for(const file of readdirSync(dir).filter(f=>f.endsWith(".sql")&&(!upgrade||!f.startsWith("0337_"))).sort()) {
      for(const sql of splitSqlStatements(readFileSync(join(dir,file),"utf8"))) await client.execute(sql);
    }
    bindDatabase(client);
    const app=upgrade?(await import("../app.js")).default:new Hono().route("/v1",stageRoutes).route("/v1",saccoCheckoutAdmin);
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
    const password="isolated-regression-only";
    const login=async(id:string,role:"customer"|"rider"|"admin",email=id+"@example.test")=>{
      if(!upgrade)return signToken({sub:id,role,phone:"0772000000"});
      await client.execute({sql:"UPDATE users SET email=?,password_hash=? WHERE id=?",args:[email,await bcrypt.hash(password,4),id]});
      const res=await app.request("/v1/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({identifier:email,password,role})});
      assert.equal(res.status,200,await res.clone().text());return String((await res.json()).token);
    };
    for(const id of people.filter(id=>id!=="system"))tokens.set(id,await login(id,id==="customer"?"customer":"rider"));
    async function call(who:string,path:string,method="GET",body?:unknown){
      const res=await app.request("/v1"+path,{method,headers:{Authorization:"Bearer "+tokens.get(who),"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body)});
      const raw=await res.text(); let parsed:Record<string,unknown>={};
      try{parsed=JSON.parse(raw);}catch{assert.fail(`${method} ${path}: ${res.status}: ${raw}`);}
      return {status:res.status,body:parsed};
    }
    const amount=async(sql:string)=>Number((await client.execute(sql)).rows[0]?.n);
    assert.equal((await call("customer","/stages/stage/contributions")).status,403);
    assert.equal((await call("outsider","/stages/stage/finance/review")).status,403);
    assert.equal((await runInPractice(()=>call("alice","/stages/stage/contributions","POST",{shares:1,method:"cash"}))).status,403);
    assert.equal(await amount("SELECT COUNT(*) n FROM stage_contributions"),0);
    await client.execute("INSERT INTO users(id,phone,name,password_hash,role) VALUES('prac_buyer','0772999901','Synthetic Rider','x','rider')");
    await client.execute("INSERT INTO riders(user_id,verified) VALUES('prac_buyer',1)");
    await client.execute("INSERT INTO stages(id,name,approval_status,rsla_launched_at) VALUES('prac_stage_finance','Demo Stage','approved',datetime('now'))");
    await client.execute("INSERT INTO stage_members(id,stage_id,rider_id,role) VALUES('demo_member','prac_stage_finance','prac_buyer','member')");
    await client.execute("INSERT INTO stage_cycles(id,stage_id,start_date,end_date,share_price) VALUES('demo_cycle','prac_stage_finance','2026-01-01','2027-01-01',1000)");
    tokens.set("prac_buyer",await login("prac_buyer","rider"));
    assert.equal((await runInPractice(()=>call("prac_buyer","/stages/stage/join","POST"))).status,403);
    assert.equal((await runInPractice(()=>call("prac_buyer","/stages/prac_stage_finance/contributions","POST",{shares:1,method:"cash"}))).status,200);
    assert.equal((await call("prac_buyer","/stages/prac_stage_finance")).status,403);
    assert.equal((await call("alice","/stages/prac_stage_finance")).status,403);
    // Actual Sandbox policy: external MoMo is an unverified outside-app record,
    // not a digital wallet payment. Pausing new contributions preserves replay.
    await client.execute("INSERT INTO users(id,email,name,password_hash,role,admin_role) VALUES('sacco-policy-admin','sacco-admin@example.test','Synthetic Admin','x','admin','super_admin')");
    tokens.set("sacco-policy-admin",await login("sacco-policy-admin","admin","sacco-admin@example.test"));
    await setPlatformEnvironment("sandbox");
    const settingsPath="/admin/sacco-checkout/stage";
    if(upgrade){
      assert.equal((await call("sacco-policy-admin",settingsPath)).body.ready,false);
      const prior=await amount("SELECT COUNT(*) n FROM stage_contributions");
      for(const sql of splitSqlStatements(readFileSync(join(dir,"0337_sacco_checkout_policy.sql"),"utf8")))await client.execute(sql);
      assert.equal(await amount("SELECT COUNT(*) n FROM stage_contributions"),prior);
      assert.equal(await amount("SELECT COUNT(*) n FROM stage_transactions"),0);
      assert.equal((await call("sacco-policy-admin",settingsPath)).body.ready,true);
    }
    assert.equal((await call("sacco-policy-admin",settingsPath,"PUT",{scopeId:"stage",mode:"cash"})).status,404);
    assert.equal((await call("sacco-policy-admin",settingsPath,"PUT",{scopeId:"*",mode:"digital"})).status,409);
    assert.equal((await call("sacco-policy-admin",settingsPath,"PUT",{scopeId:"*",mode:"cash"})).status,200);
    const stagePolicy=(await call("prac_buyer","/stages/prac_stage_finance")).body.checkoutPolicy as {mode:string;version:string};
    assert.equal(stagePolicy.mode,"cash");
    const contributionPath="/stages/prac_stage_finance/contributions";
    const request={shares:2,method:"momo",idempotencyKey:"external-momo-policy-test"};
    assert.equal((await call("prac_buyer",contributionPath,"POST",request)).status,409);
    const acceptedRequest={...request,policyVersion:stagePolicy.version};
    const external=await call("prac_buyer",contributionPath,"POST",acceptedRequest);
    assert.equal(external.status,200,JSON.stringify(external));
    const recorded=await client.execute({sql:"SELECT status,method FROM stage_contributions WHERE id=?",args:[String(external.body.contributionId)]});
    assert.equal(recorded.rows[0].status,"pending");assert.equal(recorded.rows[0].method,"momo");
    assert.equal(await amount("SELECT COUNT(*) n FROM stage_transactions"),0);
    assert.equal(await amount("SELECT COUNT(*) n FROM sacco_checkout_acceptances WHERE product='stage'"),1);
    assert.equal((await call("sacco-policy-admin",settingsPath,"PUT",{scopeId:"cycle:demo_cycle",mode:"off"})).status,200);
    assert.equal((await call("prac_buyer",contributionPath,"POST",{...acceptedRequest,idempotencyKey:"new-after-pause"})).status,403);
    const replayExternal=await call("prac_buyer",contributionPath,"POST",acceptedRequest);
    assert.equal(replayExternal.body.contributionId,external.body.contributionId);
    await setPlatformEnvironment("live");



    await client.execute("INSERT INTO stages(id,name,approval_status) VALUES ('other','Other Stage','approved'),('archived','Archived Stage','approved')");
    await client.execute("UPDATE stages SET status='archived' WHERE id='archived'");
    await client.execute("UPDATE riders SET verified=0 WHERE user_id='outsider'");
    assert.equal((await call("outsider","/stages/other/join","POST")).status,409);
    assert.equal((await call("chair","/stages/stage/invite","POST",{phone:"0772000015"})).status,409);
    await client.execute("UPDATE riders SET verified=1 WHERE user_id='outsider'");
    assert.equal((await call("outsider","/stages/archived/join","POST")).status,409);
    assert.equal((await call("outsider","/stages/other/join","POST")).status,200);
    assert.equal((await call("outsider","/stages/other/join","POST")).status,200);
    assert.equal((await call("outsider","/stages/stage/join","POST")).status,409);
    assert.equal(await amount("SELECT COUNT(*) n FROM stage_members WHERE rider_id='outsider'"),1);
    assert.equal((await client.execute("SELECT stage_id FROM riders WHERE user_id='outsider'")).rows[0]?.stage_id,"other");
    assert.equal((await call("outsider","/stages/stage/finance/review")).status,403);

    await client.execute("INSERT INTO stage_election_sessions(id,stage_id,roles,status,nomination_deadline,voting_deadline) VALUES ('session','stage','[]','voting','2020-01-01','2020-01-02')");
    await client.execute("INSERT INTO stage_officer_elections(id,stage_id,role,session_id) VALUES ('mobilizer','stage','mobilizer','session'),('treasury','stage','treasurer','session')");
    await client.execute("INSERT INTO stage_officer_nominations(id,election_id,candidate_rider_id,nominated_by) VALUES ('n1','mobilizer','alice','alice'),('n2','mobilizer','outsider','outsider'),('n3','treasury','bob','bob')");
    await client.execute("INSERT INTO stage_officer_votes(id,election_id,candidate_rider_id,voter_rider_id) VALUES ('v1','mobilizer','alice','bob'),('v2','mobilizer','outsider','chair'),('v3','mobilizer','outsider','treasurer'),('v4','treasury','bob','outsider')");
    assert.deepEqual(await sweepElectionSessions(),{closed:1});
    assert.deepEqual(await sweepElectionSessions(),{closed:0});
    assert.equal((await client.execute("SELECT winner_rider_id FROM stage_officer_elections WHERE id='mobilizer'")).rows[0]?.winner_rider_id,"alice");
    assert.equal((await client.execute("SELECT winner_rider_id FROM stage_officer_elections WHERE id='treasury'")).rows[0]?.winner_rider_id,null);
    assert.equal(await amount("SELECT COUNT(*) n FROM stage_members WHERE stage_id='stage' AND rider_id='outsider'"),0);
    assert.equal(await amount("SELECT COUNT(*) n FROM stage_members WHERE role='mobilizer' AND rider_id='alice'"),1);
    await client.execute("UPDATE stage_members SET role='member' WHERE rider_id='alice'");
    assert.deepEqual(await sweepStageEscalations(),{escalated:0});
    assert.deepEqual(await sweepStageFines(),{applied:0});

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
    // Legacy unmatched positive entries cannot pass a verified closeout.
    const legacy=await call("chair","/stages/stage/finance/closeout");
    assert.equal(legacy.status,200,JSON.stringify(legacy));
    assert.match(JSON.stringify(legacy.body.preview),/Historical journal references/);
    assert.equal((await call("chair","/stages/stage/finance/closeout","POST")).status,409);

    // Fresh stage: exact proportional share-out, stale snapshot refusal,
    // no new commitments while settling, former rider's private receipt,
    // and cycle closure only after every actual handover is acknowledged.
    await client.execute("INSERT INTO stages(id,name,approval_status,rsla_launched_at,group_admin_id) VALUES('stage2','Synthetic Clean Stage','approved',datetime('now'),'chair')");
    await client.execute("INSERT INTO stage_members(id,stage_id,rider_id,role) VALUES ('a2','stage2','alice','member'),('b2','stage2','bob','member'),('c2','stage2','chair','chairman'),('t2','stage2','treasurer','treasurer')");
    await client.execute("INSERT INTO stage_cycles(id,stage_id,start_date,end_date,share_price) VALUES('cycle2','stage2','2026-01-01','2026-12-31',1000)");
    const first2=await call("alice","/stages/stage2/contributions","POST",{shares:3,method:"cash"});
    const second2=await call("bob","/stages/stage2/contributions","POST",{shares:2,method:"cash"});
    for(const record of [first2.body.contributionId,second2.body.contributionId]){
      assert.equal((await call("chair",`/stages/contributions/${record}/confirm`,"POST")).body.awaitingReview,true);
      assert.equal((await call("treasurer",`/stages/contributions/${record}/confirm`,"POST")).status,200);
    }
    const e2=await call("chair","/stages/stage2/transactions","POST",{type:"expense",amount:-1,narrative:"Actual shilling adjustment"});
    assert.equal((await call("treasurer",`/stages/stage2/finance/adjustments/${e2.body.transactionId}/decision`,"POST",{approve:true})).status,200);
    const view2=await call("chair","/stages/stage2/finance/closeout");
    assert.equal(view2.status,200,JSON.stringify(view2));
    assert.equal((view2.body.preview as {verifiedBalance:number}).verifiedBalance,4999);
    const p1=await call("chair","/stages/stage2/finance/closeout","POST");
    assert.equal(p1.status,201,JSON.stringify(p1));
    assert.equal((await call("chair",`/stages/stage2/finance/closeout/${p1.body.id}/decision`,"POST",{approve:true})).status,403);
    const pending=await call("bob","/stages/stage2/contributions","POST",{shares:1,method:"cash"});
    assert.equal((await call("treasurer",`/stages/stage2/finance/closeout/${p1.body.id}/decision`,"POST",{approve:true})).status,409);
    assert.equal((await call("bob",`/stages/contributions/${pending.body.contributionId}/cancel`,"POST")).status,200);
    assert.equal((await call("chair",`/stages/stage2/finance/closeout/${p1.body.id}/decision`,"POST",{approve:false})).status,200);
    const p2=await call("chair","/stages/stage2/finance/closeout","POST");
    assert.equal(p2.status,201,JSON.stringify(p2));
    const cid=String(p2.body.id);
    assert.equal((await call("treasurer",`/stages/stage2/finance/closeout/${cid}/decision`,"POST",{approve:true})).status,200);
    assert.equal((await call("alice","/stages/stage2/contributions","POST",{shares:1,method:"cash"})).status,409);
    assert.equal((await client.execute("SELECT status FROM stage_cycles WHERE id='cycle2'")).rows[0].status,"active");
    const plan2=await call("chair","/stages/stage2/finance/closeout");
    const lines=plan2.body.lines as {id:string;member_id:string;amount:number;status:string}[];
    assert.equal(lines.length,2);
    const a2=lines.find(l=>l.member_id==="alice")!,b2=lines.find(l=>l.member_id==="bob")!;
    assert.equal(a2.amount,2999);assert.equal(b2.amount,2000);
    assert.equal((await call("alice",`/stages/stage2/finance/closeout/${cid}/lines/${a2.id}/receipt`,"POST")).status,409);
    assert.equal((await call("alice",`/stages/stage2/finance/closeout/${cid}/lines/${a2.id}/handover`,"POST")).status,403);
    assert.equal((await call("chair",`/stages/stage2/finance/closeout/${cid}/lines/${a2.id}/handover`,"POST")).status,200);
    await client.execute("UPDATE stage_members SET status='left' WHERE rider_id='alice' AND stage_id='stage2'");
    const former=await call("alice","/stages/stage2/finance/closeout");
    assert.equal(former.status,200);assert.equal((former.body.lines as unknown[]).length,1);
    assert.equal((former.body.closeout as {amount:number|null}).amount,null);
    assert.equal((await call("alice",`/stages/stage2/finance/closeout/${cid}/lines/${a2.id}/receipt`,"POST")).status,200);
    assert.equal((await call("alice",`/stages/stage2/finance/closeout/${cid}/lines/${a2.id}/receipt`,"POST")).status,200);
    assert.equal((await client.execute("SELECT status FROM stage_cycles WHERE id='cycle2'")).rows[0].status,"active");
    assert.equal((await call("treasurer",`/stages/stage2/finance/closeout/${cid}/lines/${b2.id}/handover`,"POST")).status,200);
    assert.equal((await call("bob",`/stages/stage2/finance/closeout/${cid}/lines/${b2.id}/receipt`,"POST")).status,200);
    assert.equal((await client.execute("SELECT status FROM stage_cycles WHERE id='cycle2'")).rows[0].status,"closed");
    assert.equal(await amount("SELECT COUNT(*) n FROM stage_share_outs WHERE cycle_id='cycle2'"),2);
    assert.equal(await amount("SELECT SUM(amount) n FROM stage_transactions WHERE cycle_id='cycle2'"),0);
    assert.equal(await amount("SELECT wallet_balance n FROM riders WHERE user_id='alice'"),44000);
    // Use a separate stage so scheduled assessments cannot change the closeout assertions.
    await client.execute("INSERT INTO stage_cycles(id,stage_id,start_date,end_date,share_price) VALUES('overdue-cycle','other','2020-01-01','2030-01-01',1000)");
    await client.execute("INSERT INTO stage_loans(id,stage_id,cycle_id,member_id,amount,interest_rate,total_repayment,status,due_date) VALUES ('overdue-loan','other','overdue-cycle','outsider',1000,0,1000,'disbursed','2020-01-01')");
    await client.execute("INSERT INTO stage_fine_types(id,cycle_id,name,schedule,amount) VALUES ('fine-rule','overdue-cycle','Overdue','flat',100)");
    await client.execute("INSERT INTO stage_contributions(id,stage_id,cycle_id,member_id,amount,shares,method,created_at) VALUES ('old-claim','other','overdue-cycle','outsider',1000,1,'cash','2020-01-01')");
    assert.deepEqual(await sweepStageFines(),{applied:0});
    assert.deepEqual(await sweepStageEscalations(),{escalated:0});
    await setVslaSettings({scheduledFinesEnabled:true});
    const assessments=await Promise.all([sweepStageFines(),sweepStageFines()]);
    assert.equal(assessments.reduce((n,result)=>n+result.applied,0),1);
    assert.equal(await amount("SELECT COUNT(*) n FROM stage_transactions WHERE related_id='overdue-loan' AND type='fine'"),1);
    assert.deepEqual(await sweepStageEscalations(),{escalated:0});
    await setVslaSettings({cashRemindersEnabled:true,scheduledFinesEnabled:false});
    assert.equal((await sweepStageEscalations()).escalated,1);
    assert.equal((await sweepStageEscalations()).escalated,0);
    assert.equal(await amount("SELECT COUNT(*) n FROM stage_messages WHERE stage_id='other' AND system_event_type IN ('fine_applied','intent_overdue')"),0);



  } finally {setD1Binding(undefined); resetSchemaCache();client.close();}
});
