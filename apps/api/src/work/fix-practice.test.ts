import assert from "node:assert/strict";
import test from "node:test";
import { practiceWalletBalance, PRACTICE_WALLET_START_UGX } from "../../../../packages/shared/src/practice-wallet.js";
import { practiceWorkRequest } from "../../../../packages/shared/src/practice-work.js";

test("Practice Fix reviews upfront costs, spends and refunds each simulated hold once", async (t) => {
  const store = new Map<string, string>();
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    localStorage: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) },
  } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "window", original);
    else Reflect.deleteProperty(globalThis, "window");
  });
  const post = (path: string, data: object) => practiceWorkRequest(path, "POST", data, new URLSearchParams());
  const start = PRACTICE_WALLET_START_UGX;
  const options = { tradeId: "plumbing", idempotencyKey: "practice-fix-review-test", calloutGuarantee: true, urgentBonusUgx: 10_000, boostTier: "priority" };
  const open = (expectedUpfront?: object) => post("/v1/work/fix/jobs", { ...options, expectedUpfront });
  const stale = await open();
  assert.equal(stale.status, 409);
  assert.equal(practiceWalletBalance(), start);
  const { upfront } = await stale.json();
  const created = await open(upfront);
  assert.equal(created.status, 201);
  const { job } = await created.json();
  assert.equal(job.heldUgx, upfront.inspectionUgx + upfront.expressUgx);
  assert.equal(practiceWalletBalance(), start - job.heldUgx - upfront.spotlightUgx);
  assert.equal((await (await open(upfront)).json()).job.id, job.id);
  assert.equal(practiceWalletBalance(), start - job.heldUgx - upfront.spotlightUgx);
  const offer = job.offers[0], base = `/v1/work/jobs/${job.id}`;
  const pick = (version: number) => post(`${base}/offers/${offer.id}/select`, { priceUgx: offer.priceUgx, version });
  assert.equal((await pick(0)).status, 409);
  assert.equal(practiceWalletBalance(), start - job.heldUgx - upfront.spotlightUgx);
  const selected = (await (await pick(offer.version)).json()).job;
  assert.equal(practiceWalletBalance(), start - selected.heldUgx - upfront.spotlightUgx);
  assert.equal((await (await pick(offer.version)).json()).repeated, true);
  assert.equal(practiceWalletBalance(), start - selected.heldUgx - upfront.spotlightUgx);
  assert.equal((await (await post(`${base}/cancel`, {})).json()).job.heldUgx, 0);
  assert.equal((await (await post(`${base}/cancel`, {})).json()).repeated, true);
  assert.equal(practiceWalletBalance(), start - upfront.spotlightUgx);
});
