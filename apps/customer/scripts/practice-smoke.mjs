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
      const allSections = page.getByRole("tab", { name: "All", exact: true });
      if (await allSections.isVisible()) {
        await allSections.click();
        await page.waitForURL(url => url.pathname === "/clarion");
      } else if (await navBack().isVisible()) {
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
  // Section labels remain reachable in the Customer dock at narrow widths.
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await goClarionHome();
    assert.equal(await clarionMenu.getByRole("link", { name: "Campaigns", exact: true }).count(), 1, `Clarion sections should stay in the dock at ${width}px`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  // The Circles tab must not sit under the search button.
  const circlesTab = tabs.getByRole("tab", { name: "Circles", exact: true });
  await selectClarion("Circles");
  await page.waitForFunction(() => {
    const tab = [...document.querySelectorAll('.clr .filter-search-tab')].find(item => item.textContent?.trim() === 'Circles');
    const drawer = tab?.closest('.filter-search')?.querySelector('.filter-search-drawer');
    return !!tab && !!drawer && tab.getBoundingClientRect().right <= drawer.getBoundingClientRect().left + 1;
  }, undefined, { timeout: 3000 });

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
    const text = await page.locator(".customer-content-pane").innerText();
    // The fake meeting is an exception: label it so no one mistakes it for a real call.
    const copy = route === "/clarion/circles" ? text.replace("Katabi Neighbours Circle · Practice", "Katabi Neighbours Circle") : text;
    if (route === "/clarion/circles") await page.getByRole("button", { name: /Katabi Neighbours Circle · Practice.*Meeting in session/ }).waitFor();
    assert.doesNotMatch(copy, /practice|sample|fictional|demo\b/i, `Unexpected Practice wording on ${route}`);
  }
  // The Circle room owns the viewport; listening never starts the mic.
  await open("/clarion/circles");
  await page.getByRole("button", { name: /Katabi Neighbours Circle.*Meeting in session/ }).click();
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
  await room.getByRole("button", { name: "Post Practice message" }).click();
  await room.getByText("Review next steps", {exact:true}).last().waitFor();
  await room.getByRole("button", { name: "Close sheet" }).click();
  await room.getByRole("button", { name: "Leave room" }).click();
  assert.equal(await room.getByRole("button", { name: "Room discussion" }).count(), 0);
  await room.getByRole("button", { name: "Close meeting room" }).click();
  await room.waitFor({state:"hidden"});
  const circleActions = dock.getByRole("group", { name: "Circle financial actions" });
  await circleActions.getByRole("button", { name: "Buy shares", exact: true }).waitFor();
  await circleActions.getByRole("button", { name: "Request loan", exact: true }).waitFor();
  assert.equal(await page.locator(".clr-circle-actions").count(),0);
  await page.getByRole("button", { name: "Admin view", exact: true }).click();
  await page.getByRole("button", { name: /Katabi Neighbours Circle.*Meeting in session/ }).click();
  await room.getByRole("button", { name: "Join meeting" }).click();
  await room.getByRole("button", { name: "Live agenda" }).click();
  await room.getByRole("button", { name: "Welcome and attendance" }).click();
  await room.getByRole("button", { name: "Close sheet" }).click();
  await room.getByRole("button", { name: "End Practice meeting" }).click();
  await room.getByText("This meeting has concluded").waitFor();
  assert.equal(await room.getByRole("button", { name: "Room discussion" }).count(), 0);
  assert.equal(await room.getByRole("region", { name: "Meeting agenda" }).count(), 0);
  await room.getByRole("textbox", { name: "Meeting minutes" }).fill("Agenda reviewed.");
  await room.getByRole("button", { name: "Post minutes to the Circle" }).click();
  await room.getByText("Agenda reviewed.", { exact:true }).waitFor();
  await room.getByRole("button", { name: "Close meeting room" }).click();
  await navBack().click();
  await page.getByRole("button", { name: /Katabi Neighbours Circle.*Meeting concluded/ }).waitFor();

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
      const cover = element.querySelector(".cp-cover, .clr-proj-hero, .clr-detail-cover, .clr-group-cover, .celebration-image");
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
  for (const tab of ["Campaigns", "Projects", "Groups", "Petitions", "Circles"]) {
    await selectClarion(tab);
    const listName = tab === "Circles" ? "My circles" : tab;
    const list = tab === "Circles" ? page.getByRole("region", { name: listName, exact: true }).locator("ul") : page.getByRole("list", { name: listName, exact: true });
    const cards = list.locator(":scope > li > button");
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
      } else {
        const update = page.locator(".clr-update-img").first();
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
  await page.getByRole("button", { name: /Open the library on Saturdays/ }).click();
  await page.getByRole("checkbox", { name: /I confirm I meet the Practice eligibility/ }).check();
  await navAction("Sign petition").click();
  const signing = page.getByRole("region", { name: "Signing", exact: true });
  await signing.getByRole("heading", { name: "Review and sign", exact: true }).waitFor();
  await signing.getByRole("heading", { name: "Open the library on Saturdays", exact: true }).waitFor();
  assert.equal(await signing.getByRole("radio").count(), 0);
  assert.equal(await signing.getByText("Total", { exact: true }).count(), 0);
  await dock.getByRole("button", { name: /^Slide to confirm: Sign petition/ }).press("Enter");
  await signing.waitFor({ state: "hidden" });
  await page.getByText("Signature added.", { exact: true }).waitFor();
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
  await page.getByRole("button", { name: /Entebbe Community Growers/ }).click();
  await navAction("Join group").click();
  await page.getByText("Welcome to the group.", { exact: true }).waitFor();
  await page.getByText("37", { exact: true }).waitFor();
  await navBack().click();
  await page.getByRole("button", { name: /Entebbe Skills Circle/ }).click();
  await navAction("Join").click();
  await checkout("First month of membership", "UGX 10,000");
  await page.getByText("Membership active.", { exact: true }).waitFor();

  await navBack().click(); // leave the single item: its page has no filter bar
  await selectClarion("Circles");
  await page.getByRole("button", { name: /Kitoro Market Women/ }).waitFor();
  assert.equal(await page.getByRole("button", { name: /sacco/i }).count(), 0);
  await page.getByRole("button", { name: "Start a Circle", exact: true }).click();
  await page.getByLabel("Circle name").fill("Friends Circle");
  await expectBar("new circle form", false);
  await page.getByRole("button", { name: "12 months", exact: true }).click();
  await navAction("Create circle").click();
  await page.getByText("Friends Circle").first().waitFor();
  await page.getByText(/Cycle 1: Open/).waitFor();
  await imagesLoaded("new circle");
  await navBack().click();
  await page.getByRole("button", { name: "Katabi Neighbours Circle", exact: true }).click();
  const command = (name) => name === "Member view" ? page.getByRole("group", { name: "View as" }).getByRole("button", { name, exact: true }) : page.getByRole("button", { name, exact: true });
  const circle = page.getByRole("region", { name: "Private circle" });
  assert.equal(await circle.getByRole("button", { name: "Share", exact: true }).count(), 0);
  await command("Invite members").click();
  await page.getByLabel("Search contacts").fill("Nina");
  await command("Nina").click();
  await command("Send Practice invitation").click();
  await page.getByText("Nina · Awaiting admin approval").waitFor();
  await page.getByText(/5 members · Invite only · Cycle 1: Open/).waitFor();
  assert.equal(await command("Approve Nina").count(), 0);
  await command("Admin view").click();
  await command("Approve Nina").click();
  await page.getByText(/6 members · Invite only · Cycle 1: Open/).waitFor();
  await page.getByRole("listitem").filter({ hasText: "Nina" }).getByRole("button", { name: "Make admin", exact: true }).click();
  await page.getByRole("listitem").filter({ hasText: "Nina" }).getByText("Admin", { exact: true }).waitFor();

  await command("Member view").click();
  await command("Buy shares").click();
  await page.getByLabel("Number of shares").fill("4");
  await page.getByText("Total: UGX 40,000", { exact: true }).waitFor();
  await command("2 shares").click();
  await command("Review share purchase").click();
  await checkout("Circle share purchase", "UGX 20,000");
  await page.getByText("Share purchase awaiting confirmation: UGX 20,000").waitFor();
  await page.getByText("UGX 120,000", { exact: true }).first().waitFor();
  await command("Admin view").click();
  await command("Confirm share purchase").click();
  await page.getByText("UGX 140,000", { exact: true }).first().waitFor();
  await command("Member view").click();
  await command("Request loan").click();
  await page.getByLabel("Amount to borrow (UGX)").fill("20000");
  await page.getByText(/Total due: UGX 22,000/).waitFor();
  await command("Send Practice loan request").click();
  await page.getByText("Loan awaiting approval: UGX 20,000").waitFor();
  await command("Admin view").click();
  await command("Approve loan").click();
  await page.getByText("Loan approved · Not yet released: UGX 20,000").waitFor();
  await page.getByText("UGX 140,000", { exact: true }).first().waitFor();
  await command("Confirm loan release").click();
  await page.getByText("UGX 120,000", { exact: true }).first().waitFor();
  await command("End cycle").or(command("Simulate cycle end")).click();
  await page.getByText("Resolve pending shares and loans before sharing out.").waitFor();
  assert.equal(await command("Preview share-out").count(), 0);
  await command("Member view").click();
  await command("Repay loan: UGX 22,000").click();
  await checkout("Circle loan repayment", "UGX 22,000");
  await command("Admin view").click();
  await command("Confirm repayment").click();
  await command("Preview share-out").click();
  const shareOut = p => page.getByRole("region", { name: "Cycle share-out" }).getByRole("listitem").filter({ hasText: p });
  assert.match(await shareOut("Amina · 6 shares").innerText(), /UGX 60,857/);
  assert.match(await shareOut("Daniel · 2 shares").innerText(), /UGX 20,286/);
  await command("Confirm share-out").click();
  await page.getByText("Cycle 1 shared out: UGX 142,000").waitFor();
  await command("Start next cycle").click();
  await page.getByText("UGX 0", { exact: true }).first().waitFor();
  await page.getByText(/6 members · Invite only · Cycle 2: Open/).waitFor();
  await navBack().click(); // leave the single item: its page has no filter bar
  await selectClarion("Projects");
  await selectClarion("Circles");
  await page.getByRole("button", { name: "Katabi Neighbours Circle", exact: true }).click();
  const closedCycle = circle.locator("details").filter({ hasText: "Cycle 1 shared out: UGX 142,000" });
  await closedCycle.locator("summary").click();
  assert.match(await closedCycle.getByRole("listitem").filter({ hasText: "Amina · 6 shares" }).innerText(), /UGX 60,857/);
  await closedCycle.getByText("Share purchase confirmed: UGX 20,000.", { exact: true }).waitFor();
  await closedCycle.getByText("Loan release confirmed: UGX 20,000.", { exact: true }).waitFor();
  await closedCycle.getByText("Repayment confirmed: UGX 22,000.", { exact: true }).waitFor();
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
  await page.getByRole("link", { name: "Clarion", exact: true }).waitFor();
  await assertIsolated("Clarion actions");

  await open("/clarion");
  await homeHeading.waitFor();
  assert.equal(await page.getByRole("button", { name: /A reading corner for our classroom/ }).count(), 0);
  await page.getByRole("button", { name: /A borehole for Katabi/ }).first().click();
  await boreholeProject.getByText("UGX 2,450,000", { exact: true }).waitFor();
  await assertIsolated("Clarion reload");
  await open("/clarion/circles");
  await page.getByRole("button", { name: "Katabi Neighbours Circle", exact: true }).click();
  await page.getByText(/5 members · Invite only · Cycle 1: Open/).waitFor();
  assert.equal(await page.getByText("Cycle 1 shared out: UGX 142,000").count(), 0);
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


  // Celebrations use native Clarion Practice screens without API or storage writes.
  await page.setViewportSize({ width: 320, height: 800 });
  await open("/clarion/celebrations?open=birthday");
  await page.getByRole("heading", { name: "Amina’s garden birthday", exact: true }).waitFor();
  await expectImmersiveDetail("Birthday detail");
  await dock.getByRole("button", { name: "Write a birthday wish", exact: true }).click();
  await page.waitForFunction(() => document.activeElement?.id === "practice-wish");
  assert.equal(await page.locator(".customer-header").isVisible(), false);
  assert.equal(await dock.isVisible(), true);
  await page.getByLabel("Leave a Practice wish").fill("Happy birthday from Practice!");
  await page.getByRole("button", { name: "Add wish", exact: true }).click();
  await page.getByText("Happy birthday from Practice!", { exact: true }).waitFor();
  await page.getByRole("dialog", { name: "Guestbook", exact: true }).getByRole("button", { name: "Close sheet" }).click();
  assert.equal(await page.getByRole("dialog", { name: "Guestbook", exact: true }).count(), 0);
  await page.getByRole("button", { name: "Invitation and RSVP", exact: true }).click();
  await page.getByRole("button", { name: "I’m coming", exact: true }).click();
  await page.getByRole("button", { name: "My Practice pass", exact: true }).click();
  const scan = page.getByRole("button", { name: "Simulate check-in", exact: true });
  await scan.click();
  assert.equal(await scan.isDisabled(), true);
  await page.getByRole("dialog", { name: "Invitation", exact: true }).getByRole("button", { name: "Close sheet" }).click();
  await page.getByRole("button", { name: "Comments", exact: true }).click();
  await page.getByLabel("Write a Practice comment").fill("Is there shade in the garden?");
  await page.getByRole("button", { name: "Post comment", exact: true }).click();
  await page.getByRole("region", { name: "Comments", exact: true }).getByText("Is there shade in the garden?", { exact: true }).waitFor();
  await page.getByRole("dialog", { name: "Comments", exact: true }).getByRole("button", { name: "Close sheet" }).click();
  await page.getByRole("button", { name: "Updates", exact: true }).click();
  await page.getByRole("dialog", { name: "Updates", exact: true }).getByRole("region", { name: "Host update" }).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Optional gift", exact: true }).click();
  await page.getByRole("dialog", { name: "Optional Practice gift", exact: true }).getByRole("button", { name: "UGX 25,000", exact: true }).click();
  await checkout("Simulated birthday gift", "UGX 25,000");
  await page.getByText("UGX 25,000 in simulated gifts sent.", { exact: true }).waitFor();
  await assertIsolated("birthday RSVP, pass, guestbook, comments and simulated gift");

  await open("/clarion/celebrations?open=wedding");
  await page.getByRole("heading", { name: "Maya and Daniel’s garden wedding", exact: true }).waitFor();
  await expectImmersiveDetail("Wedding detail");
  await page.locator(".customer-header").waitFor({ state: "hidden" });
  assert.equal(await page.getByRole("button", { name: "Back", exact: true }).count(), 1);
  await dock.getByRole("button", { name: "RSVP to the wedding", exact: true }).click();
  await page.waitForFunction(() => document.activeElement?.id === "celebration-rsvp-yes");
  assert.equal(await page.getByText("Sample venue appears after RSVP.", { exact: true }).isVisible(), true);
  const weddingInvite = page.getByRole("dialog", { name: "Invitation", exact: true });
  const weddingVenue = weddingInvite.getByText("Fictional lakeside garden, Entebbe", { exact: true });
  assert.equal(await weddingVenue.count(), 0);
  await weddingInvite.getByRole("button", { name: "I’m coming", exact: true }).click();
  await weddingVenue.waitFor();
  await weddingInvite.getByRole("button", { name: "Can’t make it", exact: true }).click();
  await weddingVenue.waitFor({ state: "hidden" });
  await weddingInvite.getByRole("button", { name: "Close sheet" }).click();
  await page.getByRole("button", { name: "Optional gift", exact: true }).click();
  await page.getByRole("button", { name: "Practice pledge of UGX 100,000", exact: true }).click();
  await page.getByRole("button", { name: "Try a simulated UGX 40,000 installment", exact: true }).click();
  await checkout("Simulated wedding gift installment", "UGX 40,000");
  await page.getByText("UGX 40,000 simulated received · UGX 60,000 outstanding", { exact: true }).waitFor();
  await assertIsolated("wedding simulated installment");
  await dock.getByRole("button", { name: "Back", exact: true }).click();
  await page.getByRole("heading", { name: "Celebrations", exact: true }).waitFor();
  await page.locator(".customer-header").waitFor({ state: "visible" });
  await page.setViewportSize({ width: 390, height: 844 });

  await open("/clarion/groups?open=garden");
  await page.getByRole("heading", { name: "Entebbe Community Growers", exact: true }).waitFor();
  await page.getByRole("region", { name: "Group activity", exact: true }).waitFor();
  await page.getByRole("region", { name: "Membership", exact: true }).getByRole("button", { name: "Join group", exact: true }).click();
  await page.getByRole("region", { name: "Membership", exact: true }).getByText(/membership active|welcome to the group/i).waitFor();
  const groupChannels = page.getByRole("group", { name: "Group channels", exact: true });
  assert.equal(await groupChannels.getByRole("button", { name: "Open chat", exact: true }).getAttribute("aria-pressed"), "true");
  const groupChat = page.getByRole("region", { name: "Group chat" });
  await groupChat.getByLabel("Message the group").fill("Can I collect seeds after ten?");
  await groupChat.getByRole("button", { name: "Send Practice message" }).click();
  await groupChat.getByText("Can I collect seeds after ten?").waitFor();
  await page.getByRole("button", { name: "Reserve a pack", exact: true }).click();
  await page.getByText(/17 packs left/).waitFor();
  await page.getByRole("button", { name: "Cancel reservation", exact: true }).click();
  await page.getByText("18 packs left", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Posts & polls", exact: true }).click();
  const vipNotes = page.getByRole("article", { name: "VIP workshop notes" });
  await vipNotes.getByText(/This post is for VIP and organizers/i).waitFor();
  await page.getByRole("button", { name: "VIP member", exact: true }).click();
  await vipNotes.getByText(/Grace’s follow-up/).waitFor();
  await page.getByRole("button", { name: "Natural pest control", exact: true }).click();
  await page.getByText("Your Practice vote is saved.", { exact: true }).waitFor();
  const options = page.getByRole("group", { name: "Poll options" });
  await options.getByRole("button", { name: "Compost at home", exact: true }).click();
  assert.equal(await options.getByRole("button", { pressed: true }).count(), 1);
  assert.equal(await options.getByRole("button", { pressed: true }).innerText(), "Compost at home");
  await page.getByRole("button", { name: "Organizer", exact: true }).click();
  await page.getByRole("button", { name: "Standard and above publish", exact: true }).click();
  await page.getByRole("button", { name: "Create post", exact: true }).click();
  const composer = page.getByRole("region", { name: "Posts and polls" }).locator("form").first();
  await composer.getByRole("button", { name: "Announcement", exact: true }).click();
  await composer.getByLabel("Title", { exact: true }).fill("Seed swap update");
  await composer.getByLabel("Text", { exact: true }).fill("Bring spare labels.");
  await composer.getByRole("button", { name: "Standard and above", exact: true }).click();
  await composer.getByRole("button", { name: "Comments off", exact: true }).click();
  await composer.getByRole("button", { name: "Publish Practice post", exact: true }).click();
  const update = page.getByRole("article", { name: "Seed swap update" });
  await update.getByText("Bring spare labels.").waitFor();
  await update.getByText(/Announcement · Standard and above/).waitFor();
  assert.equal(await update.getByLabel("Add a comment").count(), 0);
  await page.getByRole("button", { name: "Standard member", exact: true }).click();
  await page.getByRole("button", { name: "Create post", exact: true }).waitFor();
  await update.getByText("Bring spare labels.").waitFor();
  await page.getByRole("button", { name: "Free member", exact: true }).click();
  await update.getByText(/This post is for standard and above/i).waitFor();
  assert.equal(await update.getByText("Bring spare labels.").count(), 0);
  assert.equal(await page.getByRole("button", { name: "Create post", exact: true }).count(), 0);
  await assertIsolated("group activity and free membership");

  // Exercise desktop CTAs and list scroll restoration on the three immersive sections.
  const scroller = page.locator(".customer-content-pane");
  for (const [section, listName, itemName, cta] of [
    ["campaigns", "Campaigns", /Saturday Lakeside Cleanup/, "Pledge"],
    ["projects", "Projects", /A borehole for Katabi/, "Donate"],
    ["petitions", "Petitions", /Open the library on Saturdays/, "Sign petition"],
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

  const routes = ["/ride", "/ride/car", "/ride/luxury", "/ride/ambulance", "/ride/move", "/ride/taxipress", "/carpool", "/rent", "/deliver", "/deliver/parcel", "/shoplist", "/orders", "/orders/history", "/shopping", "/groceries", "/shopping/deals", "/shopping/nearby", "/stores", "/food", "/restaurants", "/kitchens", "/streetfood", "/bakeries", "/juices", "/pharmacy", "/cart", "/services", "/services/clean", "/services/fix", "/services/laundry", "/services/work", "/services/hire", "/services/hire/post", "/services/hire/workers", "/services/hire/mine", "/services/hire/profile", "/services/hire/plans", "/learn", "/learn/my", "/learn/classroom", "/learn/connect", "/learn/certificates", "/learn/create", "/learn/studies", "/learn/review", "/learn/live", "/learn/tv", "/learn/messages", "/spaces", "/clarion", "/clarion/campaigns", "/clarion/projects", "/clarion/groups", "/clarion/petitions", "/clarion/circles", "/clarion/celebrations", "/clarion/dsla", "/clarion/savings", "/give", "/spotlight", "/studio", "/studio/new", "/studio/profile", "/studio/posts", "/studio/members", "/studio/money", "/studio/withdraw", "/studio/broadcast", "/live", "/wallet", "/chat", "/account", "/settings", "/notifications", "/help"];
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
