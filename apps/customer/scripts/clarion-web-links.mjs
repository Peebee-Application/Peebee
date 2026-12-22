import assert from "node:assert/strict";
import { chromium } from "playwright";
const base = process.env.PRACTICE_URL ?? "http://localhost:3000";
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH ?? "/usr/bin/chromium", args: ["--no-sandbox"] });
const website = { facebookUrl: "https://www.facebook.com/example", instagramUrl: "https://www.instagram.com/example/", youtubeUrl: "https://www.youtube.com/@example", playStoreUrl: "https://play.google.com/store/apps/details?id=example", appStoreUrl: "https://apps.apple.com/app/example/id123" };
try {
  const context = await browser.newContext({ viewport: {width:1440,height:1000}, reducedMotion: "reduce" });
  // Fixture the fetch transport, keeping CSP and production settings intact.
  await context.addInitScript(({ website }) => {
    const original = window.fetch.bind(window);
    window.__clarionFixtureWrites = [];
    window.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.href);
      if (!url.pathname.startsWith("/v1/")) return original(input, init);
      const method = init?.method ?? (input instanceof Request ? input.method : "GET");
      if (method !== "GET") window.__clarionFixtureWrites.push(method + " " + url.pathname);
      const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
      if (url.pathname === "/v1/public/causes") return json({causes:Array.from({length:7},(_,i)=>({id:"test-"+i,slug:"test-"+i,status:"live",title:"Fixture project "+(i+1),coverUrl:"/clarion/school-kits.webp",raisedUgx:10000,goalUgx:100000,donorCount:2,daysLeft:5}))});
      if (url.pathname === "/v1/channels/config") return json({enabled:false,website});
      return json({error:"test_unavailable"},503);
    };
  }, { website });
  await context.route("**/*", route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(45_000);
  page.on("pageerror", error => console.log("Page error:",error.message));
  await page.goto(base + "/clarion-web", {timeout:120000,waitUntil:"domcontentloaded"});
  const rail = page.getByRole("list", {name:"Projects",exact:true});
  await rail.getByRole("link", {name:"Fixture project 7",exact:true}).waitFor({state:"attached"});
  await page.locator(".pb-skel").waitFor({state:"hidden"});
  assert.equal(await rail.locator(":scope>li").count(),7,"all matching records retained");
  const previous = page.getByRole("button",{name:"Previous projects",exact:true}), next = page.getByRole("button",{name:"Next projects",exact:true});
  assert.equal(await previous.isDisabled(),true);
  await next.click();
  await page.waitForFunction(()=>document.querySelector('.cw-discovery-cards').scrollLeft>20);
  const first = await rail.locator("li").nth(3).boundingBox(), bounds = await rail.boundingBox();
  assert(Math.abs(first.x-bounds.x)<3,"next page starts at card four");
  await next.click();
  const last = await rail.locator("li").nth(6).boundingBox();
  assert(Math.abs(last.x-bounds.x)<3,"final page starts at card seven, retaining empty slots");
  await page.waitForFunction(()=>document.querySelector('[aria-label="Next projects"]').disabled);
  assert.equal(await next.isDisabled(),true);
  await previous.click();
  await rail.getByRole("link", {name:"Fixture project 4",exact:true}).focus();
  assert.equal(await rail.getByRole("link",{name:"Fixture project 4",exact:true}).evaluate(n=>n===document.activeElement),true);
  const footer=page.locator(".cw-discovery-footer");
  for(const [name,key] of [["Facebook","facebookUrl"],["Instagram","instagramUrl"],["YouTube","youtubeUrl"],["Get Peebee on Google Play","playStoreUrl"],["Download Peebee on the App Store","appStoreUrl"]]) assert.equal(await footer.getByRole("link",{name,exact:true}).getAttribute("href"),website[key]);
  assert.deepEqual(await page.evaluate(()=>window.__clarionFixtureWrites),[],"fixture verification performs no API writes");
  if(process.env.SCREENSHOT_DIR) await page.screenshot({path:process.env.SCREENSHOT_DIR+"/desktop-scroll-fixture.png",fullPage:true});
  console.log("PASS: seven results page in threes, final partial page, keyboard card access, and Admin-supplied social/store URLs render in footer; no API writes.");
} finally { await browser.close(); }
