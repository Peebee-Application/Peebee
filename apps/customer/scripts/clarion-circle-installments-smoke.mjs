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
const code=`import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {CircleFinanceLive} from './components/clarion/CircleFinanceLive';import {useNavPrimaryAction} from './lib/nav-primary-action';const q=new URLSearchParams(location.search);function App(){const [panel,setPanel]=useState('summary');const nav=useNavPrimaryAction();return <main className="clr clm-stack"><CircleFinanceLive circleId={q.get('circle')} userId={q.get('user')} panel={panel} onPanel={setPanel} members={[]}/>{nav&&<button onClick={nav.onClick}>{nav.label}</button>}</main>;}createRoot(document.getElementById('root')).render(<App/>);`;
const {outputFiles}=await build({stdin:{contents:code,loader:"tsx",resolveDir:root},bundle:true,write:false,platform:"browser",jsx:"automatic",loader:{".css":"empty"},plugins:[{name:"installment-transport",setup(b){b.onResolve({filter:/^\.\.\/\.\.\/lib\/api$/},()=>({path:"api",namespace:"fixture"}));b.onLoad({filter:/.*/,namespace:"fixture"},()=>({contents:fixture,resolveDir:root}));}}]});
const origin="http://127.0.0.1:4983",contexts=[],errors=[];
const ok=async p=>{const r=await p;assert.ok(r.ok,await r.clone().text());return r.json();};
try{
 for(const [key,value] of [["platform_environment","sandbox"],["clarion_circle_finance_enabled","1"],["clarion_circle_invites_enabled","1"],["clarion_circle_installments_enabled","1"],["clarion_circle_portfolio_enabled","1"]])await setSetting(key,value);
 await client.execute("UPDATE users SET wallet_balance_sandbox=100000 WHERE id='u_member'");
 await client.execute("INSERT INTO personal_wallets(user_id,activated_by) VALUES('u_member','u_member')");
 const c=(await ok(call("/clarion/circles","POST",tokens.tAdmin,{name:"Browser installment Circle"}))).circle.id,cp="/clarion/circles/"+c;
 await ok(call(cp+"/members","POST",tokens.tAdmin,{userId:"u_member"}));
 const i=(await ok(call(cp+"/private-invitations","POST",tokens.tAdmin,{accountCode:"PB-U_HOST",role:"admin"}))).id;await ok(call("/clarion/circle-invitations/"+i+"/respond","POST",tokens.tHost,{accept:true}));
 const cyId=(await ok(call(cp+"/finance","POST",tokens.tAdmin,{name:"Installment cycle",sharePrice:1000,maxLoanMultiple:2,reserveAmount:0,interestBps:1000,loanTermDays:30,maxInstallments:3}))).id,cy=cp+"/finance/"+cyId;
 for(const t of [tokens.tAdmin,tokens.tHost])await ok(call(cy+"/open/vote","POST",t));await ok(call(cy+"/open","POST",tokens.tAdmin));
 async function open(user,token,width){
  const context=await browser.newContext({viewport:{width,height:844},serviceWorkers:"block",acceptDownloads:true});contexts.push(context);
  await context.route("**/*",async route=>{const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();
   if(!u.pathname.startsWith("/v1/"))return route.fulfill({contentType:"text/html",body:"<!doctype html><html><head><meta name='viewport' content='width=device-width,initial-scale=1'><style>"+css+"</style></head><body><div id='root'></div></body></html>"});
   let data;if(!["GET","HEAD"].includes(route.request().method()))try{data=route.request().postDataJSON()??undefined;}catch{}
   const r=await call(u.pathname.slice(3)+u.search,route.request().method(),token,data);return route.fulfill({status:r.status,contentType:"application/json",body:await r.text()});
  });
  const p=await context.newPage();p.on("pageerror",e=>errors.push(e.message));
  const mount=async()=>{await p.goto(origin+"/clarion/circles?circle="+c+"&finance="+cyId+"&user="+user);await p.addScriptTag({content:outputFiles[0].text});await p.getByRole("button",{name:"Statement",exact:true}).waitFor();};
  await mount();return {p,mount};
 }
 const m=await open("u_member",tokens.tMember,390);await m.p.getByText(/Borrowers can choose up to 3 repayment installments/).waitFor();await m.p.getByRole("button",{name:"Accept cycle rules"}).click();await m.p.getByText("Cycle rules accepted.").waitFor();
 await ok(call(cy+"/collections","POST",tokens.tMember,{kind:"shares",shares:5,method:"wallet",requestKey:"installment-browser-shares"}));
 await m.mount();await m.p.getByRole("button",{name:"Request loan",exact:true}).click();
 await m.p.getByLabel("Amount to borrow (UGX)").fill("1000");await m.p.getByLabel("Reason").fill("Synthetic supplies");await m.p.getByLabel("Repayment installments").selectOption("3");
 await m.p.getByRole("button",{name:"Submit loan request"}).click();await m.p.getByText("3 installments agreed").waitFor();
 const loan=(await client.execute("SELECT id FROM clarion_circle_loans")).rows[0].id;assert.equal((await client.execute("SELECT installment_count FROM clarion_circle_loan_installment_terms")).rows[0].installment_count,3);
 assert.equal((await client.execute("SELECT wallet_balance_sandbox n FROM users WHERE id='u_member'")).rows[0].n,95000);
 const a=await open("u_admin",tokens.tAdmin,1280);await a.p.getByRole("button",{name:"Approve",exact:true}).click();
 const h=await open("u_host",tokens.tHost,1280);await h.p.getByRole("button",{name:"Approve",exact:true}).click();
 await h.p.getByRole("button",{name:"Release",exact:true}).click();await h.p.getByText("Loan credited to member wallet.").waitFor();
 await ok(call(cy+"/collections","POST",tokens.tMember,{kind:"repayment",amount:500,loanId:loan,method:"wallet",requestKey:"installment-browser-repay"}));
 await client.execute({sql:"UPDATE clarion_circle_loans SET disbursed_at='2000-01-01 00:00:00',due_at='2000-01-31 00:00:00' WHERE id=?",args:[loan]});
 await m.mount();await m.p.getByText("Repayment schedule · UGX 600 overdue").click();await m.p.getByText("Installment 1 · paid").waitFor();await m.p.getByText("Installment 2 · overdue").waitFor();assert.equal(await m.p.getByRole("heading",{name:"Loan portfolio"}).count(),0);
 assert.equal(await m.p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await a.mount();await a.p.getByRole("heading",{name:"Loan portfolio"}).waitFor();await a.p.getByText(/overdue installments UGX 600/).waitFor();await a.p.getByText("Originated loan cohorts by month").click();await a.p.getByText("2000-01 · 1 loans").waitFor();
 const dl=a.p.waitForEvent("download");await a.p.getByRole("button",{name:"Download portfolio CSV"}).click();const download=await dl;assert.equal(download.suggestedFilename(),"circle-loan-portfolio.csv");assert.match(readFileSync(await download.path(),"utf8"),/"2000-01","1","1000","100","500","600"/);
 assert.equal(await a.p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.deepEqual(errors,[]);
 assert.equal((await client.execute("SELECT SUM(wallet_balance) n FROM users")).rows[0].n,0);
 console.log("Real mobile loan request with three installments and recipient acceptance; two independent officers approve/release; confirmed partial repayment allocated FIFO; private mobile schedule and officer desktop CSV from migrated SQLite.");
}finally{for(const c of contexts)await c.close();await browser.close();setD1Binding(undefined);client.close();invalidateSettingsCache();resetSchemaCache();}
