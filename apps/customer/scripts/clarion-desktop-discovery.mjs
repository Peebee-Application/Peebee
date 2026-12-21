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
  const home = () => page.goto(base + "/clarion-web?practice=ui");
  await home();
  const feature = page.getByRole("region", { name: "Explore Clarion features" });
  await feature.getByRole("button", { name: "Pause feature preview" }).waitFor();
  assert.equal(await page.locator(".cw-top,.cw-sidebar").count(), 0);
  assert.equal((await feature.boundingBox()).y, 0, "hero reaches top edge");
  assert.match(await page.locator(".cw-announcement").innerText(), /No real payments, signatures or invitations/);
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
    assert.equal(await grid.evaluate(n => getComputedStyle(n).gridTemplateColumns.split(" ").length), 3, name + " uses three columns");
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
  assert(toolbar.x + toolbar.width - field.x - field.width < 8, "search at far right");
  assert(field.y >= toolbar.y && field.y + field.height <= toolbar.y + toolbar.height);
  await search.fill("cleanup"); assert.equal(await shelf.locator(".clr-card").count(), 1);
  await search.fill("no such campaign"); await shelf.getByText("No matches. Try a different search.").waitFor();
  await search.fill("");
  await page.clock.resume();
  await home();
  await page.locator(".cw-announcement").filter({hasText:"No real payments"}).waitFor();
  await page.locator(".pb-skel").waitFor({ state: "hidden" });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  if (output) await page.screenshot({ path: output + "/desktop-home.png", fullPage: true });
  const footer = page.locator(".cw-discovery-footer");
  assert.equal(await footer.evaluate(n => getComputedStyle(n).gridTemplateColumns.split(" ").length), 3);
  await footer.getByRole("link", { name: "Exit Practice" }).waitFor();
  const hrefs = await footer.locator("a").evaluateAll(nodes => nodes.map(n => n.getAttribute("href")));
  assert.deepEqual(hrefs, ["/move", "/food", "/services", "/learn", "/help", "/", "/clarion-web"]);
  assert.equal(await footer.locator('a[href="#"],a[href*="play.google"],a[href*="apps.apple"]').count(), 0, "no invented store listing");
  // Exercise every footer destination in Practice: GET only, no live API or writes.
  const destinationPage = await context.newPage();
  for (const href of hrefs) {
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
