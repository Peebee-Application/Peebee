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
import {signToken} from "../auth/jwt.js";
import {stageRoutes,stageAdminRoutes} from "./routes.js";
function bind(client:Client){
 const prepare=(sql:string)=>({sql,args:[] as unknown[],bind(...args:unknown[]){this.args=args;return(this);},async all(){const r=await client.execute({sql,args:this.args as InArgs});return {results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:Number(r.lastInsertRowid??0)}};}});
 setD1Binding({prepare,async batch(statements:ReturnType<typeof prepare>[]){return (await client.batch(statements.map(({sql,args})=>({sql,args:args as InArgs})),"write")).map(r=>({results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:Number(r.lastInsertRowid??0)}}));}} as unknown as D1Database);resetSchemaCache();invalidateSettingsCache();
}
test("private Rider cash dispute preserves original record and requires independent current quorum",async()=>{
 process.env.JWT_SECRET="rsla-offline-test-secret";const client=createClient({url:"file::memory:"});
 try{
  const folder=join(process.cwd(),"src/db/migrations");
  for(const file of readdirSync(folder).filter(f=>f.endsWith(".sql")).sort())for(const sql of splitSqlStatements(readFileSync(join(folder,file),"utf8")))await client.execute(sql);
  bind(client);await setSetting("platform_environment","sandbox");
  const people=["prac_chair","prac_treasurer","prac_member","prac_target","prac_wrong_stage","prac_unverified","prac_target2","prac_secretary","prac_mobilizer","prac_customer","admin"];
  for(let i=0;i<people.length;i++){
   const id=people[i],role=id==="admin"?"admin":id==="prac_customer"?"customer":"rider";
   await client.execute({sql:"INSERT INTO users(id,phone,name,password_hash,role,admin_role,account_code,phone_verified_at,wallet_balance) VALUES(?,?,?,?,?,?,?,datetime('now'),0)",args:[id,`07721000${i+10}`,id,"x",role,role==="admin"?"super_admin":null,"PB-"+id.replace(/[A-Z_]/gi,"").toUpperCase()+i+"TEST"]});
   if(role==="rider")await client.execute({sql:"INSERT INTO riders(user_id,verified,wallet_balance) VALUES(?,?,100000)",args:[id,id==="prac_unverified"?0:1]});
  }
  await client.execute("UPDATE users SET account_code='PB-TARGET1' WHERE id='prac_target'");
  await client.execute("UPDATE users SET account_code='PB-TARGET2' WHERE id='prac_target2'");
  await client.execute("UPDATE users SET account_code='PB-WRONG1' WHERE id='prac_wrong_stage'");
  await client.execute("UPDATE users SET account_code='PB-UNVERIFY' WHERE id='prac_unverified'");
  const stage="prac_stage_offline_test";
  await client.execute({sql:"INSERT INTO stages(id,name,status,approval_status,rsla_launched_at,group_admin_id) VALUES(?,'Synthetic offline stage','active','approved',datetime('now'),'prac_chair'),('prac_other_stage','Other test stage','active','approved',datetime('now'),NULL)",args:[stage]});
  await client.execute("UPDATE riders SET stage_id='prac_other_stage' WHERE user_id='prac_wrong_stage'");
  await client.execute({sql:"INSERT INTO stage_members(id,stage_id,rider_id,role) VALUES ('o1',?,'prac_member','member'),('o2',?,'prac_chair','chairman'),('o3',?,'prac_treasurer','treasurer'),('o4',?,'prac_secretary','secretary'),('o5',?,'prac_mobilizer','mobilizer')",args:[stage,stage,stage,stage,stage]});
  await client.execute({sql:"INSERT INTO stage_cycles(id,stage_id,start_date,end_date,share_price,interest_rate) VALUES('offline-cycle',?,'2026-01-01','2027-01-01',1000,10)",args:[stage]});

  const app=new Hono().route("/v1",stageRoutes).route("/v1",stageAdminRoutes);
  const tokens=new Map<string,string>();for(const id of people)tokens.set(id,await signToken({sub:id,role:id==="admin"?"admin":id==="prac_customer"?"customer":"rider"}));
  async function call(id:string,path:string,method="GET",body?:unknown){const res=await app.request("/v1"+path,{method,headers:{Authorization:"Bearer "+tokens.get(id),"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body)});const t=await res.text();let v:Record<string,any>;try{v=JSON.parse(t);}catch{assert.fail(`${method} ${path}: ${res.status}: ${t}`);}return {status:res.status,body:v};}
  const n=async(sql:string)=>Number((await client.execute(sql)).rows[0].n);

 const path="/stages/"+stage,disputes=path+"/finance/disputes";
 const c1=await call("prac_member",path+"/contributions","POST",{shares:2,method:"cash",idempotencyKey:"dispute-cash-0001"});assert.equal(c1.status,200);
 const id=c1.body.contributionId;
 const claim={kind:"contribution",recordId:id,reason:"duplicate",reference:"CASE-ONE",uuid:crypto.randomUUID()};
 assert.equal((await call("prac_target",disputes,"POST",claim)).status,404);
 const open=await call("prac_member",disputes,"POST",claim);assert.equal(open.status,200,JSON.stringify(open));const caseId=open.body.id;
 assert.equal((await call("prac_member",disputes,"POST",claim)).body.id,caseId);
 assert.equal((await call("prac_member",disputes,"POST",{...claim,reference:"CHANGE"})).status,409);
 assert.equal((await call("prac_treasurer","/stages/contributions/"+id+"/confirm","POST")).status,409);
 assert.equal((await call("prac_member","/stages/contributions/"+id+"/cancel","POST")).status,409);
 await assert.rejects(client.execute({sql:"UPDATE stage_contributions SET proof_photo_key='replacement' WHERE id=?",args:[id]}));
 assert.equal(await n("SELECT COUNT(*) n FROM stage_transactions"),0);
 assert.equal((await call("prac_target",disputes)).body.cases.length,0);
 assert.equal((await call("prac_member",disputes)).body.cases.length,1);
 const review=disputes+"/"+caseId+"/review",decision={decision:"reject_pending",reference:"EVIDENCE-ONE"};
 assert.equal((await call("prac_member",review,"POST",decision)).status,403);
 assert.equal((await call("prac_chair",review,"POST",decision)).body.matchingApprovals,1);
 await client.execute({sql:"UPDATE stage_members SET role='member' WHERE rider_id='prac_chair' AND stage_id=?",args:[stage]});
 await client.execute({sql:"UPDATE stage_members SET role='chairman' WHERE rider_id='prac_chair' AND stage_id=?",args:[stage]});
 assert.equal((await call("prac_treasurer",review,"POST",decision)).body.matchingApprovals,1);
 assert.equal((await call("prac_secretary",review,"POST",decision)).body.state,"reject_pending");
 assert.equal((await client.execute({sql:"SELECT status FROM stage_contributions WHERE id=?",args:[id]})).rows[0].status,"cancelled");
 assert.equal(await n("SELECT COUNT(*) n FROM stage_transactions"),0);
 assert.equal(await n("SELECT COUNT(*) n FROM stage_cash_dispute_review_revocations"),1);
 await assert.rejects(client.execute({sql:"UPDATE stage_cash_disputes SET evidence_reference='changed' WHERE id=?",args:[caseId]}));
 const c2=await call("prac_member",path+"/contributions","POST",{shares:5,method:"cash",idempotencyKey:"dispute-cash-0002"});assert.equal(c2.status,200);
 const id2=c2.body.contributionId;assert.equal((await call("prac_treasurer","/stages/contributions/"+id2+"/confirm","POST")).status,200);
 assert.equal(await n("SELECT SUM(amount) n FROM stage_transactions"),5000);
 const confirmedCase=await call("prac_member",disputes,"POST",{kind:"contribution",recordId:id2,reason:"wrong_amount",reference:"CASE-TWO",uuid:crypto.randomUUID()});assert.equal(confirmedCase.status,200);
 const confirmedReview=disputes+"/"+confirmedCase.body.id+"/review";
 assert.equal((await call("prac_treasurer",confirmedReview,"POST",{decision:"correction_required",reference:"EVIDENCE-TWO"})).status,403);
 assert.equal((await call("prac_chair",confirmedReview,"POST",{decision:"correction_required",reference:"EVIDENCE-TWO"})).body.matchingApprovals,1);
 assert.equal((await call("prac_mobilizer",confirmedReview,"POST",{decision:"correction_required",reference:"EVIDENCE-THREE"})).body.state,"correction_required");
 assert.equal(await n("SELECT SUM(amount) n FROM stage_transactions"),5000);
 assert.equal((await client.execute({sql:"SELECT status FROM stage_contributions WHERE id=?",args:[id2]})).rows[0].status,"confirmed");
 assert.equal((await call("prac_member",path+"/loans","POST",{amount:500,idempotencyKey:"dispute-blocked-loan-1"})).status,409);
 assert.equal((await call("prac_chair",path+"/finance/closeout","POST")).status,409);
 assert.equal(await n("SELECT wallet_balance n FROM riders WHERE user_id='prac_member'"),100000);
 assert.equal((await call("prac_member",disputes)).body.cases.length,2);
 await setSetting("platform_environment","live");assert.equal((await call("prac_member",disputes,"POST",claim)).status,403);
 }finally{setD1Binding(undefined);resetSchemaCache();invalidateSettingsCache();client.close();}
});
