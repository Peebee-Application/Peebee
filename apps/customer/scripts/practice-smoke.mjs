import assert from "node:assert/strict";
import { chromium } from "playwright";

// Run against `pnpm --filter customer exec next start -p 3110` after building.
const origin = process.env.PRACTICE_URL ?? "http://localhost:3110";
const browser = await chromium.launch({ ...(process.env.PLAYWRIGHT_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH } : {}) });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: { cookies: [{ name: "practice-test-live-cookie", value: "untouched", domain: new URL(origin).hostname, path: "/", expires: -1, httpOnly: false, secure: false, sameSite: "Lax" }], origins: [{ origin, localStorage: [{ name: "peebee_customer_token", value: "live-token-must-survive" }, { name: "unrelated-test-key", value: "untouched" }] }] } });
const network = [], errors = [];
await context.addInitScript(() => {
  window.__nativeStorage = [];
  for (const method of ["getItem", "setItem", "removeItem", "clear"]) Storage.prototype[method] = function () { window.__nativeStorage.push(method); throw new Error("Native storage is forbidden inside practice"); };
});
await context.route("**/*", async (route) => {
  const url = new URL(route.request().url());
  if (url.origin !== origin || url.pathname.startsWith("/v1/")) { network.push(url.href); return route.abort(); }
  return route.continue();
});
const page = await context.newPage();
page.on("pageerror", (error) => errors.push(error.message));
const active = () => page.getByRole("status", { name: "Practice mode is on" });
async function open(path) {
  await page.goto(`${origin}${path}${path.includes("?") ? "&" : "?"}practice=ui`);
  await active().waitFor({ timeout: 60000 });
  await page.waitForTimeout(400);
}
async function assertIsolated(label) {
  assert.deepEqual(network, [], `${label}: API/provider request escaped`);
  assert.deepEqual(errors, [], `${label}: browser error`);
  assert.deepEqual(await page.evaluate(() => window.__nativeStorage), [], `${label}: native storage accessed`);
  assert.equal(new URL(page.url()).searchParams.get("practice"), "ui");
}
try {
  await open("/");
  const palettes = await page.evaluate(() => {
    const root = document.documentElement;
    const dimensions = () => [".customer-chrome", ".customer-content-pane", ".customer-nav"].map((selector) => { const rect = document.querySelector(selector)?.getBoundingClientRect(); return rect ? [rect.x, rect.y, rect.width, rect.height] : null; });
    const read = () => ({ black: getComputedStyle(root).getPropertyValue("--color-black").trim(), surface: getComputedStyle(root).getPropertyValue("--surface-card").trim(), dimensions: dimensions() });
    const practice = read();
    root.removeAttribute("data-practice-ui"); const live = read();
    root.setAttribute("data-practice-ui", "customer"); root.setAttribute("data-theme", "dark"); const dark = read();
    root.setAttribute("data-theme", "light");
    return { practice, live, dark, frame: document.querySelector(".pb-practice-frame") !== null };
  });
  assert.equal(palettes.practice.black, "10 27 48");
  assert.equal(palettes.live.black, "10 10 10");
  assert.equal(palettes.dark.surface, "16 38 65");
  assert.deepEqual(palettes.practice.dimensions, palettes.live.dimensions, "Practice changed the real UI layout");
  assert.equal(palettes.frame, false);
  await assertIsolated("home/palette");

  // Real controls, real route and real payment drawer; only the data port differs.
  await open("/ride/boda");
  await page.getByRole("button", { name: /Practice home/ }).click();
  await page.getByRole("button", { name: "Confirm route", exact: true }).click();
  await page.waitForURL(/\/orders\/.*\/pay/, { timeout: 60000 });
  await page.getByText("Total fare", { exact: true }).waitFor();
  await page.waitForTimeout(800);
  await page.getByRole("button", { name: /Slide to confirm/ }).press("Enter");
  await page.waitForURL((url) => url.pathname === "/orders/practice-order", { timeout: 60000 });
  await page.getByRole("heading", { name: /on the way|ride is here|Ride on/ }).waitFor({ timeout: 30000 });
  assert.ok(await page.evaluate(() => window.__peebeePracticeSession.requests.some((request) => request.path.endsWith("/fund") && request.method === "POST" && request.status === 200)));
  await assertIsolated("ride booking/payment");

  // Data changes survive client navigation, then disappear on a document refresh.
  const memory = await page.evaluate(async () => {
    const call = async (path, method = "GET", body) => (await window.__peebeePracticeSession.respond(`${location.origin}/v1${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
    await call("/locations", "POST", { label: "Session-only place", lat: 0.06, lng: 32.46 });
    return call("/locations");
  });
  assert.ok(memory.locations.some((place) => place.label === "Session-only place"));
  await open("/");
  const reset = await page.evaluate(async () => (await window.__peebeePracticeSession.respond(`${location.origin}/v1/locations`)).json());
  assert.equal(reset.locations.some((place) => place.label === "Session-only place"), false);

  const dock = page.getByRole("navigation", { name: "Primary navigation", exact: true });
  const clarion = dock.getByRole("button", { name: "Clarion home and submenu", exact: true });
  // The dedicated entry should be immediately visible on a compact phone, not
  // hidden behind a swipe or only reachable from the sidebar.
  await page.setViewportSize({ width: 320, height: 800 });
  await clarion.waitFor();
  assert.ok(await clarion.evaluate(button => {
    const row = button.closest("ul").getBoundingClientRect();
    const rect = button.getBoundingClientRect();
    return rect.left >= row.left - 1 && rect.right <= row.right + 1;
  }), "Clarion should be visible on the Home dock at 320 px");
  await clarion.click();
  await page.waitForURL(url => url.pathname === "/clarion");
  await page.getByRole("heading", { name: "Clarion", exact: true }).waitFor();
  const submenu = dock.getByRole("list", { name: "Clarion menu" });
  const names = await submenu.getByRole("link").allTextContents();
  assert.deepEqual(names, ["Campaigns", "Projects", "Groups", "Petitions", "Savings"]);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const dockLayout = await submenu.getByRole("link").evaluateAll(links => links.map(link => {
    const label = link.querySelector("span");
    const menu = link.closest("ul").getBoundingClientRect();
    const rect = link.getBoundingClientRect();
    const text = label.getBoundingClientRect();
    return {
      name: label.textContent,
      textFits: label.scrollWidth <= label.clientWidth + 1 && text.left >= rect.left - 1 && text.right <= rect.right + 1,
      fullyVisible: rect.left >= menu.left - 1 && rect.right <= menu.right + 1,
      labelWidth: text.width,
      slotWidth: rect.width,
      menuWidth: menu.width,
    };
  }));
  assert.ok(dockLayout.every(item => item.textFits && item.fullyVisible),
    `Clarion dock labels should fit at 320 px: ${JSON.stringify(dockLayout)}`);
  async function selectClarion(label, heading = label) {
    const link = submenu.getByRole("link", { name: label, exact: true });
    await link.click();
    await page.waitForURL(url => url.pathname === `/clarion/${label.toLowerCase()}`);
    await page.getByRole("heading", { name: heading, exact: true }).waitFor();
    assert.equal(await link.getAttribute("aria-current"), "page");
    assert.equal(new URL(page.url()).searchParams.get("practice"), "ui");
  }
  await page.getByText("Clarion Practice", { exact: true }).waitFor();
  await page.getByRole("button", { name: /A borehole for Katabi/ }).click();
  await page.getByRole("button", { name: "Try a donation", exact: true }).click();
  await page.getByRole("button", { name: "UGX 25,000", exact: true }).click();
  await page.getByRole("button", { name: "Confirm practice donation", exact: true }).click();
  await page.getByText("Practice donation complete.", { exact: true }).waitFor();
  await page.getByText("UGX 2,475,000", { exact: true }).waitFor();

  await selectClarion("Petitions");
  await page.getByRole("button", { name: /Saturday hours for the library/ }).click();
  await page.getByRole("button", { name: "Sign the petition", exact: true }).click();
  await page.getByRole("button", { name: "Confirm practice signature", exact: true }).click();
  await page.getByText("79 signatures", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Sign the petition", exact: true }).count(), 0);
  await selectClarion("Campaigns");
  assert.equal(await page.getByRole("button", { name: /Saturday hours for the library/ }).count(), 0);
  await page.getByRole("button", { name: /Clean up the lakeshore/ }).click();
  await page.getByRole("button", { name: "RSVP to the call", exact: true }).click();
  await page.getByRole("button", { name: "Confirm practice RSVP", exact: true }).click();
  await page.getByText("Practice RSVP saved.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Volunteer", exact: true }).click();
  await page.getByRole("button", { name: "Confirm practice sign-up", exact: true }).click();
  await page.getByText("Practice volunteer sign-up saved.", { exact: true }).waitFor();

  await selectClarion("Groups");
  await page.getByRole("button", { name: /Entebbe Community Growers/ }).click();
  await page.getByRole("button", { name: "Join for free", exact: true }).click();
  await page.getByRole("button", { name: "Confirm practice membership", exact: true }).click();
  await page.getByText("37 members", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Back to examples", exact: true }).click();
  await page.getByRole("button", { name: /Entebbe Skills Circle/ }).click();
  await page.getByRole("button", { name: "Try paid membership", exact: true }).click();
  await page.getByRole("button", { name: "Confirm practice paid membership", exact: true }).click();
  await page.getByText("Practice paid membership active. No charge was made.", { exact: true }).waitFor();

  await selectClarion("Savings", "Savings Circles");
  await page.getByRole("button", { name: /Entebbe Market Traders SACCO/ }).click();
  await page.getByRole("button", { name: "Request practice membership" }).click();
  await page.getByText("Practice membership request pending.").waitFor();
  await page.getByRole("button", { name: "Simulate officer approval" }).click();
  await page.getByRole("button", { name: "2 shares", exact: true }).click();
  await page.getByRole("button", { name: "Log UGX 20,000 in Practice", exact: true }).click();
  await page.getByText(/Awaiting practice officer confirmation/).waitFor();
  await page.getByText(/Confirmed savings: UGX 0/).waitFor();
  await page.getByRole("button", { name: "Simulate contribution confirmation" }).click();
  await page.getByText(/Confirmed savings: UGX 20,000/).waitFor();
  await page.getByRole("button", { name: "Request a UGX 20,000 practice loan" }).click();
  await page.getByText("Practice loan request pending. No loan was issued.").waitFor();
  await page.getByRole("button", { name: "Back to savings circles" }).click();
  await page.getByRole("button", { name: /Katabi Neighbours Savings Circle/ }).click();
  await page.getByRole("button", { name: "Request practice membership" }).waitFor();
  await selectClarion("Projects");
  await selectClarion("Savings", "Savings Circles");
  await page.getByRole("button", { name: /Entebbe Market Traders SACCO/ }).click();
  await page.getByText(/Confirmed savings: UGX 20,000/).waitFor();
  await selectClarion("Projects");
  await page.getByRole("button", { name: /A borehole for Katabi/ }).click();
  await page.getByText("UGX 2,475,000", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Back to examples", exact: true }).click();
  await page.getByRole("button", { name: "Create a sample", exact: true }).click();
  await page.getByRole("button", { name: "Sample project", exact: true }).click();
  await page.getByRole("button", { name: "Publish practice sample", exact: true }).click();
  await page.getByRole("heading", { name: "A reading corner for our classroom", exact: true }).waitFor();
  await page.getByText("Sample published in Practice only.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Back to examples", exact: true }).click();
  await page.getByRole("button", { name: /A reading corner for our classroom/ }).waitFor();
  const demoWrites = await page.evaluate(() => window.__peebeePracticeSession.requests.filter(request => request.method !== "GET"));
  assert.deepEqual(demoWrites, [], "Clarion Practice must not even call simulated write endpoints");
  await page.getByRole("button", { name: "Open sidebar" }).click();
  await page.getByRole("link", { name: "Clarion", exact: true }).waitFor();
  await assertIsolated("Clarion actions");

  await open("/clarion");
  await page.getByText("Clarion Practice", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: /A reading corner for our classroom/ }).count(), 0);
  await page.getByRole("button", { name: /A borehole for Katabi/ }).click();
  await page.getByText("UGX 2,450,000", { exact: true }).waitFor();
  await assertIsolated("Clarion reload");
  await open("/clarion/savings");
  await page.getByRole("button", { name: /Entebbe Market Traders SACCO/ }).click();
  await page.getByRole("button", { name: "Request practice membership" }).waitFor();
  await assertIsolated("Savings Circles reload");

  await open("/give");
  await page.getByRole("heading", { name: "Give", exact: true }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  const project = page.locator('a[href^="/give/"]').first();
  await project.waitFor();
  assert.match(await project.getAttribute("href"), /^\/give\/[^/]+$/);
  await assertIsolated("legacy Give home");

  const routes = ["/ride", "/ride/car", "/ride/luxury", "/ride/ambulance", "/ride/move", "/ride/taxipress", "/carpool", "/rent", "/deliver", "/deliver/parcel", "/shoplist", "/orders", "/orders/history", "/shopping", "/groceries", "/shopping/deals", "/shopping/nearby", "/stores", "/food", "/restaurants", "/kitchens", "/streetfood", "/bakeries", "/juices", "/pharmacy", "/cart", "/services", "/services/clean", "/services/fix", "/services/laundry", "/services/work", "/services/hire", "/services/hire/post", "/services/hire/workers", "/services/hire/mine", "/services/hire/profile", "/services/hire/plans", "/learn", "/learn/my", "/learn/classroom", "/learn/connect", "/learn/certificates", "/learn/create", "/learn/studies", "/learn/review", "/learn/live", "/learn/tv", "/learn/messages", "/spaces", "/clarion", "/clarion/campaigns", "/clarion/projects", "/clarion/groups", "/clarion/petitions", "/clarion/savings", "/give", "/spotlight", "/studio", "/studio/new", "/studio/profile", "/studio/posts", "/studio/members", "/studio/causes", "/studio/money", "/studio/withdraw", "/studio/broadcast", "/live", "/wallet", "/chat", "/account", "/settings", "/notifications", "/help"];
  for (const route of routes) {
    await open(route); await assertIsolated(route);
    const failed = await page.evaluate(() => window.__peebeePracticeSession.requests.filter((request) => request.status >= 400));
    assert.deepEqual(failed, [], `${route}: missing simulation`);
    console.log(`PASS ${route}`);
  }
  await open("/services/hire/workers/pw_david");
  await page.locator(".hp-hero").last().waitFor();
  assert.equal(await page.locator('.hp a[href^="tel:"]').count(), 0, "Profiles must not expose telephone links");
  assert.equal(await page.getByRole("button", { name: /show phone number/i }).count(), 0, "Profiles must not offer contact unlock");
  const profile = await page.evaluate(async () => (await window.__peebeePracticeSession.respond(`${location.origin}/v1/talent/workers/pw_david`)).json());
  assert.equal(profile.worker.phone, null, "A worker with an active practice hire still has a private profile");
  assert.equal(profile.phoneLocked, true);
  await assertIsolated("worker profile privacy");
  const state = await context.storageState();
  assert.equal(state.origins[0].localStorage.find((entry) => entry.name === "peebee_customer_token").value, "live-token-must-survive");
  assert.equal(state.origins[0].localStorage.find((entry) => entry.name === "unrelated-test-key").value, "untouched");
  assert.equal(state.cookies.find((entry) => entry.name === "practice-test-live-cookie").value, "untouched");
  console.log("PASS navy palette, unchanged layout, real ride/payment UI, RAM reset, route isolation and live session preservation");
} finally { await browser.close(); }
