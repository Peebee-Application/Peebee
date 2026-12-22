import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { build } from "esbuild";
import { setupTestDb } from "../../api/src/clarion-circles/finance-test-fixture.ts";
import { setSetting,invalidateSettingsCache } from "../../api/src/lib/settings.ts";
import { setD1Binding } from "../../api/src/db/client.ts";
import { resetSchemaCache } from "../../api/src/lib/schema.ts";
const {client,call,tokens}=await setupTestDb();
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH??"/usr/bin/chromium",args:["--no-sandbox"]});
const root=fileURLToPath(new URL("..",import.meta.url));
const css=readFileSync(new URL("../components/clarion/circle-meeting.css",import.meta.url),"utf8");
const fixture=`import {clarionCirclesMethods} from '../../packages/shared/src/clarion-circles-client';import {ApiError} from '@peebee/shared';export const api=clarionCirclesMethods(async(path,init)=>{const res=await fetch(path,init);const data=await res.json();if(!res.ok)throw new ApiError(res.status,data.code,data.error??'Request failed');return data;});export const errorMessage=e=>e.message;`;
const code=`import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {CircleFinanceLive} from './components/clarion/CircleFinanceLive';const q=new URLSearchParams(location.search);const members=[{userId:'u_admin',displayName:'Amina Admin',role:'admin'},{userId:'u_host',displayName:'Grace Host',role:'admin'},{userId:'u_member',displayName:'Peter Member',role:'member'}];function App(){const [panel,setPanel]=useState('summary');return <main className="clr clm-stack"><CircleFinanceLive circleId={q.get('circle')} userId={q.get('user')} panel={panel} onPanel={setPanel} members={members}/></main>;}createRoot(document.getElementById('root')).render(<App/>);`;
const {outputFiles}=await build({stdin:{contents:code,loader:"tsx",resolveDir:root},bundle:true,write:false,platform:"browser",jsx:"automatic",loader:{".css":"empty"},plugins:[{name:"fine-transport",setup(b){b.onResolve({filter:/^\.\.\/\.\.\/lib\/api$/},()=>({path:"api",namespace:"fixture"}));b.onLoad({filter:/.*/,namespace:"fixture"},()=>({contents:fixture,resolveDir:root}));}}]});
const origin="http://127.0.0.1:4984",contexts=[],errors=[];
const ok=async p=>{const r=await p;assert.ok(r.ok,await r.clone().text());return r.json();};
try{
 for(const [key,value] of [["platform_environment","sandbox"],["clarion_circle_finance_enabled","1"],["clarion_circle_invites_enabled","1"],["clarion_circle_fines_enabled","1"]])await setSetting(key,value);
 await client.execute("UPDATE users SET wallet_balance_sandbox=100000 WHERE id='u_member'");
 await client.execute("INSERT INTO personal_wallets(user_id,activated_by) VALUES('u_member','u_member')");
 const circle=(await ok(call("/clarion/circles","POST",tokens.tAdmin,{name:"Browser fine Circle"}))).circle.id,cp="/clarion/circles/"+circle;
 await ok(call(cp+"/members","POST",tokens.tAdmin,{userId:"u_member"}));const inv=(await ok(call(cp+"/private-invitations","POST",tokens.tAdmin,{accountCode:"PB-U_HOST",role:"admin"}))).id;await ok(call("/clarion/circle-invitations/"+inv+"/respond","POST",tokens.tHost,{accept:true}));
 const cyId=(await ok(call(cp+"/finance","POST",tokens.tAdmin,{name:"Agreed fine cycle",sharePrice:1000,maxLoanMultiple:2,reserveAmount:0,fineRules:[{label:"Agreed meeting absence",amountUgx:1000}]}))).id,cy=cp+"/finance/"+cyId;
 for(const t of [tokens.tAdmin,tokens.tHost])await ok(call(cy+"/open/vote","POST",t));await ok(call(cy+"/open","POST",tokens.tAdmin));
 const rule=(await ok(call(cy,"GET",tokens.tAdmin))).fineRules[0].id;
 async function open(user,token,width){
  const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});contexts.push(ctx);
  await ctx.route("**/*",async route=>{const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();if(!u.pathname.startsWith("/v1/"))return route.fulfill({contentType:"text/html",body:"<!doctype html><html><head><meta name='viewport' content='width=device-width,initial-scale=1'><style>"+css+"</style></head><body><div id='root'></div></body></html>"});
   let data;if(!["GET","HEAD"].includes(route.request().method()))try{data=route.request().postDataJSON()??undefined;}catch{}
   const r=await call(u.pathname.slice(3)+u.search,route.request().method(),token,data);return route.fulfill({status:r.status,contentType:"application/json",body:await r.text()});});
  const p=await ctx.newPage();p.on("pageerror",e=>errors.push(e.message));const mount=async()=>{await p.goto(origin+"/clarion/circles?circle="+circle+"&finance="+cyId+"&user="+user);await p.addScriptTag({content:outputFiles[0].text});await p.getByRole("heading",{name:"Agreed fees and fines"}).waitFor();};
  await mount();return {p,mount,fines:p.getByRole("region",{name:"Agreed Circle fines"})};
 }
 const member=await open("u_member",tokens.tMember,390);
 await member.p.getByText(/Optional assessed fines: Agreed meeting absence UGX 1,000/).waitFor();await member.p.getByRole("button",{name:"Accept cycle rules"}).click();await member.p.getByText("Cycle rules accepted.").waitFor();
 await ok(call(cy+"/collections","POST",tokens.tMember,{kind:"shares",shares:5,method:"wallet",requestKey:"fine-browser-shares"}));
 const a=await open("u_admin",tokens.tAdmin,1280);
 await a.fines.getByLabel("Affected member").selectOption("u_member");await a.fines.getByLabel("Agreed fine rule").selectOption(rule);await a.fines.getByLabel("Unique case reference").fill("BROW-FINE-001");await a.fines.getByLabel("Reason or evidence").fill("Synthetic meeting record");await a.fines.getByRole("button",{name:"Propose assessment"}).click();await a.fines.getByText("Assessment proposed; no funds moved.").waitFor();
 await a.fines.getByRole("button",{name:"Approve assessment"}).click();await a.fines.getByText("Independent review vote recorded.").waitFor();
 const h=await open("u_host",tokens.tHost,1280);await h.fines.getByRole("button",{name:"Approve assessment"}).click();await h.fines.getByText("assessed · BROW-FINE-001").waitFor();
 await member.mount();await member.fines.getByRole("button",{name:"Review fine payment"}).click();assert.equal((await client.execute("SELECT wallet_balance_sandbox n FROM users WHERE id='u_member'")).rows[0].n,95000);
 await member.fines.getByRole("button",{name:"Confirm fine payment"}).click();await member.fines.getByText(/Fine payment confirmed/).waitFor();assert.equal((await client.execute("SELECT wallet_balance_sandbox n FROM users WHERE id='u_member'")).rows[0].n,94000);
 await member.fines.getByLabel("Dispute or waiver review reason").fill("Synthetic corrected meeting evidence");await member.fines.getByRole("button",{name:"Request review"}).click();await member.fines.getByText("paid disputed · BROW-FINE-001").waitFor();
 await a.mount();await a.fines.getByRole("button",{name:"Approve refund"}).click();await a.fines.getByText("Independent review vote recorded.").waitFor();
 await h.mount();await h.fines.getByRole("button",{name:"Approve refund"}).click();await h.fines.getByRole("button",{name:"Release approved refund"}).click();await h.fines.getByText(/Approved sandbox return/).waitFor();
 assert.equal((await client.execute("SELECT wallet_balance_sandbox n FROM users WHERE id='u_member'")).rows[0].n,95000);
 assert.equal((await client.execute("SELECT SUM(wallet_balance) n FROM users")).rows[0].n,0);
 const d=await ok(call(cy,"GET",tokens.tMember));assert.equal(d.cycle.pool_balance,5000);assert.equal(d.holdings[0].shares,5);assert.equal(d.reconciliation.balanced,true);assert.deepEqual(errors,[]);
 assert.equal(await member.p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.equal(await h.p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 console.log("390px member consent, private fine checkout review/confirmation, dispute; 1280px independent assessment and approved refund; actual Hono/SQLite wallet debit and return exactly once, shares unchanged.");
}finally{for(const ctx of contexts)await ctx.close();await browser.close();setD1Binding(undefined);client.close();invalidateSettingsCache();resetSchemaCache();}
