import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

// Render the actual component in an isolated browser, with locally mocked freight records and actions.
const require = createRequire(new URL("../../api/node_modules/tsx/package.json", import.meta.url));
const { build } = require("esbuild");
const { outputFiles } = await build({
  stdin: {
    contents: `import React from 'react'; import { createRoot } from 'react-dom/client';
      import { flushSync } from 'react-dom'; import { MoveFreightHandover } from './components/ride/MoveFreightHandover';
      const root = createRoot(document.getElementById('root'));
      window.renderFreight = (orderStage) => flushSync(() => root.render(<MoveFreightHandover orderId="move-1" assigned paymentConfirmed orderStage={orderStage} onChanged={() => {window.changed += 1}} />));`,
    loader: "tsx", resolveDir: fileURLToPath(new URL("..", import.meta.url)),
  },
  bundle: true, write: false, platform: "browser", jsx: "automatic",
  plugins: [{ name: "mock-freight-api", setup(b) {
    b.onResolve({ filter: /^\.\.\/\.\.\/lib\/api$/ }, () => ({ path: "freight-api", namespace: "fixture" }));
    b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: "export const api = window.freightApi; export const errorMessage = e => String(e?.message ?? e);" }));
  } }],
});
const executablePath = process.env.PLAYWRIGHT_EXECUTABLE_PATH ?? (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);
const browser = await chromium.launch({ executablePath });
try {
  const page = await browser.newPage();
  await page.route("**/*", (route) => route.abort());
  await page.setContent('<div id="root"></div>');
  await page.evaluate(() => {
    const stamp = "2026-12-27T10:00:00Z";
    window.changed = 0;
    window.calls = [];
    window.freight = {
      role: "customer", orderStage: "Arrived",
      move: { order_id: "move-1", freight_stage: "driver_at_collection", driver_arrived_collection_at: stamp, custody_active: 0, restricted_review_required: 0 },
      manifest: { loadPreset: "Few boxes", items: [{ name: "Furniture carton", quantity: 2 }], packageCount: 2, estimatedWeightKg: 90 },
      claims: [], revisions: [], evidence: [], events: [],
    };
    window.freightApi = {
      getMoveBooking: async () => structuredClone(window.freight),
      moveConfirmManifest: async () => {
        window.calls.push("manifest"); window.freight.move.manifest_sender_agreed_at = stamp; return { ok: true };
      },
      moveConfirmLoading: async () => {
        window.calls.push("loading"); window.freight.move.loading_sender_confirmed_at = stamp; return { ok: true };
      },
      moveConfirmUnloading: async (_id, input) => {
        window.calls.push(input); window.freight.move.unloading_recipient_confirmed_at = stamp;
        window.freight.move.freight_stage = "exception_hold"; window.freight.claims.push({ id: "mock-issue" }); return { ok: true };
      },
    };
  });
  await page.addScriptTag({ content: outputFiles[0].text });
  await page.evaluate(() => window.renderFreight("Arrived"));
  await page.getByText("Furniture carton").waitFor();
  const manifestButton = page.getByRole("button", { name: "Confirm inspected manifest" });
  assert.equal(await manifestButton.isEnabled(), false);
  await page.getByLabel("I have inspected the actual cargo at collection and the listed manifest is accurate.").check();
  await manifestButton.click();
  await page.getByText("Furniture carton").waitFor();
  assert.equal(await page.getByRole("button", { name: "Confirm cargo loaded" }).count(), 0, "sender agreement alone does not expose loading confirmation");
  assert.deepEqual(await page.evaluate(() => window.calls), ["manifest"]);

  await page.evaluate(() => {
    const stamp = "2026-12-27T10:01:00Z";
    Object.assign(window.freight.move, { freight_stage: "manifest_agreed", manifest_driver_agreed_at: stamp, manifest_locked_at: stamp });
  });
  await page.getByRole("button", { name: "Refresh status" }).click();
  await page.getByText("Manifest locked after sender and driver agreement.").waitFor();
  await page.getByLabel("The listed cargo has now been loaded, and I confirm the physical handover to the assigned driver.").check();
  await page.getByRole("button", { name: "Confirm cargo loaded" }).click();
  await page.getByText("Furniture carton").waitFor();
  assert.deepEqual(await page.evaluate(() => window.calls), ["manifest", "loading"]);
  assert.equal(await page.getByRole("button", { name: "Confirm unloading" }).count(), 0);

  await page.evaluate(() => {
    const stamp = "2026-12-27T10:30:00Z";
    Object.assign(window.freight.move, { freight_stage: "arrived_destination", loading_driver_confirmed_at: stamp, custody_active: 1, arrived_destination_at: stamp });
    window.freight.orderStage = "PickedUp";
    window.renderFreight("PickedUp");
  });
  await page.getByLabel("Condition of delivered cargo").selectOption("partial");
  const issueButton = page.getByRole("button", { name: "Report delivery issue" });
  assert.equal(await issueButton.isEnabled(), false);
  await page.getByLabel("Condition note (required)").fill("One carton missing");
  await page.getByLabel("The actual cargo condition is accurately recorded above.").check();
  await issueButton.click();
  await page.getByText("1 freight issue report recorded.", { exact: false }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.calls), ["manifest", "loading", { condition: "partial", conditionNote: "One carton missing" }]);
  assert.match(await page.getByRole("status").allTextContents().then((s) => s.join(" ")), /Recorded in driver custody/);
  assert.doesNotMatch(await page.locator("#root").innerText(), /Released after both unloading confirmations/);
  console.log("PASS: mocked customer manifest, loading, and partial-delivery condition review; custody remains recorded rather than falsely released");
} finally { await browser.close(); }
