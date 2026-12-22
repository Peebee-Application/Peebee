import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { build } from "esbuild";
import { setupTestDb } from "../../api/src/clarion-circles/finance-test-fixture.ts";
import { setSetting, invalidateSettingsCache } from "../../api/src/lib/settings.ts";
import { setD1Binding } from "../../api/src/db/client.ts";
import { resetSchemaCache } from "../../api/src/lib/schema.ts";

// Production component + actual shared transport + real Hono handlers and
// fully migrated SQLite. Only synthetic identity/HTTP delivery is intercepted.
// Run: node --import tsx apps/customer/scripts/clarion-circle-elections-smoke.mjs
const {client,call,tokens}=await setupTestDb();
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH??"/usr/bin/chromium",args:["--no-sandbox"]});
const ok=async(p)=>{const r=await p;assert.ok(r.ok,await r.clone().text());return r.json();};
const root=fileURLToPath(new URL("..",import.meta.url));
const css=readFileSync(new URL("../components/clarion/circle-meeting.css",import.meta.url),"utf8");
const apiFixture=`import {clarionCirclesMethods} from '../../packages/shared/src/clarion-circles-client';export const api=clarionCirclesMethods(async(path,init)=>{const res=await fetch(path,init);const data=await res.json();if(!res.ok)throw new Error(data.error);return data;});export const errorMessage=e=>e.message;`;
const {outputFiles}=await build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';import {CircleElections} from './components/clarion/CircleElections';const query=new URLSearchParams(location.search);createRoot(document.getElementById('root')).render(<main className="clr clm-stack"><CircleElections circleId={query.get('circle')} userId={query.get('user')} admin={query.get('user')==='u_admin'}/></main>);`,loader:"tsx",resolveDir:root},bundle:true,write:false,platform:"browser",jsx:"automatic",loader:{".css":"empty"},plugins:[{name:"synthetic-transport",setup(b){b.onResolve({filter:/^\.\.\/\.\.\/lib\/api$/},()=>({path:"api",namespace:"fixture"}));b.onLoad({filter:/.*/,namespace:"fixture"},()=>({contents:apiFixture,resolveDir:root}));}}]});
const origin="http://circle-fixture.local";
const errors=[];
const contexts=[];
try{
 await setSetting("platform_environment","sandbox");await setSetting("clarion_circle_finance_enabled","1");await setSetting("clarion_circle_elections_enabled","1");
 const circle=(await ok(call("/clarion/circles","POST",tokens.tAdmin,{name:"Synthetic family savings"}))).circle.id;
 await ok(call("/clarion/circles/"+circle+"/members","POST",tokens.tAdmin,{userId:"u_member"}));
 await ok(call("/clarion/circles/"+circle+"/members","POST",tokens.tAdmin,{userId:"u_host"}));
 async function page(user,token,width){
   const ctx=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block"});contexts.push(ctx);
   await ctx.route("**/*",async route=>{
     const url=new URL(route.request().url());
     if(url.origin!==origin) return route.abort();
     if(!url.pathname.startsWith("/v1/")) return route.fulfill({contentType:"text/html",body:"<!doctype html><html><head><meta name='viewport' content='width=device-width,initial-scale=1'><style>"+css+"</style></head><body><div id='root'></div></body></html>"});
     let body;if(!["GET","HEAD"].includes(route.request().method()))try{body=route.request().postDataJSON()??undefined;}catch{}
     const r=await call(url.pathname.slice(3)+url.search,route.request().method(),token,body);
     return route.fulfill({status:r.status,contentType:"application/json",body:await r.text()});
   });
   const p=await ctx.newPage();p.on("pageerror",e=>errors.push(e.message));
   await p.goto(origin+"/clarion/circles?circle="+circle+"&user="+user);
   await p.addScriptTag({content:outputFiles[0].text});
   await p.getByRole("heading",{name:"Officer elections"}).waitFor();
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   return p;
 }
 const admin=await page("u_admin",tokens.tAdmin,390);
 await admin.getByLabel("Elect an officer").selectOption("treasurer");
 await admin.getByRole("button",{name:"Open nominations"}).click();
 await admin.getByText("Treasurer · Nominations open").waitFor();
 const member=await page("u_member",tokens.tMember,390);
 await member.getByLabel("Your nomination statement").fill("I will keep transparent records.");
 await member.getByRole("button",{name:"Stand for election"}).click();
 await member.getByText("I will keep transparent records.").waitFor();
 // Reload the same shipped component as the admin; the candidate is persisted.
 await admin.reload();await admin.addScriptTag({content:outputFiles[0].text});
 await admin.getByText("I will keep transparent records.").waitFor();
 await admin.getByRole("button",{name:"Start voting"}).click();
 await admin.getByText("Treasurer · Voting open").waitFor();
 await admin.getByLabel("Choose one candidate").selectOption("u_member");
 await admin.getByRole("button",{name:"Cast private ballot"}).click();
 await admin.getByText("Your private ballot is recorded.").waitFor();
 const voter=await page("u_host",tokens.tHost,1280);
 await voter.getByLabel("Choose one candidate").selectOption("u_member");
 await voter.getByRole("button",{name:"Cast private ballot"}).click();
 await voter.getByText("Your private ballot is recorded.").waitFor();
 await voter.getByRole("button",{name:"Publish result"}).click();
 await voter.getByText("Peter Member",{exact:true}).waitFor();
 assert.equal(await voter.getByRole("button",{name:"Cast private ballot"}).count(),0);
 assert.equal(Number((await client.execute("SELECT COUNT(*) n FROM clarion_circle_election_ballots")).rows[0].n),2);
 const result=(await client.execute("SELECT office,user_id FROM clarion_circle_elected_offices")).rows[0];
 assert.equal(result.office,"treasurer");assert.equal(result.user_id,"u_member");
 assert.equal((await ok(call("/clarion/circles/"+circle+"/finance","GET",tokens.tMember))).role,"member");
 assert.equal(Number((await client.execute("SELECT SUM(wallet_balance)+SUM(wallet_balance_sandbox) total FROM users")).rows[0].total),0);
 assert.deepEqual(errors,[]);
 console.log("390px and 1280px real-component election; nomination, two private ballots, majority publication persisted in migrated SQLite with no finance mandate or wallet transfer.");
}finally{for(const ctx of contexts)await ctx.close();await browser.close();setD1Binding(undefined);client.close();invalidateSettingsCache();resetSchemaCache();}
