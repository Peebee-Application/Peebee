import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.STAY_SMOKE_URL || "http://127.0.0.1:3018";
const sample = {
  id: "test-stay", title: "Lake Studio", area: "Entebbe", capacity: 3,
  nightlyUgx: 100000, hourlyUgx: 15000, minimumHours: 3, checkIn: "14:00", checkOut: "11:00",
  bufferMinutes: 60, weeklyDiscountPercent: 0, monthlyDiscountPercent: 0, extras: [],
};
async function pickHourlyArrival(page) {
  await page.getByRole("button", { name: "Arrival date" }).click();
  const calendar = page.getByRole("dialog", { name: "Arrival date" });
  await calendar.getByRole("button", { name: "Next month" }).click();
  await calendar.getByRole("button").filter({ hasText: /^15$/ }).click();
  await page.getByRole("button", { name: "Start time (EAT)" }).click();
  const clock = page.getByRole("dialog", { name: "Start time (EAT)" });
  await clock.getByRole("group", { name: "Hour" }).getByRole("button", { name: "12", exact: true }).click();
  await clock.getByRole("group", { name: "Minute" }).getByRole("button", { name: "30", exact: true }).click();
  await clock.getByRole("button", { name: "Done" }).click();
}

const browser = await chromium.launch({ executablePath: process.env.STAY_CHROMIUM, args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({ serviceWorkers: "block", viewport: { width: 390, height: 844 } });
  let enabled = true, sandboxCheckout = false;
  const id = "staybk_1234567890abcdef1234";
  const stayQuote = { startsAt: 1900000000000, endsAt: 1900010800000, lines: [{ label: "3 hours", amountUgx: 45000 }], totalUgx: 45000 };
  const testUser = { id: "stay-test-guest", role: "customer", name: "Test Guest", emailVerifiedAt: "2025-01-01" };
  const calls = [];
  const booking = "sb_1234567890abcdef1234";
  let balance = 5000, paid = 0;
  await page.route("**/v1/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const cors = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "GET,POST,OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    calls.push(path);
    if (path === "/v1/wallet") return route.fulfill({ json: {balance}, headers: cors });
    if (path === "/v1/payments/options") return route.fulfill({ json: {card: {available:true}}, headers: cors });
    if (path === "/v1/spaces/checkout/" + booking) {
      if (request.method() === "POST") {
        assert.deepEqual(request.postDataJSON(), {item:"initial", amount:45000});
        paid++;
        return route.fulfill({json:{ok:true},headers:cors});
      }
      return route.fulfill({json:{title:"Office", cluster:"offices", amount:45000,deposit:0,fee:1000},headers:cors});
    }
    const list = path === "/v1/stay/listings";
    const quote = path.endsWith("/quote");
    const capabilities = path === "/v1/stay/checkout-capabilities";
    const create = path === `/v1/stay/listings/${sample.id}/checkout`;
    const checkout = path === `/v1/stay/checkout/${id}`;
    if (create) {
      const input = request.postDataJSON();
      assert.equal(input.acceptedAmountUgx, 45000);
      assert.equal(input.selection.hours, 3);
      assert.match(input.requestKey, /^[a-f0-9-]{36}$/i);
    }
    if (quote) {
      const picked = request.postDataJSON();
      assert.equal(picked.mode, "hourly");
      assert.equal(picked.time, "12:30");
      assert.equal(picked.hours, 3);
    }
    const data = path === "/v1/guest/config" ? { browsingEnabled: true, enabled: false } : path === "/v1/settings" ? { settings: { stay: { catalogueEnabled: enabled, hostFeeBps: 700 } } } :
      list ? { listings: [sample] } :
      quote ? { quote: stayQuote } :
      capabilities ? { checkoutReviewEnabled: sandboxCheckout } :
      checkout && request.method() === "DELETE" ? { ok: true } :
      create || checkout ? { checkout: { kind: "stay", id, title: sample.title, quote: stayQuote, currency: "UGX", holdUntil: Date.now() + 600_000, status: "held", paymentAvailable: false } } :
      path === "/v1/auth/me" ? { user: testUser } : {};
    await route.fulfill({ status: list || quote || capabilities || create || checkout || path === "/v1/settings" || path === "/v1/guest/config" || path === "/v1/auth/me" ? 200 : 404, json: data, headers: cors });
  });
  await page.goto(`${base}/spaces`, { waitUntil: "domcontentloaded" });
  await page.getByRole("link", { name: "Stay", exact: true }).first().click();
  await page.getByRole("heading", { name: "Stay", exact: true }).waitFor();
  await page.getByRole("button", { name: /Lake Studio/ }).click();
  await page.getByRole("button", { name: "By the hour" }).click();
  await pickHourlyArrival(page);
  await page.getByRole("button", { name: "Check availability and price" }).click();
  await page.getByRole("heading", { name: "Price estimate" }).waitFor();
  await page.getByText("No reservation was made and no payment was taken.").waitFor();
  assert.equal(await page.getByText(/45,000/).count(), 2);
  assert.equal(calls.some(path => path.includes("/fund") || path.includes("/payments/")), false);
  await page.getByRole("button", { name: "All stays", exact: true }).click();
  await page.getByRole("button", { name: "Host a stay" }).click();
  await page.getByRole("link", { name: "Sign in to list a stay" }).waitFor();
  enabled = false;
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "Coming soon" }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Host a stay" }).count(), 0);
  enabled = true;
  sandboxCheckout = true;
  await page.evaluate(u => {
    localStorage.setItem("peebee_customer_token", "stay-smoke-test");
    localStorage.setItem("peebee_customer_user", JSON.stringify(u));
  }, testUser);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /Lake Studio/ }).click();
  await page.getByRole("button", { name: "By the hour" }).click();
  await pickHourlyArrival(page);
  await page.getByRole("button", { name: "Check availability and price" }).click();
  await page.getByRole("button", { name: "Continue to checkout review" }).click();
  await page.getByRole("heading", { name: "Payment", exact: true }).waitFor();
  await page.getByText(/Payment is not enabled and the booking is not confirmed/).waitFor();
  assert.match(page.url(), /\/orders\/staybk_[0-9a-f]+\/pay$/);
  await page.getByRole("button", { name: "Release hold and return to Stay" }).click();
  await page.getByRole("heading", { name: "Stay", exact: true }).waitFor();
  assert.equal(calls.some(path => /^\/v1\/orders\/staybk_|\/fund$|\/payments\//.test(path)), false);
  const payment = base + "/orders/" + booking + "/pay";
  await page.goto(payment, {waitUntil:"domcontentloaded"});
  await page.getByText("Card", {exact:true}).click();
  await page.getByRole("button", {name:"Continue to wallet"}).click();
  await page.waitForURL("**/wallet?**");
  assert.equal(new URL(page.url()).searchParams.get("amount"),"40000");
  assert.equal(new URL(page.url()).searchParams.get("method"),"card");
  assert.equal(paid,0);
  balance = 45000;
  await page.goto(payment, {waitUntil:"domcontentloaded"});
  await page.getByRole("button", {name:/Pay .*45,000/}).click();
  await page.waitForURL("**/spaces/offices?bookings=1");
  assert.equal(paid,1);
  console.log("Spaces checkout passed mocked card shortfall and wallet payment.");
  console.log("Stay sandbox checkout: typed Stay entry to shared Payment screen, hold release, no order funding or payment calls.");
  console.log("Stay mobile browser: navigation, hourly quote, host sign-in, feature off, no payment calls.");
} finally {
  await browser.close();
}
