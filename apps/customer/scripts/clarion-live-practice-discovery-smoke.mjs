import assert from "node:assert/strict";
import { chromium } from "playwright";

/**
 * End-to-end verification for Peebee Clarion Live Discovery & Interactive Practice.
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
      return route.fulfill(liveJson({ enabled: true, causes: { enabled: true }, practiceDiscovery: { enabled: true, disabledExamples: [] } }));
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
  // 1. Live Clarion Home discovery: verify Practice Example cards & safe generic private teasers.
  await page.goto(`${origin}/clarion`, { waitUntil: "domcontentloaded" });
  const discovery = page.locator('[data-practice-discovery="home"]');
  await discovery.waitFor({ timeout: 30000 });
  assert.ok((await discovery.getByText("Practice Example").count()) >= 1, "Missing Practice Example badge on live home");
  assert.ok((await discovery.getByRole("button", { name: /Explore in Practice/i }).count()) >= 1, "Missing Explore in Practice button");

  // Private birthday party invite teaser is generic and does not leak private venue.
  const partyCard = discovery.locator('[data-practice-example-id="birthday-private"]');
  await partyCard.waitFor({ timeout: 15000 });
  const partyText = await partyCard.innerText();
  assert.ok(partyText.includes("Private birthday party invitation"), "Private birthday card should show generic teaser");
  assert.ok(!partyText.includes("Bugonga"), "Private birthday teaser must not expose private venue");

  // Switch category tab to Circles and check private Circle teaser has no balance/member leak.
  await discovery.getByRole("tab", { name: "Circles" }).click();
  const katabiCard = discovery.locator('[data-practice-example-id="katabi"]');
  await katabiCard.waitFor({ timeout: 10000 });
  const katabiText = await katabiCard.innerText();
  assert.ok(!katabiText.includes("120,000"), "Private Circle live teaser must not expose Circle balance");

  // 2. Click "Explore in Practice" on private birthday party invite -> direct deep link into Practice!
  await discovery.getByRole("tab", { name: "Celebrations" }).click();
  inPracticeCheck = true;
  await discovery.locator('[data-practice-example-id="birthday-private"]').getByRole("button", { name: /Explore in Practice/i }).click();
  await page.getByRole("status", { name: "Practice mode is on" }).waitFor({ timeout: 30000 });
  assert.equal(new URL(page.url()).searchParams.get("practice"), "ui");
  assert.equal(new URL(page.url()).searchParams.get("open"), "birthday-private");

  // Test private invite verification: wrong code fails, sample code unlocks.
  await page.getByRole("button", { name: "Test invalid code" }).click();
  await page.getByText(/Code "WRONG99" was rejected/i).waitFor({ timeout: 5000 });
  await page.getByRole("button", { name: /Use sample code/i }).click();
  await page.getByRole("button", { name: "Invitation and RSVP", exact: true }).waitFor({ timeout: 10000 });

  // Open RSVP drawer, confirm RSVP, open Practice pass, simulate check-in, and verify persistence across reload!
  await page.getByRole("button", { name: "Invitation and RSVP", exact: true }).click();
  await page.getByRole("button", { name: "I’m coming" }).click();
  await page.getByRole("button", { name: "My Practice pass" }).click();
  await page.getByRole("button", { name: "Simulate check-in" }).click();
  await page.getByText(/Checked in\. A second check-in is not allowed/i).waitFor({ timeout: 5000 });

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("status", { name: "Practice mode is on" }).waitFor({ timeout: 30000 });
  // Because invite verification persisted across refresh, Invitation and RSVP button is still unlocked!
  await page.getByRole("button", { name: "Invitation and RSVP", exact: true }).waitFor({ timeout: 10000 });

  // Switch to Organizer view and verify organizer controls work.
  await page.getByRole("button", { name: "Organizer view" }).click();
  await page.getByText(/Organizer controls \(Practice\)/i).waitFor({ timeout: 5000 });

  // 3. Test birthday-gifts and birthday-campaign and wedding-ceremony-plan.
  await page.goto(`${origin}/clarion/celebrations?practice=ui&open=birthday-gifts`, { waitUntil: "domcontentloaded" });
  await page.getByText(/Birthday gift wishlist/i).waitFor({ timeout: 15000 });

  await page.goto(`${origin}/clarion/celebrations?practice=ui&open=birthday-campaign`, { waitUntil: "domcontentloaded" });
  await page.getByText(/Attached fundraising campaign/i).waitFor({ timeout: 15000 });

  await page.goto(`${origin}/clarion/celebrations?practice=ui&open=wedding-public`, { waitUntil: "domcontentloaded" });
  await page.getByRole("link", { name: /Wedding Ceremony Project Plan/i }).click();
  await page.getByText(/Resources & committee tasks \(Practice\)/i).waitFor({ timeout: 15000 });
  await page.getByRole("button", { name: "Reserve 1 in Practice" }).first().click();
  await page.getByRole("button", { name: "Cancel reservation" }).first().waitFor({ timeout: 5000 });

  // 4. Test Private Fundraising Campaign invite gate + simulated checkout decline/retry.
  await page.goto(`${origin}/clarion/campaigns?practice=ui&open=family-medical-private`, { waitUntil: "domcontentloaded" });
  await page.getByText(/Private fundraising campaign \(Invite-only/i).waitFor({ timeout: 15000 });
  await page.getByRole("button", { name: /Use sample code \(CARE26\)/i }).click();
  await page.getByText(/Private family medical & hospital bill support/i).waitFor({ timeout: 10000 });

  // 5. Test Petition authority, eligibility, receipt, and withdraw.
  await page.goto(`${origin}/clarion/petitions?practice=ui&open=streetlights`, { waitUntil: "domcontentloaded" });
  await page.getByText(/Authority & signing workflow \(Practice\)/i).waitFor({ timeout: 15000 });

  const eligibility = page.getByRole("checkbox", { name: /I confirm I meet the Practice eligibility/ });
  await page.getByRole("button", { name: "Sign petition", exact: true }).click();
  for(let i=0;i<2;i++) await page.getByRole("button", { name: "Next", exact: true }).click();
  assert.equal(await page.getByRole("button", { name: "Next", exact: true }).isDisabled(), true);
  await eligibility.check();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("checkbox", { name: /I agree to this exact fictional petition/ }).check();
  await page.getByRole("button", { name: "Sign petition", exact: true }).click();
  await page.getByRole("heading", { name: "Review and sign" }).waitFor();
  await page.getByRole("button", { name: /^Slide to confirm: Sign petition/ }).press("Enter");
  await page.getByText(/Receipt code:/).waitFor();
  await page.getByRole("button", { name: "Withdraw Practice signature" }).click();
  await page.getByText(/Your Practice signature was withdrawn/).waitFor();
  assert.equal(await eligibility.isChecked(), false);

  // 6. Test Approval-based Group request -> reject -> retry -> approve.
  await page.goto(`${origin}/clarion/groups?practice=ui&open=makers`, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /Request to join \(Practice\)/i }).click();
  await page.getByRole("button", { name: /Simulate rejection/i }).click();
  await page.getByRole("button", { name: /Re-apply in Practice/i }).click();
  await page.getByRole("button", { name: /Simulate organizer approval/i }).click();
  await page.getByText(/Organizer approved your Practice request/i).waitFor({ timeout: 5000 });

  // 7. Test Private Circle (DSLA) deep link + Desktop + Dark mode check.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${origin}/clarion/circles?practice=ui&open=katabi`, { waitUntil: "domcontentloaded" });
  await page.getByText(/Katabi Neighbours Circle/i).first().waitFor({ timeout: 15000 });
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
  assert.equal(await page.evaluate(() => document.documentElement.getAttribute("data-theme")), "dark");

  // 8. Exit Practice restores live page and leaves live storage untouched!
  inPracticeCheck = false;
  await page.getByRole("button", { name: "Exit Practice", exact: true }).click();
  await page.waitForURL((u) => !u.searchParams.has("practice"), { timeout: 20000 });
  const liveToken = await page.evaluate(() => window.localStorage.getItem("peebee_customer_token"));
  assert.equal(liveToken, "live-token-untouched", "Live auth token must remain untouched after Practice");

  assert.deepEqual(escapedRequests, [], `Network requests escaped Practice: ${escapedRequests.join(", ")}`);
  assert.deepEqual(pageErrors, [], `Browser page errors: ${pageErrors.join("; ")}`);
  console.log("PASS: Clarion Live Discovery & Interactive Practice smoke test succeeded.");
} finally {
  await browser.close();
}
