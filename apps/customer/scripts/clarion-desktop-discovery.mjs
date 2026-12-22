import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";
const base = process.env.PRACTICE_URL ?? "http://localhost:3000";
const output = process.env.SCREENSHOT_DIR;
if (output) await mkdir(output, { recursive: true });
const browser = await chromium.launch(process.env.PLAYWRIGHT_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH, args: ["--no-sandbox"] } : {});
const names = ["Campaigns", "Projects", "Celebrations", "Petitions", "Groups", "Circles"];
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: "no-preference" });
  const errors = [], escaped = [];
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== base || url.pathname.startsWith("/v1/")) { escaped.push(url.pathname); return route.abort(); }
    return route.continue();
  });
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(error.message));
  await page.clock.install();
  const home = () => page.goto(base + "/clarion-web?practice=ui", {timeout:120000});
  await home();
  const feature = page.getByRole("region", { name: "Explore Clarion features" });
  await feature.getByRole("button", { name: "Pause feature preview" }).waitFor();
  assert.equal(await page.locator(".cw-top,.cw-sidebar").count(), 0);
    const heroBounds = await feature.boundingBox();
  assert(heroBounds.x > 0 && heroBounds.width < 1440, "light hero stays contained");
  assert.equal(await feature.evaluate(n => getComputedStyle(n).backgroundColor), "rgb(255, 253, 250)");
  const copy = await feature.locator(".cw-feature-copy").boundingBox(), art = await feature.locator(".cw-feature-art").boundingBox();
  assert(Math.abs(copy.y - art.y) < 2 && Math.abs(copy.height - art.height) < 2, "image matches full copy column height");
  const brand = await feature.getByRole("link", { name: "Clarion home", exact: true }).boundingBox();
  const heading = await feature.getByRole("heading", {level:2}).boundingBox();
  assert(brand.x < art.x && brand.y < heading.y, "logo and navigation above copy on left");
  assert.match(await page.locator(".cw-announcement").innerText(), /No real payments, signatures or invitations/);
  assert.equal(await feature.locator(".cw-announcement").count(), 0, "announcement is outside the white card");
  const announcementBounds = await page.locator(".cw-announcement").boundingBox();
  assert(announcementBounds.y + announcementBounds.height <= heroBounds.y, "announcement sits above the hero");
  assert.equal(await page.locator(".cw-hero-surround").evaluate(n => getComputedStyle(n).backgroundColor), "rgb(250, 248, 239)", "app cream surrounds the hero");
  const indicators = feature.locator(".cw-feature-indicator");
  assert.equal(await indicators.count(), 6);
  for (let i = 0; i < names.length; i++) {
    assert.equal(await indicators.nth(i).getAttribute("aria-label"), "Show " + names[i]);
    assert.equal(await indicators.nth(i).getAttribute("aria-pressed"), "true");
    const sizes = await indicators.locator("span").evaluateAll(nodes => nodes.map(n => Math.round(n.getBoundingClientRect().width)));
    assert.equal(sizes[i], 24); assert.equal(sizes.filter(n => n === 6).length, 5);
    await page.clock.fastForward(6600);
  }
  const actions = await feature.locator(".cw-feature-actions").boundingBox();
  const dots = await feature.locator(".cw-feature-controls").boundingBox();
  assert(dots.y >= actions.y + actions.height && dots.y - actions.y - actions.height < 25);
  await indicators.nth(3).focus(); await page.keyboard.press("Enter");
  assert.equal(await indicators.nth(3).evaluate(n => n === document.activeElement), true, "keyboard focus survives selection");
  await feature.getByRole("link", { name: "View petitions" }).waitFor();
  await page.clock.fastForward(20000);
  assert.equal(await indicators.nth(3).getAttribute("aria-pressed"), "true", "manual selection stops rotation");
  await page.keyboard.press("Tab"); assert.equal(await indicators.nth(4).evaluate(n => n === document.activeElement), true);
  await page.keyboard.press("Space"); assert.equal(await indicators.nth(4).getAttribute("aria-pressed"), "true");
  await page.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(await feature.locator(".cw-feature-reveal").first().evaluate(n => getComputedStyle(n).animationName), "none");
  const filters = page.getByRole("group", { name: "Filter Clarion" });
  const shelf = page.getByRole("region", { name: "Browse Clarion" });
  for (const name of names) {
    await filters.getByRole("button", { name, exact: true }).click();
    const grid = shelf.locator(".cw-discovery-cards");
    const bounds = await grid.boundingBox(), first = await grid.locator("li").first().boundingBox();
    assert(Math.abs(first.width * 3 + 32 - bounds.width) < 3, name + " has three visible card slots");
    const intro = await shelf.locator(".cw-discovery-intro").boundingBox();
    assert(intro.x + intro.width < bounds.x && Math.abs(intro.y - bounds.y) < 3, "details left of card row");
    assert.equal(await grid.evaluate(n => n.scrollWidth > n.clientWidth + 2), await grid.locator(":scope > li").count() > 3, "scroll only when more than three");
    const link = shelf.getByRole("link", { name: "View all " + name.toLowerCase() });
    assert.equal(await link.getAttribute("href"), "/clarion-web/" + name.toLowerCase() + "?practice=ui");
    assert((await link.boundingBox()).x < (await grid.boundingBox()).x + 20, "View all is on left");
    if (name === "Campaigns") {
      assert.equal(await grid.locator(":scope > li").count(), 2);
      const bounds = await grid.boundingBox(), first = await grid.locator("li").first().boundingBox();
      assert(first.width < bounds.width / 2.5, "two results leave third slot empty");
    }
  }
  await filters.getByRole("button", { name: "Campaigns", exact: true }).click();
  const search = shelf.getByRole("searchbox", { name: "Search campaigns" });
  const toolbar = await page.locator(".cw-discovery-filter").boundingBox(), field = await page.locator(".cw-discovery-search").boundingBox();
  assert(toolbar.x + toolbar.width - field.x - field.width < 2, "search at far right");
  const tabs = await filters.boundingBox();
  assert(field.x - tabs.x - tabs.width >= 30, "tabs enclosure is detached from standalone search");
  assert.equal(await page.locator(".cw-discovery-filter").evaluate(n => getComputedStyle(n).backgroundColor), "rgba(0, 0, 0, 0)");
  assert.equal(await shelf.locator(".clr-card").first().evaluate(n => getComputedStyle(n).backgroundColor), "rgb(255, 253, 250)");
  assert(field.y >= toolbar.y && field.y + field.height <= toolbar.y + toolbar.height);
  await search.fill("cleanup"); assert.equal(await shelf.locator(".clr-card").count(), 1);
  await search.fill("no such campaign"); await shelf.getByText("No matches. Try a different search.").waitFor();
  await search.fill("");
  await page.clock.resume();
  await home();
  await page.locator(".cw-announcement").filter({hasText:"No real payments"}).waitFor();
  await page.locator(".pb-skel").waitFor({ state: "hidden" });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(700);
  await page.locator(".pb-skel").waitFor({state:"hidden"});
  if (output) await page.screenshot({ path: output + "/desktop-home.png", fullPage: true });
  const footer = page.locator(".cw-discovery-footer");
  assert.equal(await footer.locator(".cw-footer-columns").evaluate(n => getComputedStyle(n).gridTemplateColumns.split(" ").length), 4);
  assert.equal(await footer.locator(".cw-footer-columns>div").first().getByRole("heading").innerText(), "About Clarion");
  const socials = await footer.locator(".cw-footer-social").boundingBox(), downloads = await footer.locator(".cw-footer-downloads").boundingBox();
  assert(socials.x < downloads.x && Math.abs(socials.y + socials.height / 2 - downloads.y - downloads.height / 2) < 2, "social icons left, store badges right on same row");
  assert((await footer.locator(".cw-footer-legal").boundingBox()).y > downloads.y + downloads.height, "legal links below connect row");
  assert.equal(await footer.locator(".cw-footer-social>[role=img]").count(), 3);
  await footer.getByRole("link", { name: "Exit Practice" }).waitFor();
  const hrefs = await footer.locator("a").evaluateAll(nodes => nodes.map(n => n.getAttribute("href")));
  assert(hrefs.includes("https://peebee.online/privacy") && hrefs.includes("https://peebee.online/terms") && hrefs.includes("https://peebee.online/delete-account"));
  assert.equal(await footer.locator('a[href="#"],a[href*="play.google"],a[href*="apps.apple"]').count(), 0, "no invented store listing");
  // Exercise every footer destination in Practice: GET only, no live API or writes.
  const destinationPage = await context.newPage();
  for (const href of [...new Set(hrefs)].filter(href => href.startsWith("/"))) {
    console.log("Checking footer", href);
    const destination = new URL(href, base); destination.searchParams.set("practice", "ui");
    const response = await destinationPage.goto(destination.href);
    assert.equal(response.status(), 200, href + " exists");
    assert.equal(await destinationPage.getByText("404", { exact: true }).count(), 0);
  }
  await destinationPage.close();
  for (const name of names) {
    console.log("Checking archive", name);
    await page.goto(base + "/clarion-web/" + name.toLowerCase() + "?practice=ui");
    await page.getByRole("navigation", { name: "Clarion sections" }).waitFor();
    const grid = page.locator(".cw-list"); await grid.waitFor();
    assert.equal(await grid.evaluate(n => getComputedStyle(n).gridTemplateColumns.split(" ").length), 3);
    if (name === "Campaigns" && output) await page.screenshot({ path: output + "/desktop-campaigns.png", fullPage: true });
  }
  await page.setViewportSize({ width: 1024, height: 900 });
  assert.equal(await page.locator(".cw-list").evaluate(n => getComputedStyle(n).gridTemplateColumns.split(" ").length), 3);
  await home();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, "no tablet overflow");
  await page.emulateMedia({ reducedMotion: "reduce" }); await home();
  await feature.getByRole("button", { name: "Play feature preview" }).waitFor();
  await page.clock.fastForward(20000); assert.equal(await indicators.first().getAttribute("aria-pressed"), "true");
  await feature.getByRole("link", { name: "Create", exact: true }).click();
  await page.waitForURL(/\/clarion-web\/create\?practice=ui/);
  assert.equal(await page.locator(".cw-create-choices>a").count(), 6, "guided multi-type Create preserved");
  assert.deepEqual(escaped, []); assert.deepEqual(errors, []);
  console.log("PASS: hero order, dot/bar, keyboard/focus, reduced motion, category search/empty state, View all, fixed grids, footer routes, Create, signed-out Practice isolation.");
} finally { await browser.close(); }
