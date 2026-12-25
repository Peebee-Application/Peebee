import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync,readdirSync } from "node:fs";
import { join } from "node:path";
import { createClient,type Client,type InArgs } from "@libsql/client/node";
import { estimateSchoolSubscription,type SchoolSubscriptionPlan } from "@peebee/shared";
import app from "../app.js";
import { signToken } from "../auth/jwt.js";
import { setD1Binding,type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";
import { invalidateSettingsCache,setPlatformEnvironment } from "../lib/settings.js";

process.env.JWT_SECRET="synthetic-school-subscriptions-only";
const plan: SchoolSubscriptionPlan = {
  id:"hybrid",name:"Hybrid school",stages:["sprouts","foundations","academy","compass"],deliveryModels:["physical","virtual","rotating_hybrid"],
  mode:"hybrid",periodDays:90,trialDays:14,graceDays:7,baseUgx:30_000,perStudentUgx:1_000,includedStudents:20,
  minimumUgx:0,maximumUgx:250_000,maxStudents:500,enabled:true,
};
test("institution, per-student, hybrid, minimum, maximum and roster limits",()=>{
  assert.equal(estimateSchoolSubscription({...plan,mode:"institution",perStudentUgx:0,includedStudents:0},150).totalUgx,30_000);
  assert.equal(estimateSchoolSubscription({...plan,mode:"per_student",baseUgx:0,includedStudents:0},60).totalUgx,60_000);
  assert.deepEqual(estimateSchoolSubscription(plan,50),{ studentCount:50,billableStudents:30,baseUgx:30_000,studentUgx:30_000,totalUgx:60_000,periodDays:90 });
  assert.equal(estimateSchoolSubscription(plan,500).totalUgx,250_000);
  assert.equal(estimateSchoolSubscription({...plan,minimumUgx:50_000},0).totalUgx,50_000);
  assert.throws(()=>estimateSchoolSubscription(plan,501));
  assert.throws(()=>estimateSchoolSubscription(plan,1.2));
});

function bind(client:Client) {
  const prepare=(sql:string)=>({sql,args:[] as unknown[],bind(...args:unknown[]){this.args=args;return this;},
    async all(){const r=await client.execute({sql:this.sql,args:this.args as InArgs});return {results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:Number(r.lastInsertRowid??0)}};}});
  setD1Binding({prepare, async batch(st:{all():Promise<unknown>}[]){const out=[];for(const s of st)out.push(await s.all());return out;}} as unknown as D1Database);
}

