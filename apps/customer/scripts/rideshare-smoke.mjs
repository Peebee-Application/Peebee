// Run Customer on :3000 and Partners on :3006 with NEXT_PUBLIC_API_URL=http://localhost:3006 for same-origin fixtures.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || "/usr/bin/chromium" });
try {
  for (const width of [390, 1366]) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, serviceWorkers: "block" });
    page.setDefaultTimeout(90000);
    const errors = [];
    page.on("pageerror", e => { console.log(e.message); errors.push(e.message); });
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (!["http://localhost:3000", "http://localhost:3006"].includes(url.origin) || url.pathname.startsWith("/v1/")) return route.abort();
      return route.continue();
    });
    await page.goto("http://localhost:3000/carpool?practice=ui");
    const destination = page.getByPlaceholder("Filter nearby trips by destination");
    await page.getByText(/City centre/).first().waitFor();
    await destination.fill("Missing destination");
    await page.getByText("No available trips nearby yet").waitFor();
    await destination.fill("city centre");
    await page.locator('[aria-label^="Seats for"]').first().click();
    await page.getByText("2 seats", { exact: true }).first().click();
    await page.getByRole("button", { name: /Book .*12,000/ }).first().click();
    await page.getByText(/2 seats × UGX 6,000/).waitFor();
    await page.locator('[aria-label^="Slide to confirm"]').first().press("Enter");
    await page.getByText("Ride booked", { exact: true }).waitFor();
    await page.getByText(/Paid · Meet your driver/).waitFor();
    assert.doesNotMatch(await page.locator("body").innerText(), /Pay now/i);
    console.log(width, "customer paid and boarding shown");
    await page.addInitScript(() => {
      if (location.port !== "3006") return;
      localStorage.setItem("peebee_partner_token", "synthetic");
      localStorage.setItem("peebee_partner_user", JSON.stringify({ id: "test", name: "Host", role: "customer" }));
    });
    await page.route("**/v1/**", route => {
      const path = new URL(route.request().url()).pathname;
      const fixtures = {
        "/v1/car/me": { driverStatus: "approved", ownerStatus: "none", assignedVehicles: [], online: false },
        "/v1/car/config": { carpool: { maxRepeatWeeks: 2 } },
        "/v1/car/carpool/my-trips": { trips: [{
          id: "fixture", origin_label: "Entebbe", dest_label: "Kampala", depart_at: "2030-04-01T05:00:00Z",
          seats_taken: 2, seats_total: 3, seat_price: 6000, status: "departed",
          passengers: ["Settled", "Boarded"].map((booking_status, i) => ({
            order_id: "test" + i, name: "Fixture " + i, stage: i ? "PickedUp" : "Settle", seats: 1, booking_status,
            pickup_address: "Entebbe", destination_address: "Kampala", estimated_total: 6000,
          })),
        }] },
      };
      return route.fulfill({ json: fixtures[path] ?? {} });
    });
    await page.goto("http://localhost:3006/trips");
    await page.getByText(/1 seat · Boarded/).waitFor();
    await page.getByText(/1 seat · Settled/).waitFor();
    assert.ok(await page.getByRole("button", { name: "Trip finished" }).isDisabled());
    assert.deepEqual(errors, []);
    console.log(width, "partner manifest and completion guard");
    await page.close();
  }
} finally {
  await browser.close();
}
