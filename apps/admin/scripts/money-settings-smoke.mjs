import assert from "node:assert/strict";
import { createRequire } from "node:module";

// Reuse the browser version installed for the workspace's Customer smoke tests.
const { chromium } = createRequire(new URL("../../customer/package.json", import.meta.url))("playwright");
const origin = "http://127.0.0.1:3112";
const browser = await chromium.launch();
const settings = {
  platformEnvironment: "sandbox",
  paymentsActiveProviders: ["mtn"],
  paymentsPendingTimeoutMinutes: 37,
  paymentsLateWatchHours: 48,
  walletUnverifiedCap: 456789,
  walletVerifiedCap: 890123,
  walletMaxTopup: 200000,
  riderMinimumBalanceEnabled: true,
  riderMinimumBalanceAmount: 7654,
  merchantPaymentsEnabled: false,
};
const apiResponses = {
  "/v1/admin/integrations": { integrations: { mobileMoney: { providers: [] } } },
  "/v1/admin/merchant-custody": { approvals: [] },
  "/v1/admin/merchant-settlement-accounts": { settlementAccounts: [] },
  "/v1/admin/merchant-reconciliation": { merchants: [], reconciled: true, withdrawalsFrozen: false, providerOperations: [] },
  "/v1/admin/merchants": { merchants: [] },
};

try {
  for (const screen of ["payments", "customer-wallet", "rider-wallet", "merchant-payments"]) {
    const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1100, height: 850 } });
    await context.addInitScript(() => {
      localStorage.setItem("peebee_admin_token", "local-money-test");
      localStorage.setItem("peebee_admin_user", JSON.stringify({
        id: "test-admin", role: "admin", adminRole: "super_admin", name: "Fixture Admin",
      }));
    });
    let failedRead = true;
    let enabled = false;
    const writes = [];
    const errors = [];
    await context.route("**/*", async route => {
      const url = new URL(route.request().url());
      const method = route.request().method();
      if (url.origin === origin && !url.pathname.startsWith("/v1/") && method === "GET") return route.continue();
      if (!url.pathname.startsWith("/v1/")) return route.abort();
      const headers = {
        "access-control-allow-origin": origin,
        "access-control-allow-methods": "GET, POST, OPTIONS",
        "access-control-allow-headers": "authorization, content-type",
      };
      if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
      if (method !== "GET") writes.push({ method, path: url.pathname, body: route.request().postDataJSON() });
      if (method === "POST" && url.pathname === "/v1/admin/merchant-payments/activation") {
        enabled = route.request().postDataJSON().enabled;
        failedRead = true;
        return route.fulfill({ headers, json: { enabled, environment: "sandbox" } });
      }
      if (url.pathname === "/v1/settings" && method === "GET") {
        return failedRead
          ? route.fulfill({ status: 503, headers, json: { message: "Fixture settings unavailable" } })
          : route.fulfill({ headers, json: { settings: { ...settings, merchantPaymentsEnabled: enabled } } });
      }
      const fixture = apiResponses[url.pathname];
      if (method === "GET" && fixture) return route.fulfill({ headers, json: fixture });
      return route.fulfill({ status: 404, headers, json: { message: "No fixture for this request" } });
    });
    const page = await context.newPage();
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(`${origin}/settings/${screen}`);
    const panel = page.locator(".admin-page");
    const retry = panel.getByRole("button", { name: "Try again", exact: true });
    const save = panel.getByRole("button", { name: "Save settings", exact: true });
    const activation = panel.getByRole("button", { name: /^(Enabled|Disabled)$/ });
    await retry.waitFor();
    await panel.getByRole("alert").waitFor();
    assert.equal(await panel.locator("input, select, textarea, [role=switch]").count(), 0, screen);
    assert.equal(await save.count(), 0, screen);
    assert.equal(await activation.count(), 0, screen);
    assert.deepEqual(writes, [], screen);
    failedRead = false;
    await retry.click();
    await retry.waitFor({ state: "hidden" });

    if (screen === "merchant-payments") {
      await panel.getByRole("button", { name: "Disabled", exact: true }).click();
      await retry.waitFor();
      await panel.getByRole("alert").filter({ hasText: /The action finished/ }).waitFor();
      assert.equal(await activation.count(), 0);
      assert.equal(await panel.locator("input, select, textarea, [role=switch]").count(), 0);
      failedRead = false;
      await retry.click();
      await panel.getByRole("button", { name: "Enabled", exact: true }).waitFor();
      assert.deepEqual(writes, [{
        method: "POST", path: "/v1/admin/merchant-payments/activation", body: { enabled: true },
      }]);
    } else {
      await save.waitFor();
      const [label, value] = {
        payments: ["Minutes before a pending payment fails", "37"],
        "customer-wallet": ["Unverified cap (UGX)", "456789"],
        "rider-wallet": ["Minimum balance (UGX)", "7654"],
      }[screen];
      assert.equal(await panel.getByLabel(label, { exact: true }).inputValue(), value);
      assert.deepEqual(writes, []);
    }
    assert.deepEqual(errors, [], screen);
    await context.close();
    console.log(`PASS ${screen}`);
  }
} finally {
  await browser.close();
}