test("sandbox admin offers, policy versioning, immutable estimates and tenant / live isolation",async()=>{
  const client=createClient({url:"file::memory:"});
  const dir=join(process.cwd(),"src/db/migrations");
  for(const f of readdirSync(dir).filter(x=>x.endsWith(".sql")&&!x.startsWith("0347_")&&!x.startsWith("0348_")).sort()){
    // This fixture deliberately omits admissions; the progression trigger depends on that table.
    if(f.startsWith("0296_")||f.startsWith("0297_")||f.startsWith("0326_")||f.startsWith("0324_")||f.startsWith("0334_")) continue;
    for(const q of splitSqlStatements(readFileSync(join(dir,f),"utf8"))) await client.execute(q);
  }
  bind(client);resetSchemaCache();invalidateSettingsCache();
  const tokens:Record<string,string>={};
  for(const [id,role,adminRole,n] of [["adm","admin","super_admin",1],["owner","customer",null,2],["other","customer",null,3]] as const){
    await client.execute({sql:"INSERT INTO users(id,phone,name,password_hash,role,admin_role) VALUES(?,?,?,?,?,?)",args:[id,"+25677000000"+n,id,"synthetic",role,adminRole]});
    tokens[id]=await signToken({sub:id,role});
  }
  await client.execute("INSERT INTO edu_schools(id,owner_id,name,slug,kind,streams) VALUES('school','owner','Fictional School','fictional','school','sprouts,academy'),('other_school','other','Other School','other-fiction','school','foundations')");
  async function call(path:string,who:string,body?:unknown,method=body===undefined?"GET":"POST"){
    const r=await app.request("/v1"+path,{method,headers:{"Content-Type":"application/json","Authorization":"Bearer "+tokens[who]},...(body===undefined?{}:{body:JSON.stringify(body)})});
    return {status:r.status,json:await r.json() as Record<string,any>};
  }
  const adminPath="/admin/school-subscriptions", ownerPath="/schools/school/subscription";
  const counters = async () => {
    const result: number[] = [];
    for (const table of ["edu_fee_invoices","edu_fee_payments","edu_enrollments","edu_subscriptions","wallet_ledger"]) {
      result.push(Number((await client.execute("SELECT COUNT(*) AS n FROM " + table)).rows[0].n));
    }
    return result;
  };
  const before = await counters();
  await setPlatformEnvironment("sandbox");
  assert.equal((await call(adminPath,"adm")).json.ready,false,"pre-migration must be safe");
  assert.equal((await call(adminPath+"/policy","adm",{revision:0,enabled:true,allowSchoolOverrides:false,plans:[plan]},"PUT")).status,503);
  for(const q of splitSqlStatements(readFileSync(join(dir,"0296_school_subscription_offers.sql"),"utf8")))await client.execute(q);
  resetSchemaCache();
  assert.equal((await call(adminPath,"owner")).status,403);
  assert.equal((await call(adminPath,"adm")).json.policy.enabled,false);
  const initial={revision:0,enabled:true,allowSchoolOverrides:false,plans:[plan]};
  const saved=await call(adminPath+"/policy","adm",initial,"PUT");
  assert.equal(saved.status,200,JSON.stringify(saved.json));
  assert.equal(saved.json.policy.revision,1);
  assert.equal((await call(adminPath+"/policy","adm",initial,"PUT")).status,409);
  const req={schoolId:"school",policyRevision:1,expectedOfferRevision:0,planId:"hybrid",stage:"sprouts",deliveryModel:"rotating_hybrid",estimatedStudents:50};
  assert.equal((await call(adminPath+"/offers","adm",{...req,custom:{...plan,baseUgx:40_000}})).status,403);
  const first=await call(adminPath+"/offers","adm",req);
  assert.equal(first.status,201,JSON.stringify(first.json));
  assert.equal(first.json.offer.estimate.totalUgx,60_000);
  const id=first.json.offer.id;
  assert.equal((await call(adminPath+"/offers","adm",req)).status,409);
  assert.equal((await call(ownerPath,"other")).status,404);
  assert.equal((await call(ownerPath+"/"+id+"/accept","other",{})).status,404);
  assert.equal((await call(ownerPath,"owner")).json.offer.id,id);
  assert.equal((await call(ownerPath+"/"+id+"/accept","owner",{})).json.offer.status,"accepted");
  assert.equal((await call(ownerPath+"/"+id+"/accept","owner",{})).json.offer.status,"accepted");
  const modified={...saved.json.policy,allowSchoolOverrides:true,plans:[{...plan,baseUgx:80_000}]};
  const changed=await call(adminPath+"/policy","adm",modified,"PUT");
  assert.equal(changed.status,200,JSON.stringify(changed.json));
  assert.equal((await call(ownerPath,"owner")).json.offer.plan.baseUgx,30_000,"policy edit must not revise an accepted snapshot");
  const second=await call(adminPath+"/offers","adm",{...req,policyRevision:2,expectedOfferRevision:1,custom:{...plan,baseUgx:50_000}});
  assert.equal(second.status,201,JSON.stringify(second.json));
  assert.equal(second.json.offer.estimate.totalUgx,80_000);
  assert.equal((await call(ownerPath+"/"+id+"/accept","owner",{})).status,409,"old proposal must not be acknowledged as current");
  assert.equal(Number((await client.execute("SELECT COUNT(*) AS n FROM school_subscription_offers")).rows[0].n),2);
  assert.equal((await client.execute("SELECT plan_json,status FROM school_subscription_offers WHERE id='"+id+"'")).rows[0].status,"accepted");
  // Permission and accounting isolation: no invoice or entitlement is created by a proposal or acknowledgement.
  assert.deepEqual(await counters(), before, "proposals and acknowledgements must not create any money, invoice or learner grant");
  await setPlatformEnvironment("live");
  assert.equal((await call(adminPath,"adm")).json.offers.length,0);
  assert.equal((await call(ownerPath,"owner")).json.offer,null);
  assert.equal((await call(adminPath+"/offers","adm",req)).status,409);
  assert.equal((await call(ownerPath+"/"+second.json.offer.id+"/accept","owner",{})).status,409);
  client.close();resetSchemaCache();invalidateSettingsCache();setD1Binding(undefined);
});
