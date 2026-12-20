import assert from "node:assert/strict";
import test from "node:test";
import { practiceWalletBalance, PRACTICE_WALLET_START_UGX } from "@peebee/shared/practice-wallet";
import { practiceWorkRequest } from "@peebee/shared/practice-work";
import {
  answersReady,
  dayId,
  fixDays,
  fixScheduledLabel,
  fixSlotById,
  fixTimeBand,
  placeReady,
  whenReady,
} from "./fix-flow";

test("fix draft: slot ids resolve to local times, bands, and <=80-char en-UG labels", () => {
  const day = dayId(new Date(2026, 11, 3, 22, 15));
  assert.equal(day, "2026-12-03");
  const slot = fixSlotById("2026-12-03T14:00");
  assert.ok(slot);
  assert.equal(slot.hour, 14);
  assert.equal(fixTimeBand(slot), "afternoon");
  assert.equal(fixTimeBand(null), "asap");
  const label = fixScheduledLabel(slot.startsAt);
  assert.ok(label.length <= 80);
  assert.match(label, /14:00/);
  assert.equal(fixSlotById("bad"), null);
});

test("fix draft: days respect maxAdvanceDays cap and questions/pin/lead-time are enforced", () => {
  const now = new Date("2026-12-03T09:00:00");
  assert.equal(fixDays(now, 30).length, 6);
  assert.equal(fixDays(now, 2).length, 3);
  assert.equal(fixDays(now, 0).length, 1);

  assert.equal(answersReady(["q1", "q2"], { q1: "leak" }), false);
  assert.equal(answersReady(["q1", "q2"], { q1: "leak", q2: "kitchen" }), true);
  assert.equal(placeReady({ address: "Kisaasi", lat: 0.3, lng: 32.5 }), true);
  assert.equal(placeReady({ address: "Kisaasi", lat: null, lng: null }), false);

  assert.equal(whenReady({ when: "asap", slotId: null }, now, 30, 30), true);
  assert.equal(whenReady({ when: "later", slotId: null }, now, 30, 30), false);
  // 9:00 is now -> fails 30m lead
  assert.equal(whenReady({ when: "later", slotId: "2026-12-03T09:00" }, now, 30, 30), false);
  // 10:00 is 60m ahead -> passes 30m lead, fails 60m lead
  assert.equal(whenReady({ when: "later", slotId: "2026-12-03T10:00" }, now, 30, 30), true);
  assert.equal(whenReady({ when: "later", slotId: "2026-12-03T10:00" }, now, 60, 30), false);
  // Beyond maxAdvanceDays -> rejected
  assert.equal(whenReady({ when: "later", slotId: "2026-12-10T10:00" }, now, 30, 3), false);
  assert.equal(whenReady({ when: "later", slotId: "2026-12-05T10:00" }, now, 30, 3), true);
});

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
