import assert from "node:assert/strict";
import { test } from "node:test";
import { dealRentCalendar } from "./deal-calendar.js";
import type { DealTerms } from "./service.js";

const day: DealTerms = { feeType: "rent", ownerSharePercent: null, rentAmount: 10000, rentPeriod: "day" };
const week: DealTerms = { ...day, rentAmount: 70000, rentPeriod: "week" };
const start = new Date("2026-12-10T10:00:00Z");

test("started-day calendar shows full first assessment and the next period boundary", () => {
  assert.deepEqual(dealRentCalendar(day, start, 10000, start), {
    startedAt: "2026-12-10T10:00:00.000Z",
    asOf: "2026-12-10T10:00:00.000Z",
    period: "day",
    periodsAssessed: 1,
    assessedRentUgx: 10000,
    currentPeriodEndsAt: "2026-12-11T10:00:00.000Z",
  });
  const boundary = new Date("2026-12-11T10:00:00Z");
  assert.equal(dealRentCalendar(day, start, 10000, boundary)?.periodsAssessed, 1);
  assert.equal(dealRentCalendar(day, start, 20000, boundary), null, "no second period is assessed at the boundary");
  const next = dealRentCalendar(day, start, 20000, new Date(boundary.getTime() + 1));
  assert.equal(next?.periodsAssessed, 2);
  assert.equal(next?.currentPeriodEndsAt, "2026-12-12T10:00:00.000Z");
});

test("weekly calendar represents full started weeks, not seven prorated charges", () => {
  const first = dealRentCalendar(week, start, 70000, new Date("2026-12-11T10:00:00Z"));
  assert.equal(first?.periodsAssessed, 1);
  assert.equal(first?.currentPeriodEndsAt, "2026-12-17T10:00:00.000Z");
  const second = dealRentCalendar(week, start, 140000, new Date("2026-12-18T10:00:00Z"));
  assert.equal(second?.periodsAssessed, 2);
  assert.equal(second?.assessedRentUgx, 140000);
  assert.equal(second?.currentPeriodEndsAt, "2026-12-24T10:00:00.000Z");
});

test("unknown, invalid, future, share, or mismatched assessment yields no calendar", () => {
  const now = new Date("2026-12-11T12:00:00Z");
  for (const deal of [null, { ...day, feeType: "share" as const }, { ...day, rentPeriod: null }, { ...day, rentAmount: null }, { ...day, rentAmount: -1 }]) {
    assert.equal(dealRentCalendar(deal, start, 20000, now), null);
  }
  for (const amount of [0, 10000, 20001, 30000, NaN, Infinity]) assert.equal(dealRentCalendar(day, start, amount, now), null);
  assert.equal(dealRentCalendar(day, new Date(NaN), 20000, now), null);
  assert.equal(dealRentCalendar(day, start, 10000, new Date("2026-12-09T10:00:00Z")), null);
});
