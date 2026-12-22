import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { createClient, type InArgs } from "@libsql/client/node";
import { Hono } from "hono";
import { signToken } from "../auth/jwt.js";
import { setD1Binding, type D1Database } from "../db/client.js";
import { splitSqlStatements } from "../db/split-sql.js";
import { resetSchemaCache } from "../lib/schema.js";
import { invalidateSettingsCache,setPlatformEnvironment } from "../lib/settings.js";
import { saveChannelsConfig } from "../channels/settings.js";
import { setR2Binding,type R2Bucket } from "../storage/r2.js";
import { clarionProjectsRoutes } from "./routes.js";

test("Projects: private family, group school resources, public road observation and financial isolation", async () => {
 process.env.JWT_SECRET="synthetic-project-test-secret";
 const client=createClient({url:"file::memory:"});
 const folder=new URL("../db/migrations/",import.meta.url);
 for(const file of readdirSync(folder).filter(f=>f.endsWith(".sql")).sort()){
  for(const sql of splitSqlStatements(readFileSync(new URL(file,folder),"utf8")))await client.execute(sql);
 }
 setD1Binding({
  prepare(sql:string){return{bind(...args:unknown[]){return{sql,args,async all(){const r=await client.execute({sql,args:args as InArgs});return{results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:0}};}}}}},
  async batch(statements:{sql:string;args:InArgs}[]){const rows=await client.batch(statements,"write");return rows.map(r=>({results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:0}}));}
 } as unknown as D1Database);
 resetSchemaCache();invalidateSettingsCache();
 const users=["owner","manager","approver","inspector","outsider","other"];
 const tokens:Record<string,string>={};
 for(const [i,u] of users.entries()){await client.execute({sql:"INSERT INTO users(id,phone,name,password_hash,role) VALUES(?,?,?,?,?)",args:[u,"+25670012300"+i,u,"h","customer"]});tokens[u]=await signToken({sub:u,role:"customer"});}
 const app=new Hono().route("/v1",clarionProjectsRoutes);
 const call=(path:string,method="GET",user?:string,body?:unknown)=>app.request("/v1/clarion/projects"+path,{method,headers:{...(user?{Authorization:"Bearer "+tokens[user]}:{}),"Content-Type":"application/json"},...(body!==undefined?{body:JSON.stringify(body)}:{})});
 const post=(path:string,user:string,body:unknown)=>call(path,"POST",user,body);
 const result=async(res:Response,status:number)=>{const data=await res.json();assert.equal(res.status,status,JSON.stringify(data));return data;};
 try{
  await setPlatformEnvironment("sandbox");await result(await call(""),404);
  await saveChannelsConfig({projects:{sandboxEnabled:true}});await setPlatformEnvironment("live");await result(await call(""),404);await setPlatformEnvironment("sandbox");
  await result(await post("","owner",{title:"Private family house",objective:"Safe house for mother",template:"construction",audience:"public"}),400);
  const family=(await result(await post("","owner",{title:"Private family house",objective:"Safe house for mother",description:"Private description",template:"construction",audience:"private",financeMode:"external"}),201)).id;
  const p="/"+family;
  assert.equal((await result(await call(""),200)).projects.length,0);
  await result(await call(p,"GET","outsider"),404);
  for(const [u,role] of [["manager","manager"],["approver","approver"],["inspector","inspector"]]){
   await result(await post(p+"/invite","owner",{userId:u,role}),200);
   await result(await call(p,"GET",u),404);
   assert.equal((await result(await call("","GET",u),200)).projects[0].invited,true);
   await result(await post(p+"/invite/accept",u,{}),200);
  }
  const walls=(await result(await post(p+"/milestones","manager",{title:"Build walls"}),201)).id;
  const roof=(await result(await post(p+"/milestones","manager",{title:"Roofing",dependsOn:walls}),201)).id;
  await result(await post(p+"/state","manager",{status:"active",reason:"Not manager authority"}),404);
  await result(await post(p+"/draft","owner",{title:"Private family house",objective:"Safe house for mother",description:"Revised private description",template:"construction",audience:"private",financeMode:"external",complexity:"advanced",groupId:null}),200);
  assert.equal((await result(await call(p,"GET","owner"),200)).milestones.length,2);
  await result(await post(p+"/state","owner",{status:"active",reason:"Ready"}),200);
  await client.execute("INSERT INTO channels(id,owner_id,handle,display_name,environment) VALUES('pch','owner','synthetic-project-owner','Project organizer','sandbox')");
  await client.execute("INSERT INTO causes(id,channel_id,owner_id,slug,title,story,goal_ugx,ends_at,status,environment) VALUES('appeal','pch','owner','synthetic-appeal','Synthetic appeal','Purpose',50000,'2027-01-01','live','sandbox')");
  await result(await post(p+"/link-campaign","owner",{causeId:"appeal",audience:"public"}),400);
  await result(await post(p+"/link-campaign","owner",{causeId:"appeal",audience:"public",previewTitle:"Approved family initiative",previewSummary:"Roof initiative public preview only",confirmPublic:true}),200);
  const publicLink=(await result(await call("/linked/campaign/appeal"),200)).projects[0];
  assert.equal(publicLink.title,"Approved family initiative");assert.equal(publicLink.id,undefined);assert.equal(publicLink.previewOnly,true);
  const memberLink=(await result(await call("/linked/campaign/appeal","GET","manager"),200)).projects[0];
  assert.equal(memberLink.id,family);assert.equal(memberLink.title,"Private family house");
  await result(await post(p+"/unlink-campaign","owner",{causeId:"appeal",reason:"Stop public preview"}),200);
  assert.equal((await result(await call("/linked/campaign/appeal"),200)).projects.length,0);
  await result(await post(p+"/draft","owner",{title:"Attempt public switch",objective:"No",audience:"public",publicSummary:"No"}),409);
  await result(await post(p+"/milestones/"+roof,"manager",{status:"done",evidence:"Roof evidence"}),409);
  await result(await post(p+"/milestones/"+walls,"manager",{status:"done",evidence:"Wall inspection"}),200);
  await result(await post(p+"/milestones/"+walls+"/inspect","manager",{result:"accepted",evidence:"Not independent"}),404);
  await result(await post(p+"/milestones/"+walls+"/inspect","inspector",{result:"accepted",evidence:"Independent wall verification"}),201);
  await result(await post(p+"/milestones/"+roof,"manager",{status:"done",evidence:"Roof evidence"}),200);
  const expense=(await result(await post(p+"/expenses","manager",{purpose:"Cement",category:"Materials",supplier:"Synthetic vendor",amountUgx:50000,receiptReference:"TEST-001",milestoneId:walls,quantity:5,unitPriceUgx:10000,expenseDate:"2026-12-22"}),201)).id;
  await result(await post(p+"/expenses/"+expense+"/review","manager",{action:"confirm",reason:"Not independent"}),404);
  await result(await post(p+"/expenses/"+expense+"/review","approver",{action:"confirm",reason:"Matched reported receipt"}),200);
  await result(await post(p+"/expenses/"+expense+"/review","inspector",{action:"delivery",reason:"Inspected delivery"}),200);
  await result(await post(p+"/expenses/"+expense+"/review","approver",{action:"dispute",reason:"Reported quantity mismatch"}),200);
  await result(await post(p+"/state","owner",{status:"completed",reason:"Potential dispute"}),409);
  await result(await post(p+"/expenses/"+expense+"/review","owner",{action:"resolve",reason:"Reconciled evidence"}),200);
  const oldLink=(await result(await post(p+"/expenses/"+expense+"/supplier-link","manager",{}),201)).token;
  const link=(await result(await post(p+"/expenses/"+expense+"/supplier-link","manager",{supplierUserId:"outsider"}),201)).token;
  await result(await post("/supplier-confirm/view","other",{token:oldLink}),404);
  await result(await post("/supplier-confirm/view","other",{token:link}),404);
  const scoped=await result(await post("/supplier-confirm/view","outsider",{token:link}),200);
  assert.equal(scoped.supplier,"Synthetic vendor");assert.equal(scoped.actual_amount,undefined);assert.equal(scoped.project_id,undefined);
  const supplierEvidence={token:link,actualAmount:40000,actualQuantity:5,actualUnitPrice:8000,actualDate:"2026-12-22",transactionReference:"TEST-001"};
  const supplierResult=await result(await post("/supplier-confirm/submit","outsider",supplierEvidence),201);
  assert.equal(supplierResult.mismatch,true);assert.equal(supplierResult.identityVerified,true);
  await result(await post("/supplier-confirm/submit","outsider",supplierEvidence),404);
  assert.equal((await result(await call(p,"GET","owner"),200)).expenses[0].review,"disputed");
  await result(await post(p+"/expenses/"+expense+"/review","owner",{action:"resolve",reason:"Independent discrepancy follow-up"}),200);
  const dup=(await result(await post(p+"/expenses","manager",{purpose:"Second receipt report",category:"Materials",supplier:"synthetic vendor",amountUgx:50000,receiptReference:"test-001"}),201)).id;
  const flagged=(await result(await call(p,"GET","owner"),200)).expenses.find((x:{id:string})=>x.id===dup);
  assert.equal(flagged.duplicate_reference_flag,1);assert.equal(flagged.review,"disputed");
  await result(await post(p+"/expenses/"+dup+"/review","owner",{action:"resolve",reason:"Reviewed duplicate reference; external report only"}),200);
  const detail=await result(await call(p,"GET","owner"),200);
  assert.equal(detail.project.complexity,"advanced");assert.equal(detail.inspections.length,1);assert.equal(detail.supplierResponses[0].actual_amount,40000);const original=detail.expenses.find((x:{id:string})=>x.id===expense);assert.equal(original.quantity,5);assert.equal(original.unit_price_ugx,10000);assert.equal(original.review,"resolved");assert.equal(original.delivery,"confirmed");
  // Procurement and protected receipt lifecycle, using synthetic R2 binding.
  const objects=new Map<string,Uint8Array>();
  setR2Binding({put:async(key:string,value:Uint8Array)=>{objects.set(key,value);},get:async(key:string)=>{const v=objects.get(key);return v?{body:new Blob([Buffer.from(v)]).stream()}:null;},delete:async(key:string)=>{objects.delete(key);}} as unknown as R2Bucket);
  const proc=(await result(await post(p+"/procurement","manager",{purpose:"Roofing sheets",quantity:10,unit:"sheets",milestoneId:roof}),201)).id;
  const q1=(await result(await post(p+"/procurement/"+proc+"/quotes","manager",{supplier:"A",unitPriceUgx:20000,validUntil:"2099-12-31",terms:"Delivery included"}),201)).id;
  const q2=(await result(await post(p+"/procurement/"+proc+"/quotes","manager",{supplier:"B",unitPriceUgx:18000,validUntil:"2099-12-31",terms:"Collect at store"}),201)).id;
  const view=await result(await call(p+"/procurement","GET","approver"),200);assert.equal(view.quotes[0].id,q2);assert.equal(view.quotes[0].total_ugx,180000);
  await result(await call(p+"/procurement","GET","outsider"),404);
  await result(await post(p+"/procurement/"+proc+"/select","manager",{quoteId:q1,reason:"Choose own quote",noConflict:true}),404);
  await result(await post(p+"/procurement/"+proc+"/select","approver",{quoteId:q1,reason:"Delivery included",noConflict:true}),200);
  await result(await post(p+"/procurement/"+proc+"/select","owner",{quoteId:q2,reason:"Cannot overwrite",noConflict:true}),409);
  const fixture={subjectKind:"expense",subjectId:expense,name:"synthetic.pdf",base64:Buffer.from("%PDF-1.7 synthetic").toString("base64")};
  await result(await post(p+"/documents","manager",{...fixture,base64:Buffer.from("<script>bad</script>").toString("base64")}),400);
  const doc=(await result(await post(p+"/documents","manager",fixture),201)).id;
  assert.equal((await result(await post(p+"/documents","manager",fixture),200)).id,doc);
  await result(await call(p+"/documents/"+doc,"GET","outsider"),404);
  const download=await result(await call(p+"/documents/"+doc,"GET","approver"),200);assert.equal(download.base64,fixture.base64);assert.equal(download.storage_key,undefined);
  const revokedIssuerLink=(await result(await post(p+"/expenses/"+expense+"/supplier-link","manager",{}),201)).token;
  await result(await post(p+"/revoke","owner",{userId:"manager"}),200);await result(await call(p,"GET","manager"),404);await result(await call(p+"/documents/"+doc,"GET","manager"),404);await result(await post("/supplier-confirm/view","outsider",{token:revokedIssuerLink}),404);
  await result(await post(p+"/state","owner",{status:"completed",reason:"Finished and checked",assetOwner:"Family custodian",maintenance:"Annual roofing inspection"}),200);
  await result(await call(p+"/report"),404);
  await result(await call(p+"/report?audience=members","GET","outsider"),404);
  const report=await result(await call(p+"/report?audience=members","GET","owner"),200);
  assert.equal(report.financial.mode,"reported outside Peebee");assert.equal(report.milestones.length,2);
  const portfolio=await result(await call("/portfolio","GET","owner"),200);assert.ok(portfolio.items.some((x:{id:string;status:string})=>x.id===family&&x.status==="completed"));
  assert.ok(!(await result(await call("/portfolio","GET","manager"),200)).items.some((x:{id:string})=>x.id===family));
  await result(await post(p+"/reuse","manager",{title:"Unauthorised copy",objective:"Other",includeMilestones:true,confirm:true}),404);
  const clone=(await result(await post(p+"/reuse","owner",{title:"Another family home",objective:"A new plan",includeMilestones:true,confirm:true}),201)).id;
  const copied=await result(await call("/"+clone,"GET","owner"),200);assert.equal(copied.project.audience,"private");assert.equal(copied.project.finance_mode,"none");assert.equal(copied.project.status,"draft");assert.equal(copied.members.length,0);assert.equal(copied.expenses.length,0);assert.equal(copied.links.length,0);assert.equal(copied.updates.length,0);assert.equal(copied.milestones.length,2);assert.ok(copied.milestones.every((x:{status:string;evidence:string;due_date:string|null})=>x.status==="planned"&&x.evidence===""&&x.due_date===null));assert.ok(copied.milestones.some((x:{depends_on:string|null})=>x.depends_on&&x.depends_on!==walls));
  await result(await post(p+"/expenses","owner",{purpose:"After closure",category:"x",supplier:"x",amountUgx:5}),409);
  const pooled=(await result(await post("","owner",{title:"Pooled wedding draft",objective:"Plan wedding",template:"events",financeMode:"pooled",seedMilestones:true}),201)).id;
  assert.ok((await result(await call("/"+pooled,"GET","owner"),200)).milestones.length>0);
  await result(await post("/"+pooled+"/state","owner",{status:"active",reason:"Do not enable money"}),409);

  // Group-owned private education project, nonfinancial resource delivery and membership boundary.
  await client.execute("INSERT INTO clarion_groups(id,owner_id,name,admission,publish_role,member_list_visible) VALUES('school','owner','Alumni','private','owner',0)");
  await client.execute("INSERT INTO clarion_group_profiles(group_id,environment) VALUES('school','sandbox')");
  await client.execute("INSERT INTO clarion_group_members(group_id,user_id,role,tier,status) VALUES('school','owner','owner','free','active'),('school','manager','member','free','active')");
  await result(await post("","manager",{title:"Not owner",objective:"Test",groupId:"school",audience:"members"}),404);
  const school=(await result(await post("","owner",{title:"School library",objective:"Collect 30 books",template:"education",groupId:"school",audience:"members"}),201)).id;
  const s="/"+school;
  const resource=(await result(await post(s+"/resources","owner",{title:"Storybooks",unit:"books",target:30}),201)).id;
  await result(await post(s+"/state","owner",{status:"active",reason:"Ready for donations of books"}),200);
  await result(await call(s,"GET","manager"),200);await result(await call(s,"GET","outsider"),404);
  assert.equal((await result(await call("/linked/group/school","GET","manager"),200)).projects[0].id,school);
  await result(await call("/linked/group/school","GET","outsider"),404);
  await result(await post(s+"/expenses","owner",{purpose:"Not monetary",supplier:"Test",category:"test",amountUgx:5}),409);
  await result(await post(s+"/resources/"+resource+"/offer","manager",{quantity:30,requestId:"school-offer-1"}),201);
  await result(await post(s+"/resources/"+resource+"/offer","manager",{quantity:30,requestId:"school-offer-1"}),200);
  await result(await post(s+"/resources/"+resource+"/offer","owner",{quantity:1,requestId:"school-offer-2"}),409);
  await result(await post(s+"/offers/school-offer-1","owner",{action:"deliver",received:25}),200);
  const schoolDetail=await result(await call(s,"GET","manager"),200);assert.equal(schoolDetail.resources[0].delivered,25);assert.equal(schoolDetail.resources[0].committed,0);assert.equal(schoolDetail.expenses.length,0);
  await client.execute("UPDATE clarion_group_members SET status='removed' WHERE group_id='school' AND user_id='manager'");
  await result(await call(s,"GET","manager"),404);await result(await call("/linked/group/school","GET","manager"),404);

  const road=(await result(await post("","owner",{title:"Road observation project",objective:"Private organizer working note",publicSummary:"Monitor road repairs",template:"community",audience:"public",communityMonitor:true}),201)).id;
  const r="/"+road;await result(await call(r),404);
  await result(await post(r+"/state","owner",{status:"active",reason:"Public summary checked"}),200);
  await result(await post(r+"/updates","owner",{kind:"progress",audience:"members",body:"PRIVATE progress"}),201);
  const obs=(await result(await post(r+"/updates","outsider",{kind:"observation",audience:"public",body:"Synthetic pothole observation",observedOn:"2026-12-22",locationLabel:"General road area"}),201)).id;
  let publicView=await result(await call(r),200);assert.equal(publicView.project.objective,"Monitor road repairs");assert.equal(publicView.updates.length,0);assert.equal(publicView.expenses.length,0);assert.equal(publicView.members.length,0);
  await result(await post(r+"/observations/"+obs+"/review","outsider",{publish:true,reason:"Forbidden"}),404);
  await result(await post(r+"/observations/"+obs+"/review","owner",{publish:true,reason:"Safe public observation"}),200);
  publicView=await result(await call(r),200);assert.equal(publicView.updates[0].kind,"observation");assert.equal(publicView.updates.length,1);
  const publicReport=await result(await call(r+"/report"),200);assert.equal(publicReport.summary.objective,"Monitor road repairs");assert.equal(publicReport.financial,null);assert.equal(publicReport.milestones.length,0);assert.equal(publicReport.updates.length,1);assert.ok(!JSON.stringify(publicReport).includes("PRIVATE progress"));
  await result(await call(r+"/report?audience=members"),404);
  assert.deepEqual((await result(await call(""),200)).projects.map((x:{id:string})=>x.id),[road]);
  assert.equal(Number((await client.execute("SELECT COUNT(*) n FROM clarion_project_audit")).rows[0].n)>20,true);
 }finally{setD1Binding(undefined);resetSchemaCache();invalidateSettingsCache();client.close();}
});
