import assert from "node:assert/strict";
import { chromium } from "playwright";
const origin=process.env.PRACTICE_URL??"http://localhost:3110";
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:["--no-sandbox"]});
const ctx=await browser.newContext({viewport:{width:390,height:844},colorScheme:"light",serviceWorkers:"block",storageState:{cookies:[{name:"practice-isolation",value:"unchanged",domain:new URL(origin).hostname,path:"/",expires:-1,httpOnly:false,secure:false,sameSite:"Lax"}],origins:[{origin,localStorage:[{name:"peebee_customer_token",value:"live-token-untouched"},{name:"unrelated-petitions-key",value:"unchanged"}]}]}});
const requests=[],errors=[];
let practice=true;
await ctx.route("**/*",route=>{const u=new URL(route.request().url()); if(u.origin!==origin||u.pathname.startsWith("/v1/")){if(practice)requests.push(u.href);return route.abort()}return route.continue()});
const page=await ctx.newPage();page.on("pageerror",e=>errors.push(e.message));
const btn=name=>page.getByRole("button",{name,exact:true});
// The Filters button's accessible name becomes "Filters, N on" once a filter is applied.
const filters=page.getByRole("button",{name:/^Filters/});
const nav=page.getByRole("navigation",{name:"Primary navigation",exact:true});
const navBtn=name=>nav.getByRole("button",{name:new RegExp("^"+name)});
const navBack=()=>nav.getByRole("button",{name:"Back",exact:true});
const overview=()=>page.locator('[data-petitions-ui-practice="browse"]');
async function open(path="/clarion/petitions?practice=ui"){await page.goto(origin+path,{waitUntil:"domcontentloaded",timeout:120000});await page.locator("[data-petitions-ui-practice]").waitFor({timeout:60000});}
async function noOverflow(){assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
async function capture(name){if(process.env.PETITION_SCREENSHOT_DIR)await page.screenshot({path:process.env.PETITION_SCREENSHOT_DIR+"/"+name+".png"})}
try{
 await open();await overview().waitFor();await page.getByRole("heading",{name:"Trending",exact:true}).waitFor();assert.ok(await page.locator(".cp-pet-tile img").count()>=2);await noOverflow();await capture("practice-petitions-phone");
 await filters.click();await page.getByRole("dialog",{name:"Filter"}).waitFor();await page.getByRole("radio",{name:"Education"}).click();await navBtn("Show 1 petition").click();assert.equal(await overview().getByText("Streetlights on Nakiwogo Road",{exact:true}).count(),0);await filters.click();await page.getByRole("radio",{name:"All topics"}).click();await navBtn("Show 2 petitions").click();
 await page.getByRole("button",{name:/Open the library on Saturdays/}).first().click();await page.locator(".cp-pet-detail-hero").waitFor();await noOverflow();await capture("practice-petitions-detail");
 await btn("Signature goals").click();await page.getByRole("dialog",{name:"Signature goals"}).waitFor();await btn("Close").click();
 await navBtn("Sign petition").click();await page.getByRole("heading",{name:"Your name & phone"}).waitFor();await navBtn("Send code").click();await navBtn("Confirm code").click();assert.equal(await navBtn("Next").isDisabled(),true);await page.getByRole("switch",{name:/^I live in/}).click();await navBtn("Next").click();await page.getByRole("switch",{name:/I support this petition/}).click();await page.getByRole("switch",{name:/Share my name and area/}).click();await navBtn("Sign petition").click();await page.getByRole("heading",{name:"Review and sign"}).waitFor();await page.getByRole("button",{name:/^Slide to confirm: Sign petition/}).press("Enter");await page.getByText(/Receipt code:/).waitFor();await page.getByText("79",{exact:true}).waitFor();await capture("practice-petitions-receipt");
 await navBtn("Done").click();await navBack().click();await overview().waitFor();await page.getByRole("tab",{name:/^Signed/}).click();await page.getByRole("button",{name:/Open the library on Saturdays/}).first().click();await navBtn("Signed").click();await page.getByText(/Receipt code:/).waitFor();await btn("Withdraw signature").click();await btn("Withdraw").click();await page.getByText(/Practice signature withdrawn/).waitFor();await page.getByText("78",{exact:true}).waitFor();
 await navBack().click();await overview().waitFor();await navBtn("Start a petition").click();await page.getByRole("heading",{name:"What is it about?"}).waitFor();for(let i=0;i<4;i++)await navBtn("Next").click();await page.getByRole("heading",{name:"Preview",exact:true}).waitFor();await page.getByRole("button",{name:/^Slide to confirm: Publish petition/}).press("Enter");await page.getByRole("heading",{name:"A zebra crossing by Kitoro Primary",exact:true}).waitFor();await navBack().click();await overview().waitFor();await page.getByRole("tab",{name:/^Mine/}).click();await page.getByRole("button",{name:/A zebra crossing by Kitoro Primary/}).waitFor();
 await page.setViewportSize({width:1280,height:900});await page.getByRole("tab",{name:"Near me",exact:true}).click();await noOverflow();await capture("practice-petitions-desktop");
 assert.deepEqual(requests,[],"No API/provider network calls permitted");assert.deepEqual(errors,[],"No JS exceptions");
 practice=false;await page.getByRole("button",{name:/Exit Practice/i}).first().click({timeout:5000}).catch(()=>page.goto(origin+"/"));await page.waitForURL(u=>u.searchParams.get("practice")!=="ui");
 assert.equal(await page.evaluate(()=>localStorage.getItem("unrelated-petitions-key")),"unchanged");assert.equal((await ctx.cookies()).find(c=>c.name==="practice-isolation")?.value,"unchanged");
 console.log("Petitions UI-only Practice: 390px + 1280px, real Next entry, filters, sign, receipt, withdrawal, creation, mine, zero network, exit storage isolation passed.");
}catch(e){console.error("URL",page.url(),"BODY",(await page.locator("body").innerText().catch(()=>"" )).slice(0,4000),"errors",errors,"requests",requests);throw e;}finally{await browser.close()}
