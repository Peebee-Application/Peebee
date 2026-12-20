// Start the Provider development server on port 3014, then run node --test apps/provider/gateway/onboarding.browser.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { chromium } = createRequire(new URL("../../customer/package.json", import.meta.url))("playwright");
test("Provider onboarding and isolated practice across all services", async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH });
  try {
    const p = await browser.newPage({ viewport: { width: 320, height: 850 }, serviceWorkers: "block" });
    const user = { id: "test", name: "Test Owner", emailVerifiedAt: "2025-10-12", role: "customer" };
    const keys = ["pharmacy", "merchant", "food", "rider", "work", "learn", "car", "gas", "studio"];
    const enabled = Object.fromEntries(keys.map((x) => [x, true]));
    let submitted = false;
    const stores = [{ id: "one", name: "Community Pharmacy", store: "active", business: "active" }];
    const directory = {
      providerEnabled: true,
      enabled,
      practiceServices: { ...enabled },
      discovery: {},
      accounts: [{ type: "merchant", membership: "owner", id: "m", status: "active", name: "Sample store" }],
    };
    let writes = 0;
    let holdApproval;
    await p.addInitScript(() => localStorage.setItem("peebee_provider_token", "test"));
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.route("**/*", async (r) => {
      const u = new URL(r.request().url());
      if (u.origin === "http://localhost:3014" && !u.pathname.startsWith("/v1/")) return r.continue();
      if (!u.pathname.startsWith("/v1/")) return r.abort();
      if (r.request().method() === "POST") {
        writes++;
        if (u.pathname === "/v1/pharmacy/applications") {
          assert.ok(r.request().postDataBuffer().includes("DEMO0001"));
          submitted = true;
          stores[0].review = "pending";
        }
      }
      if (u.pathname === "/v1/providers/accounts" && holdApproval) await holdApproval(r);
      const json = {
        "/v1/auth/me": { user },
        "/v1/providers/accounts": directory,
        "/v1/pharmacy/applications": { stores },
      }[u.pathname] || { ok: true };
      return r.fulfill({
        json,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-headers": "*",
          "access-control-allow-methods": "*",
        },
      });
    });
    p.setDefaultTimeout(35000);
    const button = (name) => p.getByRole("button", { name, exact: true });
    try {
      for (const key of keys) {
        await p.goto("http://localhost:3014/onboarding?service=" + key, {
          timeout: 180000,
          waitUntil: "domcontentloaded",
        });
        await button("Try practice workspace").waitFor();
        if (key === "pharmacy") {
          await p.locator("input[name=licenceNumber]").waitFor();

          await p.fill("input[name=licenceNumber]", "DEMO0001");
          await p.setInputFiles("input[type=file]", {
            name: "example.png",
            mimeType: "image/png",
            buffer: Buffer.from("test fixture"),
          });
          await button("Submit licence for review").click();
          await p.getByText(/Licence submitted/).waitFor();
          assert.ok(submitted);
          stores[0].review = "returned";
          stores[0].feedback = "Clearer photo needed";
          await button("Refresh approval status").click();
          await p.getByText(/Clearer photo needed/).waitFor();
        }
        await button("Try practice workspace").click();
        const scope = p.locator('[aria-label="Practice workspace"]');
        await scope.locator("button.pv-button--ink").click();
        await scope.getByRole("status").waitFor();

        await scope.getByRole("button", { name: "Wallet" }).click();
        await scope.getByText("Sample wallet").waitFor();
        await button("Reset").click();
        await scope.locator("button.pv-button--ink").waitFor();
        await button("Exit practice").click();
        await button("Try practice workspace").waitFor();
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 320, key);
      }
      assert.equal(writes, 1);
      assert.deepEqual(errors, []);
      directory.practiceServices.studio = false;
      await p.reload({ waitUntil: "domcontentloaded" });
      await p.getByText("Set up a creator channel", { exact: true }).waitFor();
      assert.equal(await button("Try practice workspace").count(), 0);

      // Completing the previous service’s refresh must not overwrite current navigation.
      await p.goto("http://localhost:3014/onboarding", { waitUntil: "domcontentloaded" });
      const serviceRow = (name) => p.getByRole("button").filter({ has: p.getByText(name, { exact: true }) });
      const food = serviceRow("Food provider");
      const car = serviceRow("Car provider");
      await food.click();
      let requestStarted, releaseRequest;
      const requested = new Promise(resolve => { requestStarted = resolve; });
      const held = new Promise(resolve => { releaseRequest = resolve; });
      holdApproval = async route => {
        if (route.request().method() !== "GET") return;
        holdApproval = undefined;
        requestStarted();
        await held;
      };
      try {
        await button("Refresh approval status").click();
        await Promise.race([requested, p.waitForRequest(() => false, { timeout: 10000 })]);
        await p.goBack();
        await car.click();
      } finally {
        releaseRequest();
      }
      await p.getByText(/Status checked at/).waitFor();
      assert.match(p.url(), /service=car$/);
      assert.equal(await p.locator("#setup-title").innerText(), "Car provider");
    } catch (e) {
      console.log((await p.locator("body").innerText()).slice(0, 550));
      throw e;
    }
  } finally {
    await browser.close();
  }
});
