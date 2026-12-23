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
 await setPlatformEnvironment("live");await saveChannelsConfig({projects:{livePlanningEnabled:true}});
 const p=await call("","payer",{title:"Live synthetic school books",objective:"Coordinate donated books without payments",audience:"public",publicSummary:"Book collection",financeMode:"none",complexity:"collaborative"});
 const root="/"+p.id;
 await call(root+"/state","payer",{status:"active",reason:"Publish coordination"});
 await call(root+"/resources","payer",{title:"School books",unit:"books",target:30,audience:"public"});
 browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:["--no-sandbox","--disable-dev-shm-usage"]});
 const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block"});
 const user={id:"payer",name:"Synthetic payer",phone:"+256700123103",phoneVerifiedAt:"2026-12-22",emailVerifiedAt:null,role:"customer",status:"active",passwordSet:true,forcePasswordChange:false,hasProfilePhoto:false};
 await context.addInitScript(({user,token})=>{localStorage.setItem("peebee_customer_user",JSON.stringify(user));localStorage.setItem("peebee_customer_token",token);localStorage.setItem("peebee_platform_environment","live");},{user,token:tokens.payer});
 const settings=JSON.parse(readFileSync(new URL("../../customer/lib/practice/settings.fixture.json",import.meta.url),"utf8"));settings.platformEnvironment="live";settings.practiceModeEnabled=false;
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
 await page.goto(origin+"/clarion/projects?open="+encodeURIComponent(p.id),{waitUntil:"domcontentloaded",timeout:120000});
 await page.getByRole("heading",{name:"Live synthetic school books",exact:true}).waitFor({timeout:45000});
 await page.getByText("Live project planning. Coordinate work and resources; payments remain unavailable.",{exact:true}).waitFor();
 assert.equal(await page.getByRole("button",{name:"Expenses",exact:true}).count(),0);
 await page.getByRole("button",{name:"Add milestone",exact:true}).first().click();
 await page.getByLabel("Milestone",{exact:true}).fill("Books arrived");
 await page.getByRole("button",{name:"Add milestone",exact:true}).last().click();
 await page.getByText("Books arrived",{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await page.setViewportSize({width:1280,height:900});
 await page.goto(origin+"/clarion-web/projects?open="+encodeURIComponent(p.id),{waitUntil:"domcontentloaded",timeout:120000});
 await page.getByRole("heading",{name:"Live synthetic school books",exact:true}).waitFor({timeout:45000});
 await page.getByText("Books arrived",{exact:true}).waitFor();
 await page.getByRole("button",{name:"Offer books",exact:true}).click();
 await page.getByLabel("Quantity offered").fill("3");
 await page.getByRole("button",{name:"Offer resources",exact:true}).click();
 await page.getByText(/3 pledged/).first().waitFor();
 assert.equal(Number((await db.execute("SELECT SUM(wallet_balance) n FROM users")).rows[0].n),0);
 assert.equal(Number((await db.execute("SELECT COUNT(*) n FROM clarion_project_contributions")).rows[0].n),0);
 assert.equal(requests.some(r=>/finance|supplier|institution|associations|partners/.test(r.path)),false);
 assert.deepEqual(errors,[]);
 console.log("PASS live synthetic mobile app and desktop web planning, milestones, resource offer, no money or sandbox-only endpoint");
}finally{await browser?.close();db.close();setD1Binding(null);}
