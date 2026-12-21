import assert from "node:assert/strict";
import { chromium } from "playwright";
const base = process.env.PRACTICE_URL ?? "http://localhost:3110";
const browser = await chromium.launch(process.env.PLAYWRIGHT_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH, args: ["--no-sandbox"] } : {});
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 920 } });
  const errors = [], escaped = [];
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== base || url.pathname.startsWith("/v1/")) { escaped.push(url.pathname); return route.abort(); }
    return route.continue();
  });
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(error.message));
  await page.clock.install();
  await page.goto(base + "/clarion-web?practice=ui");
  const feature = page.getByRole("region", { name: "Explore Clarion features" });
  await feature.getByRole("heading", { name: "Good causes bring us together." }).waitFor();
  await feature.getByRole("button", { name: "Pause feature preview" }).waitFor();
  await page.clock.fastForward(6600);
  await feature.getByRole("heading", { name: "Make good things happen." }).waitFor();
  await page.clock.fastForward(6600);
  await feature.getByRole("heading", { name: "Make someone’s day." }).waitFor();
  const filters = page.getByRole("group", { name: "Filter Clarion" });
  const shelf = page.getByRole("region", { name: "Browse Clarion" });
  await filters.getByRole("button", { name: "Projects", exact: true }).click();
  assert.equal(await shelf.locator(".clr-card").count(), 3);
  const left = await shelf.getByRole("link", { name: "View all projects" }).boundingBox();
  const card = await shelf.locator(".clr-card").first().boundingBox();
  assert(left.x + left.width < card.x, "View all stays left of the cards");
  await filters.getByRole("button", { name: "Campaigns" }).click();
  assert.equal(await shelf.getByRole("heading", { name: "Campaigns", exact: true }).count(), 1);
  await shelf.getByRole("link", { name: "View all campaigns" }).click();
  await page.waitForURL(/\/clarion-web\/campaigns\?practice=ui/);
  await page.getByRole("navigation", { name: "Clarion sections" }).waitFor();
  await page.goto(base + "/clarion-web?practice=ui");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator("#clarion-hero-title").waitFor();
  assert.equal(await page.locator(".cw-feature-stage").count(), 0);
  assert.deepEqual(escaped, []);
  assert.deepEqual(errors, []);
  console.log("Desktop feature rotation, filters, app project cards, archive and unchanged phone layout passed.");
} finally { await browser.close(); }
