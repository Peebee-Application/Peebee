import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { build } from "esbuild";
import { setupTestDb } from "../../api/src/clarion-circles/finance-test-fixture.ts";
import { setSetting,invalidateSettingsCache } from "../../api/src/lib/settings.ts";
import { setD1Binding } from "../../api/src/db/client.ts";
import { resetSchemaCache } from "../../api/src/lib/schema.ts";
import { setSmsSenderForTests } from "../../api/src/lib/sms-gateway.ts";
const {client,call,tokens}=await setupTestDb();
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH??"/usr/bin/chromium",args:["--no-sandbox"]});
const root=fileURLToPath(new URL("..",import.meta.url)),css=readFileSync(new URL("../components/clarion/circle-meeting.css",import.meta.url),"utf8");
const fixture=`import {clarionCirclesMethods} from '../../packages/shared/src/clarion-circles-client';import {ApiError} from '@peebee/shared';export const api=clarionCirclesMethods(async(path,init)=>{const res=await fetch(path,init);const data=await res.json();if(!res.ok)throw new ApiError(res.status,data.code,data.error??'Request failed');return data;});export const errorMessage=e=>e.message;`;
const code=`import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {CircleFinanceLive} from './components/clarion/CircleFinanceLive';import {useNavPrimaryAction} from './lib/nav-primary-action';const q=new URLSearchParams(location.search);function App(){const [panel,setPanel]=useState('summary');const nav=useNavPrimaryAction();return <main className="clr clm-stack"><CircleFinanceLive circleId={q.get('circle')} userId={q.get('user')} panel={panel} onPanel={setPanel} members={[]}/>{nav&&<button disabled={nav.disabled} onClick={nav.onClick}>{nav.label}</button>}</main>;}createRoot(document.getElementById('root')).render(<App/>);`;
const {outputFiles}=await build({stdin:{contents:code,loader:"tsx",resolveDir:root},bundle:true,write:false,platform:"browser",jsx:"automatic",loader:{".css":"empty"},plugins:[{name:"menu-transport",setup(b){b.onResolve({filter:/^\.\.\/\.\.\/lib\/api$/},()=>({path:"api",namespace:"fixture"}));b.onLoad({filter:/.*/,namespace:"fixture"},()=>({contents:fixture,resolveDir:root}));}}]});
const origin="http://127.0.0.1:4989",contexts=[],errors=[];let sms=0;setSmsSenderForTests(async()=>{sms++;throw Error("No send permitted");});
const ok=async p=>{const r=await p;assert.ok(r.ok,await r.clone().text());return r.json();};
const balance=async()=>Number((await client.execute("SELECT wallet_balance_sandbox n FROM users WHERE id='u_member'")).rows[0].n);
try{
 for(const [key,value] of [["platform_environment","sandbox"],["clarion_circle_finance_enabled","1"],["clarion_circle_invites_enabled","1"],["clarion_circle_short_menu_enabled","1"],["clarion_circle_sms_preview_enabled","1"]])await setSetting(key,value);
 await client.execute("UPDATE users SET wallet_balance_sandbox=100000 WHERE id='u_member'");await client.execute("INSERT INTO personal_wallets(user_id,activated_by) VALUES('u_member','u_member')");
 const c=(await ok(call("/clarion/circles","POST",tokens.tAdmin,{name:"Browser short menu"}))).circle.id,cp="/clarion/circles/"+c;
 await ok(call(cp+"/members","POST",tokens.tAdmin,{userId:"u_member"}));const i=(await ok(call(cp+"/private-invitations","POST",tokens.tAdmin,{accountCode:"PB-U_HOST",role:"admin"}))).id;await ok(call("/clarion/circle-invitations/"+i+"/respond","POST",tokens.tHost,{accept:true}));
 const cycle=(await ok(call(cp+"/finance","POST",tokens.tAdmin,{name:"Menu cycle",sharePrice:1000,maxLoanMultiple:2,reserveAmount:0}))).id,cy=cp+"/finance/"+cycle;
 for(const t of [tokens.tAdmin,tokens.tHost])await ok(call(cy+"/open/vote","POST",t));await ok(call(cy+"/open","POST",tokens.tAdmin));await ok(call(cy+"/accept","POST",tokens.tMember));
 async function open(user,token,width){
  const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});contexts.push(ctx);let loseStep=true;
  await ctx.route("**/*",async route=>{
   const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();
   if(!u.pathname.startsWith("/v1/"))return route.fulfill({contentType:"text/html",body:"<!doctype html><html><head><meta name='viewport' content='width=device-width,initial-scale=1'><style>"+css+"</style></head><body><div id='root'></div></body></html>"});
   let data;if(!["GET","HEAD"].includes(route.request().method()))try{data=route.request().postDataJSON()??undefined;}catch{}
   const r=await call(u.pathname.slice(3)+u.search,route.request().method(),token,data);
   if(user==="u_member"&&u.pathname.endsWith("/step")&&loseStep){loseStep=false;return route.abort();}
   return route.fulfill({status:r.status,contentType:"application/json",body:await r.text()});
  });
  const p=await ctx.newPage();p.on("pageerror",e=>errors.push(e.message));
  const mount=async(intent)=>{await p.goto(origin+"/clarion/circles?circle="+c+"&finance="+cycle+"&user="+user+(intent?"&menuIntent="+intent:""));await p.addScriptTag({content:outputFiles[0].text});await p.getByRole("heading",{name:"Low-bandwidth access"}).waitFor();};
  await mount();return {p,mount};
 }
 const m=await open("u_member",tokens.tMember,390);await m.p.getByRole("button",{name:"Start short menu"}).click();await m.p.getByRole("button",{name:"1. My balances"}).click();await m.p.getByRole("button",{name:"Retry same menu step"}).waitFor();
 assert.equal(Number((await client.execute("SELECT COUNT(*) n FROM clarion_circle_short_steps")).rows[0].n),1);
 await m.p.getByRole("button",{name:"Retry same menu step"}).click();await m.p.getByText(/Your Sandbox wallet: UGX 100000/).waitFor();assert.equal(Number((await client.execute("SELECT COUNT(*) n FROM clarion_circle_short_steps")).rows[0].n),1);
 await m.p.getByRole("button",{name:"0. Back"}).click();await m.p.getByRole("button",{name:"4. Prepare shares"}).click();await m.p.getByLabel("Enter whole number").fill("2");await m.p.getByRole("button",{name:"Prepare draft"}).click();await m.p.getByRole("button",{name:"Review prepared draft in Peebee"}).waitFor();assert.equal(await balance(),100000);
 await m.p.getByRole("button",{name:"Review prepared draft in Peebee"}).click();await m.p.getByRole("button",{name:"Review exact draft"}).click();
 assert.equal(await m.p.getByLabel("Custom shares").inputValue(),"2");assert.equal(await m.p.getByLabel("Custom shares").evaluate(e=>e.readOnly),true);assert.equal(await balance(),100000);
 await m.p.getByRole("button",{name:"Review UGX 2,000"}).click();assert.equal(await balance(),100000);
 await m.p.getByRole("button",{name:"Confirm payment"}).click();await m.p.getByText(/Payment confirmed. Your statement is updated/).waitFor();assert.equal(await balance(),98000);
 const intent=(await client.execute("SELECT id FROM clarion_circle_short_intents")).rows[0].id;assert.equal((await client.execute("SELECT request_key FROM clarion_circle_collections")).rows[0].request_key,"menu:"+intent);
 await m.mount(intent);await m.p.getByRole("button",{name:"Review exact draft"}).click();await m.p.getByRole("button",{name:"Review UGX 2,000"}).click();await m.p.getByRole("button",{name:"Confirm payment"}).click();await m.p.getByText(/Payment confirmed. Your statement is updated/).waitFor();assert.equal(await balance(),98000);
 assert.equal(Number((await client.execute("SELECT COUNT(*) n FROM clarion_circle_collections")).rows[0].n),1);
 const h=await open("u_host",tokens.tHost,1280);await h.p.getByRole("button",{name:"Start short menu"}).click();await h.p.getByRole("button",{name:"1. My balances"}).click();await h.p.getByText(/Your Sandbox wallet: UGX 0/).waitFor();
 assert.equal(await h.p.getByText(/Your Sandbox wallet: UGX 98000/).count(),0);
 await h.p.getByRole("region",{name:"Private SMS template preview"}).getByRole("combobox").selectOption("loan_update");await h.p.getByRole("button",{name:"Preview message only"}).click();await h.p.getByText("Preview only · no recipient or delivery.").waitFor();assert.equal(sms,0);
 assert.equal(await h.p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.equal(await m.p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 assert.equal((await client.execute("SELECT SUM(wallet_balance) n FROM users")).rows[0].n,0);assert.deepEqual(errors,[]);
 console.log("390px authenticated short-menu lost-response exact replay, share draft, explicit shared checkout confirm twice but one debit; 1280px other account own balance only and SMS template preview without delivery.");
}finally{setSmsSenderForTests(null);for(const ctx of contexts)await ctx.close();await browser.close();setD1Binding(undefined);client.close();invalidateSettingsCache();resetSchemaCache();}
