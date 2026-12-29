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

  // Narrow campaign controls must contain their visible icons, text and counts.
  for (const width of [320, 390, 437]) {
    await page.setViewportSize({ width, height: 844 });
    await open("/clarion/campaigns?open=cleanup");
    const reactions = page.getByRole("group", { name: "Updates, likes and comments" });
    await reactions.waitFor();
    assert.equal(await reactions.evaluate(group => [...group.querySelectorAll("button")].every(button => {
      const b = button.getBoundingClientRect();
      return [...button.children].every(child => {
        const c = child.getBoundingClientRect();
        return c.left >= b.left - .5 && c.right <= b.right + .5 && c.top >= b.top - .5 && c.bottom <= b.bottom + .5;
      });
    })), true, `campaign controls overflow at ${width}px`);
    assert.equal(await page.locator(".cp-stat-item").first().evaluate(node => {
      const icon = node.querySelector("svg").getBoundingClientRect();
      const text = document.createRange(); text.selectNode(node.lastChild);
      const label = text.getBoundingClientRect();
      return icon.right <= label.left && Math.abs((icon.top + icon.bottom - label.top - label.bottom) / 2) < 3;
    }), true, `donor icon is not aligned at ${width}px`);
    const trust = page.getByRole("button", { name: "Verified & Protected", exact: true });
    assert.equal(await trust.getAttribute("aria-expanded"), "false");
    await trust.click();
    const trustPanel = page.locator("#cp-practice-verification");
    await trustPanel.getByText("Example verification and payout details. No real money moves in Practice.").waitFor();
    await trustPanel.getByText("Amount released", { exact: true }).waitFor();
    await trust.click();
    assert.equal(await trustPanel.isVisible(), false);
    await assertIsolated(`campaign action layout at ${width}px`);
  }
  await page.setViewportSize({ width: 390, height: 844 });

  await open("/pharmacy");
  const prescription = page.getByRole("button", { name: /^Have a prescription\?/ });
  const rxDrawer = page.getByRole("dialog", { name: "Your doctor's slip", exact: true });
  const rxDetails = page.getByRole("navigation", { name: "Primary navigation", exact: true })
    .getByRole("button", { name: /^Details/ });
  await prescription.click();
  await rxDrawer.locator('input[type="file"]').setInputFiles({
    name: "practice-photo.png",
    mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX2QAAAAASUVORK5CYII=", "base64"),
  });
  await rxDrawer.getByAltText("Your prescription").waitFor();
  assert.equal(await rxDetails.isEnabled(), true);
  await rxDrawer.getByRole("button", { name: "Close", exact: true }).click();
  await rxDrawer.waitFor({ state: "hidden" });
  await prescription.click();
  await rxDrawer.getByText("Take a photo or choose one", { exact: true }).waitFor();
  assert.equal(await rxDrawer.getByAltText("Your prescription").count(), 0);
  assert.equal(await rxDetails.isDisabled(), true);
  await rxDrawer.getByRole("button", { name: "Close", exact: true }).click();
  await assertIsolated("discarding a fictional prescription photo");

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

  // Ride Share by route: a confirmed two-seat simulated payment must book once and never offer Pay now again.
  await open("/carpool");
  await page.getByRole("heading",{name:"Rideshare",exact:true}).waitFor();
  await page.getByRole("button",{name:/^See route/}).click();
  // Only a bookable driver card counts: on an empty day the "next trip" preview can show the same photo.
  const photo=page.locator('.rr-drv img[src="/vehicles/practice/toyota-wish-2013.webp"]').first();
  // Daniel Kato's 06:30 weekday trip (Toyota Wish, UGX 6,000 a seat) leaves today's list 30 minutes after
  // departure, and it does not run at weekends. When it is not listed, open the next day that has it.
  await page.locator(".rr-route-days").waitFor();
  await page.locator(".rr-drv, .rr-empty").first().waitFor();
  if (!(await photo.isVisible())) {
    const days=page.locator(".rr-route-days");
    for (let i=1;i<12&&!(await photo.isVisible());i++) {
      await days.getByRole("button").last().click();
      const sheet=page.getByRole("dialog",{name:"Pick a date"});
      await sheet.waitFor();
      await sheet.locator("button.rfx-choice").nth(i).click();
      await sheet.waitFor({ state: "hidden" });
      await page.locator(".rr-drv, .rr-empty").first().waitFor();
      await page.waitForTimeout(300);
    }
  }
  await photo.waitFor({ state: "visible" });
  await page.waitForFunction(() => [...document.images].some(img => img.getAttribute("src") === "/vehicles/practice/toyota-wish-2013.webp" && img.complete && img.naturalWidth > 0));
  assert.equal(await page.getByRole("link", { name: "Photo credits" }).getAttribute("href"), "/vehicles/practice/credits.html");
  await page.getByRole("button",{name:/^Choose seats/}).click();
  await page.getByRole("button",{name:"More seats",exact:true}).click();
  await page.getByRole("button",{name:/^Continue, 2 seats · UGX 12,000/}).click();
  await page.getByRole("radiogroup",{name:"Pay with"}).getByRole("radio",{name:/Wallet/}).click();
  await page.getByText("Seat fare total", {exact:true}).waitFor();
  const seatPayment = page.getByRole("button", {name:/^Slide to confirm: Pay, UGX 12,000 seat fare · Wallet\./});
  await seatPayment.waitFor();
  assert.equal(await seatPayment.isDisabled(), true, "reviewed seat fare still requires current ride rules consent");
  assert.equal(await page.evaluate(()=>window.__peebeePracticeSession.requests.filter(r=>r.method==="POST"&&(r.path.endsWith("/seats")||r.path.endsWith("/fund"))).length),0);
  await page.getByRole("switch",{name:"I agree to the ride rules"}).click();
  await seatPayment.press("Enter");
  await page.getByText("Trip completion PIN",{exact:false}).first().waitFor({ timeout: 60000 });
  assert.equal(await page.getByRole("navigation",{name:"Primary navigation"}).getByRole("button",{name:"Pay now",exact:true}).count(),0);
  assert.deepEqual(await page.evaluate(()=>window.__peebeePracticeSession.requests.filter(r=>r.method==="POST"&&(r.path.endsWith("/seats")||r.path.endsWith("/fund"))).map(r=>[r.path.endsWith("/seats")?"seat hold":"funding",r.status])),[["seat hold",201],["funding",200]]);
  await assertIsolated("Ride Share booked payment state");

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
  await page.getByRole("heading", { name: "Good things happen together.", exact: true }).waitFor();
  // The current Customer dock carries Clarion section links; detail actions replace that menu.
  const tabs = page.getByRole("tablist");
  const clarionMenu = dock.getByRole("list", { name: "Clarion menu" });
  await clarionMenu.waitFor();
  const homeHeading = page.getByRole("heading", { name: "Good things happen together.", exact: true });
  assert.equal(await tabs.count(), 0, "Clarion Home is not a filter catalogue");
  async function goClarionHome() {
    if (new URL(page.url()).pathname !== "/clarion") {
      // "All" is now a section filter, not a navigation control.
      if (await navBack().isVisible()) {
        await navBack().click();
        try { await page.waitForURL(url => url.pathname === "/clarion", { timeout: 3000 }); }
        catch { await open("/clarion"); }
      } else {
        await open("/clarion");
      }
    }
    await homeHeading.waitFor();
  }
  const navBack = () => dock.getByRole("button", { name: "Back", exact: true });
  async function selectClarion(label, heading = label, segment = label.toLowerCase()) {
    if (new URL(page.url()).pathname !== `/clarion/${segment}`) {
      await goClarionHome();
      const rail = page.getByRole("region", { name: label === "Circles" ? "Your private Practice Circles" : label, exact: true });
      await rail.getByRole("link", { name: /See all/ }).click();
      await page.waitForURL(url => url.pathname === `/clarion/${segment}`);
    }
    await page.getByRole("heading", { name: heading, exact: true }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get("practice"), "ui");
  }
  // Home now navigates through the dock/rails, not a tab carousel.
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await goClarionHome();
    assert.equal(await tabs.count(), 0);
    assert.equal(await clarionMenu.getByRole("link", { name: "Campaigns", exact: true }).count(), 1, `Clarion sections should stay in the dock at ${width}px`);
    await clarionMenu.getByRole("link", { name: "Circles", exact: true }).scrollIntoViewIfNeeded();
    await clarionMenu.getByRole("link", { name: "Circles", exact: true }).click({ trial: true });
  }

  // The section's actual All tab must not sit under the left search trigger.
  // Other section lists also reserve a separate right-side filter button.
  const headerTabBounds = (label, hasFilter) => page.waitForFunction(({ label, hasFilter }) => {
    const bar = document.querySelector('.clr .filter-search:not(.is-open)');
    const track = bar?.querySelector('.filter-search-tabs');
    const tab = [...(track?.querySelectorAll('.filter-search-tab') ?? [])].find(item => item.textContent?.trim() === label);
    const search = bar?.querySelector('.filter-search-left-trigger');
    const drawer = bar?.querySelector('.filter-search-drawer');
    if (!bar || !track || !tab || !search || !!drawer !== hasFilter) return false;
    const tr = track.getBoundingClientRect(), t = tab.getBoundingClientRect(), left = search.getBoundingClientRect();
    const top = document.elementFromPoint(t.x + t.width / 2, t.y + t.height / 2);
    return tr.left >= left.right - 1 && (!drawer || tr.right <= drawer.getBoundingClientRect().left + 1)
      && t.left >= tr.left - 1 && t.right <= tr.right + 1 && !!top && tab.contains(top);
  }, { label, hasFilter }, { timeout: 3000 });
  await selectClarion("Circles");
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const all = tabs.getByRole("tab", { name: "All", exact: true });
    await all.click();
    await headerTabBounds("All", false);
    const search = page.getByRole("button", { name: "Open search circles", exact: true });
    await search.click();
    const field = page.getByRole("searchbox", { name: "Search circles", exact: true });
    await field.fill("fictional-no-matching-circle");
    await page.getByText("No matches", { exact: true }).waitFor();
    await field.press("Escape");
    await search.waitFor();
    await headerTabBounds("All", false);
  }
  await selectClarion("Groups");
  await page.setViewportSize({ width: 320, height: 844 });
  const approval = tabs.getByRole("tab", { name: "Approval", exact: true });
  await approval.evaluate(tab => tab.scrollIntoView({ block: "nearest", inline: "nearest" }));
  await approval.click();
  await headerTabBounds("Approval", true);
  await page.getByRole("button", { name: /^Filter groups/ }).click({ trial: true });
  await page.setViewportSize({ width: 390, height: 844 });

  // Use the app's back chevron after entering from Clarion Home.
  await goClarionHome();
  await selectClarion("Petitions");
  assert.equal(await page.getByRole("link", { name: /Clarion Home/ }).count(), 0);
  await navBack().click();
  await page.waitForURL(url => url.pathname === "/clarion");
  await homeHeading.waitFor();

  // Practice copy must read like production.
  for (const route of ["/clarion/campaigns", "/clarion/projects", "/clarion/groups", "/clarion/petitions", "/clarion/circles"]) {
    await open(route);
    assert.equal(await page.getByRole("link", { name: /Clarion Home/ }).count(), 0, `Duplicate home link on ${route}`);
    if (route === "/clarion/circles") await page.getByRole("button", { name: /^Live now.*Katabi Neighbours meeting/ }).waitFor();
    if (route === "/clarion/petitions") {
      // Practice uses the live Petitions screens with demo data and no explainer copy.
      const petitions = page.getByRole("region",{name:"Clarion Petitions",exact:true});
      await petitions.waitFor();
      await page.getByRole("tablist", { name: "Petitions filters" }).getByRole("tab", { name: "Near me", exact: true }).waitFor();
      assert.equal(await petitions.getByText(/Fictional|synthetic|Practice Pilot/).count(), 0, "Petitions practice shows no explainer copy");
    } else {
      // The Practice shell is ready before individual sections hydrate.
      if (route === "/clarion/groups") {
        await page.getByRole("heading", { name: "Discover", exact: true }).waitFor({ timeout:30000 });
      }
      const copy = (await page.locator(".customer-content-pane").innerText()).replace(/\s+/g, " ");
      const checkedCopy=copy;
      assert.doesNotMatch(checkedCopy, /practice|sample|fictional|demo\b/i, `Unexpected Practice wording on ${route}`);
    }
  }
  // The Circle room owns the viewport; listening never starts the mic.
  await open("/clarion/circles");
  await page.getByRole("button", { name: /^Live now.*Katabi Neighbours meeting/ }).click();
  const room = page.getByRole("dialog", { name: "Katabi Neighbours Circle" });
  await room.waitFor();
  assert.ok(await room.evaluate(el => { const r=el.getBoundingClientRect(); return r.x===0 && r.y===0 && Math.abs(r.width-innerWidth)<2 && Math.abs(r.height-innerHeight)<2; }));
  await room.getByText("Step inside to join the Circle").waitFor();
  await room.getByRole("region", { name: "Meeting agenda" }).waitFor();
  assert.equal(await room.getByRole("button", { name: "Room discussion" }).count(), 0);
  assert.equal(await room.getByRole("region", { name: "Meeting minutes" }).count(), 0);
  assert.equal(await room.getByRole("group", { name: "Meeting sections" }).count(), 0);
  await room.getByRole("button", { name: "Listen only" }).click();
  await room.getByText("Listening only", { exact: true }).waitFor();
  assert.equal(await room.getByRole("button", { name: "Unmute microphone" }).count(),0);
  assert.equal(await room.getByRole("button", { name: "Contribution", exact: true }).count(),0);
  await room.getByRole("button", { name: "Live agenda", exact: true }).click();
  await room.getByRole("region", { name: "Live meeting agenda" }).waitFor();
  await room.getByRole("button", { name: "Close sheet" }).click();
  await room.getByRole("button", { name: "Room discussion", exact: true }).click();
  await room.getByRole("textbox", { name: "Add to the discussion" }).fill("Review next steps");
  await room.getByRole("button", { name: "Post message" }).click();
  await room.getByText("Review next steps", {exact:true}).last().waitFor();
  await room.getByRole("button", { name: "Close sheet" }).click();
  await room.getByRole("button", { name: "Leave room" }).click();
  assert.equal(await room.getByRole("button", { name: "Room discussion" }).count(), 0);
  await room.getByRole("button", { name: "Close meeting room" }).click();
  await room.waitFor({state:"hidden"});
  // The circle hub keeps its money actions in the dock: the primary sits on the right.
  const circleActions = dock.getByRole("group", { name: "Circle financial actions" });
  await circleActions.getByRole("button", { name: "Buy shares", exact: true }).waitFor();
  await circleActions.getByRole("button", { name: "Request loan", exact: true }).waitFor();
  assert.deepEqual(await circleActions.getByRole("button").allInnerTexts(), ["Request loan", "Buy shares"]);
  assert.equal(await page.locator(".clr-circle-actions").count(),0);
  await page.getByRole("button", { name: /^Live now.*Saturday meeting/ }).click();
  await room.getByRole("button", { name: "Join meeting" }).click();
  await room.getByRole("button", { name: "Live agenda" }).click();
  await room.getByRole("button", { name: "Welcome and attendance" }).click();
  await room.getByRole("button", { name: "Close sheet" }).click();
  await room.getByRole("button", { name: "End meeting" }).click();
  await room.getByText("This meeting has concluded").waitFor();
  assert.equal(await room.getByRole("button", { name: "Room discussion" }).count(), 0);
  assert.equal(await room.getByRole("region", { name: "Meeting agenda" }).count(), 0);
  await room.getByRole("textbox", { name: "Meeting minutes" }).fill("Agenda reviewed.");
  await room.getByRole("button", { name: "Post minutes to the Circle" }).click();
  await room.getByText("Agenda reviewed.", { exact:true }).waitFor();
  await room.getByRole("button", { name: "Close meeting room" }).click();
  assert.equal(await page.getByRole("button", { name: /^Live now/ }).count(), 0);
  await navBack().click();
  await page.getByRole("button", { name: "Open Katabi Neighbours Circle", exact: true }).waitFor();

  // Filters belong to section lists, not Clarion Home or details.
  const filterBar = page.locator(".clr .filter-search");
  const expectBar = async (where, present) => {
    await page.waitForTimeout(300);
    assert.equal(await filterBar.count() > 0 && await filterBar.first().isVisible(), present, "Search and filter bar should " + (present ? "show" : "not show") + " on " + where);
  };
  for (const route of ["/clarion/campaigns", "/clarion/projects", "/clarion/groups", "/clarion/petitions", "/clarion/circles"]) {
    await open(route);
    await expectBar(route, true);
  }
  for (const route of ["/clarion/campaigns/new", "/clarion/campaigns/mine"]) {
    await open(route);
    await expectBar(route, false);
  }
  await open("/clarion");

  await expectBar("Clarion Home", false);
  const projectRail = page.getByRole("region", { name: "Projects", exact: true }).locator(".clr-rail");
  assert.ok(await projectRail.evaluate(rail => rail.scrollWidth > rail.clientWidth), "Project cards scroll sideways");
  const areaTrigger = page.getByRole("button", { name: /Practice area/ });
  const areaPicker = page.getByRole("dialog", { name: "Choose a practice area" });
  assert.equal(await page.locator("#clarion-discover select").count(), 0);
  await areaTrigger.focus();
  await page.keyboard.press("Enter");
  await areaPicker.getByRole("button", { name: "All example areas", exact: true, pressed: true }).waitFor();
  await page.keyboard.press("Escape");
  await areaPicker.waitFor({ state: "hidden" });
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-haspopup") === "dialog");
  await areaTrigger.click();
  await areaPicker.getByRole("button", { name: "Kigungu", exact: true }).click();
  await areaPicker.waitFor({ state: "hidden" });
  await page.getByRole("heading", { name: "Campaigns in Kigungu", exact: true }).waitFor();
  assert.equal(await page.getByRole("region", { name: "Projects", exact: true }).count(), 0);
  await page.getByRole("link", { name: /Amina’s garden birthday/ }).waitFor();
  await areaTrigger.click();
  await areaPicker.getByRole("button", { name: "Kigungu", exact: true, pressed: true }).waitFor();
  await areaPicker.getByRole("button", { name: "All example areas", exact: true }).click();
  await projectRail.waitFor();
  await selectClarion("Projects");
  await page.getByRole("tab", { name: "Volunteer", exact: true }).click();
  await page.getByRole("button", { name: /School kits for 60 learners/ }).waitFor();
  assert.equal(await page.getByRole("button", { name: /A borehole for Katabi/ }).count(), 0);
  await page.getByRole("tab", { name: "All projects", exact: true }).click();
  await goClarionHome();

  // Every card thumbnail and detail cover loads a real image.
  async function imagesLoaded(where, images = page.locator(".clr img")) {
    const bad = await images.evaluateAll(async imgs => {
      await Promise.all(imgs.map(img => { img.loading = "eager"; img.scrollIntoView({ block: "nearest", inline: "nearest" }); return img.complete ? null : new Promise(done => { const t = setTimeout(done, 10000); img.onload = img.onerror = () => { clearTimeout(t); done(); }; }); }));
      return imgs.filter(img => !img.naturalWidth).map(img => img.getAttribute("src"));
    });
    assert.deepEqual(bad, [], `Missing images on ${where}`);
  }
  async function updatePhotoInSheet(detail, title = "Latest from the team") {
    await page.getByRole("group", { name: "Updates, likes and comments" }).getByRole("button", { name: /^Updates/ }).click();
    const updates = page.getByRole("dialog", { name: "Updates", exact: true });
    const photo = updates.getByRole("button", { name: `Open ${title}`, exact: true }).locator("img");
    await photo.waitFor();
    await imagesLoaded(`${detail} updates`, photo);
    const photoSrc = await photo.getAttribute("src");
    assert.ok(photoSrc?.startsWith("/clarion/"), `${detail} has no update photo`);
    await updates.getByRole("button", { name: "Close", exact: true }).click();
    await updates.waitFor({ state: "hidden" });
    return photoSrc;
  }
  async function expectImmersiveDetail(detail) {
    const header = page.locator(".customer-header");
    await header.waitFor({ state: "hidden" });
    await navBack().waitFor();
    assert.equal(await dock.isVisible(), true, `${detail} should keep the dock`);
    const back = page.getByRole("button", { name: "Back", exact: true })
      .or(page.getByRole("link", { name: "Back", exact: true }));
    assert.equal(await back.count(), 1, `${detail} should have one Back`);
    const pane = await page.locator(".customer-content-pane").boundingBox();
    const viewport = page.viewportSize();
    assert.ok(pane && Math.abs(pane.x) < 2 && Math.abs(pane.y) < 2 &&
      Math.abs(pane.width - viewport.width) < 2 && Math.abs(pane.height - viewport.height) < 2,
    `${detail} should fill the viewport`);
    const grid = page.locator(".clr--single");
    await grid.waitFor();
    const inset = await grid.evaluate(element => {
      const style = getComputedStyle(element);
      const cover = element.querySelector(".cp-cover, .clr-proj-hero, .clr-detail-cover, .clr-group-cover, .grp-preview .grp-cover-wrap, .gx-preview .gx-cover, .celebration-image, .cc-cover");
      const gridBox = element.getBoundingClientRect();
      const coverBox = cover?.getBoundingClientRect();
      return { left: parseFloat(style.paddingLeft), right: parseFloat(style.paddingRight), top: parseFloat(style.paddingTop), bottom: parseFloat(style.paddingBottom), coverLeft: coverBox ? coverBox.left - gridBox.left : null, coverTop: coverBox ? coverBox.top - gridBox.top : null };
    });
    assert.equal(inset.left, 25, `${detail} needs a 25px left inset`);
    assert.equal(inset.right, 25, `${detail} needs a 25px right inset`);
    assert.ok(inset.top >= 25 && inset.bottom >= 25, `${detail} needs 25px top and bottom insets`);
    assert.ok(inset.coverLeft >= 25 && inset.coverTop >= 25, `${detail} cover should not bleed into the top corners`);
  }
  const covers = [];
  for (const tab of ["Campaigns", "Projects", "Groups", "Circles"]) {
    await selectClarion(tab);
    const listName = tab === "Circles" ? "My circles" : tab;
    const list = tab === "Circles" ? page.locator(".clr") : tab === "Groups" ? page.getByRole("region", { name: "Discover groups", exact: true }) : page.getByRole("list", { name: listName, exact: true });
    const cards = tab === "Circles" ? list.locator("button.cc-cover") : tab === "Groups" ? list.locator("button.gx-gcard") : list.locator(":scope > li > button");
    await cards.first().waitFor();
    await imagesLoaded(tab, cards.locator("img"));
    const sources = await cards.evaluateAll(items => items.map(card => card.querySelector("img")?.getAttribute("src")));
    assert.ok(sources.length >= (tab === "Circles" ? 1 : 2), `${tab} should list its example items`);
    for (let i = 0; i < sources.length; i++) {
      const src = sources[i];
      assert.ok(src && src.startsWith("/clarion/"), `${tab} card ${i + 1} has no cover`);
      const card = cards.filter({ has: page.locator(`img[src=${JSON.stringify(src)}]`) });
      await card.waitFor();
      covers.push(src);
      // Card typography can split a title across DOM nodes on narrow screens.
      // Match the fixture by its verified cover, then prove its detail opened.
      const schoolKits = src === "/clarion/practice-books-cover.webp";
      const lakeside = src === "/clarion/practice-cleanup-cover.webp";
      await card.click();
      const detail = `${tab} detail ${i + 1}`;
      await expectBar(detail, false);
      await expectImmersiveDetail(detail);
      if (lakeside || schoolKits) {
        await page.getByRole("heading", { name: lakeside ? "Saturday Lakeside Cleanup" : "School kits for 60 learners", exact: true }).filter({ visible: true }).first().waitFor();
      }
      await imagesLoaded(detail);
      if (tab === "Projects") {
        // Verify the gallery and Updates as a learner would, not while the drawer is hidden.
        await page.getByRole("button", { name: "Info", exact: true }).click();
        const info = page.getByRole("dialog", { name: /^Project info for / });
        const galleryPhoto = info.getByAltText(schoolKits ? "The first 24 kits" : "Latest Site Progress", { exact: true });
        await galleryPhoto.waitFor();
        await imagesLoaded(`${detail} gallery`, galleryPhoto);
        const gallerySrc = await galleryPhoto.getAttribute("src");
        await info.getByRole("button", { name: "Close project info", exact: true }).click();
        await info.waitFor({ state: "hidden" });
        const photoSrc = await updatePhotoInSheet(detail, schoolKits ? "24 kits packed and counted" : undefined);
        assert.equal(photoSrc, gallerySrc, `${detail} gallery and Updates disagree`);
        covers.push(photoSrc);
      } else if (tab === "Campaigns") {
        covers.push(await updatePhotoInSheet(detail, lakeside ? "14 sacks ready for collection" : undefined));
      } else if (tab === "Groups") {
        await page.getByRole("heading", { level: 1 }).filter({ visible: true }).first().waitFor();
      } else {
        const update = page.locator(".clr-update-img, .cc-upd img").first();
        await update.waitFor();
        await imagesLoaded(`${detail} update`, update);
        const updateSrc = await update.getAttribute("src");
        assert.ok(updateSrc?.startsWith("/clarion/"), `${detail} has no update photo`);
        covers.push(updateSrc);
      }
      await navBack().click();
      await card.waitFor();
      await expectBar(`${tab} list after detail`, true);
    }
  }
  assert.equal(new Set(covers).size, covers.length, `Clarion covers and update photos must not repeat: ${covers.join(", ")}`);

  await open("/clarion");
  await homeHeading.waitFor();
  await imagesLoaded("Clarion home");
  await page.locator(".clr-home .clr-card, .clr button.clr-card").filter({ hasText: "A borehole for Katabi" }).first().click();
  const boreholeProject = page.getByRole("article", { name: "A borehole for Katabi", exact: true });
  await boreholeProject.waitFor();
  const navAction = (name) => dock.getByRole("button", { name: new RegExp(`^${name}`) });
  await navAction("Donate").click();
  await page.getByRole("button", { name: "UGX 25,000", exact: true }).click();
  async function checkout(purpose, total, { cancel = false, mobile = false } = {}) {
    const screen = page.getByRole("region", { name: "Checkout", exact: true });
    await screen.getByRole("heading", { name: "Checkout", exact: true }).waitFor();
    await screen.getByText(purpose, { exact: true }).waitFor();
    await screen.getByText(total, { exact: true }).waitFor();
    await screen.getByRole("radio", { name: "Wallet", exact: true }).waitFor();
    if (mobile) {
      await screen.getByText("Mobile Money", { exact: true }).click();
      assert.equal(await screen.getByRole("radio", { name: "Mobile Money", exact: true }).isChecked(), true);
    }
    const primary = dock.getByRole("button", { name: /^Slide to confirm: Pay/ });
    await primary.waitFor();
    if (cancel) await dock.getByRole("button", { name: "Cancel confirmation", exact: true }).click();
    else await primary.press("Enter");
    await screen.waitFor({ state: "hidden" });
  }
  await navAction("Continue").click();
  await checkout("Project donation", "UGX 25,000", { cancel: true });
  await boreholeProject.getByText("UGX 2,450,000", { exact: true }).waitFor();
  await navAction("Continue").click();
  await checkout("Project donation", "UGX 25,000", { mobile: true });
  await page.getByText("Thank you for your donation.", { exact: true }).waitFor();
  await boreholeProject.getByText("UGX 2,475,000", { exact: true }).waitFor();

  await navBack().click(); // leave the single item: its page has no filter bar
  await selectClarion("Petitions");
  await page.getByRole("button", { name: /Open the library on Saturdays/ }).first().click();
  // Same four signing steps as live: the main action stays in the nav.
  await navAction("Sign petition").click();
  await navAction("Send code").click();
  await navAction("Confirm code").click();
  await page.getByRole("switch", { name: /^I live in/ }).click();
  await navAction("Next").click();
  await page.getByRole("switch", { name: /I support this petition/ }).click();
  await page.getByRole("switch", { name: /Share my name and area/ }).click();
  await navAction("Sign petition").click();
  const signing = page.getByRole("region", { name: "Signing", exact: true });
  await signing.getByRole("heading", { name: "Review and sign", exact: true }).waitFor();
  await signing.getByRole("heading", { name: "Open the library on Saturdays", exact: true }).waitFor();
  assert.equal(await signing.getByRole("radio").count(), 0);
  assert.equal(await signing.getByText("Total", { exact: true }).count(), 0);
  await dock.getByRole("button", { name: /^Slide to confirm: Sign petition/ }).press("Enter");
  await signing.waitFor({ state: "hidden" });
  await page.getByRole("heading", {name:"Signed!",exact:true}).waitFor();
  await page.getByText(/Receipt code:/).waitFor();
  await page.getByText("79", { exact: true }).waitFor();
  await navBack().click(); // leave the single item: its page has no filter bar
  await selectClarion("Campaigns");
  assert.equal(await page.getByRole("button", { name: /Open the library on Saturdays/ }).count(), 0);
  await page.getByRole("button", { name: /Saturday Lakeside Cleanup/ }).click();
  await navAction("Pledge").waitFor();
  await expectImmersiveDetail("Cleanup at phone width");
  const raised = page.locator(".cp-raised");
  const donors = page.locator(".cp-stat-item").filter({ hasText: /donors/ });
  assert.equal(await raised.innerText(), "UGX 920,000");
  assert.equal(await donors.innerText(), "64 donors");
  await page.getByRole("button", { name: "RSVP", exact: true }).click();
  await page.getByText("RSVP saved.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Volunteer", exact: true }).click();
  await page.getByText("You’re on the crew.", { exact: true }).waitFor();
  await navAction("Pledge").click();
  const pledge = page.getByRole("dialog", { name: "Pledge amount", exact: true });
  const continuePledge = pledge.getByRole("button", { name: "Continue to checkout", exact: true });
  const customPledge = pledge.getByLabel("Custom amount (UGX)", { exact: true });
  for (const amount of ["UGX 5,000", "UGX 10,000", "UGX 25,000"]) {
    await pledge.getByRole("button", { name: amount, exact: true }).waitFor();
  }
  await pledge.getByRole("button", { name: "Close sheet", exact: true }).click();
  await pledge.waitFor({ state: "hidden" });
  assert.equal(await raised.innerText(), "UGX 920,000");
  await navAction("Pledge").click();
  await pledge.getByRole("button", { name: "UGX 10,000", exact: true }).click();
  await continuePledge.click();
  await checkout("Campaign donation", "UGX 10,000", { cancel: true });
  assert.equal(await raised.innerText(), "UGX 920,000");
  assert.equal(await donors.innerText(), "64 donors");
  await navAction("Pledge").click();
  for (const invalid of ["invalid", "0", "-5", "10.5", "9007199254740992"]) {
    await customPledge.fill(invalid);
    assert.equal(await continuePledge.isDisabled(), true, `Pledge accepted ${invalid}`);
  }
  await customPledge.fill("12500");
  await continuePledge.click();
  await checkout("Campaign donation", "UGX 12,500");
  await page.getByText("Thank you for your donation.", { exact: true }).waitFor();
  assert.equal(await raised.innerText(), "UGX 932,500");
  assert.equal(await donors.innerText(), "65 donors");
  assert.equal(await navAction("Pledge").count(), 0);

  await navBack().click(); // leave the single item: its page has no filter bar
  await selectClarion("Groups");
  await page.getByRole("button", { name: /Morning Runners/ }).click();
  await navAction("Join group").click();
  await page.getByRole("dialog", { name: "Join" }).waitFor();
  await navAction("Join free").click();
  await page.getByText("You are in!", { exact: true }).waitFor();
  await navAction("Open group").click();
  await page.getByRole("group", { name: "Group channels", exact: true }).waitFor();
  await navBack().click();
  await page.getByRole("button", { name: /Entebbe Skills Circle/ }).click();
  await navAction("Request to join").click();
  await page.getByRole("dialog", { name: "Join" }).waitFor();
  await navAction("Request to join").click();
  await page.getByText("Request sent", { exact: true }).waitFor();
  await navAction("Done").click();

  await selectClarion("Circles");
  await page.getByRole("button", { name: "Open Kitoro Market Women", exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: /sacco/i }).count(), 0);
  // The current section header opens the four-step wizard; subsequent actions use the dock.
  await page.locator(".clr-title-actions").getByRole("button", { name: "Start a Circle", exact: true }).click();
  await page.getByRole("heading", { name: "New circle", exact: true }).waitFor();
  await expectBar("new circle form", false);
  await page.getByLabel("Circle name").fill("Friends Circle");
  for (const step of ["Money rules", "Circle rules", "Review"]) {
    await navAction("Next").click();
    await page.getByRole("heading", { name: step, exact: true }).waitFor();
  }
  await navAction("Create circle").click();
  await page.getByRole("heading", { name: "Friends Circle", exact: true }).waitFor();
  await imagesLoaded("new circle");
  await navBack().click();
  // Buy shares: bottom sheet, then checkout and a success screen.
  await page.getByRole("button", { name: "Open Katabi Neighbours Circle", exact: true }).click();
  await circleActions.getByRole("button", { name: "Buy shares", exact: true }).click();
  await page.getByRole("button", { name: "Increase Shares to buy" }).click();
  await navAction("Pay UGX 30,000").click();
  await page.getByRole("heading", { name: "Checkout", exact: true }).waitFor();
  await dock.getByRole("button", { name: /^Slide to confirm: Pay/ }).press("Enter");
  await page.getByRole("heading", { name: "Shares bought", exact: true }).waitFor();
  await page.getByText("UGX 30,000", { exact: true }).first().waitFor();
  await navAction("Done").click();
  // Officers approve from one Approvals screen.
  await page.getByRole("button", { name: /^Approvals, / }).click();
  await page.getByRole("heading", { name: /^Approvals/ }).waitFor();
  await navAction("Approve all").click();
  await page.getByText("All caught up").or(page.getByText(/^No approvals/)).first().waitFor();
  await navBack().click();
  // Members and share-out are their own screens; ending a cycle asks first.
  await page.getByRole("button", { name: "Members", exact: true }).click();
  await page.getByRole("heading", { name: /^Members/ }).waitFor();
  await navBack().click();
  await page.getByRole("button", { name: /^Share-out, / }).click();
  await navAction("End cycle").click();
  const endCycle = page.getByRole("alertdialog");
  await endCycle.waitFor();
  await endCycle.getByRole("heading", { name: "End this cycle?", exact: true }).waitFor();
  await endCycle.getByRole("button", { name: "Not yet", exact: true }).click();
  await endCycle.waitFor({ state: "hidden" });
  await navBack().click();
  await navBack().click(); // leave the circle: its page has no filter bar
  await selectClarion("Projects");
  await page.getByRole("button", { name: /A borehole for Katabi/ }).click();
  await boreholeProject.getByText("UGX 2,475,000", { exact: true }).waitFor();
  await navBack().click();
  await open("/clarion/projects?start=1");
  await page.getByRole("heading", { name: "New project", exact: true }).waitFor();
  await expectBar("new project form", false);
  await imagesLoaded("new project");
  await navAction("Publish").click();
  await page.getByRole("heading", { name: "A reading corner for our classroom", exact: true }).waitFor();
  await page.getByText("Published.", { exact: true }).waitFor();
  await imagesLoaded("published project");
  await navBack().click();
  await page.getByRole("button", { name: /A reading corner for our classroom/ }).waitFor();
  // Clarion Home now starts a campaign directly from its hero.
  await goClarionHome();
  const demoWrites = await page.evaluate(() => window.__peebeePracticeSession.requests.filter(request => request.method !== "GET"));
  assert.deepEqual(demoWrites, [], "Clarion Practice must not even call simulated write endpoints");

  // Start a Campaign opens the Clarion campaign form (not the studio), and publishing lands on the campaign in Clarion.
  await page.getByRole("button", { name: "Start a Campaign", exact: true }).click();
  await page.waitForURL(url => url.pathname === "/clarion/campaigns/new");
  await page.getByLabel("Title").fill("Books for Kigungu Primary");
  await page.getByLabel("Your story").fill("Storybooks for the P1 and P2 classrooms.");
  await page.getByLabel(/Goal/).fill("800000");
  await navAction("Publish campaign").click();
  await page.waitForURL(url => url.pathname.startsWith("/clarion/campaigns/mine/"));
  await page.getByRole("heading", { name: "Books for Kigungu Primary", exact: true }).waitFor();
  await page.getByText("of UGX 800,000", { exact: true }).waitFor();
  assert.equal(new URL(page.url()).searchParams.get("practice"), "ui");
  // Causes is gone from the Studio: no Causes tab, and old /studio/causes links land on Clarion.
  await open("/studio");
  await page.getByRole("tab", { name: "Members", exact: true }).waitFor();
  assert.equal(await page.getByRole("tab", { name: "Causes", exact: true }).count(), 0, "Studio must not show a Causes tab");
  assert.deepEqual(await page.locator(".sth .filter-search-tab").allInnerTexts().then((t) => t.map((s) => s.trim())), ["Home", "Posts", "Broadcasts", "Money", "Members", "Profile"]);
  await page.goto(origin + "/studio/causes?practice=ui");
  await page.waitForURL((url) => url.pathname === "/clarion", { timeout: 30000 });
  await active().waitFor({ timeout: 60000 });
  assert.equal(new URL(page.url()).searchParams.get("practice"), "ui", "/studio/causes redirect keeps practice mode");
  await page.getByRole("button", { name: "Open sidebar" }).click();
  // The Two Rooms drawer: the Clarion rail button opens the Clarion room, whose title links to /clarion.
  await page.locator(".trd-rail").getByRole("button", { name: "Clarion", exact: true }).click();
  await page.locator(".trd-room").getByRole("link", { name: "Clarion", exact: true }).waitFor();
  await assertIsolated("Clarion actions");

  await open("/clarion");
  await homeHeading.waitFor();
  assert.equal(await page.getByRole("button", { name: /A reading corner for our classroom/ }).count(), 0);
  await page.getByRole("button", { name: /A borehole for Katabi/ }).first().click();
  await boreholeProject.getByText("UGX 2,450,000", { exact: true }).waitFor();
  await assertIsolated("Clarion reload");
  await open("/clarion/circles");
  await page.getByRole("button", { name: "Open Katabi Neighbours Circle", exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Open Friends Circle", exact: true }).count(), 0, "practice circles reset on reload");
  await page.getByRole("button", { name: "Open Katabi Neighbours Circle", exact: true }).click();
  await page.getByText("5 members · Meets Saturdays", { exact: true }).waitFor();
  await assertIsolated("DSLA reload");

  await open("/give");
  await page.getByRole("heading", { name: "Give", exact: true }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  const project = page.locator('a[href^="/give/"]').first();
  await project.waitFor();
  assert.match(await project.getAttribute("href"), /^\/give\/[^/]+$/);
  await assertIsolated("legacy Give home");

  // Attach to stream: the creator picks up to the admin's max (2) in Create post › Video, and viewers get each item's own button.
  // Studio's "Attach to stream" tile lands here with the picker already open.
  await open("/studio/new?type=video&attach=1");
  const picker = page.getByTestId("attach-picker");
  await picker.waitFor();
  await picker.getByTestId("attach-row").nth(2).waitFor();
  assert.equal(await picker.getByTestId("attach-count").textContent(), "0 of 2");
  for (const tab of ["All", "Products", "Food", "Services", "Clarion"]) await picker.getByRole("tab", { name: tab, exact: true }).waitFor();
  const rowCtas = await picker.getByTestId("attach-cta").allTextContents();
  for (const label of ["Buy", "Order", "Book", "Give", "Sign", "Join"]) assert.ok(rowCtas.includes(label), `picker shows a ${label} item`);
  assert.equal(await picker.getByText(/Katabi Neighbours Circle/).count(), 0, "private circles stay out by default");
  await picker.getByTestId("attach-row").nth(0).click();
  await picker.getByTestId("attach-row").nth(1).click();
  assert.equal(await picker.getByTestId("attach-count").textContent(), "2 of 2");
  await picker.getByTestId("attach-row").nth(2).click({ force: true });
  assert.equal(await picker.getByTestId("attach-row").nth(2).getAttribute("aria-pressed"), "false", "a third item is blocked at the max");
  assert.equal((await picker.getByTestId("attach-submit").textContent()).trim(), "Attach 2 items");
  assert.equal(await picker.locator("svg.lucide-check, svg.lucide-circle-check").count(), 0, "selection is the gold border, no checkmarks");
  const overlap = await picker.getByTestId("attach-row").evaluateAll((rows) => rows.slice(0, 6).some((row) => {
    const box = row.getBoundingClientRect();
    return [...row.querySelectorAll("span")].some((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.right > box.right + 0.5 || r.left < box.left - 0.5); });
  }));
  assert.equal(overlap, false, "row text stays inside its row");
  await picker.getByTestId("attach-submit").click();
  await picker.waitFor({ state: "detached" });
  const tooMany = await page.evaluate(async () => (await window.__peebeePracticeSession.respond(`${location.origin}/v1/posts/x/attachments`, { method: "PUT", body: JSON.stringify({ items: [{ type: "product", id: "pe_ph_1" }, { type: "dish", id: "demo-food-lakeview-item-1" }, { type: "petition", id: "library" }] }) })).status);
  assert.equal(tooMany, 422, "the max holds on save too");
  await assertIsolated("attach picker");

  await open("/spotlight");
  const ctas = page.getByTestId("attached-cta");
  await ctas.first().waitFor({ timeout: 30000 });
  assert.deepEqual((await ctas.allTextContents()).slice(0, 2), ["Order", "Give"]);
  const second = await page.evaluate(async () => (await (await window.__peebeePracticeSession.respond(`${location.origin}/v1/spotlight/feed`)).json()).posts[1].attachments.map((i) => i.ctaLabel));
  assert.deepEqual(second, ["Buy", "Sign"]);
  await ctas.nth(1).click();
  await page.waitForURL((url) => url.pathname === "/clarion/campaigns", { timeout: 30000 });
  await page.getByRole("heading", { name: "Saturday Lakeside Cleanup", exact: true }).waitFor({ timeout: 30000 });
  await assertIsolated("attached item opens its own flow");

  // Wallet recovery uses the same UI and transport as live but never reaches a
  // provider. The browser guards above also reject real storage access.
  await open("/wallet?tab=topup");
  await page.getByRole("textbox", { name: "Top up", exact: true }).fill("10000");
  await page.locator("form").filter({ has: page.getByRole("textbox", { name: "Top up", exact: true }) })
    .getByRole("button", { name: "Top up", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Added to wallet" }).waitFor({ timeout: 30000 });
  const movements = await page.evaluate(async () => {
    const call = async (path, method = "GET", body) => {
      const result = await window.__peebeePracticeSession.respond(`${location.origin}/v1${path}`, {
        method, ...(body ? { body: JSON.stringify(body) } : {}),
      });
      if (!result.ok) throw new Error(`Practice call failed: ${path} (${result.status})`);
      return result.json();
    };
    const { topups } = await call("/wallet/topups");
    const firstCheck = await call(`/wallet/topups/${topups[0].id}/refresh`);
    const secondCheck = await call(`/wallet/topups/${topups[0].id}/refresh`);
    const input = { amount: 5000, attemptKey: "practice-cashout-replay" };
    const first = await call("/wallet/withdraw", "POST", input);
    const replay = await call("/wallet/withdraw", "POST", input);
    const { withdrawal } = await call(`/wallet/withdrawals/${first.id}/refresh`);
    const { withdrawals, allowed } = await call("/wallet/withdrawals");
    return { topups, firstCheck, secondCheck, first, replay, withdrawal, withdrawals, allowed };
  });
  assert.equal(movements.topups.length, 1, "Practice top-up creates one history item");
  assert.equal(movements.firstCheck.topup.status, "successful");
  assert.deepEqual(movements.firstCheck, movements.secondCheck, "Rechecking does not add credit twice");
  assert.equal(movements.first.status, "pending");
  assert.deepEqual(movements.first, movements.replay, "Retry reuses the same withdrawal");
  assert.equal(movements.withdrawal.status, "successful");
  assert.equal(movements.withdrawals.length, 1);
  assert.equal(movements.allowed, 2_005_000, "Exactly one top-up and one withdrawal affect sample credit");
  await assertIsolated("wallet movement recovery");


  // Celebrations use the redesigned shared screens without API or storage writes.
  await page.setViewportSize({ width: 320, height: 800 });
  await open("/clarion/celebrations");
  const celebrationFilters = page.getByRole("tablist", { name: "Celebrations filters" });
  await celebrationFilters.getByRole("tab", { name: "Wedding", exact: true }).click();
  // Header registration is effect-driven; await the actual selected state.
  await celebrationFilters.getByRole("tab", { name: "Wedding", exact: true, selected: true }).waitFor();
  await page.locator('.celebration-event-card .celebration-cover[data-occasion="wedding"]').first().waitFor();
  assert.equal(await page.locator('.celebration-event-card .celebration-cover:not([data-occasion="wedding"])').count(), 0);
  assert.equal(await page.getByRole("tablist", { name: "Filter by occasion" }).count(), 0, "App must not duplicate its header filters");
  await celebrationFilters.getByRole("tab", { name: "All", exact: true }).click();
  await celebrationFilters.getByRole("tab", { name: "All", exact: true, selected: true }).waitFor();
  await page.locator('.celebration-event-card .celebration-cover[data-occasion="birthday"]').first().waitFor();
  await assertIsolated("Celebrations occasion filters");
  await open("/clarion/celebrations?open=birthday");
  await page.getByRole("heading", { name: "Amina’s garden birthday", exact: true }).waitFor();
  await expectImmersiveDetail("Birthday detail");
  assert.equal(await page.locator(".customer-header").isVisible(), false);
  assert.equal(await dock.isVisible(), true);
  // Open Guestbook tile and add a wish
  await page.getByRole("button", { name: /Guestbook/i }).first().click();
  await dock.getByRole("button", { name: "Write a wish", exact: true }).click();
  await page.getByLabel("Your message").fill("Happy birthday from Practice!");
  await dock.getByRole("button", { name: "Post wish", exact: true }).click();
  await page.getByText("Happy birthday from Practice!", { exact: true }).waitFor();
  await dock.getByRole("button", { name: "Back", exact: true }).click();
  // RSVP via bottom nav CTA, then open Guest pass & simulate check-in
  await dock.getByRole("button", { name: "RSVP", exact: true }).click();
  await page.getByRole("radio", { name: "I'm coming", exact: true }).click();
  await dock.getByRole("button", { name: "Save RSVP", exact: true }).click();
  await dock.getByRole("button", { name: "Guest pass", exact: true }).click();
  await dock.getByRole("button", { name: "Simulate check-in", exact: true }).click();
  await page.getByText("Admitted", { exact: true }).waitFor();
  await dock.getByRole("button", { name: "Back", exact: true }).click();
  // Comments side drawer
  await page.getByRole("group", { name: "Celebration reactions and sharing" }).getByRole("button").nth(1).click();
  await page.getByLabel("Write a comment").fill("Is there shade in the garden?");
  await page.getByRole("button", { name: "Post comment", exact: true }).click();
  await page.getByText("Is there shade in the garden?", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Close comments", exact: true }).click();
  // Updates screen
  await page.getByRole("button", { name: /Updates/i }).first().click();
  await page.getByRole("heading", { name: "Updates" }).waitFor();
  await dock.getByRole("button", { name: "Back", exact: true }).click();
  // Optional gift via bottom nav companion CTA -> checkout with slide to pay -> Gift sent
  await dock.getByRole("button", { name: "Gift", exact: true }).click();
  await dock.getByRole("button", { name: /Continue/i }).click();
  await page.getByRole("heading", { name: "Checkout", exact: true }).waitFor();
  await dock.getByRole("button", { name: /Slide to confirm/i }).press("Enter");
  await page.getByRole("heading", { name: "Gift sent", exact: true }).waitFor();
  await dock.getByRole("button", { name: "Done", exact: true }).click();
  await assertIsolated("birthday RSVP, pass, guestbook, comments and simulated gift");

  await open("/clarion/celebrations?open=wedding");
  await page.getByRole("heading", { name: "Maya and Daniel’s garden wedding", exact: true }).waitFor();
  await expectImmersiveDetail("Wedding detail");
  await page.locator(".customer-header").waitFor({ state: "hidden" });
  assert.equal(await page.getByRole("button", { name: "Back", exact: true }).count(), 1);
  assert.equal(await page.getByText("Venue shown after RSVP yes", { exact: true }).isVisible(), true);
  assert.equal(await page.getByText("Fictional lakeside garden, Entebbe", { exact: true }).count(), 0);
  await dock.getByRole("button", { name: "RSVP", exact: true }).click();
  await page.getByRole("radio", { name: "I'm coming", exact: true }).click();
  await dock.getByRole("button", { name: "Save RSVP", exact: true }).click();
  await page.getByText("Fictional lakeside garden, Entebbe", { exact: true }).waitFor();
  await assertIsolated("wedding RSVP and venue reveal");
  await dock.getByRole("button", { name: "Back", exact: true }).click();
  await page.getByRole("heading", { name: "Celebrations", exact: true }).waitFor();
  await page.locator(".customer-header").waitFor({ state: "visible" });
  await page.setViewportSize({ width: 390, height: 844 });

  await open("/clarion/groups");
  await page.getByRole("heading", { name: "Discover", exact: true }).waitFor();
  await page.getByRole("button", { name: "Open search groups", exact: true }).click();
  await page.getByRole("searchbox", { name: "Search groups", exact: true }).fill("Growers");
  await page.locator(".gx-mini").filter({ hasText: "Entebbe Community Growers" }).click();
  const groupChannels = page.getByRole("group", { name: "Group channels", exact: true });
  assert.equal(await groupChannels.getByRole("button", { name: "Chat", exact: true }).getAttribute("aria-pressed"), "true");
  await page.getByLabel("Message the group").fill("Can I collect seeds after ten?");
  await dock.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByText("Can I collect seeds after ten?").waitFor();
  await groupChannels.getByRole("button", { name: /^Posts/ }).click();
  await page.getByRole("button", { name: "Reserve one", exact: true }).first().click();
  await page.getByRole("dialog", { name: "30 seed packs · Saturday" }).waitFor();
  await dock.getByRole("button", { name: "Reserve one", exact: true }).click();
  await page.getByText("One item reserved.", { exact: true }).first().waitFor();
  const options = page.getByRole("group", { name: "Poll options" });
  await options.getByRole("button").first().click();
  await dock.getByRole("button", { name: "Vote", exact: true }).click();
  await page.getByText("Vote recorded.", { exact: true }).first().waitFor();
  await dock.getByRole("button", { name: "New post", exact: true }).click();
  await page.getByRole("button", { name: "Notice", exact: true }).click();
  await page.getByLabel("Title", { exact: true }).fill("Seed swap update");
  await page.getByLabel("Text", { exact: true }).fill("Bring spare labels.");
  await dock.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByText("Seed swap update", { exact: true }).first().waitFor();
  await assertIsolated("group activity and free membership");

  await open("/clarion/groups");
  await page.locator(".clr-title-actions").getByRole("button", { name: "Create group", exact: true }).click();
  await page.getByLabel("Group name", { exact: true }).fill("Practice photo group");
  await dock.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByLabel("Upload cover photo", { exact: true }).setInputFiles({
    name: "cover.png", mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAGUlEQVR4nGPUqnVlIAUwkaR6VMOohiGlAQAFCgEMJKBG3QAAAABJRU5ErkJggg==", "base64"),
  });
  await page.getByRole("slider", { name: "Zoom photo" }).press("End");
  const cropFrame=page.getByRole("group",{name:"Drag photo to reposition"});
  const cropPreview=page.getByRole("img",{name:"Photo cropping preview"});
  await cropPreview.waitFor();
  const cropBefore=await cropPreview.evaluate(img=>img.style.left);
  await cropFrame.scrollIntoViewIfNeeded();
  const cropBox=await cropFrame.boundingBox();
  assert.ok(cropBox);
  await page.mouse.move(cropBox.x+cropBox.width/2,cropBox.y+cropBox.height/2);
  await page.mouse.down();
  await page.mouse.move(cropBox.x+cropBox.width/2+25,cropBox.y+cropBox.height/2+10,{steps:4});
  await page.mouse.up();
  assert.notEqual(await cropPreview.evaluate(img=>img.style.left),cropBefore,"photo can be repositioned");
  await page.getByRole("button",{name:"Use photo",exact:true}).click();
  await page.locator('img[alt="Selected group photo"]').waitFor();
  await page.locator('img[alt="Selected group photo"]').evaluate(img=>img.decode());
  for(let i=0;i<4;i++) await dock.getByRole("button", { name: "Next", exact: true }).click();
  await dock.getByRole("button", { name: "Create group", exact: true }).click();
  await page.getByText("Your group is ready", { exact: true }).waitFor();
  await dock.getByRole("button", { name: "Open group", exact: true }).click();
  await page.getByRole("heading", { name: "Practice photo group", exact: true }).waitFor();
  await assertIsolated("practice creation and local photo");

  // Exercise desktop CTAs and list scroll restoration on the three immersive sections.
  const scroller = page.locator(".customer-content-pane");
  for (const [section, listName, itemName, cta] of [
    ["campaigns", "Campaigns", /Saturday Lakeside Cleanup/, "Pledge"],
    ["projects", "Projects", /A borehole for Katabi/, "Donate"],
  ]) {
    await page.setViewportSize({ width: 1040, height: 620 });
    await open(`/clarion/${section}`);
    await page.getByRole("button", { name: itemName }).click();
    await expectImmersiveDetail(`${section} at desktop width`);
    await navAction(cta).waitFor();
    assert.equal(await page.getByRole("button", { name: new RegExp(`^${cta}\\b`) }).count(), 1);
    assert.equal(await page.getByRole("button", { name: "Share", exact: true }).count(), 1);
    await navBack().click();
    await page.locator(".customer-header").waitFor();

    await page.setViewportSize({ width: 390, height: 420 });
    const list = page.getByRole("list", { name: listName, exact: true });
    const lastCard = list.locator(":scope > li > button").last();
    await lastCard.scrollIntoViewIfNeeded();
    const before = await scroller.evaluate(el => el.scrollTop);
    assert.ok(before > 0, `${section} test needs a scrolled list`);
    await lastCard.click();
    await expectImmersiveDetail(`${section} from a scrolled list`);
    await page.waitForFunction(() => document.querySelector(".customer-content-pane").scrollTop === 0);
    await navBack().click();
    await lastCard.waitFor();
    await page.waitForFunction(top => Math.abs(document.querySelector(".customer-content-pane").scrollTop - top) < 2, before);
    await assertIsolated(`${section} desktop and list restoration`);
  }
  await page.setViewportSize({ width: 390, height: 844 });

  await open("/account");
  const invitation = page.getByTestId("practice-invite-friends");
  await invitation.waitFor();
  await invitation.getByText("Practice only · Example referral rewards. No real invitations or earnings.", { exact: true }).waitFor();
  await invitation.getByRole("button", { name: "Simulate WhatsApp" }).click();
  await invitation.getByText("Simulated WhatsApp invitation. Nothing was sent or copied.").waitFor();
  assert.equal(await invitation.locator("a[href]").count(), 0, "Practice must not expose a real invite link");
  assert.equal(await page.evaluate(() => window.__peebeePracticeSession.requests.some(r => r.path === "/v1/offers/referral")), false);
  await assertIsolated("simulated invite sharing");

  // A real cook-along course through the app's isolated Quick Learn workflow.
  await open("/learn/create?topic="+encodeURIComponent("How do I bake a sponge cake?")+"&auto=1");
  await page.waitForURL(/\/learn\/play\//,{timeout:60000});
  await active().waitFor({timeout:60000});
  const ingredient=page.getByRole("button",{name:/200 g self-raising flour/});
  for(let i=0;i<8&&!(await ingredient.count());i++){
    await page.getByRole("button",{name:"Next",exact:true}).first().click();
    await page.waitForTimeout(150);
  }
  await ingredient.first().waitFor({timeout:10000});
  assert.equal(await ingredient.first().getAttribute("aria-pressed"),"false");
  await ingredient.first().click();
  assert.equal(await ingredient.first().getAttribute("aria-pressed"),"true");
  await assertIsolated("Quick Learn cook-along checklist");

  // Same production renderer, alternative reviewed source-backed history routes.
  await open("/learn/create?topic="+encodeURIComponent("French Revolution and Napoleon")+"&auto=1");
  await page.waitForURL(/\/learn\/play\//,{timeout:60000});
  await active().waitFor({timeout:60000});
  const historyHeading=page.getByText(/Pressure from several directions|Start from a historical puzzle/);
  for(let i=0;i<8&&!(await historyHeading.count());i++){
    await page.getByRole("button",{name:"Next",exact:true}).first().click();
    await page.waitForTimeout(150);
  }
  await historyHeading.first().waitFor({timeout:10000});
  await assertIsolated("Quick Learn French history");

  const routes = ["/ride", "/ride/car", "/ride/luxury", "/ride/ambulance", "/ride/move", "/ride/taxipress", "/carpool", "/rent", "/deliver", "/deliver/parcel", "/shoplist", "/orders", "/orders/history", "/shopping", "/groceries", "/shopping/deals", "/shopping/nearby", "/stores", "/food", "/restaurants", "/kitchens", "/streetfood", "/bakeries", "/juices", "/pharmacy", "/cart", "/services", "/services/clean", "/services/fix", "/services/laundry", "/services/work", "/services/hire", "/services/hire/post", "/services/hire/workers", "/services/hire/mine", "/services/hire/profile", "/services/hire/plans", "/learn", "/learn/my", "/learn/sprouts-family", "/learn/school-family", "/learn/school-schedule", "/learn/classroom", "/learn/connect", "/learn/certificates", "/learn/create", "/learn/studies", "/learn/review", "/learn/live", "/learn/tv", "/learn/messages", "/spaces", "/clarion", "/clarion/campaigns", "/clarion/projects", "/clarion/groups", "/clarion/petitions", "/clarion/circles", "/clarion/celebrations", "/clarion/dsla", "/clarion/savings", "/care", "/care/doctors", "/care/visits", "/care/tests", "/care/clinic?id=fac-kisubi", "/care/records", "/care/refills", "/care/nurse", "/care/fund", "/care/reminders", "/care/family", "/care/updates", "/care/pay-request?id=cl-1", "/give", "/spotlight", "/studio", "/studio/new", "/studio/profile", "/studio/posts", "/studio/members", "/studio/money", "/studio/withdraw", "/studio/broadcast", "/live", "/wallet", "/chat", "/account", "/settings", "/notifications", "/help"];
  for (const route of routes) {
    await open(route); await assertIsolated(route);
    const failed = await page.evaluate(() => window.__peebeePracticeSession.requests.filter((request) => request.status >= 400));
    assert.deepEqual(failed, [], `${route}: missing simulation`);
    if (route === "/learn/my" || route === "/learn/sprouts-family" || route === "/learn/school-family" || route === "/learn/school-schedule") {
      assert.equal(await page.evaluate(() => window.__peebeePracticeSession.requests.some(r => r.path.startsWith("/v1/sprouts/") || r.path.startsWith("/v1/academic/"))), false, "school safety requests must not reach UI Practice");
      if (route === "/learn/sprouts-family") await page.getByText("No sandbox family care available.").waitFor();
      if (route === "/learn/school-family") await page.getByText("No sandbox academic guardian access available.").waitFor();
      if (route === "/learn/school-schedule") await page.getByText("No sandbox academic account available.").waitFor();
    }
    console.log(`PASS ${route}`);
  }
  // Care uses the live screens with demo data: a Fund, a doctor list and no out-of-scenario errors.
  await open("/care/fund");
  await page.getByRole("radio", { name: /Mum's care/ }).first().waitFor();
  await open("/care/doctors");
  await page.getByText("Dr. Aisha Namukasa").first().waitFor();
  assert.equal(await page.getByText(/outside this practice scenario/i).count(), 0, "Care must not show practice scenario errors");
  await assertIsolated("Care demo data");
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
