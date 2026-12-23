import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { DEFAULT_CHANNELS_CONFIG, mergeChannelsConfig } from "../../../packages/shared/src/channels-config.ts";

const { chromium } = createRequire(new URL("../../customer/package.json", import.meta.url))("playwright");
const origin = process.env.CLARION_ADMIN_ORIGIN ?? "http://localhost:3003";
const browser = await chromium.launch({ ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}), args: ["--no-sandbox"] });
const stats = { channels: 0, postsInReview: 0, openPostReports: 0, openCauseReports: 0, causesWaiting: 0, liveCauses: 0, kycPending: 0, withdrawalsPending: 0, creatorBalancesUgx: 0 };
try {
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    let config = structuredClone(DEFAULT_CHANNELS_CONFIG);
    const writes = [], errors = [], requests = [];
    const context = await browser.newContext({ viewport, serviceWorkers: "block" });
    await context.addInitScript(() => {
      localStorage.setItem("peebee_admin_token", "fixture-token");
      if (!localStorage.getItem("peebee_admin_user")) localStorage.setItem("peebee_admin_user", JSON.stringify({ id: "fixture", name: "Fixture Admin", role: "admin", adminRole: "super_admin" }));
    });
    await context.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === origin && !url.pathname.startsWith("/v1/") && request.method() === "GET") return route.continue();
      if (!url.pathname.startsWith("/v1/")) return route.abort();
      const headers = { "access-control-allow-origin": origin, "access-control-allow-methods": "GET, PUT, POST, OPTIONS", "access-control-allow-headers": "authorization, content-type" };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      requests.push(url.pathname);
      if (url.pathname === "/v1/admin/channels/config") {
        if (request.method() === "PUT") { const patch = request.postDataJSON(); writes.push(patch); config = mergeChannelsConfig(config, patch); }
        return route.fulfill({ headers, json: { config } });
      }
      if (url.pathname === "/v1/admin/channels") return route.fulfill({ headers, json: { migrationApplied: true, stats } });
      if (url.pathname.endsWith("/group-refunds")) return route.fulfill({ headers, json: { refunds: [{ membership_id: "fixture-receipt", status:"consented", price_ugx:1000, reason:"Synthetic", payer_id:"fixture-payer", beneficiary_id:"fixture-beneficiary" }] } });
      if (url.pathname.endsWith("/circle-finance/config")) return route.fulfill({ headers, json: { environment: "sandbox", schemaReady: true, governanceSchemaReady: true, installmentSchemaReady: true, fineSchemaReady: true, enabled: false } });
      if (url.pathname.endsWith("/circle-finance/channels")) return route.fulfill({ headers, json: { environment:"sandbox", schemaReady:true, ttlSeconds:180 } });
      if (url.pathname.endsWith("/circle-meetings/config")) return route.fulfill({headers,json:{config:{},schemaReady:true,readiness:{missing:[]}}});
      return route.fulfill({ headers, json: { reports: [], causes: [], notifications: [], threads: [], alerts: [], ready:true, config: {}, schemaReady:true } });
    });
    const page = await context.newPage(); page.setDefaultTimeout(30000); page.setDefaultNavigationTimeout(30000);
    const stale = await context.newPage(); stale.setDefaultTimeout(30000); stale.setDefaultNavigationTimeout(30000);
    for (const p of [page, stale]) p.on("pageerror", e => errors.push(e.message));
    const go = async (p, path, title) => { await p.goto(origin+path,{waitUntil:"domcontentloaded"}); await p.getByRole("heading",{name:title,exact:true,level:1}).waitFor(); };
    await go(stale,"/settings/channels","Channels");
    await stale.getByRole("button",{name:"Save settings",exact:true}).waitFor();
    assert.equal(await stale.getByRole("switch",{name:"Clarion Projects live planning",exact:true}).count(),0);
    assert.equal(await stale.getByRole("switch",{name:"Private Clarion circles",exact:true}).count(),0);
    await go(page,"/settings/clarion/projects","Projects");
    const planning = page.getByRole("switch",{name:"Clarion Projects live planning",exact:true});
    await planning.click();
    await page.getByRole("button",{name:"Save settings",exact:true}).click();
    await page.getByText("Clarion settings saved.",{exact:true}).first().waitFor();
    assert.equal(config.projects.livePlanningEnabled,true);
    assert.deepEqual(Object.keys(writes[0]),["projects"]);
    await stale.getByRole("button",{name:"Save settings",exact:true}).click();
    assert.equal(await stale.locator("input:invalid,select:invalid").count(),0,"Current defaults and in-range saved settings must be valid browser inputs");
    await stale.getByText("Channels settings saved.",{exact:true}).first().waitFor();
    assert.equal(config.projects.livePlanningEnabled,true);
    assert.equal("projects" in writes[1],false);
    await page.reload(); await planning.waitFor(); assert.equal(await planning.getAttribute("aria-checked"),"true");
    await go(page,"/settings/clarion/groups","Groups");
    await page.getByRole("switch",{name:"Group membership refunds",exact:true}).waitFor();
    await go(page,"/settings/clarion/celebrations","Celebrations");
    await page.getByRole("switch",{name:"Private Celebrations",exact:true}).waitFor();
    await go(page,"/settings/clarion/website","Website links");
    await page.getByLabel("Facebook profile URL",{exact:true}).waitFor();
    await go(page,"/settings/clarion","Campaigns & calls");
    await page.getByRole("switch",{name:"Private Clarion circles",exact:true}).waitFor();
    assert.equal(await page.getByRole("switch",{name:"Clarion Projects live planning",exact:true}).count(),0);
    assert.equal(await page.locator("input:invalid,select:invalid").count(),0,"Campaigns defaults must be valid in browser");
    await go(page,"/settings/clarion/circles","Clarion · Circles");
    await page.getByRole("heading",{name:"SACCO financial operations"}).waitFor();
    await page.getByRole("button",{name:"Enable controlled sandbox finance",exact:true}).waitFor();
    assert.equal(await page.locator("#jitsi-domain").count(),0);
    await go(page,"/settings/clarion/circles-meetings","Clarion · Circles Meetings");
    await page.locator("#jitsi-domain").waitFor();
    assert.equal(await page.getByRole("heading",{name:"SACCO financial operations"}).count(),0);
    await page.goto(origin+"/settings/channels/review?tab=causes");
    await page.waitForURL("**/settings/clarion/review?tab=causes");
    await page.goto(origin+"/settings/channels/review?tab=group-refunds");
    await page.waitForURL("**/settings/clarion/review?tab=group-refunds");
    await page.getByRole("button",{name:"Approve full refund",exact:true}).waitFor();
    await page.evaluate(() => localStorage.setItem("peebee_admin_user", JSON.stringify({id:"support",name:"Support",role:"admin",adminRole:"support_manager"})));
    const before = requests.filter(x=>x.endsWith("/group-refunds")).length;
    await page.reload();
    await page.getByText("Finance permission required.",{exact:true}).waitFor();
    assert.equal(await page.getByRole("button",{name:"Approve full refund",exact:true}).count(),0);
    assert.equal(requests.filter(x=>x.endsWith("/group-refunds")).length,before);
    assert.deepEqual(errors,[]);
    assert.equal(writes.length,2);
    await context.close();
    console.log("PASS Clarion Admin ownership, stale scoped saves, legacy redirects and finance-only refund control "+viewport.width+"px.");
  }
} finally { await browser.close(); }
