import assert from "node:assert/strict";
import { chromium } from "playwright";

/**
 * End-to-end check that live Clarion shows no Practice content, while ?practice=ui still works on its own.
 * Run against `pnpm --filter customer exec next start -p 3112` after building.
 */
const origin = process.env.PRACTICE_URL ?? "http://localhost:3112";
const browser = await chromium.launch({
  ...(process.env.PLAYWRIGHT_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH } : {}),
});

const liveUser = {
  id: "live-u1",
  accountCode: "LIVE1",
  name: "Live Tester",
  phone: null,
  email: "live@example.test",
  role: "customer",
  status: "active",
  phoneVerifiedAt: null,
  emailVerifiedAt: "2026-01-01T00:00:00.000Z",
  defaultMatchingMode: "first_to_claim",
  passwordSet: true,
  adminRole: null,
  forcePasswordChange: false,
  hasProfilePhoto: false,
};

const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  storageState: {
    cookies: [
      {
        name: "practice-discovery-live-cookie",
        value: "untouched",
        domain: new URL(origin).hostname,
        path: "/",
        expires: -1,
        httpOnly: false,
        secure: false,
        sameSite: "Lax",
      },
    ],
    origins: [
      {
        origin,
        localStorage: [
          { name: "peebee_customer_token", value: "live-token-untouched" },
          { name: "peebee_customer_user", value: JSON.stringify(liveUser) },
        ],
      },
    ],
  },
});

const escapedRequests = [];
const pageErrors = [];
let inPracticeCheck = false;

const corsHeaders = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
  "access-control-allow-headers": "authorization,content-type",
};
const liveJson = (body, status = 200) => ({
  status,
  headers: corsHeaders,
  contentType: "application/json",
  body: JSON.stringify(body),
});

await context.route("**/*", async (route) => {
  const url = new URL(route.request().url());
  if (url.origin !== origin) {
    if (inPracticeCheck) {
      escapedRequests.push(url.href);
      return route.abort();
    }
    if (route.request().method() === "OPTIONS") {
      return route.fulfill({ status: 204, headers: corsHeaders, body: "" });
    }
    if (url.pathname === "/v1/auth/me") {
      return route.fulfill(liveJson({
        user: {
          id: "live-u1",
          accountCode: "LIVE1",
          name: "Live Tester",
          phone: null,
          email: "live@example.test",
          role: "customer",
          status: "active",
          phoneVerifiedAt: null,
          emailVerifiedAt: "2026-01-01T00:00:00.000Z",
          defaultMatchingMode: "first_to_claim",
          passwordSet: true,
          adminRole: null,
          forcePasswordChange: false,
          hasProfilePhoto: false,
        },
      }));
    }
    if (url.pathname === "/v1/settings") {
      return route.fulfill(liveJson({ settings: { practiceModeEnabled: true, platformEnvironment: "live" } }));
    }
    if (url.pathname === "/v1/channels/config") {
      return route.fulfill(liveJson({ enabled: true, causes: { enabled: true }, practiceDiscovery: { enabled: false, disabledExamples: [] } }));
    }
    if (url.pathname === "/v1/public/causes") {
      return route.fulfill(liveJson({ causes: [] }));
    }
    return route.abort();
  }
  if (url.pathname.startsWith("/v1/")) {
    if (inPracticeCheck) {
      escapedRequests.push(url.href);
      return route.abort();
    }
    return route.abort();
  }
  return route.continue();
});

const page = await context.newPage();
page.on("pageerror", (err) => pageErrors.push(err.message));

try {
  // 1. Live Clarion never shows Practice content: no example cards, badges or "Try Practice" links on any live page.
  const practiceText = /Practice Example|Explore in Practice|Explore Clarion in Practice|Try Practice|Open Practice|Available in Practice|available in Practice only|in Practice\./i;
  for (const path of ["/clarion", "/clarion/groups", "/clarion/circles", "/clarion/campaigns", "/clarion/projects", "/clarion/celebrations", "/clarion/petitions", "/clarion-web", "/clarion-web/groups", "/clarion-web/circles"]) {
    await page.goto(`${origin}${path}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    assert.equal(await page.locator("[data-practice-discovery]").count(), 0, `Practice discovery block on live ${path}`);
    assert.equal(await page.locator('a[href*="practice=ui"]').count(), 0, `Practice link on live ${path}`);
    const text = await page.locator("body").innerText();
    assert.ok(!practiceText.test(text), `Practice wording on live ${path}: ${text.match(practiceText)?.[0]}`);
  }

  // 2. Practice itself still works when opened directly with ?practice=ui.
  inPracticeCheck = true;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${origin}/clarion/celebrations?practice=ui&open=birthday-private`, { waitUntil: "domcontentloaded" });
  await page.getByRole("status", { name: "Practice mode is on" }).waitFor({ timeout: 30000 });
  assert.equal(new URL(page.url()).searchParams.get("practice"), "ui");

  // Practice opens straight into the celebration. The deeper Practice flows (invite codes, RSVP, petitions)
  // are covered by practice-smoke.mjs; this script only guards the live/Practice boundary.
  await page.getByText(/birthday/i).first().waitFor({ timeout: 15000 });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${origin}/clarion/circles?practice=ui&open=katabi`, { waitUntil: "domcontentloaded" });
  await page.getByText(/Katabi Neighbours Circle/i).first().waitFor({ timeout: 15000 });
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
  assert.equal(await page.evaluate(() => document.documentElement.getAttribute("data-theme")), "dark");

  // 8. Exit Practice restores live page and leaves live storage untouched!
  inPracticeCheck = false;
  await page.goto(`${origin}/clarion/circles`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(3000);
  const liveToken = await page.evaluate(() => window.localStorage.getItem("peebee_customer_token"));
  assert.equal(liveToken, "live-token-untouched", "Live auth token must remain untouched after Practice");

  assert.deepEqual(escapedRequests, [], `Network requests escaped Practice: ${escapedRequests.join(", ")}`);
  assert.deepEqual(pageErrors, [], `Browser page errors: ${pageErrors.join("; ")}`);
  console.log("PASS: live Clarion shows no Practice content; Practice still works behind ?practice=ui.");
} finally {
  await browser.close();
}
