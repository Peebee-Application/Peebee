// Synthetic DB-backed Customer smoke. Start the isolated Customer dev server first.
import { chromium } from "../../customer/node_modules/playwright/index.mjs";
import assert from "node:assert/strict";
import { readFileSync,readdirSync } from "node:fs";
import { createClient,type InArgs } from "@libsql/client/node";
import { Hono } from "hono";
import { signToken } from "../src/auth/jwt.js";
import { setD1Binding,type D1Database } from "../src/db/client.js";
import { splitSqlStatements } from "../src/db/split-sql.js";
import { resetSchemaCache } from "../src/lib/schema.js";
import { invalidateSettingsCache,setSetting } from "../src/lib/settings.js";
import { clarionCirclesRoutes } from "../src/clarion-circles/routes.js";
import { circleLedgerRoutes } from "../src/clarion-circle-ledger/routes.js";
import { circleFinanceRoutes } from "../src/clarion-circles/finance-routes.js";

async function setupTestDb() {
  process.env.JWT_SECRET = "test-clarion-circle-meetings-jwt-secret";
  const client = createClient({ url: "file::memory:" });
  const folder = new URL("../src/db/migrations/", import.meta.url);
  for (const file of readdirSync(folder)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    for (const sql of splitSqlStatements(readFileSync(new URL(file, folder), "utf8"))) {
      await client.execute(sql);
    }
  }

  setD1Binding({
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          return {
            sql,
            args,
            async all() {
              const result = await client.execute({ sql, args: args as InArgs });
              return {
                results: result.rows,
                success: true,
                meta: { changes: result.rowsAffected, last_row_id: 0 },
              };
            },
          };
        },
      };
    },
    async batch(statements: { sql: string; args: InArgs }[]) {
      const results = await client.batch(statements, "write");
      return results.map((result) => ({
        results: result.rows,
        success: true,
        meta: { changes: result.rowsAffected, last_row_id: 0 },
      }));
    },
  } as unknown as D1Database);

  resetSchemaCache();
  invalidateSettingsCache();

  await client.execute(
    `INSERT INTO users (id, phone, name, password_hash, role, admin_role) VALUES
      ('u_admin', '+256700000001', 'Amina Admin', 'h', 'customer', NULL),
      ('u_host', '+256700000002', 'Grace Host', 'h', 'customer', NULL),
      ('u_member', '+256700000003', 'Peter Member', 'h', 'customer', NULL),
      ('u_outsider', '+256700000004', 'External User', 'h', 'customer', NULL),
      ('u_removed', '+256700000005', 'Removed Member', 'h', 'customer', NULL),
      ('u_platform_admin', '+256700000099', 'Platform Admin', 'h', 'admin', 'super_admin')`,
  );

  await client.execute("UPDATE users SET account_code='PB-'||upper(id)");
  const [tAdmin, tHost, tMember, tOutsider, tRemoved, tPlatformAdmin] = await Promise.all([
    signToken({ sub: "u_admin", role: "customer" }),
    signToken({ sub: "u_host", role: "customer" }),
    signToken({ sub: "u_member", role: "customer" }),
    signToken({ sub: "u_outsider", role: "customer" }),
    signToken({ sub: "u_removed", role: "customer" }),
    signToken({ sub: "u_platform_admin", role: "admin" }),
  ]);

  const app = new Hono().route("/v1", clarionCirclesRoutes).route("/v1",circleFinanceRoutes).route("/v1",circleLedgerRoutes);
  const call = (path: string, method = "GET", token?: string, body?: unknown) =>
    app.request(`/v1${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        "Content-Type": "application/json",
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

  return {
    client,
    app,
    call,
    tokens: { tAdmin, tHost, tMember, tOutsider, tRemoved, tPlatformAdmin },
  };
}


const origin=process.env.SACCO_TEST_ORIGIN??"http://127.0.0.1:3099";
if(!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin))throw Error("Test origin must be a loopback-only development server.");
const {client,app,call,tokens:{tAdmin,tHost,tMember}}=await setupTestDb();
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:["--no-sandbox","--disable-dev-shm-usage"]});
try{
 await setSetting("platform_environment","sandbox");await setSetting("clarion_circle_cash_config",JSON.stringify({enabled:true,maxCashUgx:100000,allowCorrections:true}));await setSetting("clarion_circle_finance_enabled","1");await setSetting("clarion_circle_invites_enabled","1");
 await client.execute("UPDATE users SET wallet_balance_sandbox=100000 WHERE id='u_member'");
 await client.execute("INSERT INTO personal_wallets(user_id,activated_by) VALUES ('u_member','u_member')");
 const createdCircle=await call("/clarion/circles","POST",tAdmin,{name:"Synthetic sandbox Circle"});assert.ok(createdCircle.ok,await createdCircle.clone().text());
 const circle=(await createdCircle.json()).circle.id;
 const root="/clarion/circles/"+circle,base=root+"/finance";
 assert.ok((await call(root+"/members","POST",tAdmin,{userId:"u_member"})).ok);
 const invite=await call(root+"/private-invitations","POST",tAdmin,{accountCode:"PB-U_HOST",role:"admin"});assert.ok(invite.ok);
 assert.ok((await call("/clarion/circle-invitations/"+(await invite.json()).id+"/respond","POST",tHost,{accept:true})).ok);
 const proposed=await call(base,"POST",tAdmin,{name:"Controlled cycle",sharePrice:1000,maxLoanMultiple:2,reserveAmount:0,interestBps:1000,loanTermDays:45});assert.ok(proposed.ok);
 const cycle=(await proposed.json()).id;const cyclePath=base+"/"+cycle;
 for(const token of [tAdmin,tHost])assert.ok((await call(cyclePath+"/open/vote","POST",token)).ok);
 assert.ok((await call(cyclePath+"/open","POST",tAdmin)).ok);
 const context=await browser.newContext({viewport:{width:390,height:844}});
 const user={id:"u_member",accountCode:"PB-U_MEMBER",phone:"+256700000003",email:null,name:"Synthetic Member",role:"customer",status:"active",phoneVerifiedAt:"2026-12-22",emailVerifiedAt:null,passwordSet:true,adminRole:null,forcePasswordChange:false,hasProfilePhoto:false};
 await context.addInitScript(({user,token})=>{
  localStorage.setItem("peebee_customer_token",token);localStorage.setItem("peebee_customer_user",JSON.stringify(user));
  localStorage.setItem("peebee_platform_environment","sandbox");
 },{user,token:tMember});
 const requests:{path:string;method:string;status:number}[]=[];
 const blockedExternal:string[]=[];let loseResponse=true;
 await context.route("**/*",async route=>{
  const request=route.request();const url=new URL(request.url());
  if(url.origin!==origin){blockedExternal.push(url.origin);return route.abort();}
  if(!url.pathname.startsWith("/v1/"))return route.continue();
  if(url.pathname==="/v1/settings")return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({settings:{platformEnvironment:"sandbox"}})});
  if(url.pathname==="/v1/auth/me")return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({user})});
  if(/^\/v1\/clarion\/(?:circles(?:\/|$)|circle-invitations(?:\/|$)|circle-finance\/former$|circle-cash\/former$)/.test(url.pathname)){
    const response=await app.request(url.pathname+url.search,{method:request.method(),headers:request.headers(),body:request.postData()??undefined});
    requests.push({path:url.pathname,method:request.method(),status:response.status});
    if(loseResponse&&request.method()==="POST"&&url.pathname.endsWith("/cash/records")){loseResponse=false;assert.ok(response.ok);return route.abort();}
    return route.fulfill({status:response.status,contentType:"application/json",body:await response.text()});
  }
  return route.fulfill({status:404,contentType:"application/json",body:JSON.stringify({error:"synthetic_fixture_unavailable"})});
 });
 const page=await context.newPage();
 const errors:string[]=[];page.on("pageerror",e=>errors.push(e.message));
 await page.goto(origin+"/clarion/circles?circle="+circle+"&finance="+cycle,{waitUntil:"domcontentloaded",timeout:120000});
 const panel=page.locator('section[aria-label="Private physical cash statement"]');
 await panel.getByRole("button",{name:"Record physical cash"}).waitFor({timeout:120000});
 assert.equal(await page.evaluate(()=>localStorage.getItem("peebee_platform_environment")),"sandbox");
 assert.equal(await page.evaluate(()=>!!window.__peebeePracticeSession),false);
 await panel.getByRole("button",{name:"Record physical cash"}).click();
 await panel.getByLabel("Amount UGX").fill("10000");
 await panel.getByLabel("Unique receipt or handover reference").fill("RECEIPT-TEST-001");
 await panel.getByLabel("Private handover evidence note").fill("Synthetic cash counted");
 await panel.getByRole("button",{name:"Record for independent review"}).click();
 await panel.getByRole("button",{name:"Retry saved cash record"}).waitFor();
 assert.equal((await client.execute("SELECT COUNT(*) n FROM clarion_circle_cash_entries")).rows[0].n,1);
 await page.reload({waitUntil:"domcontentloaded"});
 await panel.getByRole("button",{name:"Retry saved cash record"}).waitFor({timeout:120000});
 await panel.getByRole("button",{name:"Retry saved cash record"}).click();
 await panel.getByRole("button",{name:"Retry saved cash record"}).waitFor({state:"hidden"});
 assert.equal((await client.execute("SELECT COUNT(*) n FROM clarion_circle_cash_entries")).rows[0].n,1);
 const id=(await client.execute("SELECT id FROM clarion_circle_cash_entries")).rows[0].id;
 assert.ok((await call(root+"/cash/entries/"+id+"/review","POST",tAdmin,{decision:"confirmed",note:"Synthetic evidence checked"})).ok);
 const statement=await (await call(root+"/cash/statement","GET",tMember)).json();assert.equal(statement.confirmedTotalUgx,10000);
 await page.reload({waitUntil:"domcontentloaded"});
 await panel.getByText("UGX 10,000",{exact:false}).first().waitFor({timeout:120000});
 const wallet=(await client.execute("SELECT wallet_balance,wallet_balance_sandbox FROM users WHERE id='u_member'")).rows[0];
 assert.equal(wallet.wallet_balance_sandbox,100000);assert.equal(wallet.wallet_balance,0);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 assert.deepEqual(errors,[]);
 const before=requests.length;
 await page.goto(origin+"/clarion/circles?practice=ui",{waitUntil:"domcontentloaded",timeout:120000});
 // UI Practice remains local. It never asks the persistent Circle APIs even
 // though the previous document explicitly used the platform Sandbox.
 await page.waitForTimeout(1500);
 assert.equal(requests.length,before);
 console.log(JSON.stringify({result:"Sandbox Circle cash response-loss recovery + private review and Practice isolation passed",requests:requests.length,confirmedCash:10000,sandboxWallet:100000,liveWallet:0,blockedExternalOrigins:[...new Set(blockedExternal)],browserErrors:errors.length},null,2));
 await context.close();
}finally{await browser.close();setD1Binding(undefined);client.close();invalidateSettingsCache();resetSchemaCache();}
