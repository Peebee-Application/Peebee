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
import {signToken} from "../auth/jwt.js";
import {stageRoutes,stageAdminRoutes} from "./routes.js";
import {csvCell,sha256Hex} from "./statements.js";
function bind(client:Client){
 const prepare=(sql:string)=>({sql,args:[] as unknown[],bind(...args:unknown[]){this.args=args;return(this);},async all(){const r=await client.execute({sql,args:this.args as InArgs});return {results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:Number(r.lastInsertRowid??0)}};}});
 setD1Binding({prepare,async batch(statements:ReturnType<typeof prepare>[]){return (await client.batch(statements.map(({sql,args})=>({sql,args:args as InArgs})),"write")).map(r=>({results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:Number(r.lastInsertRowid??0)}}));}} as unknown as D1Database);resetSchemaCache();invalidateSettingsCache();
}
test("Rider RSLA fine disputes, compensating refunds, payout recovery and portable statements",async()=>{
 process.env.JWT_SECRET="rsla-corrections-test-secret";const client=createClient({url:"file::memory:"});
 try{
  const folder=join(process.cwd(),"src/db/migrations");
  for(const file of readdirSync(folder).filter(f=>f.endsWith(".sql")).sort())for(const sql of splitSqlStatements(readFileSync(join(folder,file),"utf8")))await client.execute(sql);
  bind(client);await setSetting("platform_environment","sandbox");
  const people=["prac_chair","prac_treasurer","prac_secretary","prac_mobilizer","prac_member","prac_other"];
  for(let i=0;i<people.length;i++){const id=people[i];
   await client.execute({sql:"INSERT INTO users(id,phone,name,password_hash,role,account_code,phone_verified_at,wallet_balance) VALUES(?,?,?,?,'rider',?,datetime('now'),0)",args:[id,`07722000${i+10}`,id,"x","PB-"+id.replace(/[A-Z_]/gi,"").toUpperCase()+i+"CORR"]});
   await client.execute({sql:"INSERT INTO riders(user_id,verified,wallet_balance) VALUES(?,1,0)",args:[id]});}
  const stage="prac_stage_corrections";
  await client.execute({sql:"INSERT INTO stages(id,name,status,approval_status,rsla_launched_at,group_admin_id) VALUES(?,'Synthetic corrections stage','active','approved',datetime('now'),'prac_chair')",args:[stage]});
  await client.execute({sql:"INSERT INTO stage_members(id,stage_id,rider_id,role) VALUES ('c1',?,'prac_chair','chairman'),('c2',?,'prac_treasurer','treasurer'),('c3',?,'prac_secretary','secretary'),('c4',?,'prac_mobilizer','mobilizer'),('c5',?,'prac_member','member')",args:[stage,stage,stage,stage,stage]});
  await client.execute({sql:"INSERT INTO stage_cycles(id,stage_id,start_date,end_date,share_price,interest_rate) VALUES('corr-cycle',?,'2026-01-01','2027-01-01',1000,10)",args:[stage]});
  // A fine the secretary proposed (so the secretary is not independent), and a second fine.
  await client.execute({sql:"INSERT INTO stage_finance_adjustments(id,stage_id,cycle_id,proposer_id,member_id,type,amount,narrative,status,reviewer_id) VALUES('adj1',?,'corr-cycle','prac_secretary','prac_member','fine',3000,'late','approved','prac_chair')",args:[stage]});
  await client.execute({sql:"INSERT INTO stage_transactions(id,stage_id,cycle_id,member_id,type,amount,narrative,related_id) VALUES('fine1',?,'corr-cycle','prac_member','fine',3000,'Late','adj1'),('fine2',?,'corr-cycle','prac_member','fine',2000,'Late 2','adjX')",args:[stage,stage]});
  const app=new Hono().route("/v1",stageRoutes).route("/v1",stageAdminRoutes);
  const tokens=new Map<string,string>();for(const id of people)tokens.set(id,await signToken({sub:id,role:"rider"}));
  async function call(id:string,path:string,method="GET",body?:unknown){const res=await app.request("/v1"+path,{method,headers:{Authorization:"Bearer "+tokens.get(id),"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body)});const t=await res.text();let v:Record<string,any>;try{v=JSON.parse(t);}catch{v={raw:t};}return {status:res.status,body:v,headers:res.headers};}
  const n=async(sql:string)=>Number((await client.execute(sql)).rows[0].n);
  const path="/stages/"+stage,fd=path+"/finance/fine-disputes";

  // ---- fine dispute
  const mine=await call("prac_member",fd);assert.equal(mine.body.fines.length,2);
  assert.equal((await call("prac_other",fd+"",)).body.fines.length,0);
  const claim={fineId:"fine1",uuid:crypto.randomUUID(),reason:"wrong_amount",reference:"FINE-CASE-1"};
  assert.equal((await call("prac_other",fd,"POST",claim)).status,409);
  const open=await call("prac_member",fd,"POST",claim);assert.equal(open.status,200,JSON.stringify(open.body));const caseId=open.body.id;
  assert.equal((await call("prac_member",fd,"POST",claim)).body.id,caseId);
  assert.equal((await call("prac_member",fd,"POST",{...claim,reference:"CHANGED-1"})).status,409);
  assert.equal((await call("prac_member",fd,"POST",{...claim,uuid:crypto.randomUUID()})).status,409,"one dispute per fine");
  await assert.rejects(client.execute("UPDATE stage_transactions SET amount=1 WHERE id='fine1'"));
  await assert.rejects(client.execute("DELETE FROM stage_transactions WHERE id='fine1'"));
  const review=fd+"/"+caseId+"/review",refund={decision:"refund",refundAmount:1500,settlement:"cash_refund",reference:"EVID-1"};
  assert.equal((await call("prac_member",review,"POST",refund)).status,403,"fined member cannot review");
  assert.equal((await call("prac_secretary",review,"POST",refund)).status,403,"assessor cannot review");
  assert.equal((await call("prac_chair",review,"POST",{...refund,refundAmount:3001})).status,400);
  assert.equal((await call("prac_chair",review,"POST",refund)).body.state,"open");
  assert.equal((await call("prac_chair",review,"POST",{...refund,refundAmount:1000})).status,409);
  // Disagreeing second officer does not resolve.
  assert.equal((await call("prac_treasurer",review,"POST",{...refund,refundAmount:1000,reference:"EVID-2"})).body.state,"open");
  assert.equal(await n("SELECT COUNT(*) n FROM stage_transactions WHERE amount<0"),0);
  assert.equal((await call("prac_mobilizer",review,"POST",{...refund,reference:"EVID-3"})).body.state,"refund");
  assert.equal(await n("SELECT SUM(amount) n FROM stage_transactions WHERE type='fine' AND member_id='prac_member'"),3500,"compensating -1500 appended, original untouched");
  assert.equal(await n("SELECT amount n FROM stage_transactions WHERE id='fine1'"),3000);
  assert.equal((await call("prac_member",review,"POST",refund)).status,403);
  assert.equal((await call("prac_chair",review,"POST",refund)).body.state,"refund","replay is safe");
  assert.equal(await n("SELECT COUNT(*) n FROM stage_transactions WHERE amount<0"),1);
  await assert.rejects(client.execute("UPDATE stage_fine_dispute_outcomes SET refund_amount=1 WHERE dispute_id='"+caseId+"'"));
  // Closeout cannot be proposed until the cash refund is handed over and confirmed.
  await assert.rejects(client.execute({sql:"INSERT INTO stage_finance_closeouts(id,stage_id,cycle_id,proposer_id,proposer_role,proposer_joined_at,snapshot,amount) VALUES('x',?,'corr-cycle','prac_chair','chairman',datetime('now'),'{}',0)",args:[stage]}));
  const handover=fd+"/"+caseId+"/refund/handover",receipt=fd+"/"+caseId+"/refund/receipt";
  assert.equal((await call("prac_member",receipt,"POST")).status,409,"receipt before handover");
  assert.equal((await call("prac_member",handover,"POST")).status,403,"member is not an officer");
  assert.equal((await call("prac_treasurer",handover,"POST")).body.status,"handed_over");
  assert.equal((await call("prac_other",receipt,"POST")).status,409);
  assert.equal((await call("prac_member",receipt,"POST")).body.status,"confirmed");
  // Reject path with no ledger change.
  const second=await call("prac_member",fd,"POST",{fineId:"fine2",uuid:crypto.randomUUID(),reason:"other",reference:"FINE-CASE-2"});assert.equal(second.status,200);
  const r2=fd+"/"+second.body.id+"/review",rej={decision:"reject",reference:"EVID-R"};
  assert.equal((await call("prac_chair",r2,"POST",rej)).body.state,"open");assert.equal((await call("prac_secretary",r2,"POST",rej)).body.state,"reject");
  assert.equal(await n("SELECT COUNT(*) n FROM stage_transactions WHERE amount<0"),1);

  // ---- portable statement
  const stmt=await call("prac_member",path+"/statement");assert.equal(stmt.status,200);
  assert.ok(stmt.body.entries.some((x:any)=>x.section==="fine_reversal"&&x.amount===-1500));
  assert.equal(stmt.body.totals.netFines,3500);
  assert.equal(stmt.body.sha256,await sha256Hex(JSON.stringify(stmt.body.entries)),"hash re-verifiable");
  assert.ok(!JSON.stringify(stmt.body).includes("0772"),"no phone numbers");
  const csv=await call("prac_member",path+"/statement?format=csv");assert.equal(csv.status,200);assert.match(csv.body.raw,/^statement_id,section/);assert.equal(csv.headers.get("x-statement-sha256"),stmt.body.sha256);
  assert.equal((await call("prac_other",path+"/statement")).status,404);
  assert.equal((await call("prac_member",path+"/statement/stage")).status,403);
  const stageStmt=await call("prac_chair",path+"/statement/stage");assert.equal(stageStmt.status,200);assert.equal(stageStmt.body.cycles[0].netFines,3500);
  assert.equal(csvCell("=SUM(A1)"),"'=SUM(A1)");

  // ---- payout recovery
  await client.execute({sql:"INSERT INTO stage_finance_closeouts(id,stage_id,cycle_id,proposer_id,proposer_role,proposer_joined_at,snapshot,amount,status,approved_by) VALUES('co1',?,'corr-cycle','prac_chair','chairman',datetime('now'),'{}',10000,'approved','prac_treasurer')",args:[stage]});
  await client.execute("INSERT INTO stage_finance_closeout_lines(id,closeout_id,member_id,contributed,amount,status,handover_by,handover_at,receipt_at) VALUES('line1','co1','prac_member',5000,10000,'confirmed','prac_treasurer',datetime('now'),datetime('now'))");
  const pe=path+"/finance/payout-exceptions";
  const prop={lineId:"line1",kind:"overpayment_recovery",amount:4000,uuid:crypto.randomUUID(),reason:"Paid 4000 too much",reference:"PAY-EXC-1"};
  assert.equal((await call("prac_member",pe,"POST",prop)).status,403);
  assert.equal((await call("prac_chair",pe,"POST",{...prop,amount:10001,uuid:crypto.randomUUID()})).status,409,"cannot exceed payout");
  const pr=await call("prac_chair",pe,"POST",prop);assert.equal(pr.status,200,JSON.stringify(pr.body));const eid=pr.body.id;
  assert.equal((await call("prac_chair",pe,"POST",prop)).body.id,eid);
  assert.equal((await call("prac_chair",pe,"POST",{...prop,amount:7000,uuid:crypto.randomUUID()})).status,409,"total recovery capped");
  const vote=pe+"/"+eid+"/vote",yes={decision:"approve",reference:"VOTE-YES"};
  assert.equal((await call("prac_chair",vote,"POST",yes)).status,403,"proposer");
  assert.equal((await call("prac_member",vote,"POST",yes)).status,403,"recipient");
  assert.equal((await call("prac_treasurer",vote,"POST",yes)).status,403,"original handover officer");
  assert.equal((await call("prac_secretary",vote,"POST",yes)).body.state,"proposed");
  assert.equal((await call("prac_member",pe+"/"+eid+"/respond","POST",{response:"acknowledge"})).status,409,"not yet approved");
  assert.equal((await call("prac_mobilizer",vote,"POST",yes)).body.state,"approved");
  assert.equal((await call("prac_chair",pe+"/"+eid+"/settle","POST")).status,409,"not acknowledged");
  assert.equal((await call("prac_other",pe+"/"+eid+"/respond","POST",{response:"acknowledge"})).status,409);
  assert.equal((await call("prac_member",pe+"/"+eid+"/respond","POST",{response:"acknowledge"})).body.status,"acknowledged");
  assert.equal((await call("prac_chair",pe+"/"+eid+"/settle","POST")).status,409,"proposer cannot settle");
  assert.equal((await call("prac_secretary",pe+"/"+eid+"/settle","POST")).body.status,"settled");
  await assert.rejects(client.execute("UPDATE stage_payout_exceptions SET amount=1 WHERE id='"+eid+"'"));
  await assert.rejects(client.execute("DELETE FROM stage_payout_exception_votes"));
  assert.equal(await n("SELECT wallet_balance n FROM riders WHERE user_id='prac_member'"),0,"no wallet money moves");
  const after=await call("prac_member",path+"/statement");assert.equal(after.body.totals.settledPayoutRecoveries,4000);
  // A disputed recovery stays on record and does not count.
  const p2=await call("prac_chair",pe,"POST",{...prop,amount:2000,uuid:crypto.randomUUID(),reference:"PAY-EXC-2"});assert.equal(p2.status,200);
  assert.equal((await call("prac_secretary",pe+"/"+p2.body.id+"/vote","POST",{decision:"reject",reference:"NO-1"})).body.state,"proposed");
  assert.equal((await call("prac_mobilizer",pe+"/"+p2.body.id+"/vote","POST",{decision:"reject",reference:"NO-2"})).body.state,"rejected");
  // Live is closed unless Admin unlocks it.
  await setSetting("platform_environment","live");{const live=await call("prac_member",fd);assert.ok(live.status>=400||live.body.available===false,JSON.stringify(live));}
  assert.equal((await call("prac_chair",pe,"POST",{...prop,uuid:crypto.randomUUID()})).status,403);
 }finally{setD1Binding(undefined);resetSchemaCache();invalidateSettingsCache();client.close();}
});
