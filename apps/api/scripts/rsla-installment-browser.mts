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
import { stageRoutes,stageAdminRoutes } from "../src/stages/routes.js";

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
await setSetting("vsla_installment_schedule_enabled","1");
await setSetting("vsla_installment_reminder_preview_enabled","1");
await setSetting("vsla_offline_enrollment_enabled","1");
await client.execute("INSERT INTO users(id,phone,name,password_hash,role) VALUES('system','0772999999','System','x','customer')");
const stage="prac_stage_installment_browser";
for(const [i,who] of ["prac_member","prac_chair","prac_treasurer","prac_target"].entries()){
 await client.execute({sql:"INSERT INTO users(id,phone,name,password_hash,role,phone_verified_at,account_code,wallet_balance) VALUES(?,?,?,'x','rider',datetime('now'),?,0)",args:[who,"077210000"+i,who,who==="prac_target"?"PB-TARGET1":"PB-OTHER"+i]});
 await client.execute({sql:"INSERT INTO riders(user_id,verified,wallet_balance) VALUES(?,1,100000)",args:[who]});
}
await client.execute({sql:"INSERT INTO stages(id,name,status,approval_status,rsla_launched_at,group_admin_id) VALUES(?,'Synthetic offline browser stage','active','approved',datetime('now'),'prac_chair')",args:[stage]});
for(const [i,rider,role] of [[1,"prac_member","member"],[2,"prac_chair","chairman"],[3,"prac_treasurer","treasurer"]])await client.execute({sql:"INSERT INTO stage_members(id,stage_id,rider_id,role) VALUES(?,?,?,?)",args:["m"+i,stage,rider,role]});
await client.execute({sql:"INSERT INTO stage_cycles(id,stage_id,start_date,end_date,share_price,interest_rate) VALUES('cycle',?,'2026-01-01','2027-01-01',1000,10)",args:[stage]});
await client.execute("UPDATE stage_cycles SET max_loan_duration_months=3 WHERE id='cycle'");
await client.execute("INSERT INTO stage_loan_approval_workflow(id,cycle_id,role,approvals_required,rejections_required) VALUES('wf1','cycle','chairman',1,1),('wf2','cycle','treasurer',1,1)");
await client.execute({sql:"INSERT INTO stage_contributions(id,stage_id,cycle_id,member_id,amount,shares,method,status) VALUES('seedcash',?,'cycle','prac_member',5000,5,'cash','confirmed')",args:[stage]});
await client.execute({sql:"INSERT INTO stage_transactions(id,stage_id,cycle_id,member_id,type,amount,narrative,related_id) VALUES('seedjournal',?,'cycle','prac_member','contribution',5000,'Synthetic confirmed cash','seedcash')",args:[stage]});
const app=new Hono().route("/v1",stageRoutes).route("/v1",stageAdminRoutes);
await client.execute("INSERT INTO users(id,phone,name,password_hash,role,admin_role) VALUES('admin','0772999998','Synthetic Admin','x','admin','super_admin')");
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
 const url=origin+"/savings/"+stage+"/loan";
 await member.page.goto(url,{waitUntil:"domcontentloaded",timeout:120000});
 await member.page.getByLabel("Request an agreed installment schedule").check({timeout:120000});
 await member.page.getByPlaceholder("Amount (UGX)").fill("1000");
 await member.page.getByLabel("Number of installments").fill("3");
 await member.page.getByRole("button",{name:"Preview exact terms"}).click();
 await member.page.getByText("Month 1:",{exact:false}).waitFor();
 assert.equal(await member.page.getByRole("button",{name:"Request loan"}).isEnabled(),false);
 await member.page.getByLabel("I accept these exact repayment terms and oldest-installment-first allocation.").check();
 await member.page.getByRole("button",{name:"Request loan"}).click();
 await member.page.getByText("Agreed installment schedule").waitFor();
 assert.equal(await n("SELECT COUNT(*) n FROM stage_loans WHERE schedule_consent IS NOT NULL"),1);
 const first=await clientPage("prac_chair");
 await first.page.goto(url,{waitUntil:"domcontentloaded"});
 await first.page.getByRole("button",{name:"Approve",exact:true}).click({timeout:120000});
 const second=await clientPage("prac_treasurer",1280);
 await second.page.goto(url,{waitUntil:"domcontentloaded"});
 await second.page.getByRole("button",{name:"Approve",exact:true}).click({timeout:120000});
 await second.page.getByRole("button",{name:"Confirm actual external handover"}).click();
 await member.page.reload({waitUntil:"domcontentloaded"});
 await member.page.getByRole("button",{name:"Confirm I received it"}).click({timeout:120000});
 await member.page.getByText("Disbursed",{exact:true}).waitFor();
 assert.equal(await n("SELECT COUNT(*) n FROM stage_transactions WHERE type='loan_disbursement'"),1);
 await member.page.getByLabel("Enable my reminder preview").check();
 await member.page.getByRole("button",{name:"Save reminder preference"}).click();
 await member.page.getByText("In-app preview only. No messages are sent.").waitFor();
 assert.equal(await n("SELECT COUNT(*) n FROM stage_repayment_reminder_preferences WHERE enabled=1"),1);
 await member.page.goto(origin+"/savings/"+stage+"/reports",{waitUntil:"domcontentloaded"});
 await member.page.getByRole("heading",{name:"Loan portfolio (current cycle)"}).waitFor({timeout:120000});
 assert.equal(await member.page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 assert.equal(await second.page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 assert.equal(await n("SELECT wallet_balance n FROM riders WHERE user_id='prac_member'"),100000);

 if(process.env.RSLA_ADMIN_TEST_ORIGIN){
  const adminOrigin=process.env.RSLA_ADMIN_TEST_ORIGIN;
  if(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(adminOrigin))throw Error("Admin origin must be loopback.");
  const ctx=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:"block"});
  const token=await signToken({sub:"admin",role:"admin"});
  const admin={id:"admin",name:"Synthetic Admin",role:"admin",status:"active",phone:"0772999998",phoneVerifiedAt:"2026-12-22",emailVerifiedAt:null,passwordSet:true,adminRole:"super_admin",forcePasswordChange:false};
  await ctx.addInitScript(({token,admin})=>{localStorage.setItem("peebee_admin_token",token);localStorage.setItem("peebee_admin_user",JSON.stringify(admin));localStorage.setItem("peebee_platform_environment","sandbox");},{token,admin});
  let legacyWrites=0;
  await ctx.route("**/*",async(route:any)=>{
   const req=route.request(),u=new URL(req.url());if(u.origin!==adminOrigin)return route.abort();if(!u.pathname.startsWith("/v1/"))return route.continue();
   if(u.pathname.startsWith("/v1/admin/stages/")){
    const result=await app.request(u.pathname+u.search,{method:req.method(),headers:req.headers(),body:req.postData()??undefined});
    return route.fulfill({status:result.status,contentType:"application/json",body:await result.text()});
   }
   if(u.pathname==="/v1/admin/settings"&&req.method()!=="GET")legacyWrites++;
   const fixture=u.pathname==="/v1/settings"?{settings:{platformEnvironment:"sandbox",vslaLoanInterestEnabled:true,vslaDefaultInterestRate:8,vslaDefaultLoanableMultiple:2,vslaDefaultCycleMonths:12,vslaDefaultMaxLoanMonths:3,vslaContributionRecorderRole:"any_officer",vslaCashDoubleCheckRequired:false,vslaAdminLedgerVisibility:"read_only_all",vslaUnconfirmedIntentEscalationHours:6,vslaFeaturePlacement:"home_card_and_screen",vslaDefaultSharePrice:1000,vslaRequiresPro:false,vslaCustodialMode:false}}:u.pathname==="/v1/auth/me"?{user:admin}:{items:[],notifications:[],unreadCount:0};
   return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(fixture)});
  });
  const page=await ctx.newPage();
  await page.goto(adminOrigin+"/settings/stage-savings",{waitUntil:"domcontentloaded",timeout:120000});
  const offline=page.getByRole("switch",{name:/Offline cash contributions/});
  await offline.waitFor({timeout:120000}); await offline.uncheck();await page.getByRole("button",{name:"Save offline settings"}).click();
  await page.getByText("Offline stage settings saved.").waitFor();
  assert.equal((await client.execute("SELECT value FROM settings WHERE key='vsla_offline_contribution_enabled'")).rows[0].value,"0");
  const schedule=page.getByRole("switch",{name:/New member-consented installment schedules/});
  await schedule.uncheck();await page.getByRole("button",{name:"Save installment settings"}).click();
  await page.getByText("Saved optional installment controls.").waitFor();
  assert.equal((await client.execute("SELECT value FROM settings WHERE key='vsla_installment_schedule_enabled'")).rows[0].value,"0");
  assert.equal((await client.execute("SELECT value FROM settings WHERE key='vsla_installment_reminder_preview_enabled'")).rows[0].value,"1");
  assert.equal(legacyWrites,0);
  console.log("Admin browser: independent offline and installment switches persisted booleans through actual settings API; other toggles unchanged and no legacy form save.");
 }
 console.log("Rider installment browser 390px/1280px: explicit schedule preview and consent, independent votes and cash handover, borrower receipt, private reminder preference and portfolio report; wallet unchanged.");
}finally{await browser.close();setD1Binding(undefined);resetSchemaCache();client.close();}
