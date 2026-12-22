import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { createRequire } from "node:module";

const { chromium } = createRequire(new URL("../../customer/package.json", import.meta.url))("playwright");
const origin = process.env.CIRCLES_ADMIN_ORIGIN ?? "http://localhost:3003";
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
});
// Disposable key only. Every API call is intercepted; no credentials reach a real backend.
const { privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { format: "pem", type: "pkcs8" },
  publicKeyEncoding: { format: "pem", type: "spki" },
});

try {
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    const context = await browser.newContext({ viewport, serviceWorkers: "block", colorScheme: "dark" });
    await context.addInitScript(() => {
      localStorage.setItem("peebee_admin_token", "circles-upload-fixture");
      localStorage.setItem("peebee_admin_user", JSON.stringify({ id: "fixture", name: "Fixture Admin", role: "admin", adminRole: "super_admin" }));
      const read = File.prototype.text;
      File.prototype.text = function () {
        if (this.name === "unreadable.pk") return Promise.reject(new Error("Fixture read failure"));
        if (this.name === "slow.pk") return new Promise(resolve => { window.finishSlowKeyRead = () => read.call(this).then(resolve); });
        return read.call(this);
      };
    });
    let config = { enabled: false, jitsiDomain: "8x8.vc", jitsiAppId: "fixture-app", jitsiKeyId: "fixture-key" };
    let hasPrivateKey = false;
    const writes = [];
    await context.route("**/*", async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === origin && !url.pathname.startsWith("/v1/") && request.method() === "GET") return route.continue();
      if (!url.pathname.startsWith("/v1/")) return route.abort();
      const headers = { "access-control-allow-origin": origin, "access-control-allow-methods": "GET, PUT, OPTIONS", "access-control-allow-headers": "authorization, content-type" };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      if (url.pathname === "/v1/admin/clarion/circle-meetings/config") {
        if (request.method() === "PUT") {
          const { jitsiPrivateKey, ...patch } = request.postDataJSON();
          writes.push({ hasKey: Boolean(jitsiPrivateKey), enabled: patch.enabled });
          config = patch;
          if (jitsiPrivateKey !== undefined) hasPrivateKey = jitsiPrivateKey !== null;
        }
        return route.fulfill({ headers, json: { config, schemaReady: true,
          readiness: { provider: "jitsi_jaas", domain: "8x8.vc", hasAppId: true, hasKeyId: true, hasPrivateKey, privateKeyValid: hasPrivateKey, privateKeySource: hasPrivateKey ? "admin" : "none", credentialsConfigured: hasPrivateKey, audioReady: hasPrivateKey, providerConnectivity: "unverified", pushReady: false, missing: [] },
          stats: { circles: 0, scheduledMeetings: 0, activeMeetings: 0, remindersDispatched: 0, remindersFailed: 0 } } });
      }
      return route.fulfill({ headers, json: { ready: true, waiting: 0, mine: 0, agentsOnline: 0, newestWaitingAt: null, settings: {}, threads: [], notifications: [], alerts: [] } });
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(`${origin}/settings/clarion/circles-meetings`);
    await page.getByRole("heading", { name: "Circles 8x8 JaaS Credentials", exact: true }).waitFor();
    const choose = page.getByText(/^(?:Choose|Upload)(?: replacement)? \.pk file$/);
    const assertShell = async () => {
      // Regression: the old sr-only label input scrolls this overflow-hidden fixed
      // shell hundreds of pixels, leaving only the black body visible behind the OS picker.
      if (viewport.width >= 1024) assert.equal(await page.locator(".desktop-frame").evaluate(el => el.scrollTop), 0, "Opening the picker must not scroll the desktop shell out of view");
      assert.equal(errors.length, 0, "No client rendering errors");
    };
    const pick = async file => {
      const opening = page.waitForEvent("filechooser");
      await choose.click();
      const chooser = await opening;
      await assertShell();
      await chooser.setFiles(file);
      await assertShell();
    };
    const draft = page.locator("#circles-private-key");
    const save = page.getByRole("button", { name: "Save settings", exact: true });
    await pick([]); // Cancel: page and original settings stay usable.
    assert.equal(await draft.inputValue(), "");
    assert.equal(writes.length, 0);
    await pick({ name: "disposable.pk", mimeType: "application/octet-stream", buffer: Buffer.from(privateKey) });
    await page.getByRole("status").filter({ hasText: "Selected: disposable.pk." }).waitFor();
    assert.ok((await draft.inputValue()) === privateKey.trim(), "Only the selected fixture key is queued");
    assert.equal(writes.length, 0, "Choosing a key must not save or enable meetings");
    for (const [selector, invalid, message, valid] of [
      ["#jitsi-domain", "", "placeholder is not a saved value", "8x8.vc"],
      ["#jitsi-domain", "https://8x8.vc", "without https:// or a path", "8x8.vc"],
      ["#jitsi-app-id", "", "Enter the dedicated Circles JaaS App ID", "fixture-app"],
      ["#jitsi-key-id", "other-app/key", "must start with the Circles App ID", "fixture-key"],
    ]) {
      await page.locator(selector).fill(invalid);
      await save.click();
      await page.getByText(message, { exact: false }).first().waitFor();
      assert.equal(writes.length, 0, "Invalid identity must not submit the private key");
      assert.ok((await draft.inputValue()) === privateKey.trim(), "Correcting public fields preserves the unsaved key");
      await assertShell();
      await page.locator(selector).fill(valid);
    }
    await save.click();
    await page.getByText("Local signing configured (8x8.vc)", { exact: true }).waitFor();
    assert.equal(await draft.inputValue(), "");
    assert.equal(await page.getByText(/Selected: disposable.pk\./).count(), 0);
    assert.deepEqual(writes, [{ hasKey: true, enabled: false }]);
    // Read failures, empty files and rejected replacements never retain an older draft.
    for (const file of [
      { name: "unreadable.pk", buffer: Buffer.from("fixture") },
      { name: "empty.pk", buffer: Buffer.from(" \n") },
      { name: "oversized.pk", buffer: Buffer.alloc(16001) },
    ]) {
      await pick({ ...file, mimeType: "application/octet-stream" });
      await page.getByText(/Could not read the private key file|selected private key file is empty|Private key files must be at most/).first().waitFor();
      assert.equal(await draft.inputValue(), "");
      await assertShell();
    }
    await pick({ name: "slow.pk", mimeType: "application/octet-stream", buffer: Buffer.from(privateKey) });
    await page.getByText("Reading private key file…", { exact: true }).waitFor();
    assert.ok(await save.isDisabled());
    await draft.fill("manual fixture replaces pending file");
    await page.evaluate(() => window.finishSlowKeyRead());
    assert.equal(await draft.inputValue(), "manual fixture replaces pending file", "A late file read must not overwrite newer input");
    assert.equal(writes.length, 1);
    await assertShell();
    await context.close();
    console.log(`PASS Circles file picker ${viewport.width}px: shell stays visible, cancel/select/save, filename, read failures and stale-read protection`);
  }
} finally {
  await browser.close();
}
