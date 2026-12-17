import { chromium } from "playwright";
import assert from "node:assert/strict";
const base = process.env.SPACES_SMOKE_URL || "http://127.0.0.1:3018";
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.STAY_CHROMIUM,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    page.setDefaultTimeout(90000);
    const errors = [];
    const seen = new Set();
    page.on("pageerror", (err) => errors.push(err.message));
    await page.route("**/v1/**", async (route) => {
      const url = new URL(route.request().url()),
        p = url.pathname,
        cluster = url.searchParams.get("cluster");
      if (p === "/v1/spaces") seen.add(cluster);
      const json =
        p === "/v1/settings"
          ? {
              settings: {
                spaces: { enabled: true },
                stay: { catalogueEnabled: true },
              },
            }
          : p === "/v1/guest/config"
            ? { browsingEnabled: true, enabled: false }
            : p === "/v1/spaces"
              ? [
                  {
                    id: "s1",
                    cluster,
                    data: {
                      title: "Verified " + cluster,
                      zone: "Kololo",
                      district: "Kampala",
                      public_radius_meters: "500",
                      rate: "50000",
                      pricing_currency: "UGX",
                      unit: "month",
                      photos: "Entrance:identity_a",
                    },
                  },
                ]
              : {};
      await route.fulfill({
        status: Array.isArray(json) || Object.keys(json).length ? 200 : 404,
        json,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-headers": "*",
          "access-control-allow-methods": "GET,POST,OPTIONS",
        },
      });
    });
    await page.addInitScript(() => localStorage.setItem("spaces.low", "yes"));
    await page.goto(base + "/spaces", { waitUntil: "domcontentloaded" });
    await page
      .getByRole("link", { name: "Homes", exact: true })
      .first()
      .waitFor();
    assert.equal(await page.getByText("For Sale", { exact: true }).count(), 0);
    for (const cluster of ["homes", "offices", "storage"]) {
      await page.goto(base + "/spaces/" + cluster, {
        waitUntil: "domcontentloaded",
      });
      await page
        .getByRole("heading", { name: "Verified " + cluster })
        .waitFor();
      await page.getByText("Details and availability").click();
      await page.getByText("Sign in to request").waitFor();
      await page.getByRole("button", { name: "Open search spaces" }).click();
      await page
        .getByPlaceholder("Search neighbourhood or amenity")
        .fill("zzz");
      await page.getByText("No verified spaces match your search.").waitFor();
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      assert(seen.has(cluster));
      console.log(cluster, "ok");
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
