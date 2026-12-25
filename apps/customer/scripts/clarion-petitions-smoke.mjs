import assert from "node:assert/strict";
import {chromium} from "playwright";
const origin=process.env.PETITION_TEST_URL??"http://127.0.0.1:3097",api=process.env.PETITION_TEST_API??"http://127.0.0.1:19089";
const session=await (await fetch(api+"/fixture/session")).json();
const chromiumPath=process.env.PLAYWRIGHT_EXECUTABLE_PATH;
const browser=await chromium.launch({...(chromiumPath?{executablePath:chromiumPath}:{}),args:["--no-sandbox"]});
const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block",colorScheme:"light"});
await context.addInitScript(({user,token})=>{localStorage.setItem("peebee_customer_user",JSON.stringify(user));localStorage.setItem("peebee_customer_token",token);localStorage.setItem("peebee_platform_environment","sandbox");},session);
const real=[],external=[],errors=[];
await context.route("**/*",async route=>{const u=new URL(route.request().url());if(u.origin===api){if(u.pathname.startsWith("/v1/clarion/petitions"))real.push(route.request().method()+" "+u.pathname);return route.continue();}if(u.origin===origin)return route.continue();external.push(u.origin);return route.abort();});
const page=await context.newPage();page.on("pageerror",e=>errors.push(e.message));
// Redesigned Petitions screens put every main action in the shared bottom nav (PetitionDock).
const navOf=pg=>pg.getByRole("navigation",{name:"Primary navigation",exact:true});
const nav=navOf(page);
const navBtn=(name,pg=page)=>navOf(pg).getByRole("button",{name:new RegExp("^"+name)});
const hub=pg=>pg.getByRole("region",{name:"Clarion Petitions",exact:true});
try{
 await page.goto(origin+"/clarion/petitions",{waitUntil:"domcontentloaded",timeout:120000});
 await hub(page).getByRole("tab",{name:"Near me",exact:true}).waitFor({timeout:45000});
 await hub(page).getByRole("heading",{name:"Trending",exact:true}).waitFor({timeout:45000});
 await page.getByText(/Streetlights for Nakiwogo/i).last().waitFor({timeout:45000});
 assert.ok(real.some(x=>x==="GET /v1/clarion/petitions"),"real server list must be reached");
 await page.getByRole("button",{name:/Streetlights for Nakiwogo/i}).first().click();
 await page.locator(".cp-pet-detail-hero").waitFor({timeout:45000});
 await navBtn("Sign petition").click();
 await page.getByRole("heading",{name:"Your name & phone"}).waitFor({timeout:45000});
 await page.locator("#sign-legal-name").fill("Synthetic Browser Member");
 await page.locator("#sign-phone").fill("+256700910097");
 await page.getByRole("button",{name:"Send 6-digit code"}).click();
 await page.getByRole("heading",{name:"Enter the code"}).waitFor({timeout:45000});
 // Practice has no SMS: the simulated code is filled into the code boxes.
 const code=await page.locator("#sign-otp-code").inputValue();
 assert.match(code,/^\d{6}$/,"simulated practice code is shown");
 await page.locator("#sign-otp-code").fill(code);
 await navBtn("Confirm code").click();
 await page.getByText("Phone confirmed",{exact:true}).waitFor();
 await page.getByRole("heading",{name:"Where you live"}).waitFor({timeout:45000});
 await navBtn("Next").click();
 await page.getByRole("heading",{name:"Confirm",exact:true}).waitFor({timeout:45000});
 await page.getByRole("switch",{name:/^Explicit digital assent:/}).click();
 await page.getByRole("switch",{name:/^Explicit disclosure consent:/}).click();
 await nav.getByRole("button",{name:"Sign petition",exact:true}).click();
 await page.getByRole("heading",{name:"Signed!",exact:true}).waitFor({timeout:15000});
 await page.getByRole("region",{name:"Your private receipt"}).waitFor({timeout:15000});
 assert.equal((await (await fetch(api+"/fixture/signature-count")).json()).count,1,"Real migrated D1 test database persisted one synthetic signature");
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,"mobile horizontal overflow");
 const writesBefore=real.filter(x=>x.includes("/sign")).length;
 await page.goto(origin+"/clarion-web/petitions/streetlights-for-nakiwogo?practice=server",{waitUntil:"domcontentloaded",timeout:120000});
 await page.getByRole("article",{name:/Streetlights for Nakiwogo/i}).getByRole("heading",{name:/Streetlights for Nakiwogo/i}).waitFor({timeout:45000});
 await page.locator(".cp-pet-detail-hero").waitFor({timeout:45000});
 // Shared petition links on phones use the app presentation: the shared bottom nav carries Sign.
 await navBtn("Sign petition").waitFor({timeout:45000});
 assert.equal(await nav.count(),1,"shared petition link renders the shared bottom nav");
 assert.equal(real.filter(x=>x.includes("/sign")).length,writesBefore,"Viewing a shared link does not submit a signature");
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,"mobile web horizontal overflow");
 await page.setViewportSize({width:1280,height:900});
 await page.goto(origin+"/clarion-web/create?type=petition",{waitUntil:"domcontentloaded",timeout:120000});
 await page.getByRole("heading",{name:"Create a petition",exact:true}).waitFor({timeout:45000});
 await page.getByRole("heading",{name:"What is it about?"}).waitFor({timeout:45000});
 // Both modules retain their own web creation branches. In the Petition fixture
 // project activation is deliberately absent, so desktop must show its actual fallback.
 await page.goto(origin+"/clarion-web/create?type=project",{waitUntil:"domcontentloaded",timeout:120000});
 await page.getByRole("heading",{name:"Project workspace is not activated",exact:true}).waitFor({timeout:45000});
 const before=real.length;
 for (const type of ["petition","project"]) {
   await page.goto(origin+`/clarion-web/create?type=${type}&practice=ui`,{waitUntil:"domcontentloaded",timeout:120000});
   await page.getByRole("heading",{name:"Start with the basics",exact:true}).waitFor({timeout:45000});
   await page.getByLabel("Title",{exact:true}).fill("Synthetic preview");
   await page.locator("textarea").first().fill("Fictional request only");
   await page.getByRole("button",{name:"Continue to details"}).click();
   await page.locator("textarea").first().fill("Fictional local draft");
   await page.getByRole("button",{name:"Preview",exact:true}).click();
   await page.getByRole("button",{name:"Save sample draft"}).click();
   await page.getByText("Sample draft saved in this Practice session. Nothing was published or sent.",{exact:true}).waitFor();
 }
 await page.setViewportSize({width:390,height:844});
 // The web Petitions create page on phones shows the wizard with its nav actions.
 await page.goto(origin+"/clarion-web/create?type=petition&practice=ui",{waitUntil:"domcontentloaded",timeout:120000});
 await page.getByRole("heading",{name:"What is it about?"}).waitFor({timeout:45000});
 await navBtn("Next").waitFor({timeout:45000});
 await nav.getByRole("button",{name:"Back",exact:true}).waitFor({timeout:45000});
 await page.goto(origin+"/clarion/petitions?practice=ui",{waitUntil:"domcontentloaded",timeout:120000});
 await page.waitForTimeout(1200);
 assert.equal(real.length,before,"UI-only Practice never reaches Petitions backend");
 const guest=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block",colorScheme:"light"});
 await guest.route("**/*",async route=>{const u=new URL(route.request().url());if(u.origin===api||u.origin===origin)return route.continue();return route.abort();});
 const guestPage=await guest.newPage();guestPage.on("pageerror",e=>errors.push(e.message));
 await guestPage.goto(origin+"/clarion-web/petitions?practice=server",{waitUntil:"domcontentloaded",timeout:120000});
 await hub(guestPage).getByRole("tab",{name:"Near me",exact:true}).waitFor({timeout:45000});
 await guestPage.getByText(/Streetlights for Nakiwogo/i).last().waitFor({timeout:45000});
 await guestPage.getByRole("button",{name:/Streetlights for Nakiwogo/i}).first().click();
 await guestPage.locator(".cp-pet-detail-hero").waitFor({timeout:45000});
 await navBtn("Sign petition",guestPage).click();
 await guestPage.getByRole("heading",{name:"Your name & phone"}).waitFor({timeout:45000});
 assert.equal(await guestPage.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,"signed-out mobile web horizontal overflow");
 assert.deepEqual(errors,[],"uncaught browser JavaScript errors");
 await guest.close();
 console.log("390px real sandbox — app list, simulated code signing persisted in in-memory DB, signed link, UI-only network isolation passed.",real);
}catch(e){console.error("URL",page.url(),"Body",(await page.locator("body").innerText().catch(()=>"")).slice(0,4000),"Errors",errors,"Petition API paths",real,"External prevented",external);throw e;}finally{await browser.close();}
