import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { build } from "esbuild";
import { setupTestDb } from "../../api/src/clarion-circles/finance-test-fixture.ts";
import { setSetting,invalidateSettingsCache } from "../../api/src/lib/settings.ts";
import { setD1Binding } from "../../api/src/db/client.ts";
import { resetSchemaCache } from "../../api/src/lib/schema.ts";
// Real Customer components, shared client, Hono, migrated SQLite. The HTML
// fixture stands in for a loaded/cached app shell; network delivery only is
// intercepted. Doesn't assert availability of an uncached cold PWA launch.
const {client,call,tokens}=await setupTestDb();
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH??"/usr/bin/chromium",args:["--no-sandbox"]});
const root=fileURLToPath(new URL("..",import.meta.url));
const css=readFileSync(new URL("../components/clarion/circle-meeting.css",import.meta.url),"utf8");
const code=`import React from 'react';import {createRoot} from 'react-dom/client';import {CircleOfflineOutbox} from './components/clarion/CircleOfflineOutbox';import {CircleInvitationInbox} from './components/clarion/CircleInvitations';const query=new URLSearchParams(location.search);createRoot(document.getElementById('root')).render(<main className="clr clm-stack">{query.get('mode')==='inbox'?<CircleInvitationInbox onAccepted={()=>{window.accepted=true;}}/>:<CircleOfflineOutbox circleId={query.get('circle')} userId={query.get('user')}/>}</main>);`;
const fixture=`import {clarionCirclesMethods} from '../../packages/shared/src/clarion-circles-client';import {ApiError} from '@peebee/shared';export const api=clarionCirclesMethods(async(path,init)=>{const res=await fetch(path,init);const data=await res.json();if(!res.ok)throw new ApiError(res.status,data.code,data.error??'Request failed');return data;});export const errorMessage=e=>e.message;`;
const {outputFiles}=await build({stdin:{contents:code,loader:"tsx",resolveDir:root},bundle:true,write:false,platform:"browser",jsx:"automatic",loader:{".css":"empty"},plugins:[{name:"offline-transport",setup(b){b.onResolve({filter:/^\.\.\/\.\.\/lib\/api$/},()=>({path:"api",namespace:"fixture"}));b.onLoad({filter:/.*/,namespace:"fixture"},()=>({contents:fixture,resolveDir:root}));}}]});
const origin="http://127.0.0.1:4981";const contexts=[],errors=[];
const ok=async p=>{const r=await p;assert.ok(r.ok,await r.clone().text());return r.json();};
const cashCount=async()=>Number((await client.execute("SELECT COUNT(*) n FROM clarion_circle_offline_cash_intents")).rows[0].n);
const prospectCount=async()=>Number((await client.execute("SELECT COUNT(*) n FROM clarion_circle_offline_enrollments")).rows[0].n);
try{
 for(const [key,value] of [["platform_environment","sandbox"],["clarion_circle_finance_enabled","1"],["clarion_circle_invites_enabled","1"],["clarion_circle_cash_config",JSON.stringify({enabled:true,maxCashUgx:100000,allowCorrections:true})],["clarion_circle_offline_contribution_enabled","1"],["clarion_circle_offline_repayment_enabled","1"],["clarion_circle_offline_enrollment_enabled","1"]])await setSetting(key,value);
 await client.execute("UPDATE users SET wallet_balance_sandbox=100000 WHERE id='u_member'");
 await client.execute("INSERT INTO personal_wallets(user_id,activated_by) VALUES('u_member','u_member')");
 await client.execute("UPDATE users SET phone_verified_at=datetime('now') WHERE id='u_outsider'");
 const circle=(await ok(call("/clarion/circles","POST",tokens.tAdmin,{name:"Offline synthetic Circle"}))).circle.id,cp="/clarion/circles/"+circle;
 await ok(call(cp+"/members","POST",tokens.tAdmin,{userId:"u_member"}));
 const invite=(await ok(call(cp+"/private-invitations","POST",tokens.tAdmin,{accountCode:"PB-U_HOST",role:"admin"}))).id;
 await ok(call("/clarion/circle-invitations/"+invite+"/respond","POST",tokens.tHost,{accept:true}));
 const cycle=(await ok(call(cp+"/finance","POST",tokens.tAdmin,{name:"Synthetic cycle",sharePrice:1000,maxLoanMultiple:2,reserveAmount:0}))).id,cy=cp+"/finance/"+cycle;
 for(const t of [tokens.tAdmin,tokens.tHost])await ok(call(cy+"/open/vote","POST",t));await ok(call(cy+"/open","POST",tokens.tAdmin));await ok(call(cy+"/accept","POST",tokens.tMember));
 await ok(call(cy+"/collections","POST",tokens.tMember,{kind:"shares",shares:5,method:"wallet",requestKey:"browser-offline-shares"}));
 const loan=(await ok(call(cy+"/loans","POST",tokens.tMember,{amount:1000,reason:"Synthetic",requestKey:"browser-offline-loan"}))).id;
 for(const t of [tokens.tAdmin,tokens.tHost])await ok(call(cy+"/loans/"+loan+"/vote","POST",t,{decision:"approve"}));await ok(call(cy+"/loans/"+loan+"/release","POST",tokens.tAdmin));
 async function open(user,token,width,mode="outbox"){
  const context=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});contexts.push(context);
  let blocked=false,lostResponse=false,attemptedUuids=[];
  await context.route("**/*",async route=>{
   const url=new URL(route.request().url());
   if(url.origin!==origin)return route.abort();
   if(!url.pathname.startsWith("/v1/"))return route.fulfill({contentType:"text/html",body:"<!doctype html><html><head><meta name='viewport' content='width=device-width,initial-scale=1'><style>"+css+"</style></head><body><div id='root'></div></body></html>"});
   if(blocked)return route.abort();
   let data;if(!["GET","HEAD"].includes(route.request().method()))try{data=route.request().postDataJSON()??undefined;}catch{}
   const r=await call(url.pathname.slice(3)+url.search,route.request().method(),token,data);
   if(url.pathname.endsWith("/offline/sync")){console.log("Synthetic sync status",r.status);attemptedUuids.push(data.uuid);if(lostResponse){lostResponse=false;return route.abort();}}
   return route.fulfill({status:r.status,contentType:"application/json",body:await r.text()});
  });
  const p=await context.newPage();p.on("pageerror",e=>errors.push(e.message));
  const path=origin+"/clarion/circles?circle="+circle+"&user="+user+"&mode="+mode;
  async function mount(){await p.goto(path);await p.addScriptTag({content:outputFiles[0].text});}
  await mount();
  return {p,context,mount,attemptedUuids,disconnect:async()=>{blocked=true;await context.setOffline(true);},reconnect:async()=>{blocked=false;await context.setOffline(false);},loseResponse:()=>{lostResponse=true;}};
 }
 console.log("Testing offline member");
 const m=await open("u_member",tokens.tMember,390);
 await m.p.getByRole("heading",{name:"Offline requests"}).waitFor();await m.p.getByLabel("Request type").selectOption("cash_contribution");
 await m.disconnect();
 await m.p.getByLabel("Amount UGX").fill("10000");await m.p.getByLabel("Unique cash receipt reference").fill("BROW-CASH-01");await m.p.getByRole("button",{name:"Save offline request"}).click();
 await m.p.getByText(/Queued on this device/).waitFor();assert.equal(await cashCount(),0);
 const stored=await m.p.evaluate(()=>Object.values(localStorage).find(v=>v.includes("BROW-CASH-01")));assert.ok(stored);
 await m.mount();await m.p.getByText(/Queued on this device/).waitFor();assert.equal(await cashCount(),0);
 console.log("Offline reload persisted");
 m.loseResponse();await m.reconnect();
 await m.p.waitForFunction(()=>navigator.onLine);
 // A browser can fire the online event before the network is usable. The
 // outbox periodic retry must still reach the server with the same UUID.
 const until=Date.now()+25000;while(await cashCount()===0&&Date.now()<until)await new Promise(r=>setTimeout(r,200));
 assert.equal(await cashCount(),1);
 await m.p.getByText(/Waiting for a safe connection/).waitFor();
 await m.p.getByRole("button",{name:"Sync queued requests"}).click();await m.p.getByText(/Server received/).waitFor();assert.equal(await cashCount(),1);assert.equal(new Set(m.attemptedUuids).size,1);
 assert.equal(await m.p.evaluate(()=>Object.values(localStorage).some(v=>v.includes("BROW-CASH-01"))),false,"receipt reference dropped from synced payload");
 await m.p.getByLabel("Request type").selectOption("cash_repayment");await m.disconnect();
 await m.p.getByLabel("Amount UGX").fill("500");await m.p.getByLabel("Unique cash receipt reference").fill("BROW-REPAY-01");await m.p.getByRole("button",{name:"Save offline request"}).click();await m.p.getByText(/Queued on this device/).waitFor();assert.equal(await cashCount(),1);
 await m.reconnect();await m.p.getByText("Physical cash repayment claim · Server received").waitFor();assert.equal(await cashCount(),2);
 assert.equal((await ok(call(cy,"GET",tokens.tMember))).loans[0].repaid,0);
 console.log("Cash replay and repayment passed");
 const a=await open("u_admin",tokens.tAdmin,390);await a.p.getByRole("heading",{name:"Offline requests"}).waitFor();await a.p.getByLabel("Request type").selectOption("enrollment");await a.disconnect();await a.p.getByLabel("Peebee account code").fill("PB-U_OUTSIDER");await a.p.getByRole("button",{name:"Save offline request"}).click();await a.p.getByText(/Queued on this device/).waitFor();assert.equal(await prospectCount(),0);await a.mount();await a.p.getByText(/Queued on this device/).waitFor();await a.reconnect();await a.p.getByText(/Awaiting online identity review/).waitFor();assert.equal(await prospectCount(),1);
 const h=await open("u_host",tokens.tHost,1280);await h.p.getByText("Prospective member review (online only)").waitFor();await h.p.getByLabel("Identity review reference (no documents or ID number)").fill("Synthetic checked identity");await h.p.getByLabel("I independently checked the person's identity under the Circle's rules.").check();await h.p.getByRole("button",{name:"Approve reviewed prospect for invitation"}).click();await h.p.getByText(/External User · invited/).waitFor();
 const recipient=await open("u_outsider",tokens.tOutsider,390,"inbox");await recipient.p.getByText("Prospective offline enrollment · identity reviewed online").waitFor();assert.equal(await recipient.p.getByRole("button",{name:"Accept invitation"}).isEnabled(),false);await recipient.p.getByLabel("I willingly join this private Circle and accept these cycle rules.").check();await recipient.p.getByRole("button",{name:"Accept invitation"}).click();await recipient.p.waitForFunction(()=>window.accepted===true);
 assert.equal((await ok(call(cy,"GET",tokens.tOutsider))).accepted,true);
 assert.equal((await client.execute("SELECT SUM(wallet_balance) n FROM users")).rows[0].n,0);
 assert.equal((await client.execute("SELECT wallet_balance_sandbox n FROM users WHERE id='u_member'")).rows[0].n,96000);
 assert.deepEqual(errors,[]);console.log("390px offline cash drafts, reload, reconnect, lost response/replay exactly once; repayment claim leaves digital debt unchanged; offline prospect, 1280px independent online identity review, recipient consent persisted.");
}finally{for(const c of contexts)await c.close();await browser.close();setD1Binding(undefined);client.close();invalidateSettingsCache();resetSchemaCache();}
