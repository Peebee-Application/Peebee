// Synthetic Rider offline transport-loss smoke. Start Rider Next dev on loopback.
// PLAYWRIGHT_MODULE_PATH may point to an already installed Playwright module.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { readdirSync, readFileSync } from "node:fs";
import { createClient,type InArgs } from "@libsql/client/node";
import { Hono } from "hono";
import { signToken } from "../src/auth/jwt.js";
import { setD1Binding,type D1Database } from "../src/db/client.js";
import { splitSqlStatements } from "../src/db/split-sql.js";
import { resetSchemaCache } from "../src/lib/schema.js";
import { setSetting } from "../src/lib/settings.js";
import { stageRoutes } from "../src/stages/routes.js";

const path=process.env.PLAYWRIGHT_MODULE_PATH;
const { chromium }=await import(path?pathToFileURL(path).href:new URL("../../customer/node_modules/playwright/index.mjs",import.meta.url).href);
const origin=process.env.RSLA_TEST_ORIGIN??"http://127.0.0.1:3107";
if(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin))throw Error("Test origin must be loopback.");
process.env.JWT_SECRET="rsla-browser-test-secret";
const client=createClient({url:"file::memory:"});
for(const f of readdirSync(new URL("../src/db/migrations/",import.meta.url)).filter(f=>f.endsWith(".sql")).sort())for(const sql of splitSqlStatements(readFileSync(new URL("../src/db/migrations/"+f,import.meta.url),"utf8")))await client.execute(sql);
setD1Binding({
  prepare(sql:string){return {bind(...args:unknown[]){return {sql,args,async all(){const r=await client.execute({sql,args:args as InArgs});return {results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:0}};}};}};},
  async batch(statements:{sql:string;args:InArgs}[]){return (await client.batch(statements,"write")).map(r=>({results:r.rows,success:true,meta:{changes:r.rowsAffected,last_row_id:0}}));}
} as unknown as D1Database);
resetSchemaCache();
await setSetting("platform_environment","sandbox");
await setSetting("vsla_offline_contribution_enabled","1");
await setSetting("vsla_offline_repayment_enabled","1");
await setSetting("vsla_offline_enrollment_enabled","1");
const stage="prac_stage_dispute_browser";
for(const [i,who] of ["prac_member","prac_chair","prac_treasurer","prac_target"].entries()){
 await client.execute({sql:"INSERT INTO users(id,phone,name,password_hash,role,phone_verified_at,account_code,wallet_balance) VALUES(?,?,?,'x','rider',datetime('now'),?,0)",args:[who,"077210000"+i,who,who==="prac_target"?"PB-TARGET1":"PB-OTHER"+i]});
 await client.execute({sql:"INSERT INTO riders(user_id,verified,wallet_balance) VALUES(?,1,100000)",args:[who]});
}
await client.execute({sql:"INSERT INTO stages(id,name,status,approval_status,rsla_launched_at,group_admin_id) VALUES(?,'Synthetic offline browser stage','active','approved',datetime('now'),'prac_chair')",args:[stage]});
for(const [i,rider,role] of [[1,"prac_member","member"],[2,"prac_chair","chairman"],[3,"prac_treasurer","treasurer"]])await client.execute({sql:"INSERT INTO stage_members(id,stage_id,rider_id,role) VALUES(?,?,?,?)",args:["m"+i,stage,rider,role]});
await client.execute({sql:"INSERT INTO stage_cycles(id,stage_id,start_date,end_date,share_price,interest_rate) VALUES('cycle',?,'2026-01-01','2027-01-01',1000,10)",args:[stage]});
await client.execute({sql:"INSERT INTO stage_contributions(id,stage_id,cycle_id,member_id,amount,shares,method,status) VALUES('pendingcash',?,'cycle','prac_member',2000,2,'cash','pending')",args:[stage]});
const app=new Hono().route("/v1",stageRoutes);
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:["--no-sandbox","--disable-dev-shm-usage"]});
const rider={first_name:"Synthetic",last_name:"Rider",vehicle_info:"Test",stage_address:"Test",stage_lat:0,stage_lng:0,home_address:"Test",stage_name:"Synthetic Stage",stage_chairman_name:"Test",stage_chairman_contact:"test",emergency_contact_name:"Test",emergency_contact_phone:"test",national_id_key:"synthetic",profile_photo_key:"synthetic",verified:1,is_online:0};
let disconnect=false,dropResponse=false;
const requests:{who:string;path:string;method:string;status:number}[]=[];
async function clientPage(who:string,width=390){
  const token=await signToken({sub:who,role:"rider"});
  const user={id:who,name:"Synthetic "+who,role:"rider",status:"active",phone:"0772000000",phoneVerifiedAt:"2026-12-22",emailVerifiedAt:null,passwordSet:true,adminRole:null,forcePasswordChange:false};
  const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});
  await ctx.addInitScript(({user,token})=>{localStorage.setItem("peebee_rider_token",token);localStorage.setItem("peebee_rider_user",JSON.stringify(user));localStorage.setItem("peebee-theme","light");localStorage.setItem("peebee_platform_environment","sandbox");Object.defineProperty(navigator,"onLine",{configurable:true,get:()=>sessionStorage.getItem("rsla-test-offline")!=="1"});},{user,token});
  await ctx.route("**/*",async(route:any)=>{
    const request=route.request();const url=new URL(request.url());
    if(url.origin!==origin)return route.abort();
    if(!url.pathname.startsWith("/v1/"))return route.continue();
    if(url.pathname.startsWith("/v1/stages/")){
      if(who==="prac_member"&&disconnect)return route.abort("internetdisconnected");
      const response=await app.request(url.pathname+url.search,{method:request.method(),headers:request.headers(),body:request.postData()??undefined});
      requests.push({who,path:url.pathname,method:request.method(),status:response.status});
      if(who==="prac_member"&&dropResponse&&url.pathname.endsWith("/offline/sync")&&request.method()==="POST"){dropResponse=false;return route.abort("internetdisconnected");}
      return route.fulfill({status:response.status,contentType:"application/json",body:await response.text()});
    }
    const fixture=url.pathname==="/v1/riders/me"?{rider}:url.pathname==="/v1/settings"?{settings:{platformEnvironment:"sandbox",vslaCashDoubleCheckRequired:true,vslaUnconfirmedIntentEscalationHours:6}}:url.pathname==="/v1/auth/me"?{user}:{practice:{shouldPrompt:false},jobs:[],orders:[],conversations:[],messages:[],unreadCount:0};
    return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(fixture)});
  });
  return {ctx,page:await ctx.newPage()};
}

