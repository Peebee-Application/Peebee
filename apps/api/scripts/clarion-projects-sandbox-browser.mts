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
const app=new Hono().route("/v1",clarionProjectsRoutes).route("/v1",projectFinanceRoutes);
const call=async(path:string,user:string,body?:unknown)=>{const r=await app.request("/v1/clarion/projects"+path,{method:body===undefined?"GET":"POST",headers:{Authorization:"Bearer "+tokens[user],"Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)})});assert.ok(r.ok,await r.clone().text());return r.json();};
let browser:Awaited<ReturnType<typeof chromium.launch>>|undefined;
try{
 await setPlatformEnvironment("sandbox");await saveChannelsConfig({projects:{sandboxEnabled:true,sandboxWalletEnabled:true}});
 const p=await call("","owner",{title:"Synthetic family roof",objective:"Complete a safe roof",template:"construction",audience:"private",complexity:"collaborative",financeMode:"pooled"}),root="/"+p.id,finance=root+"/finance";
 for(const [u,role] of [["app1","approver"],["app2","approver"],["payer","member"]]){await call(root+"/invite","owner",{userId:u,role});await call(root+"/invite/accept",u,{});}
 const rule=await call(finance+"/rules","owner",{terms:"Synthetic voluntary contributions; proportional unused returns.",thresholdUgx:5000,disposition:"proportional_return",categories:[{label:"Roof",cap:10000}]});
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
 await call(gm,"owner",{purpose:"Voluntary lab funding",fundingCapUgx:100000,thresholdUgx:10000,categories:[{label:"Equipment",cap:100000}],terms:"No existing group balances; proportional refund.",roleAssignments:[{userId:"app1",role:"approver"},{userId:"app2",role:"approver"}],confirmGroupDisclosure:true,confirmNoExistingFunds:true});
 browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:["--no-sandbox","--disable-dev-shm-usage"]});
 const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block"});
 const user={id:"payer",name:"Synthetic payer",phone:"+256700123103",phoneVerifiedAt:"2026-12-22",emailVerifiedAt:null,role:"customer",status:"active",passwordSet:true,forcePasswordChange:false,hasProfilePhoto:false};
 await context.addInitScript(({user,token})=>{localStorage.setItem("peebee_customer_user",JSON.stringify(user));localStorage.setItem("peebee_customer_token",token);localStorage.setItem("peebee_platform_environment","sandbox");},{user,token:tokens.payer});
 const settings=JSON.parse(readFileSync(new URL("../../customer/lib/practice/settings.fixture.json",import.meta.url),"utf8"));settings.platformEnvironment="sandbox";settings.practiceModeEnabled=false;
 const requests:{path:string;method:string;status:number}[]=[],errors:string[]=[],external:string[]=[];
 await context.route("**/*",async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.origin!==origin){external.push(url.origin);return route.abort();}
  if(!url.pathname.startsWith("/v1/"))return route.continue();
  if(url.pathname==="/v1/settings")return route.fulfill({json:{settings}});
  if(url.pathname==="/v1/auth/me")return route.fulfill({json:{user}});
  if(/^\/v1\/clarion\/projects(?:\/|$)/.test(url.pathname)){const result=await app.request(url.pathname+url.search,{method:req.method(),headers:req.headers(),body:req.postData()??undefined});requests.push({path:url.pathname,method:req.method(),status:result.status});return route.fulfill({status:result.status,contentType:"application/json",body:await result.text()});}
  return route.fulfill({status:404,json:{error:"synthetic_fixture_unavailable"}});
 });
 const page=await context.newPage();page.on("pageerror",err=>errors.push(err.message));page.on("console",message=>{if(message.type()==="error"&&message.text().includes("same key"))errors.push(message.text());});
 const full=origin+"/clarion/projects?open="+encodeURIComponent(p.id);
 const balance=async()=>Number((await db.execute("SELECT wallet_balance_sandbox n FROM users WHERE id='payer'")).rows[0].n);
 await page.goto(full,{waitUntil:"domcontentloaded",timeout:120000});
 await page.getByRole("heading",{name:"Synthetic family roof",exact:true}).waitFor({timeout:30000});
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
 const persistentCalls=requests.length;
 await page.setViewportSize({width:390,height:844});
 await page.goto(origin+"/clarion/projects?practice=ui",{waitUntil:"domcontentloaded",timeout:120000});
 await page.getByRole("heading",{name:"Projects",exact:true}).first().waitFor({timeout:30000});
 await page.waitForTimeout(1200);
 assert.equal(requests.length,persistentCalls,"UI-only Practice must not contact persistent sandbox projects");
 assert.equal(await balance(),99000);
 assert.deepEqual(errors,[]);
 console.log("PASS real migrated sandbox database: mobile review, web reload, one confirmed synthetic wallet debit, balanced project ledger, zero live movement; UI Practice no persistent calls; no browser errors or overflow.");
}finally{await browser?.close();setD1Binding(undefined);resetSchemaCache();invalidateSettingsCache();db.close();}
