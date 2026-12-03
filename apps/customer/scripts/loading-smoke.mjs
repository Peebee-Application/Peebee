import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

// Run against the customer dev/start server with NEXT_PUBLIC_API_URL pointing
// at http://127.0.0.1:10000. Every API request below is intercepted, never live.
const origin = process.env.LOADING_TEST_URL ?? "http://127.0.0.1:3121";
const apiOrigin = "http://127.0.0.1:10000";
const settings = JSON.parse(readFileSync(new URL("../lib/practice/settings.fixture.json", import.meta.url), "utf8"));
settings.clientReadTimeoutSeconds = 2;
const user = { id: "loading-test", name: "Amina", phone: null, email: "amina@example.test", role: "customer", status: "active", emailVerifiedAt: "2026-01-01T00:00:00Z", phoneVerifiedAt: null, passwordSet: true, adminRole: null, forcePasswordChange: false };
const browser = await chromium.launch({ ...(process.env.PLAYWRIGHT_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH } : {}) });
const cleanup = [];
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  await context.addInitScript(({ user }) => {
    localStorage.setItem("peebee_customer_user", JSON.stringify(user));
    localStorage.setItem("peebee_customer_token", "local-loading-test-only");
  }, { user });
  let settingsReads = 0, holdSettings = false;
  const pendingSettings = [];
  let releaseOptional;
  const optionalGate = new Promise(resolve => { releaseOptional = resolve; });
  cleanup.push(() => { releaseOptional(); pendingSettings.splice(0).forEach(resolve => resolve()); });
  await context.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin === new URL(origin).origin) return route.continue();
    if (url.origin !== apiOrigin) return route.abort();
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,OPTIONS" };
    const reply = async body => { try { await route.fulfill({ json: body, headers }); } catch { /* A timed-out read can close before the response. */ } };
    if (route.request().method() === "OPTIONS") return reply({});
    if (url.pathname === "/v1/settings") {
      settingsReads++;
      if (holdSettings) await new Promise(resolve => pendingSettings.push(resolve));
      else await new Promise(resolve => setTimeout(resolve, 400));
      return reply({ settings });
    }
    if (url.pathname === "/v1/wallet") return reply({ balance: 6000, cap: 2000000, verified: true, ledger: [] });
    if (["/v1/wallets", "/v1/wallet/shares"].includes(url.pathname)) {
      await optionalGate;
      return reply(url.pathname.endsWith("shares") ? { granted: [], received: [] } : { wallets: [] });
    }
    return reply({ user, enabled: false, available: false, activeOrder: null, pendingFeeProposal: null, history: [], enrollments: [], notifications: [], unread: 0, unreadCount: 0, threads: [], conversations: [], lists: [], locations: [], places: [], alerts: [], orders: [], calls: [], requests: [], messages: [], message: null, incoming: null, attention: null, categories: [], routes: [], wallets: [], items: [], config: { enabled: false } });
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(origin);
  const wallet = page.getByRole("region", { name: "My Wallet", exact: true });
  await Promise.race([
    wallet.getByText(/6,000/).waitFor({ timeout: 90000 }),
    new Promise((_, reject) => page.once("pageerror", reject)),
  ]);
  assert.equal(await wallet.getByText("Loading other accounts…").count(), 1, "balance appears while optional reads are held");
  await wallet.getByText("Some accounts couldn’t refresh.", { exact: false }).waitFor({ timeout: 10000 });
  assert.equal(await wallet.getByText(/6,000/).count(), 1, "timeouts keep the loaded balance visible");
  releaseOptional();
  await wallet.getByRole("button", { name: "Retry" }).click();
  await wallet.getByText("Loading other accounts…").waitFor({ state: "hidden" });
  assert.equal(await wallet.getByText("Some accounts couldn’t refresh.", { exact: false }).count(), 0);
  assert.ok(settingsReads < 6, `coalesced settings reads: ${settingsReads}`);
  const beforeNavigation = settingsReads;
  await page.locator('a[href="/ride"]:visible').first().click();
  await page.waitForURL("**/ride");
  holdSettings = true;
  await page.goBack();
  await page.getByRole("heading", { name: "My Wallet", exact: true }).waitFor();
  assert.equal(await page.locator('[aria-label="Loading home"]').count(), 0, "Home uses the session snapshot during revalidation");
  holdSettings = false; pendingSettings.splice(0).forEach(resolve => resolve());
  console.log(JSON.stringify({ balanceBeforeOptionalReads: true, timeoutAndRetry: true, homeDuringRefresh: true, settingsReadsBeforeNavigation: beforeNavigation, browserErrors: errors }));
  assert.deepEqual(errors, []);
  await context.close();
} finally {
  cleanup.forEach(release => release());
  await browser.close();
}
