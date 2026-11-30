import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";

// Run against a production build: framework dev tooling itself uses connections
// and storage, so a dev-server check cannot prove this isolation contract.
const base = process.env.PRACTICE_BASE_URL ?? "http://localhost:3107";
const server = process.env.PRACTICE_BASE_URL ? null : spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", "3107"], { cwd: new URL("..", import.meta.url), windowsHide: true, stdio: "pipe" });
let serverOutput = "";
server?.stdout.on("data", (chunk) => { serverOutput += chunk; });
server?.stderr.on("data", (chunk) => { serverOutput += chunk; });
let browser;
let page;
try {
  for (let attempt = 0; ; attempt++) {
    try { const response = await fetch(`${base}/practice`); if (response.ok) break; } catch {}
    if (attempt === 60) throw new Error(`Production server did not start: ${serverOutput}`);
    await delay(500);
  }
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(() => {
    const calls = [];
    window.__practiceCalls = calls;
    const deny = (label) => function () { calls.push(label); throw new Error(`Practice isolation: ${label}`); };
    for (const method of ["getItem", "setItem", "removeItem", "clear", "key"]) Storage.prototype[method] = deny(`storage.${method}`);
    for (const method of ["open", "deleteDatabase"]) indexedDB[method] = deny(`indexedDB.${method}`);
    for (const method of ["open", "match", "keys", "delete", "has"]) caches[method] = deny(`caches.${method}`);
    Object.defineProperty(document, "cookie", { configurable: true, get: deny("cookie.read"), set: deny("cookie.write") });
    window.fetch = deny("fetch");
    XMLHttpRequest.prototype.open = deny("xhr");
    window.WebSocket = deny("websocket");
    window.EventSource = deny("eventsource");
    navigator.sendBeacon = deny("beacon");
    navigator.serviceWorker.register = deny("serviceWorker.register");
    navigator.geolocation.getCurrentPosition = deny("geolocation");
    navigator.geolocation.watchPosition = deny("geolocation.watch");
    if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = deny("mediaDevices");
  });
  const requests = [];
  const errors = [];
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(base).origin || url.pathname.startsWith("/v1/")) { requests.push(url.href); return route.abort(); }
    return route.continue();
  });
  page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  const response = await page.goto(`${base}/practice`);
  assert.match(response.headers()["content-security-policy"], /connect-src 'none'/);
  await page.locator("[data-journey]").first().waitFor();
  const ids = await page.locator("[data-journey]").evaluateAll((elements) => elements.map((el) => el.dataset.journey));
  assert.ok(ids.length >= 40, "all Customer feature groups are represented");
  await mkdir(new URL("../test-results", import.meta.url), { recursive: true });
  await page.screenshot({ path: new URL("../test-results/practice-home.png", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1") });

  for (const id of ids) {
    await page.locator(`[data-journey="${id}"]`).click();
    let screens = 0;
    while (await page.locator("form").count()) {
      assert.ok(++screens < 12, `${id} must have a reachable completion`);
      await page.locator("form button[type=submit]").click();
    }
    assert.match(await page.locator("main").innerText(), /completed/);
    await page.getByRole("button", { name: "Explore another feature", exact: true }).click();
  }
  assert.deepEqual(await page.evaluate(() => window.__practiceCalls), []);
  assert.deepEqual(requests, []);
  assert.deepEqual(errors, []);
  console.log(`PASS: ${ids.length} Customer journeys complete with zero API/storage/device access`);

  await page.locator('[data-journey="restaurants"]').click();
  await page.getByLabel("Choose an item").selectOption("Vegetable pilau");
  await page.locator("form button[type=submit]").click();
  await page.getByLabel("Notes", { exact: true }).fill("Please pack the sauce separately.");
  await page.getByRole("button", { name: "← Back", exact: true }).click();
  assert.equal(await page.getByLabel("Choose an item").inputValue(), "Vegetable pilau");
  await page.getByLabel("Try a screen state").selectOption("empty");
  await page.getByRole("button", { name: "Show sample results" }).click();
  await page.getByLabel("Try a screen state").selectOption("error");
  await page.locator("form button[type=submit]").click();
  await page.locator("main").getByRole("alert").waitFor();
  await page.getByRole("button", { name: "Retry normal experience" }).click();
  assert.equal(await page.getByLabel("Choose an item").inputValue(), "Vegetable pilau");
  await page.getByRole("button", { name: "Cancel sample activity" }).click();
  assert.match(await page.locator("main").innerText(), /cancelled/);

  await page.getByRole("button", { name: "Restart practice", exact: true }).click();
  await page.getByRole("button", { name: "Clear and restart" }).click();
  await page.getByRole("navigation").getByRole("button", { name: "Activity", exact: true }).click();
  assert.match(await page.locator("main").innerText(), /No practice activity yet/);
  await page.getByRole("button", { name: "Explore features", exact: true }).click();
  await page.locator('[data-journey="boda"]').click();
  await page.getByLabel("Pickup", { exact: true }).selectOption("Kitoro Market");
  assert.deepEqual(await page.evaluate(() => window.__practiceCalls), []);
  await page.reload();
  await page.locator('[data-journey="boda"]').click();
  assert.equal(await page.getByLabel("Pickup", { exact: true }).inputValue(), "Entebbe Central");
  await page.getByRole("navigation").getByRole("button", { name: "Activity", exact: true }).click();
  assert.match(await page.locator("main").innerText(), /No practice activity yet/);
  assert.deepEqual(await page.evaluate(() => window.__practiceCalls), []);
  assert.deepEqual(requests, []);
  assert.deepEqual(errors, []);
  console.log("PASS: editable selections, back, empty/error retry, cancellation, reset and refresh");

  await page.goto(`${base}/services/hire/practice`);
  await page.locator('[data-journey="hire"]').waitFor();
  assert.equal(await page.locator("h1").textContent(), "Work & services");
  assert.deepEqual(await page.evaluate(() => window.__practiceCalls), []);
  await page.setViewportSize({ width: 320, height: 740 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.setViewportSize({ width: 1280, height: 900 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  console.log("PASS: Hire entry, signed-out access, mobile and desktop layouts");

  // The same root layout must still mount live auth providers on normal pages.
  // Mock/abort the network so this smoke test never reaches production services.
  const liveContext = await browser.newContext({ serviceWorkers: "block" });
  await liveContext.route("**/*", (route) => new URL(route.request().url()).origin === new URL(base).origin ? route.continue() : route.abort());
  const livePage = await liveContext.newPage();
  const liveErrors = [];
  livePage.on("pageerror", (error) => liveErrors.push(error.message));
  await livePage.goto(`${base}/login`);
  await livePage.getByRole("button", { name: "Continue with email or phone", exact: true }).click();
  await livePage.getByLabel("Phone or email", { exact: true }).waitFor();
  assert.deepEqual(liveErrors, []);
  console.log("PASS: live login still receives its auth providers (external services blocked)");
} catch (error) {
  if (page) {
    console.error("Browser state:", await page.locator("main").innerText().catch(() => "unavailable"));
    await page.screenshot({ path: new URL("../test-results/practice-failure.png", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"), fullPage: true }).catch(() => {});
  }
  throw error;
} finally {
  await browser?.close();
  server?.kill();
}
