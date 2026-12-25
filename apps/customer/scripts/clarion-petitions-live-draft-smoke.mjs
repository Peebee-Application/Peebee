import assert from "node:assert/strict";
import {chromium} from "playwright";
const origin=process.env.PETITION_TEST_URL??"http://127.0.0.1:3097",api=process.env.PETITION_TEST_API??"http://127.0.0.1:19089";
const session=await(await fetch(api+"/fixture/session")).json();
const browser=await chromium.launch({...(process.env.PLAYWRIGHT_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH}:{}),args:["--no-sandbox"]});
const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block",colorScheme:"light"});
await ctx.addInitScript(({user,token})=>{localStorage.setItem("peebee_customer_user",JSON.stringify(user));localStorage.setItem("peebee_customer_token",token);localStorage.setItem("peebee_platform_environment","live");},session);
const errors=[];
await ctx.route("**/*",route=>{const u=new URL(route.request().url());return u.origin===api||u.origin===origin?route.continue():route.abort();});
const page=await ctx.newPage();page.on("pageerror",e=>errors.push(e.message));
// Redesigned Petitions screens put every main action in the shared bottom nav (PetitionDock).
const nav=page.getByRole("navigation",{name:"Primary navigation",exact:true});
const navBtn=name=>nav.getByRole("button",{name,exact:true});
try{
 // The web create page (/clarion-web/create?type=petition) shows the same wizard on phones, with
 // Next and Save private draft in the shared bottom nav.
 await page.goto(origin+"/clarion-web/create?type=petition",{waitUntil:"domcontentloaded",timeout:120000});
 await page.getByRole("heading",{name:"What is it about?"}).waitFor({timeout:45000});
 await page.locator("#cw-title").fill("Synthetic private browser petition");
 await navBtn("Next").click();
 await page.locator("#cw-summary").fill("Synthetic issue text for a private test");
 await page.locator("#cw-action").fill("Synthetic request for review");
 for(let i=0;i<3;i++){await navBtn("Next").click();await page.waitForTimeout(300);}
 await page.getByRole("heading",{name:"Preview",exact:true}).waitFor({timeout:45000});
 await navBtn("Save private draft").click();
 const draft=page.getByRole("region",{name:"Private petition draft",exact:true});
 await draft.getByRole("heading",{name:"Synthetic private browser petition",exact:true}).waitFor({timeout:45000});
 await draft.getByText("Private draft",{exact:true}).waitFor({timeout:45000});
 assert.match(page.url(),/\/clarion-web\/petitions\//,"saving the private draft opens the web draft page");
 // The web draft page carries Save draft in the shared bottom nav.
 await navBtn("Save draft").waitFor({timeout:45000});
 assert.equal(await page.getByRole("button",{name:/Publish|Sign with|Share/}).count(),0);
 assert.equal(await page.getByLabel("Recipient email").count(),0);
 const pendingDownload=page.waitForEvent("download");
 await page.getByRole("button",{name:"Download draft preview PDF"}).click();
 const report=await pendingDownload;
 assert.equal(report.suggestedFilename(),"clarion-draft-preview.pdf");
 const bytes=await (await import("node:fs/promises")).readFile(await report.path());
 assert.match(bytes.toString(),/^%PDF-1.4/);
 assert.match(bytes.toString(),/PRIVATE DRAFT/);
 assert.doesNotMatch(bytes.toString(),/Synthetic Browser Member|petition-browser@example.test/);
 await page.locator("#private-petition-summary").fill("Synthetic revised browser summary");
 await navBtn("Save draft").click();
 await page.getByText("Private draft saved.",{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 const mine=await(await fetch(api+"/v1/clarion/petitions/mine",{headers:{Authorization:"Bearer "+session.token}})).json();
 assert.equal(mine.petitions.length,1);assert.equal(mine.petitions[0].summary,"Synthetic revised browser summary");assert.equal(mine.petitions[0].status,"draft");
 assert.equal((await fetch(api+"/v1/clarion/petitions/"+mine.petitions[0].id)).status,404);
 assert.deepEqual(errors,[]);
 console.log("390px actual private live-environment draft creation and edit, API persistence, no public discovery or publish/sign controls passed.");
}catch(e){console.error("Page", page.url(), (await page.locator("body").innerText()).slice(0,4000));throw e;}finally{await browser.close();}
