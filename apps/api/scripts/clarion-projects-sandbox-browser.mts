// Actual migrated synthetic DB + Customer/web entry points. Start loopback Customer dev first.
import { chromium } from "../../customer/node_modules/playwright/index.mjs";
import assert from "node:assert/strict";
import { readFileSync,readdirSync } from "node:fs";
import { createClient,type InArgs } from "@libsql/client/node";
import { Hono } from "hono";
import { signToken } from "../src/auth/jwt.js";
import { setD1Binding,type D1Database } from "../src/db/client.js";
import { splitSqlStatements } from "../src/db/split-sql.js";
import { resetSchemaCache } from "../src/lib/schema.js";
import { invalidateSettingsCache,setPlatformEnvironment } from "../src/lib/settings.js";
import { saveChannelsConfig } from "../src/channels/settings.js";
import { clarionProjectsRoutes } from "../src/clarion-projects/routes.js";
import { projectFinanceRoutes } from "../src/clarion-projects/finance-routes.js";
const origin=process.env.PROJECTS_TEST_URL??"http://127.0.0.1:3096";
if(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin))throw Error("Only a loopback Customer server is permitted.");
process.env.JWT_SECRET="synthetic-project-browser-only";
const db=createClient({url:"file::memory:"}),folder=new URL("../src/db/migrations/",import.meta.url);
for(const file of readdirSync(folder).filter(f=>f.endsWith(".sql")).sort())for(const sql of splitSqlStatements(readFileSync(new URL(file,folder),"utf8")))await db.execute(sql);
setD1Binding({
 prepare(sql:string){return{bind(...args:unknown[]){return{sql,args,async all(){const r=await db.execute({sql,args:args as InArgs});return{results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:0}};}}}}},
 async batch(statements:{sql:string;args:InArgs}[]){const rows=await db.batch(statements,"write");return rows.map(r=>({results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:0}}));}
} as unknown as D1Database);
resetSchemaCache();invalidateSettingsCache();
const users=["owner","app1","app2","payer"],tokens:Record<string,string>={};
for(const [i,u] of users.entries()){
 await db.execute({sql:"INSERT INTO users(id,phone,name,password_hash,role,wallet_balance_sandbox,wallet_balance) VALUES(?,?,?,?,?,100000,0)",args:[u,"+25670012310"+i,"Synthetic "+u,"h","customer"]});
 await db.execute({sql:"INSERT INTO personal_wallets(user_id,activated_by) VALUES(?,?)",args:[u,u]});tokens[u]=await signToken({sub:u,role:"customer"});
}
await db.execute("INSERT INTO users(id,phone,name,password_hash,role,admin_role) VALUES('admin-test','+256700998773','Synthetic Admin','h','admin','super_admin')");tokens["admin-test"]=await signToken({sub:"admin-test",role:"admin"});
const app=new Hono().route("/v1",clarionProjectsRoutes).route("/v1",projectFinanceRoutes);
const call=async(path:string,user:string,body?:unknown)=>{const r=await app.request("/v1/clarion/projects"+path,{method:body===undefined?"GET":"POST",headers:{Authorization:"Bearer "+tokens[user],"Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)})});assert.ok(r.ok,await r.clone().text());return r.json();};
let browser:Awaited<ReturnType<typeof chromium.launch>>|undefined;
try{
 await setPlatformEnvironment("sandbox");await saveChannelsConfig({projects:{sandboxEnabled:true,sandboxWalletEnabled:true}});
 const p=await call("","owner",{title:"Synthetic family roof",objective:"Complete a safe roof",template:"construction",audience:"private",complexity:"collaborative",financeMode:"pooled"}),root="/"+p.id,finance=root+"/finance";
 for(const [u,role] of [["app1","approver"],["app2","approver"],["payer","member"]]){await call(root+"/invite","owner",{userId:u,role});await call(root+"/invite/accept",u,{});}
 const rule=await call(finance+"/rules","owner",{terms:"Synthetic voluntary contributions; proportional unused returns.",thresholdUgx:5000,disposition:"proportional_return",categories:[{label:"Roof",cap:10000},{label:"Furniture",cap:10000}]});
 for(const u of ["app1","app2","payer"])await call(finance+"/accept",u,{ruleId:rule.id,confirmed:true});
 await call(finance+"/open","owner",{});
 const budget=(await call(finance,"owner")).budgets[0];
 const rev=await call(root+"/revisions","owner",{kind:"budget_cap",targetId:budget.id,cap:11000,reason:"Need more roofing materials"});
 const purchase=await call(root+"/procurement","owner",{purpose:"Roof sheets",quantity:10,unit:"sheets"});
 await call(root+"/procurement/"+purchase.id+"/quotes","owner",{supplier:"Synthetic A",unitPriceUgx:2000,validUntil:"2099-12-31",terms:"Delivery included"});
 await call(root+"/procurement/"+purchase.id+"/quotes","owner",{supplier:"Synthetic B",unitPriceUgx:1800,validUntil:"2099-12-31",terms:"Collect at store"});

 await db.execute("INSERT INTO clarion_groups(id,owner_id,name,admission,publish_role,member_list_visible) VALUES('synthetic-alumni','owner','Synthetic alumni committee','private','owner',0)");
 await db.execute("INSERT INTO clarion_group_profiles(group_id,environment) VALUES('synthetic-alumni','sandbox')");
 await db.execute("INSERT INTO clarion_group_members(group_id,user_id,role,tier,status) VALUES('synthetic-alumni','owner','owner','free','active'),('synthetic-alumni','payer','member','free','active'),('synthetic-alumni','app1','member','free','active'),('synthetic-alumni','app2','member','free','active')");
 const gp=await call("","owner",{title:"Synthetic alumni project",objective:"Science lab",template:"education",groupId:"synthetic-alumni",financeMode:"pooled",audience:"members",complexity:"advanced"});
 const gm="/"+gp.id+"/group-mandate";
 const groupVote=await call(gm,"owner",{purpose:"Voluntary lab funding",fundingCapUgx:100000,thresholdUgx:10000,categories:[{label:"Equipment",cap:100000}],terms:"No existing group balances; proportional refund.",roleAssignments:[{userId:"app1",role:"approver"},{userId:"app2",role:"approver"}],confirmGroupDisclosure:true,confirmNoExistingFunds:true});
 const road=await call("","owner",{title:"Synthetic community road",objective:"Private internal note",publicSummary:"Public road monitoring",audience:"public",communityMonitor:true,template:"community"});
 const roadPath="/"+road.id;await call(roadPath+"/state","owner",{status:"active",reason:"Publish public summary"});
 const inst=await call(roadPath+"/institution","owner",{organizationLabel:"Synthetic roads office",publicReference:"https://example.invalid/road",authorityExplanation:"Synthetic review only",confirmSimulation:true});
 await call("/institution-admin/"+inst.id+"/review","admin-test",{decision:"sandbox_approved",reason:"Synthetic fixture",confirmSyntheticOnly:true});
 await call(roadPath+"/institution/reports","owner",{reportDate:"2026-12-22",body:"Synthetic institution progress",publicReference:"https://example.invalid/report",confirmPublic:true});
 await call(root+"/associations","owner",{kind:"celebration",label:"Wedding planning only",purpose:"Coordinate ceremony",confirmMembersOnly:true});
 browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:["--no-sandbox","--disable-dev-shm-usage"]});
 const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block"});
 const user={id:"payer",name:"Synthetic payer",phone:"+256700123103",phoneVerifiedAt:"2026-12-22",emailVerifiedAt:null,role:"customer",status:"active",passwordSet:true,forcePasswordChange:false,hasProfilePhoto:false};
 await context.addInitScript(({user,token})=>{localStorage.setItem("peebee_customer_user",JSON.stringify(user));localStorage.setItem("peebee_customer_token",token);localStorage.setItem("peebee_platform_environment","sandbox");},{user,token:tokens.payer});
 const settings=JSON.parse(readFileSync(new URL("../../customer/lib/practice/settings.fixture.json",import.meta.url),"utf8"));settings.platformEnvironment="sandbox";settings.practiceModeEnabled=false;
 const requests:{path:string;method:string;status:number}[]=[],errors:string[]=[],external:string[]=[];
 const initiated:{method:string;path:string;practiceDocument:boolean}[]=[];
 let pendingProjectRequests=0,practiceDocumentCommitted=false;
 await context.route("**/*",async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.origin!==origin){external.push(url.origin);return route.abort();}
  if(!url.pathname.startsWith("/v1/"))return route.continue();
  if(url.pathname==="/v1/settings")return route.fulfill({json:{settings}});
  if(url.pathname==="/v1/auth/me")return route.fulfill({json:{user}});
  if(/^\/v1\/clarion\/projects(?:\/|$)/.test(url.pathname)){
   pendingProjectRequests++;
   try{const result=await app.request(url.pathname+url.search,{method:req.method(),headers:req.headers(),body:req.postData()??undefined});requests.push({path:url.pathname,method:req.method(),status:result.status});return await route.fulfill({status:result.status,contentType:"application/json",body:await result.text()});}
   finally{pendingProjectRequests--;}
  }
  return route.fulfill({status:404,json:{error:"synthetic_fixture_unavailable"}});
 });
 const page=await context.newPage();page.on("pageerror",err=>errors.push(err.message));page.on("console",message=>{if(message.type()==="error"&&message.text().includes("same key"))errors.push(message.text());});
 page.on("framenavigated",frame=>{if(frame===page.mainFrame())practiceDocumentCommitted=new URL(frame.url()).searchParams.get("practice")==="ui";});
 page.on("request",request=>{const url=new URL(request.url());if(/^\/v1\/clarion\/projects(?:\/|$)/.test(url.pathname))initiated.push({path:url.pathname,method:request.method(),practiceDocument:practiceDocumentCommitted||new URL(request.frame().url()).searchParams.get("practice")==="ui"});});
 const full=origin+"/clarion/projects?open="+encodeURIComponent(p.id);
 const balance=async()=>Number((await db.execute("SELECT wallet_balance_sandbox n FROM users WHERE id='payer'")).rows[0].n);
 await page.goto(full,{waitUntil:"domcontentloaded",timeout:120000});
 await page.getByRole("heading",{name:"Synthetic family roof",exact:true}).waitFor({timeout:30000});
 await page.getByRole("button",{name:"Review related plans and order evidence"}).click();
 await page.getByText("Wedding planning only · celebration",{exact:true}).waitFor();
 await page.getByText("Planning only — not linked",{exact:true}).waitFor();
 await page.getByRole("button",{name:"Preview member report"}).click();
 await page.getByText("Audience: members",{exact:true}).waitFor();
 assert.equal(await page.getByRole("button",{name:"Preview public report"}).count(),0);
 await page.getByRole("button",{name:"Expenses",exact:true}).click();
 await page.getByRole("heading",{name:"Project funds — sandbox only"}).waitFor();
 await page.getByRole("button",{name:"Open procurement and documents"}).click();
 await page.getByText(/Synthetic B · UGX 18,000/).waitFor();
 await page.getByRole("button",{name:"Open staged payments"}).click();
 await page.getByRole("button",{name:"Open staged payments"}).waitFor({state:"hidden"});
 await page.getByRole("button",{name:"Open change decisions"}).click();
 await page.getByText("Need more roofing materials").waitFor();
 await page.getByRole("button",{name:"Approve this change"}).click();
 await page.getByText(/1 of 4 approved/).waitFor();
 assert.equal((await call(root+"/revisions","payer")).votes.find((v:{revision_id:string;user_id:string})=>v.revision_id===rev.id&&v.user_id==="payer").decision,"approve");

 await page.getByRole("button",{name:"Contribute",exact:true}).click();
 await page.getByLabel("Contribution amount (UGX)").fill("1000");
 await page.getByRole("button",{name:"Review contribution"}).click();
 await page.getByRole("heading",{name:"Review sandbox contribution"}).waitFor();
 assert.equal(await balance(),100000);assert.equal(requests.filter(r=>r.path.endsWith("/contribute")&&r.method==="POST").length,0);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await page.setViewportSize({width:1280,height:900});
 await page.goto(origin+"/clarion-web/projects?open="+encodeURIComponent(p.id),{waitUntil:"domcontentloaded",timeout:120000});
 await page.getByRole("heading",{name:"Synthetic family roof",exact:true}).waitFor({timeout:30000});
 await page.getByRole("button",{name:"Expenses",exact:true}).click();
 await page.getByRole("heading",{name:"Review sandbox contribution"}).waitFor();
 assert.equal(await balance(),100000,"Reload never auto-charges");
 await page.getByRole("button",{name:"Confirm sandbox contribution",exact:true}).click();
 await page.getByText(/Sandbox receipt:/).waitFor();
 assert.equal(await balance(),99000);assert.equal(requests.filter(r=>r.path.endsWith("/contribute")&&r.method==="POST"&&r.status>=200&&r.status<300).length,1);
 assert.equal(Number((await db.execute("SELECT COUNT(*) n FROM clarion_project_contributions")).rows[0].n),1);
 assert.equal(Number((await db.execute("SELECT SUM(wallet_balance) n FROM users")).rows[0].n),0);
 assert.equal((await call(finance,"payer")).available,1000);
 const cats=(await call(finance,"owner")).budgets,source=cats.find((x:{label:string})=>x.label==="Roof").id,target=cats.find((x:{label:string})=>x.label==="Furniture").id;
 await call(finance+"/contribute","owner",{amount:500,restriction:source,ruleId:rule.id,requestKey:"browser-restriction",method:"wallet",confirm:true});
 const change=await call(finance+"/restriction-changes","owner",{sourceCategory:source,targetCategory:target,reason:"Synthetic purpose redirection",confirmAffectedDisclosure:true});
 await page.getByRole("button",{name:"Review purpose change decisions"}).click();
 await page.getByText("Synthetic purpose redirection",{exact:true}).waitFor();
 await page.getByRole("button",{name:"Consent to exact redirection"}).click();
 await page.getByText(/1 of 4 approved/).waitFor();
 assert.equal((await call("/my-restriction-decisions/list","payer")).decisions.find((x:{id:string})=>x.id===change.id).decision,"approve");

 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.deepEqual(errors,[]);
 await page.setViewportSize({width:390,height:844});
 await page.goto(origin+"/clarion/projects?open="+encodeURIComponent(gp.id),{waitUntil:"domcontentloaded",timeout:120000});
 await page.getByRole("heading",{name:"Synthetic alumni project",exact:true}).waitFor({timeout:30000});
 await page.getByRole("button",{name:"Expenses",exact:true}).click();
 await page.getByRole("button",{name:"Review group mandate"}).click();
 await page.getByText("Voluntary lab funding",{exact:true}).waitFor();
 await page.getByRole("button",{name:"Approve voluntary-only mandate"}).click();
 await page.getByText(/1 of 4 eligible voters approved/).waitFor();
 assert.equal((await call(gm,"payer")).moneyEnabled,false);
 assert.equal(await page.getByRole("button",{name:"Contribute",exact:true}).count(),0);
 assert.equal(await balance(),99000);
 for(const u of ["owner","app1","app2"])await call(gm+"/"+groupVote.id+"/vote",u,{decision:"approve",confirmVoluntaryOnly:true});
 await call(gm+"/"+groupVote.id+"/finalize","owner",{});
 await call(gm+"/"+groupVote.id+"/bind-sandbox","owner",{confirmVoluntaryOnly:true,confirmSandbox:true});
 const gf="/"+gp.id+"/finance",gr=(await call(gf,"owner")).rule.id;
 for(const u of ["app1","app2","payer"])await call(gf+"/accept",u,{ruleId:gr,confirmed:true});
 await call(gf+"/open","owner",{});
 await page.reload({waitUntil:"domcontentloaded",timeout:120000});
 await page.getByRole("heading",{name:"Synthetic alumni project",exact:true}).waitFor({timeout:30000});
 await page.getByRole("button",{name:"Expenses",exact:true}).click();
 await page.getByRole("button",{name:"Review group mandate"}).click();
 await page.getByRole("heading",{name:"Project funds — sandbox only"}).waitFor();
 await page.getByRole("button",{name:"Contribute",exact:true}).click();
 await page.getByLabel("Contribution amount (UGX)").fill("1000");
 await page.getByRole("button",{name:"Review contribution"}).click();
 await page.getByRole("heading",{name:"Review sandbox contribution"}).waitFor();
 assert.equal(await balance(),99000);
 await page.setViewportSize({width:1280,height:900});
 await page.goto(origin+"/clarion-web/projects?open="+encodeURIComponent(gp.id),{waitUntil:"domcontentloaded",timeout:120000});
 await page.getByRole("heading",{name:"Synthetic alumni project",exact:true}).waitFor({timeout:30000});
 await page.getByRole("button",{name:"Expenses",exact:true}).click();
 await page.getByRole("button",{name:"Review group mandate"}).click();
 await page.getByRole("heading",{name:"Review sandbox contribution"}).waitFor();
 assert.equal(await balance(),99000);
 await page.getByRole("button",{name:"Confirm sandbox contribution",exact:true}).click();
 await page.getByText(/Sandbox receipt:/).waitFor();
 assert.equal(await balance(),98000);
 assert.equal(requests.filter(r=>r.path==="/v1/clarion/projects"+gf+"/contribute"&&r.method==="POST"&&r.status>=200&&r.status<300).length,1);
 assert.equal(Number((await db.execute({sql:"SELECT COUNT(*) n FROM clarion_project_contributions WHERE project_id=? AND user_id='payer'",args:[gp.id]})).rows[0].n),1);
 assert.equal((await call(gf,"payer")).available,1000);
 assert.equal(Number((await db.execute("SELECT SUM(wallet_balance) n FROM users")).rows[0].n),0);
 await page.goto(origin+"/clarion-web/projects?open="+encodeURIComponent(road.id),{waitUntil:"domcontentloaded",timeout:120000});
 await page.getByRole("heading",{name:"Synthetic community road",exact:true}).waitFor({timeout:30000});
 await page.getByRole("button",{name:"Updates",exact:true}).click();
 await page.getByRole("button",{name:"Review institution reports"}).click();
 await page.getByText("Synthetic institution progress",{exact:true}).waitFor();
 await page.getByText("Not verified real-world authority.",{exact:true}).waitFor();
 assert.equal(await page.getByText("Private internal note",{exact:true}).count(),0);
 // Distinguish outgoing sandbox reads (the previous document can still be alive
 // until navigation commits) from requests initiated by the Practice document.
 // This directly exercises the transition, and then independently tests a
 // clean Practice document with the original strict request-count assertion.
 const transitionStart=initiated.length;
 await page.setViewportSize({width:390,height:844});
 await page.goto(origin+"/clarion/projects?practice=ui",{waitUntil:"domcontentloaded",timeout:120000});
 await page.getByRole("heading",{name:"Projects",exact:true}).first().waitFor({timeout:30000});
 assert.equal(await page.evaluate(()=>window.__peebeePracticeSession?.role==="customer"),true);
 await page.waitForTimeout(1200);
 assert.equal(practiceDocumentCommitted,true);
 assert.deepEqual(initiated.slice(transitionStart).filter(r=>r.practiceDocument||r.method!=="GET"),[],"Neither the Practice document nor the transition may initiate persistent writes; the Practice document must initiate no persistent reads either");
 await page.close();
 for(let i=0;i<100&&pendingProjectRequests;i++)await new Promise(resolve=>setTimeout(resolve,50));
 assert.equal(pendingProjectRequests,0,"Outgoing sandbox requests must finish before independent count check");
 const persistentCalls=requests.length;
 const cleanPractice=await context.newPage();cleanPractice.on("pageerror",err=>errors.push(err.message));
 await cleanPractice.goto(origin+"/clarion/projects?practice=ui",{waitUntil:"domcontentloaded",timeout:120000});
 await cleanPractice.getByRole("heading",{name:"Projects",exact:true}).first().waitFor({timeout:30000});
 assert.equal(await cleanPractice.evaluate(()=>window.__peebeePracticeSession?.role==="customer"),true);
 await cleanPractice.waitForTimeout(1200);
 assert.equal(requests.length,persistentCalls,"UI-only Practice must not contact persistent sandbox projects");
 assert.equal(pendingProjectRequests,0);
 assert.equal(await balance(),98000);
 assert.deepEqual(errors,[]);
 console.log("PASS real migrated sandbox database: private and group mobile/web checkout each confirmed once, restricted-purpose consent, institution report privacy, zero live movement; direct Practice transition no writes or Practice-document reads, clean Practice request count unchanged; no browser errors or overflow.");
}finally{await browser?.close();setD1Binding(undefined);resetSchemaCache();invalidateSettingsCache();db.close();}
