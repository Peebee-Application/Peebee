import assert from "node:assert/strict";
import {chromium} from "playwright";
const origin=process.env.PETITION_TEST_URL??"http://127.0.0.1:3097",api=process.env.PETITION_TEST_API??"http://127.0.0.1:19089";
const session=await(await fetch(api+"/fixture/session")).json();
const browser=await chromium.launch({...(process.env.PLAYWRIGHT_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH}:{}),args:["--no-sandbox"]});
const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block"});
await ctx.addInitScript(({user,token})=>{localStorage.setItem("peebee_customer_user",JSON.stringify(user));localStorage.setItem("peebee_customer_token",token);localStorage.setItem("peebee_platform_environment","live");},session);
const errors=[];
await ctx.route("**/*",route=>{const u=new URL(route.request().url());return u.origin===api||u.origin===origin?route.continue():route.abort();});
const page=await ctx.newPage();page.on("pageerror",e=>errors.push(e.message));
try{
 await page.goto(origin+"/clarion-web/create?type=petition",{waitUntil:"domcontentloaded",timeout:120000});
 await page.getByText(/Private draft preparation only/).waitFor({timeout:45000});
 await page.locator("#cw-title").fill("Synthetic private browser petition");
 await page.locator("#cw-summary").fill("Synthetic issue text for a private test");
 await page.locator("#cw-action").fill("Synthetic request for review");
 await page.getByRole("button",{name:"Save draft",exact:true}).click();
 await page.getByRole("heading",{name:"Synthetic private browser petition",exact:true}).waitFor({timeout:45000});
 assert.equal(await page.getByRole("button",{name:/Publish|Sign with|Share/}).count(),0);
 await page.locator("#private-petition-summary").fill("Synthetic revised browser summary");
 await page.getByRole("button",{name:"Save draft",exact:true}).click();
 await page.getByText("Private draft saved.",{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 const mine=await(await fetch(api+"/v1/clarion/petitions/mine",{headers:{Authorization:"Bearer "+session.token}})).json();
 assert.equal(mine.petitions.length,1);assert.equal(mine.petitions[0].summary,"Synthetic revised browser summary");assert.equal(mine.petitions[0].status,"draft");
 assert.equal((await fetch(api+"/v1/clarion/petitions/"+mine.petitions[0].id)).status,404);
 assert.deepEqual(errors,[]);
 console.log("390px actual private live-environment draft creation and edit, API persistence, no public discovery or publish/sign controls passed.");
}catch(e){console.error("Page", page.url(), (await page.locator("body").innerText()).slice(0,4000));throw e;}finally{await browser.close();}
