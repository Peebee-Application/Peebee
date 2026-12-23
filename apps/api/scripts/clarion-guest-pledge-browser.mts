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
 await setPlatformEnvironment("live");await saveChannelsConfig({projects:{livePlanningEnabled:true,guestResourcesEnabled:true}});
 const p=await call("","owner",{title:"Thirty books for our school",objective:"Collect books",publicSummary:"Public school book request",audience:"public",financeMode:"none",complexity:"collaborative"});
 const root="/"+p.id;
 const resource=await call(root+"/resources","owner",{title:"School books",unit:"books",target:30,audience:"public"});
 await call(root+"/guest-resources/"+resource.id+"/configure","owner",{accepted:"Primary school textbooks",generalArea:"Entebbe",windowLabel:"Saturday morning",enabled:true});
 await call(root+"/state","owner",{status:"active",reason:"Publish coordination"});
 browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:["--no-sandbox","--disable-dev-shm-usage"]});
 const settings=JSON.parse(readFileSync(new URL("../../customer/lib/practice/settings.fixture.json",import.meta.url),"utf8"));settings.platformEnvironment="live";settings.practiceModeEnabled=false;
 let discard=true;
 async function guestContext(width:number){
  const ctx=await browser!.newContext({viewport:{width,height:844},serviceWorkers:"block"});
  await ctx.addInitScript(()=>localStorage.setItem("peebee_platform_environment","live"));
  await ctx.route("**/*",async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.origin!==origin)return route.abort();
   if(!url.pathname.startsWith("/v1/"))return route.continue();
   if(url.pathname==="/v1/settings")return route.fulfill({json:{settings}});
   if(/^\/v1\/clarion\/projects(?:\/|$)/.test(url.pathname)){
    const result=await app.request(url.pathname+url.search,{method:req.method(),headers:req.headers(),body:req.postData()??undefined});
    if(discard&&url.pathname.endsWith("/guest-resource/offer")&&result.status===201){discard=false;return route.abort("connectionreset");}
    return route.fulfill({status:result.status,contentType:"application/json",body:await result.text()});
   }
   return route.fulfill({status:404,json:{error:"synthetic_fixture_unavailable"}});
  });
  return ctx;
 }
 const context=await guestContext(390),page=await context.newPage();
 const url=origin+"/clarion-web/projects?open="+encodeURIComponent(p.id);
 await page.goto(url,{waitUntil:"domcontentloaded",timeout:120000});
 await page.getByRole("heading",{name:"Thirty books for our school",exact:true}).waitFor({timeout:45000});
 await page.getByLabel("Quantity offered",{exact:true}).fill("10");
 await page.getByRole("button",{name:"Offer without an account",exact:true}).click();
 await page.getByRole("button",{name:"Recover offer",exact:true}).waitFor({timeout:15000});
 await page.reload({waitUntil:"domcontentloaded"});await page.getByRole("button",{name:"Recover offer",exact:true}).waitFor({timeout:45000});
 await page.getByRole("button",{name:"Recover offer",exact:true}).click();
 await page.getByText("Waiting for the coordinator. Do not travel until drop-off is confirmed.",{exact:true}).waitFor();
 const link=await page.getByRole("link",{name:"Open private receipt",exact:true}).getAttribute("href");assert.ok(link);
 assert.equal(Number((await db.execute("SELECT count(*) n FROM clarion_project_guest_pledges")).rows[0].n),1);
 assert.equal(Number((await db.execute("SELECT committed n FROM clarion_project_resources WHERE id='"+resource.id+"'")).rows[0].n),10);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 const pledge=(await call(root+"/guest-resources","owner")).pledges[0];
 await call(root+"/guest-pledges/"+pledge.id,"owner",{action:"confirm",instructions:"Synthetic school gate at 10am"});
 const desktop=await guestContext(1280),fresh=await desktop.newPage();
 await fresh.goto(link!,{waitUntil:"domcontentloaded",timeout:120000});
 await fresh.getByText("Confirmed drop-off: Synthetic school gate at 10am",{exact:true}).waitFor({timeout:45000});
 await call(root+"/guest-pledges/"+pledge.id,"owner",{action:"deliver",received:8});
 await fresh.reload({waitUntil:"domcontentloaded"});
 await fresh.getByText("8 of your 10 were received; the other 2 are no longer reserved.",{exact:true}).waitFor();
 await fresh.getByLabel("Ask the coordinator to check the count").fill("Check the receipt please");
 await fresh.getByRole("button",{name:"Request count review"}).click();
 await fresh.getByText("Under review. Recorded received quantity remains unchanged.",{exact:true}).waitFor();
 assert.equal(Number((await db.execute("SELECT delivered FROM clarion_project_resources WHERE id='"+resource.id+"'")).rows[0].delivered),8);
 assert.equal(Number((await db.execute("SELECT count(*) n FROM clarion_project_contributions")).rows[0].n),0);
 console.log("PASS signed-out 390px and fresh 1280px receipt; lost response/reload one offer, confirmation, partial receipt, count review, zero payment");
}finally{await browser?.close();db.close();setD1Binding(null);}
