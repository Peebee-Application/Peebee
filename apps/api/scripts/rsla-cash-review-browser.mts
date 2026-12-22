// Synthetic real Rider browser smoke. Start Rider Next dev on loopback.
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
await client.execute("INSERT INTO users(id,phone,name,password_hash,role,wallet_balance) VALUES('buyer','0772000001','Synthetic Member','x','rider',0),('chair','0772000002','Synthetic Chair','x','rider',0),('treasurer','0772000003','Synthetic Treasurer','x','rider',0)");
await client.execute("INSERT INTO riders(user_id,verified,wallet_balance) VALUES('buyer',1,100000),('chair',1,100000),('treasurer',1,100000)");
await client.execute("INSERT INTO stages(id,name,approval_status,rsla_launched_at,group_admin_id) VALUES('stage','Synthetic Browser Stage','approved',datetime('now'),'chair')");
await client.execute("INSERT INTO stage_members(id,stage_id,rider_id,role) VALUES('m1','stage','buyer','member'),('m2','stage','chair','chairman'),('m3','stage','treasurer','treasurer')");
await client.execute("INSERT INTO stage_cycles(id,stage_id,start_date,end_date,share_price,interest_rate) VALUES('cycle','stage','2026-01-01','2027-01-01',1000,10)");
await client.execute("INSERT INTO settings(key,value) VALUES('vsla_cash_double_check_required','1') ON CONFLICT(key) DO UPDATE SET value='1'");
await client.execute("INSERT INTO settings(key,value) VALUES('vsla_contribution_recorder_role','treasurer_only') ON CONFLICT(key) DO UPDATE SET value='treasurer_only'");
const app=new Hono().route("/v1",stageRoutes);
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:["--no-sandbox","--disable-dev-shm-usage"]});
const rider={first_name:"Synthetic",last_name:"Rider",vehicle_info:"Test",stage_address:"Test",stage_lat:0,stage_lng:0,home_address:"Test",stage_name:"Synthetic Stage",stage_chairman_name:"Test",stage_chairman_contact:"test",emergency_contact_name:"Test",emergency_contact_phone:"test",national_id_key:"synthetic",profile_photo_key:"synthetic",verified:1,is_online:0};
const requests:{who:string;path:string;method:string;status:number}[]=[];
async function clientPage(who:string,width=390){
  const token=await signToken({sub:who,role:"rider"});
  const user={id:who,name:"Synthetic "+who,role:"rider",status:"active",phone:"0772000000",phoneVerifiedAt:"2026-12-22",emailVerifiedAt:null,passwordSet:true,adminRole:null,forcePasswordChange:false};
  const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});
  await ctx.addInitScript(({user,token})=>{localStorage.setItem("peebee_rider_token",token);localStorage.setItem("peebee_rider_user",JSON.stringify(user));localStorage.setItem("peebee-theme","light");},{user,token});
  await ctx.route("**/*",async(route:any)=>{
    const request=route.request();const url=new URL(request.url());
    if(url.origin!==origin)return route.abort();
    if(!url.pathname.startsWith("/v1/"))return route.continue();
    if(url.pathname.startsWith("/v1/stages/")){
      const response=await app.request(url.pathname+url.search,{method:request.method(),headers:request.headers(),body:request.postData()??undefined});
      requests.push({who,path:url.pathname,method:request.method(),status:response.status});
      return route.fulfill({status:response.status,contentType:"application/json",body:await response.text()});
    }
    const fixture=url.pathname==="/v1/riders/me"?{rider}:url.pathname==="/v1/settings"?{settings:{platformEnvironment:"live",vslaCashDoubleCheckRequired:true,vslaUnconfirmedIntentEscalationHours:6}}:url.pathname==="/v1/auth/me"?{user}:{practice:{shouldPrompt:false},jobs:[],orders:[],conversations:[],messages:[],unreadCount:0};
    return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(fixture)});
  });
  return {ctx,page:await ctx.newPage()};
}
try {
  const member=await clientPage("buyer");
  await member.page.goto(origin+"/savings/stage/contribute",{waitUntil:"domcontentloaded",timeout:120000});
  await member.page.getByRole("heading",{name:"Log a contribution"}).waitFor({timeout:120000});
  await member.page.getByLabel(/Shares to save/).fill("3");
  await member.page.getByRole("button",{name:"Save intent"}).click();
  await member.page.getByText("Waiting on your treasurer").waitFor({timeout:15000});
  assert.equal(Number((await client.execute("SELECT COUNT(*) n FROM stage_contributions")).rows[0].n),1);
  assert.equal(Number((await client.execute("SELECT COUNT(*) n FROM stage_transactions")).rows[0].n),0);
  assert.equal(await member.page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  const first=await clientPage("chair");
  await first.page.goto(origin+"/savings/stage",{waitUntil:"domcontentloaded",timeout:120000});
  await first.page.getByRole("link",{name:"Review cash records"}).waitFor({timeout:120000});
  await first.page.getByRole("link",{name:"Review cash records"}).click();
  await first.page.getByRole("button",{name:"Confirm actual receipt"}).click({timeout:120000});
  await first.page.getByRole("status").filter({hasText:"Waiting for another eligible officer."}).waitFor({timeout:15000});
  assert.equal(Number((await client.execute("SELECT COUNT(*) n FROM stage_transactions")).rows[0].n),0);
  const second=await clientPage("treasurer",1280);
  await second.page.goto(origin+"/savings/stage/review",{waitUntil:"domcontentloaded",timeout:120000});
  await second.page.getByRole("button",{name:"Confirm actual receipt"}).click({timeout:120000});
  await second.page.getByRole("status").filter({hasText:"Confirmed outside-app receipt."}).waitFor({timeout:15000});
  assert.equal(Number((await client.execute("SELECT COUNT(*) n FROM stage_transactions WHERE type='contribution'")).rows[0].n),1);
  assert.equal(Number((await client.execute("SELECT SUM(amount) n FROM stage_transactions")).rows[0].n),3000);
  assert.equal(Number((await client.execute("SELECT wallet_balance n FROM riders WHERE user_id='buyer'")).rows[0].n),100000);
  assert.equal(await second.page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await member.page.reload({waitUntil:"domcontentloaded"});
  await member.page.getByRole("heading",{name:"Log a contribution"}).waitFor();
  assert.equal(requests.filter(r=>r.method==="POST"&&r.path.endsWith("/contributions")).length,1);
  // The same browser sessions complete the snapshot-bound external share-out.
  await first.page.goto(origin+"/savings/stage/closeout",{waitUntil:"domcontentloaded"});
  await first.page.getByRole("button",{name:"Propose share-out"}).click({timeout:120000});
  await first.page.getByText("Awaiting independent approval").waitFor();
  await second.page.goto(origin+"/savings/stage/closeout",{waitUntil:"domcontentloaded"});
  await second.page.getByRole("button",{name:"Approve share-out"}).click({timeout:120000});
  await second.page.getByText("Share-out in progress").waitFor();
  await second.page.getByRole("button",{name:"Record actual handover"}).click();
  await second.page.getByText("Awaiting recipient receipt").waitFor();
  await member.page.goto(origin+"/savings/stage/closeout",{waitUntil:"domcontentloaded"});
  await member.page.getByRole("button",{name:"Confirm I received the cash"}).click({timeout:120000});
  await member.page.getByText("Cycle closed").waitFor();
  assert.equal(Number((await client.execute("SELECT COUNT(*) n FROM stage_share_outs")).rows[0].n),1);
  assert.equal(Number((await client.execute("SELECT SUM(amount) n FROM stage_transactions")).rows[0].n),0);
  assert.equal(Number((await client.execute("SELECT wallet_balance n FROM riders WHERE user_id='buyer'")).rows[0].n),100000);

  console.log("RSLA browser: 390px member + 390px independent officer + 1280px treasurer, contribution and full cash share-out, one receipt each, no wallet movement");
}finally{await browser.close();setD1Binding(undefined);resetSchemaCache();client.close();}
