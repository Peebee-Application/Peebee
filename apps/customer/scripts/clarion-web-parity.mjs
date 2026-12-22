import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const output = process.env.SCREENSHOT_DIR;
if (output) await mkdir(output, { recursive: true });
const origin = process.env.PRACTICE_URL ?? "http://localhost:3110";
const browser = await chromium.launch(process.env.PLAYWRIGHT_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH, args: ["--no-sandbox"] } : {});
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
const unexpected = [];
await context.route("**/*", route => {
  const url = new URL(route.request().url());
  if (url.origin !== origin || url.pathname.startsWith("/v1/")) { unexpected.push(url.pathname); return route.abort(); }
  return route.continue();
});
const page = await context.newPage();
const errors = [];
page.on("pageerror", error => errors.push(error.message));
async function open(path) {
  await page.goto(origin + path + (path.includes("?") ? "&" : "?") + "practice=ui", { waitUntil: "domcontentloaded", timeout: 120_000 });
}
async function layout(selector) {
  await page.locator(".pb-skel").waitFor({ state: "hidden" });
  const el = page.locator(selector).first();
  await el.waitFor({ state: "visible" });
  await page.evaluate(() => document.fonts.ready);
  return el.evaluate(node => {
    const style = getComputedStyle(node);
    const { width, x } = node.getBoundingClientRect();
    return { text: node.textContent, font: style.fontFamily, fontSize: style.fontSize, fontWeight: style.fontWeight, width: Math.round(width), x: Math.round(x), radius: style.borderRadius };
  });
}
try {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    console.log("Comparing mobile", width);
    await open("/clarion");
    const app = await layout("#clarion-hero-title");
    if (output) await page.screenshot({ path: `${output}/app-${width}.png`, fullPage: true });
    await open("/clarion-web");
    assert.deepEqual(await layout("#clarion-hero-title"), app, `same app hero at ${width}px`);
    assert.equal(await page.locator(".cw").count(), 0, "no scaled desktop shell on phone");
    assert.equal(await page.locator(".customer-content-pane").count(), 1, "customer chrome is reused");
    assert.equal(await page.locator(".clr-rail").count() > 0, true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `no overflow at ${width}`);
    await page.locator(".pb-skel").waitFor({ state: "hidden" });
    if (output) await page.screenshot({ path: `${output}/mobile-${width}.png`, fullPage: true });
    for (const category of ["projects", "campaigns", "celebrations", "petitions", "groups", "circles"]) {
      console.log("Checking mobile category", category, width);
      await open("/clarion/" + category);
      const appLayout = await layout(".page-title");
      await open("/clarion-web/" + category);
      assert.deepEqual(await layout(".page-title"), appLayout, `${category} app screen at ${width}`);
      assert.equal(await page.locator(".cw").count(), 0);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${category} no overflow at ${width}`);
    }
    await open("/clarion-web");
    await page.getByRole("link", { name: "Celebrate someone" }).first().click();
    await page.waitForURL(/\/clarion-web\/celebrations/);
    await page.getByRole("heading", { name: "Celebrations", exact: true }).waitFor();
  }
  await open("/clarion-web/projects/outreach");
  await page.getByText("School kits for 60 learners", { exact: true }).filter({ visible: true }).first().waitFor();
  assert.equal(await page.locator(".cw").count(), 0, "app project view on phone");
  await open("/clarion-web/celebrations/wedding");
  await page.getByRole("heading", { level: 1, name: /Maya and Daniel/ }).waitFor();
  assert.equal(await page.locator(".cw").count(), 0, "app celebration view on phone");
  await page.setViewportSize({ width: 1440, height: 900 });
  await open("/clarion-web");
  await page.locator(".cw-hero").waitFor({ state: "visible" });
  assert.equal(await page.locator(".cw-sidebar").count(), 0, "no desktop sidebar on home");
  for (const path of ["/clarion-web/campaigns", "/clarion-web/campaigns/cleanup", "/clarion-web/create"]) {
    await open(path);
    await page.getByRole("navigation", { name: "Clarion sections" }).waitFor({ state: "visible" });
  }
  assert.deepEqual(unexpected, [], "Practice must not contact live services");
  assert.deepEqual(errors, [], "no browser errors");
  console.log("Clarion mobile app parity, desktop sidebar and Practice isolation passed.");
} finally { await browser.close(); }
