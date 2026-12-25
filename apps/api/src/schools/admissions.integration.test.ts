import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync,readdirSync } from "node:fs";
import { join } from "node:path";
import { createClient,type Client,type InArgs } from "@libsql/client/node";
import { signToken } from "../auth/jwt.js";
import app from "../app.js";
import { setD1Binding,type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";
import { invalidateSettingsCache,setPlatformEnvironment } from "../lib/settings.js";

process.env.JWT_SECRET="synthetic-admissions-qa-only";
function bind(client:Client){
 const prepare=(sql:string)=>({sql,args:[] as unknown[],bind(...args:unknown[]){this.args=args;return this;},
 async all(){const r=await client.execute({sql:this.sql,args:this.args as InArgs});return {results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:Number(r.lastInsertRowid??0)}};}});
 setD1Binding({prepare,async batch(st:{all():Promise<unknown>}[]){const out=[];for(const s of st)out.push(await s.all());return out;}} as unknown as D1Database);
}
test("actual sandbox academic admission, owner scope, readiness, subscription, capacity, distinct roster count and immutable estimates",async()=>{
 const client=createClient({url:"file::memory:"});
 const dir=join(process.cwd(),"src/db/migrations");
 for(const f of readdirSync(dir).filter(x=>x.endsWith(".sql")&&!x.startsWith("0347_")&&!x.startsWith("0348_")).sort()){
  for(const q of splitSqlStatements(readFileSync(join(dir,f),"utf8")))await client.execute(q);
 }
 bind(client);resetSchemaCache();invalidateSettingsCache();await setPlatformEnvironment("sandbox");
 const tokens:Record<string,string>={};
 for(const [id,role,adminRole,n] of [["admin","admin","super_admin",1],["owner","customer",null,2],["other","customer",null,3]] as const){
  await client.execute({sql:"INSERT INTO users(id,phone,name,password_hash,role,admin_role) VALUES(?,?,?,?,?,?)",args:[id,"+25677000002"+n,id,"synthetic",role,adminRole]});
  tokens[id]=await signToken({sub:id,role});
 }
 await client.execute("INSERT INTO edu_schools(id,owner_id,name,slug,kind,streams) VALUES('s','owner','Fictional School','fictional','school','sprouts,academy'),('other_s','other','Other School','other','school','academy')");
 const sub="/admin/school-subscriptions", ad="/schools/s/admissions", approve="/admin/school-admissions/s/readiness";
 async function call(path:string,who:string,body?:unknown,method=body===undefined?"GET":"POST"){
  const r=await app.request("/v1"+path,{method,headers:{"Content-Type":"application/json","Authorization":"Bearer "+tokens[who]},...(body===undefined?{}:{body:JSON.stringify(body)})});
  return {status:r.status,json:await r.json() as Record<string,any>};
 }
 const plan={id:"school",name:"Adaptive",stages:["sprouts","academy"],deliveryModels:["physical","rotating_hybrid"],mode:"per_student",periodDays:90,trialDays:0,graceDays:7,baseUgx:0,perStudentUgx:1000,includedStudents:0,minimumUgx:0,maximumUgx:null,maxStudents:2,enabled:true};
 const p={revision:0,enabled:true,allowSchoolOverrides:false,plans:[plan]};
 assert.equal((await call(sub+"/policy","admin",p,"PUT")).status,200);
 const appBody={learnerRef:"DEMO-001",stage:"sprouts",deliveryModel:"rotating_hybrid",termLabel:"Demo term 1"};
 assert.equal((await call(ad,"owner",appBody)).status,409,"no admission before readiness");
 const profile={revision:0,countryCode:"UG",campusLabel:"Fictional campus",stages:["sprouts","academy"],deliveryModels:["physical","rotating_hybrid"],enrolmentLimit:2,status:"pilot_approved"};
 assert.equal((await call(approve,"owner",profile,"PUT")).status,403);
 assert.equal((await call(approve,"admin",profile,"PUT")).status,200);
 assert.equal((await call(ad,"other",appBody)).status,404);
 assert.equal((await call(ad,"owner",{...appBody,learnerRef:"Real name"})).status,400);
 const first=await call(ad,"owner",appBody);
 assert.equal(first.status,201,JSON.stringify(first.json));
 assert.equal((await call(ad,"owner",appBody)).json.admission.id,first.json.admission.id);
 const path=ad+"/"+first.json.admission.id+"/transition";
 assert.equal((await call(path,"owner",{status:"enrolled",revision:1})).status,409,"must acknowledge a school platform plan");
 const offer=await call(sub+"/offers","admin",{schoolId:"s",policyRevision:1,expectedOfferRevision:0,planId:"school",stage:"sprouts",deliveryModel:"rotating_hybrid",estimatedStudents:2});
 assert.equal(offer.status,201,JSON.stringify(offer.json));
 assert.equal((await call("/schools/s/subscription/"+offer.json.offer.id+"/accept","owner",{})).status,200);
 assert.equal((await call(path,"other",{status:"enrolled",revision:1})).status,404);
 const admit=await call(path,"owner",{status:"enrolled",revision:1});
 assert.equal(admit.status,200,JSON.stringify(admit.json));
 assert.equal(admit.json.admission.status,"enrolled");
 assert.equal((await call(path,"owner",{status:"enrolled",revision:1})).status,200);
 const dupOtherTerm=await call(ad,"owner",{...appBody,termLabel:"Demo term 2"});
 assert.equal((await call(ad+"/"+dupOtherTerm.json.admission.id+"/transition","owner",{status:"enrolled",revision:1})).status,200);
 assert.equal((await call(ad,"owner")).json.activeStudents,1,"same learner in different terms counts once");
 const second=await call(ad,"owner",{...appBody,stage:"academy",learnerRef:"DEMO-002",deliveryModel:"physical"});
 assert.equal((await call(ad+"/"+second.json.admission.id+"/transition","owner",{status:"enrolled",revision:1})).status,200);
 const third=await call(ad,"owner",{...appBody,learnerRef:"DEMO-003"});
 assert.equal((await call(ad+"/"+third.json.admission.id+"/transition","owner",{status:"enrolled",revision:1})).status,409,"approved and subscribed capacity enforced");
 assert.equal((await call(ad,"owner")).json.activeStudents,2);
 const rosterOffer={schoolId:"s",policyRevision:1,expectedOfferRevision:1,planId:"school",stage:"sprouts",deliveryModel:"rotating_hybrid",estimatedStudents:1,countBasis:"sandbox_roster"};
 assert.equal((await call(sub+"/offers","admin",rosterOffer)).status,409,"must not accept a stale roster count");
 const rosterQuote=await call(sub+"/offers","admin",{...rosterOffer,estimatedStudents:2});
 assert.equal(rosterQuote.status,201,JSON.stringify(rosterQuote.json));
 assert.equal(rosterQuote.json.offer.countBasis,"sandbox_roster");
 assert.equal(rosterQuote.json.offer.estimate.totalUgx,2000);
 assert.equal((await call(ad+"/"+second.json.admission.id+"/transition","owner",{status:"withdrawn",revision:2})).status,200);
 assert.equal((await call(ad,"owner")).json.activeStudents,1);
 assert.equal((await call("/schools/s/subscription","owner")).json.offer.estimate.studentCount,2,"historical count snapshot remains stable");
 assert.equal((await call(ad+"/"+third.json.admission.id+"/transition","owner",{status:"enrolled",revision:1})).status,200);
 assert.equal(Number((await client.execute("SELECT COUNT(*) AS n FROM school_academic_admission_events WHERE admission_id='"+first.json.admission.id+"'")).rows[0].n),2);
 await setPlatformEnvironment("live");
 assert.equal((await call(ad,"owner")).json.admissions.length,0);
 assert.equal((await call(ad,"owner",appBody)).status,409);
 assert.equal((await call(approve,"admin",profile,"PUT")).status,409);
 assert.equal(Number((await client.execute("SELECT COUNT(*) AS n FROM edu_enrollments")).rows[0].n),0,"formal course entitlements must not be fabricated");
 client.close();resetSchemaCache();invalidateSettingsCache();setD1Binding(undefined);
});
