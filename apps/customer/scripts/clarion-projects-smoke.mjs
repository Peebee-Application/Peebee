import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

// Real Customer and web entry points, intercepted synthetic data only.
const origin=process.env.PROJECTS_TEST_URL??"http://127.0.0.1:3096",apiOrigin="http://127.0.0.1:19088";
const settings=JSON.parse(readFileSync(new URL("../lib/practice/settings.fixture.json",import.meta.url),"utf8"));
settings.platformEnvironment="sandbox";settings.practiceModeEnabled=false;
const user={id:"project-test-member",name:"Synthetic member",role:"customer",status:"active",email:"member@example.test",emailVerifiedAt:"2026-01-01T00:00:00Z",phoneVerifiedAt:null,phone:null,passwordSet:true,adminRole:null,forcePasswordChange:false};
const project={id:"family",title:"Synthetic family roof",objective:"Complete a safe roof",template:"construction",audience:"private",status:"active",role:"member",finance_mode:"pooled",complexity:"collaborative",owner_label:"Synthetic family"};
const detail={project,milestones:[{id:"walls",title:"Walls",workstream:"Construction",due_date:null,depends_on:null,status:"done",evidence:"Synthetic inspection"}],updates:[],resources:[],expenses:[],offers:[],members:[],links:[],sandbox:true};
const finance={rule:{id:"rules",terms:"Synthetic voluntary contributions, refund proportional to same restriction.",threshold_ugx:5000,status:"open",disposition:"proportional_return"},role:"member",userId:user.id,accepted:true,confirmed:0,available:0,committed:0,spent:0,refunded:0,ledger:0,balanced:true,budgets:[{id:"roof",label:"Roof",cap:100000,spent:0,committed:0}],buckets:[],pledges:[],contributions:[],spending:[],refunds:[],journalRows:[],sandbox:true};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH??"/usr/bin/chromium",args:["--no-sandbox"]});
const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block"});
await context.addInitScript(u=>{localStorage.setItem("peebee_customer_user",JSON.stringify(u));localStorage.setItem("peebee_customer_token","synthetic-project-smoke");},user);
let contributions=0;const errors=[],external=[],requests=[];
await context.route("**/*",async route=>{
 const url=new URL(route.request().url());
 if(url.origin===origin)return route.continue();
 if(url.origin!==apiOrigin){external.push(url.origin);return route.abort();}
 requests.push(url.pathname);
 const headers={"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"GET,POST,PUT,OPTIONS"};
 const reply=(json,status=200)=>route.fulfill({json,status,headers});
 if(route.request().method()==="OPTIONS")return reply({});
 if(url.pathname==="/v1/settings")return reply({settings});
 if(url.pathname==="/v1/clarion/projects")return reply({projects:[project],sandbox:true,canCreate:true});
 if(url.pathname==="/v1/clarion/projects/family")return reply(detail);
 if(url.pathname==="/v1/clarion/projects/family/finance")return reply(finance);
 if(url.pathname==="/v1/clarion/projects/family/finance/contribute"){contributions++;const data=route.request().postDataJSON();assert.equal(data.amount,1000);assert.equal(data.method,"wallet");assert.equal(data.confirm,true);return reply({id:"receipt-fixture",status:"settled"});}
 if(url.pathname==="/v1/clarion/groups")return reply({groups:[]});
 if(url.pathname==="/v1/wallet")return reply({balance:100000,cap:2000000,verified:true,ledger:[]});
 if(url.pathname==="/v1/wallet/contacts")return reply({contacts:[],available:true});
 if(url.pathname==="/v1/channels/config")return reply({enabled:true});
 if(url.pathname==="/v1/public/causes")return reply({causes:[]});
 return reply({user,enabled:false,available:false,activeOrder:null,pendingFeeProposal:null,history:[],enrollments:[],notifications:[],unread:0,unreadCount:0,threads:[],conversations:[],lists:[],locations:[],places:[],alerts:[],orders:[],calls:[],requests:[],messages:[],message:null,incoming:null,attention:null,categories:[],routes:[],wallets:[],items:[],config:{enabled:false}});
});
const page=await context.newPage();page.on("pageerror",e=>errors.push(e.message));
try{
 await page.goto(origin+"/clarion/projects?open=family",{waitUntil:"domcontentloaded",timeout:120000});
 await page.getByRole("heading",{name:"Synthetic family roof",exact:true}).waitFor({timeout:20000});
 await page.getByRole("button",{name:"Expenses",exact:true}).click();
 await page.getByRole("heading",{name:"Project funds — sandbox only"}).waitFor();
 await page.getByRole("button",{name:"Contribute",exact:true}).click();
 await page.getByLabel("Contribution amount (UGX)").fill("1000");
 await page.getByRole("button",{name:"Review contribution"}).click();
 await page.getByRole("heading",{name:"Review sandbox contribution"}).waitFor();
 assert.equal(contributions,0,"No contribution before deliberate confirmation");
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,"mobile horizontal overflow");
 await page.setViewportSize({width:1280,height:900});
 await page.goto(origin+"/clarion-web/projects?open=family",{waitUntil:"domcontentloaded",timeout:120000});
 await page.getByRole("heading",{name:"Synthetic family roof",exact:true}).waitFor({timeout:20000});
 await page.getByRole("button",{name:"Expenses",exact:true}).click();
 await page.getByRole("heading",{name:"Review sandbox contribution"}).waitFor();
 assert.equal(contributions,0,"Restored checkout does not charge automatically");
 await page.getByRole("button",{name:"Confirm sandbox contribution",exact:true}).click();
 await page.getByText("Sandbox receipt: receipt-fixture").waitFor();
 assert.equal(contributions,1);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,"desktop horizontal overflow");
 assert.deepEqual(errors,[],"browser errors");
 console.log("Projects mobile app and desktop web checkout review passed. API calls were intercepted, not real wallet transfers.");
}catch(e){console.error("Browser URL",page.url(),"Body",(await page.locator("body").innerText().catch(()=>"" )).slice(0,3000),"Errors",errors,"API paths",requests,"External",external);throw e;}finally{await browser.close();}
