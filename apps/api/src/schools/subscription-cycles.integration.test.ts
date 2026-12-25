import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import {join} from "node:path";
import {createClient,type Client,type InArgs} from "@libsql/client/node";
import app from "../app.js";
import {signToken} from "../auth/jwt.js";
import {setD1Binding,type D1Database} from "../db/client.js";
import {splitSqlStatements} from "../db/split-sql.js";
import {resetSchemaCache} from "../lib/schema.js";
import {invalidateSettingsCache,setPlatformEnvironment} from "../lib/settings.js";

process.env.JWT_SECRET="synthetic-school-cycle-only";
function bind(client:Client){
 const prepare=(sql:string)=>({sql,args:[] as unknown[],bind(...args:unknown[]){this.args=args;return this;},async all(){const r=await client.execute({sql:this.sql,args:this.args as InArgs});return {results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:Number(r.lastInsertRowid??0)}};}});
 setD1Binding({prepare,async batch(st:{sql:string;args:InArgs}[]){return (await client.batch(st,"write")).map(r=>({results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:Number(r.lastInsertRowid??0)}}));}} as unknown as D1Database);
}
test("school-specific forecasts and explicit atomic sandbox wallet settlement, distinct roster, no tuition/entitlement, retries, trials, cancellation and owner replacement",async()=>{
 const client=createClient({url:"file::memory:"}),dir=join(process.cwd(),"src/db/migrations");
 for(const f of readdirSync(dir).filter(x=>x.endsWith(".sql")&&!x.startsWith("0347_")&&!x.startsWith("0348_")).sort()){
  if(f.startsWith("0305_")||f.startsWith("0318_"))continue;
  for(const sql of splitSqlStatements(readFileSync(join(dir,f),"utf8")))await client.execute(sql);
 }
 bind(client);resetSchemaCache();invalidateSettingsCache();await setPlatformEnvironment("sandbox");
 const tokens:Record<string,string>={};
 for(const [id,role,adminRole,n] of [["admin","admin","super_admin",1],["owner","customer",null,2],["other","customer",null,3]] as const){
  await client.execute({sql:"INSERT INTO users(id,phone,name,password_hash,role,admin_role) VALUES(?,?,?,?,?,?)",args:[id,"+25677000006"+n,id,"synthetic",role,adminRole]});
  tokens[id]=await signToken({sub:id,role});
 }
 await client.execute("INSERT INTO edu_schools(id,owner_id,name,slug,kind,streams) VALUES('s','owner','Fictional School','fictional','school','sprouts,academy'),('other_s','other','Other School','other','school','academy')");
 const root="/schools/s/subscription",base=root+"/cycles",admin="/admin/school-subscriptions",ad="/schools/s/admissions";
 async function call(path:string,who:string,body?:unknown,method=body===undefined?"GET":"POST"){
  const r=await app.request("/v1"+path,{method,headers:{"Content-Type":"application/json","Authorization":"Bearer "+tokens[who]},...(body===undefined?{}:{body:JSON.stringify(body)})});
  return {status:r.status,json:await r.json() as Record<string,any>};
 }
 const countFinancial=async()=>Promise.all(["edu_fee_invoices","edu_fee_payments","edu_enrollments","edu_subscriptions","wallet_ledger"].map(async table=>Number((await client.execute("SELECT COUNT(*) AS n FROM "+table)).rows[0].n)));
 const before=await countFinancial();
 assert.equal((await call(base,"owner")).json.ready,false,"pre-migration must remain inert");
 for(const sql of splitSqlStatements(readFileSync(join(dir,"0305_school_subscription_cycle_previews.sql"),"utf8")))await client.execute(sql);
 resetSchemaCache();
 const plan={id:"school",name:"Flexible institution",stages:["sprouts","academy"],deliveryModels:["physical","rotating_hybrid"],mode:"hybrid",periodDays:30,trialDays:0,graceDays:7,baseUgx:30000,perStudentUgx:1000,includedStudents:1,minimumUgx:0,maximumUgx:50000,maxStudents:10,enabled:true};
 const policy={revision:0,enabled:true,allowSchoolOverrides:true,plans:[plan]};
 const v=await call(admin+"/policy","admin",policy,"PUT");assert.equal(v.status,200);
 const profile={revision:0,countryCode:"UG",campusLabel:"Fictional campus",stages:["sprouts","academy"],deliveryModels:["physical","rotating_hybrid"],enrolmentLimit:10,status:"pilot_approved"};
 assert.equal((await call("/admin/school-admissions/s/readiness","admin",profile,"PUT")).status,200);
 const offerRequest={schoolId:"s",policyRevision:1,expectedOfferRevision:0,planId:"school",stage:"sprouts",deliveryModel:"rotating_hybrid",estimatedStudents:5};
 const proposal=await call(admin+"/offers","admin",offerRequest);assert.equal(proposal.status,201,JSON.stringify(proposal.json));const offerId=proposal.json.offer.id;
 const start={offerId,offerRevision:1,previewOnly:true};
 assert.equal((await call(base+"/start","owner",start)).status,409);
 assert.equal((await call(root+"/"+offerId+"/accept","owner",{})).status,200);
 assert.equal((await call(base,"other")).status,404);
 assert.equal((await call(base+"/start","other",start)).status,404);
 assert.equal((await call(base+"/start","owner",{...start,previewOnly:false})).status,400);
 const started=await call(base+"/start","owner",start);assert.equal(started.status,201,JSON.stringify(started.json));const cid=started.json.id;
 assert.equal((await call(base+"/start","owner",start)).json.id,cid);
 const cpath=base+"/"+cid;
 async function enrol(ref:string,term:string,stage="sprouts",deliveryModel="rotating_hybrid"){
  const a=await call(ad,"owner",{learnerRef:ref,termLabel:term,stage,deliveryModel});assert.equal(a.status,201,JSON.stringify(a.json));
  const moved=await call(ad+"/"+a.json.admission.id+"/transition","owner",{status:"enrolled",revision:1});assert.equal(moved.status,200,JSON.stringify(moved.json));return a.json.admission.id;
 }
 await enrol("DEMO-A","Fictional February 1 opening");await enrol("DEMO-A","Fictional February 15 intake");
 const withdrawing=await enrol("DEMO-B","Fictional February 1 opening","academy","physical");
 // Identical reference in a different institution is billable only there.
 await client.execute("INSERT INTO school_pilot_profiles(school_id,environment,revision,country_code,campus_label,stages,delivery_models,enrolment_limit,status,reviewed_by) VALUES('other_s','sandbox',1,'UG','Other','academy','physical',10,'pilot_approved','admin')");
 await client.execute("INSERT INTO school_academic_admissions(id,school_id,environment,learner_ref,stage,delivery_model,term_label,status,actor_id) VALUES('cross','other_s','sandbox','DEMO-A','academy','physical','Fictional opening','enrolled','other')");
 assert.equal((await call(base,"owner")).json.rosterStudents,2,"distinct across academic stages and terms");
 const quoteRequest={revision:1,cycleNumber:1,expectedRoster:2};
 assert.equal((await call(cpath+"/quote","owner",{...quoteRequest,expectedRoster:3})).status,409);
 const q=await call(cpath+"/quote","owner",quoteRequest);assert.equal(q.status,201,JSON.stringify(q.json));const qid=q.json.id;
 assert.equal((await call(cpath+"/quote","owner",quoteRequest)).json.id,qid);
 let current=(await call(base,"owner")).json;
 assert.equal(current.cycles[0].estimate.totalUgx,31000);
 assert.equal(current.cycles[0].estimate.studentCount,2);
 assert.equal(current.cycles[0].status,"quoted");
 assert.equal(current.contracts[0].plan.baseUgx,30000);
 const dates=await client.execute({sql:"SELECT CAST(julianday(period_end)-julianday(period_start) AS INTEGER) AS d,CAST(julianday(grace_until)-julianday(period_end) AS INTEGER) AS g FROM school_subscription_cycle_previews WHERE id=?",args:[qid]});
 assert.equal(Number(dates.rows[0].d),30);assert.equal(Number(dates.rows[0].g),7);
 // Roster and admin terms change after a quote; exact accepted cycle remains immutable.
 await enrol("DEMO-C","Fictional February 22 intake","academy","physical");
 const modified=await call(admin+"/policy","admin",{...v.json.policy,plans:[{...plan,baseUgx:45000,trialDays:14}]},"PUT");
 assert.equal(modified.status,200);
 current=(await call(base,"owner")).json;assert.equal(current.rosterStudents,3);assert.equal(current.cycles[0].estimate.totalUgx,31000);
 assert.equal((await call(cpath+"/acknowledge","other",{cycleId:qid,cycleRevision:1,contractRevision:1,previewOnly:true})).status,404);
 const ack={cycleId:qid,cycleRevision:1,contractRevision:1,previewOnly:true};
 assert.equal((await call(cpath+"/acknowledge","owner",ack)).status,200);
 assert.equal((await call(cpath+"/acknowledge","owner",ack)).status,200);
 current=(await call(base,"owner")).json;assert.equal(current.contracts[0].nextCycle,2);assert.equal(current.contracts[0].revision,2);
 assert.equal(current.cycles[0].status,"acknowledged");
 const pay={cycleId:qid,cycleRevision:2,expectedAmountUgx:31000,confirmSandboxWallet:true};
 assert.equal((await call(cpath+"/settle","owner",pay)).status,409,"missing settlement migration fails closed");
 for(const sql of splitSqlStatements(readFileSync(join(dir,"0318_school_subscription_sandbox_settlement.sql"),"utf8")))await client.execute(sql);
 resetSchemaCache();
 assert.equal((await call(base,"owner")).json.settlementEnabled,false);
 assert.equal((await call(cpath+"/settle","owner",pay)).status,409,"separate Admin switch defaults off");
 const enabled=await call(admin+"/policy","admin",{...modified.json.policy,allowSandboxSettlement:true},"PUT");assert.equal(enabled.status,200);
 assert.equal((await call(cpath+"/settle","other",pay)).status,404);
 assert.equal((await call(cpath+"/settle","admin",pay)).status,404);
 assert.equal((await call(cpath+"/settle","owner",{...pay,confirmSandboxWallet:false})).status,400);
 assert.equal((await call(cpath+"/settle","owner",{...pay,expectedAmountUgx:1})).status,409);
 await client.execute("INSERT OR IGNORE INTO personal_wallets(user_id,activated_by) VALUES('owner','owner')");
 await client.execute("UPDATE users SET wallet_balance=123456,wallet_balance_sandbox=1000 WHERE id='owner'");
 assert.equal((await call(cpath+"/settle","owner",pay)).status,409,"insufficient balance rolls back receipt");
 assert.equal(Number((await client.execute("SELECT COUNT(*) n FROM school_subscription_sandbox_settlements")).rows[0].n),0);
 await client.execute("UPDATE users SET wallet_balance_sandbox=100000,primary_wallet_frozen_at=datetime('now') WHERE id='owner'");
 assert.equal((await call(cpath+"/settle","owner",pay)).status,409,"frozen wallet rolls back receipt");
 await client.execute("UPDATE users SET primary_wallet_frozen_at=NULL WHERE id='owner'");
 const orphanKey="school-subscription-sandbox:"+qid;
 await client.execute({sql:"INSERT INTO wallet_ledger(id,user_id,type,amount,balance_after,environment,idempotency_key) VALUES('orphan','owner','order_payment',-31000,69000,'sandbox',?)",args:[orphanKey]});
 assert.equal((await call(cpath+"/settle","owner",pay)).status,409,"orphan ledger entry requires reconciliation, never a second debit");
 assert.equal(Number((await client.execute("SELECT wallet_balance_sandbox FROM users WHERE id='owner'")).rows[0].wallet_balance_sandbox),100000);
 await client.execute("DELETE FROM wallet_ledger WHERE id='orphan'");

 const concurrent=await Promise.all([call(cpath+"/settle","owner",pay),call(cpath+"/settle","owner",pay)]);
 assert.deepEqual(concurrent.map(x=>x.status).sort(),[200,201]);const paid=concurrent.find(x=>x.status===201)!;assert.equal(concurrent[0].json.settlement.id,concurrent[1].json.settlement.id);
 assert.equal(paid.json.settlement.reconciled,true);
 const retry=await call(cpath+"/settle","owner",pay);assert.equal(retry.status,200);assert.equal(retry.json.settlement.id,paid.json.settlement.id);
 const balance=(await client.execute("SELECT wallet_balance,wallet_balance_sandbox FROM users WHERE id='owner'")).rows[0];
 assert.equal(Number(balance.wallet_balance),123456);assert.equal(Number(balance.wallet_balance_sandbox),69000);
 const ledger=(await client.execute("SELECT amount,environment FROM wallet_ledger WHERE user_id='owner'")).rows;assert.equal(ledger.length,1);assert.equal(Number(ledger[0].amount),-31000);assert.equal(ledger[0].environment,"sandbox");
 assert.equal((await call(base,"owner")).json.cycles[0].settlement.reconciled,true);
 assert.equal((await call(admin+"/s/cycles","admin")).json.cycles[0].settlement.id,paid.json.settlement.id);
 await assert.rejects(()=>client.execute("UPDATE school_subscription_sandbox_settlements SET amount_ugx=0"),/immutable school subscription settlement/);
 assert.equal((await call(ad+"/"+withdrawing+"/transition","owner",{status:"withdrawn",revision:2})).status,200);
 assert.equal((await call(base,"owner")).json.rosterStudents,2,"withdrawal affects next roster only");
 assert.equal((await call(base,"owner")).json.cycles[0].estimate.totalUgx,31000);

 assert.equal((await call(cpath+"/quote","owner",{revision:2,cycleNumber:2,expectedRoster:2})).status,409,"future quote cannot be generated early");
 await assert.rejects(()=>client.execute({sql:"UPDATE school_subscription_cycle_previews SET measured_students=999 WHERE id=?",args:[qid]}),/immutable school cycle preview/);
 // Time advance simulated only in disposable DB: no real backdated charge or outstanding balance.
 await client.execute({sql:"UPDATE school_subscription_contract_previews SET next_due_at=datetime('now','-1 second') WHERE id=?",args:[cid]});
 assert.equal((await call(cpath+"/quote","owner",{revision:2,cycleNumber:2,expectedRoster:2})).status,201);
 current=(await call(base,"owner")).json;
 const second=current.cycles.find((c:Record<string,unknown>)=>c.cycleNumber===2);
 assert.equal(second.estimate.totalUgx,31000,"renewal uses current active roster and original agreed prices");
 assert.equal(current.cycles.find((c:Record<string,unknown>)=>c.cycleNumber===1).estimate.totalUgx,31000);
 assert.equal((await call(admin+"/s/cycles","owner")).status,403);
 assert.equal((await call(admin+"/s/cycles","admin")).json.contracts[0].id,cid);
 assert.equal((await call(admin+"/s/cycles/"+cid+"/retire","admin",{revision:2,verifiedOwnershipOrStatusChange:true})).status,409);
 // Owner can stop future previews and cancel only the pending quote.
 assert.equal((await call(cpath+"/cancel","owner",{revision:2})).status,200);
 current=(await call(base,"owner")).json;
 assert.equal(current.contracts[0].status,"cancelled");
 assert.equal(current.cycles.find((c:Record<string,unknown>)=>c.cycleNumber===2).status,"cancelled");
 assert.equal(current.cycles.find((c:Record<string,unknown>)=>c.cycleNumber===1).status,"acknowledged");
 assert.equal((await call(base+"/start","owner",start)).status,409,"old accepted terms cannot restart the trial");
 const newOffer=await call(admin+"/offers","admin",{...offerRequest,policyRevision:3,expectedOfferRevision:1});
 assert.equal(newOffer.status,201);const id2=newOffer.json.offer.id;
 assert.equal((await call(root+"/"+id2+"/accept","owner",{})).status,200);
 const start2=await call(base+"/start","owner",{offerId:id2,offerRevision:2,previewOnly:true});assert.equal(start2.status,201);
 const cid2=start2.json.id;
 assert.equal((await call(base+"/"+cid2+"/quote","owner",{revision:1,cycleNumber:1,expectedRoster:3})).status,409,"a 14-day trial preview must finish before quoting");
 await client.execute("UPDATE edu_schools SET owner_id='other' WHERE id='s'");
 assert.equal((await call(base,"owner")).status,404);
 assert.equal((await call(base,"other")).json.contracts.length,0,"new owner cannot see former owner's forecasts");
 assert.equal((await call(admin+"/s/cycles/"+cid2+"/retire","admin",{revision:1,verifiedOwnershipOrStatusChange:true})).status,200);
 assert.equal((await call(admin+"/s/cycles","admin")).json.contracts.find((x:Record<string,unknown>)=>x.id===cid2).status,"cancelled");
 // Separate institution has its own roster and a zero-cost offer. No wallet debit for this cycle.
 const zeroPlan={...plan,id:"free-school",name:"Free school plan",stages:["academy"],deliveryModels:["physical"],mode:"institution",baseUgx:0,perStudentUgx:0,includedStudents:0};
 const zp=await call(admin+"/policy","admin",{...enabled.json.policy,plans:[...enabled.json.policy.plans,zeroPlan]},"PUT");assert.equal(zp.status,200);
 const zo=await call(admin+"/offers","admin",{schoolId:"other_s",policyRevision:4,expectedOfferRevision:0,planId:"free-school",stage:"academy",deliveryModel:"physical",estimatedStudents:1});assert.equal(zo.status,201,JSON.stringify(zo.json));
 const zr="/schools/other_s/subscription";
 assert.equal((await call(zr+"/"+zo.json.offer.id+"/accept","other",{})).status,200);
 const zs=await call(zr+"/cycles/start","other",{offerId:zo.json.offer.id,offerRevision:1,previewOnly:true});assert.equal(zs.status,201);
 const zc=zr+"/cycles/"+zs.json.id;
 const zq=await call(zc+"/quote","other",{revision:1,cycleNumber:1,expectedRoster:1});assert.equal(zq.status,201);
 assert.equal((await call(zc+"/acknowledge","other",{cycleId:zq.json.id,cycleRevision:1,contractRevision:1,previewOnly:true})).status,200);
 const zpay=await call(zc+"/settle","other",{cycleId:zq.json.id,cycleRevision:2,expectedAmountUgx:0,confirmSandboxWallet:true});assert.equal(zpay.status,201,JSON.stringify(zpay.json));assert.equal(zpay.json.settlement.method,"zero_charge");assert.equal(zpay.json.settlement.reconciled,true);
 assert.deepEqual(await countFinancial(),[...before.slice(0,4),before[4]+1],"one sandbox wallet ledger entry, never tuition, course access or live money");
 await setPlatformEnvironment("live");
 assert.equal((await call(base,"other")).json.ready,false);
 assert.equal((await call(cpath+"/settle","owner",pay)).status,409,"live settlement always forbidden");
 assert.equal((await call(base+"/start","other",{offerId:id2,offerRevision:2,previewOnly:true})).status,409);
 client.close();resetSchemaCache();invalidateSettingsCache();setD1Binding(undefined);
});