try{
 const n=async(sql:string)=>Number((await client.execute(sql)).rows[0].n);
 const member=await clientPage("prac_member");
 await member.page.goto(origin+"/savings/"+stage,{waitUntil:"domcontentloaded"});
 await member.page.getByRole("link",{name:"Private cash disputes"}).click({timeout:120000});
 await member.page.getByLabel("My cash record").selectOption("contribution:pendingcash");
 await member.page.getByLabel("Reason",{exact:true}).selectOption("duplicate");
 await member.page.getByLabel("Evidence reference",{exact:true}).fill("BROWSER-RECEIPT");
 await member.page.getByRole("button",{name:"Open private dispute"}).click();
 await member.page.getByText("Private case recorded.",{exact:false}).waitFor();
 assert.equal(await n("SELECT COUNT(*) n FROM stage_cash_disputes"),1);
 assert.equal(await n("SELECT COUNT(*) n FROM stage_transactions"),0);
 const url=origin+"/savings/"+stage+"/disputes";
 const chair=await clientPage("prac_chair");
 await chair.page.goto(url,{waitUntil:"domcontentloaded"});
 await chair.page.getByRole("button",{name:"Review evidence"}).click({timeout:120000});
 await chair.page.getByLabel("Independent evidence reference").fill("CHAIR-EVIDENCE");
 await chair.page.getByRole("button",{name:"Reject pending claim"}).click();
 await chair.page.getByText("A second eligible independent officer must agree.",{exact:false}).waitFor();
 assert.equal(await n("SELECT COUNT(*) n FROM stage_cash_dispute_outcomes"),0);
 const second=await clientPage("prac_treasurer",1280);
 await second.page.goto(url,{waitUntil:"domcontentloaded"});
 await second.page.getByRole("button",{name:"Review evidence"}).click({timeout:120000});
 await second.page.getByLabel("Independent evidence reference").fill("TREASURER-EVIDENCE");
 await second.page.getByRole("button",{name:"Reject pending claim"}).click();
 await second.page.getByText("Independent review completed; original history retained.").waitFor();
 assert.equal((await client.execute("SELECT status FROM stage_contributions WHERE id='pendingcash'")).rows[0].status,"cancelled");
 assert.equal(await n("SELECT COUNT(*) n FROM stage_cash_dispute_reviews"),2);
 assert.equal(await n("SELECT COUNT(*) n FROM stage_transactions"),0);
 await member.page.reload({waitUntil:"domcontentloaded"});
 await member.page.getByText("reject pending",{exact:false}).first().waitFor();
 const outsider=await clientPage("prac_target");await outsider.page.goto(url,{waitUntil:"domcontentloaded"});await outsider.page.getByText("No cases.",{exact:true}).waitFor({timeout:120000});
 assert.equal(await member.page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 assert.equal(await second.page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 assert.equal(await n("SELECT wallet_balance n FROM riders WHERE user_id='prac_member'"),100000);
 console.log("Rider private disputes browser 390px/1280px: member opens from actual stage detail, independent officer reviews, second rejects pending claim, private outsider sees no cases, no journal or wallet movement.");
}finally{await browser.close();setD1Binding(undefined);resetSchemaCache();client.close();}
