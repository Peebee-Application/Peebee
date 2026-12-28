import assert from "node:assert/strict";
import test from "node:test";
import { stayQuoteWindow } from "./stay-quote-window";

test("quoted overnight window displays the returned Uganda arrival and departure times", () => {
  assert.deepEqual(stayQuoteWindow({
    startsAt: Date.parse("2027-01-07T11:00:00Z"),
    endsAt: Date.parse("2027-01-08T08:00:00Z"),
  }, { mode: "nightly", guests: 2 }), {
    start: "07 Jan 2027, 14:00",
    end: "08 Jan 2027, 11:00",
    mode: "Overnight stay",
    guests: "2 guests",
  });
});

test("hourly stays that cross midnight display both calendar dates in EAT", () => {
  assert.deepEqual(stayQuoteWindow({
    startsAt: Date.parse("2027-01-07T20:30:00Z"),
    endsAt: Date.parse("2027-01-07T22:30:00Z"),
  }, { mode: "hourly", guests: 1 }), {
    start: "07 Jan 2027, 23:30",
    end: "08 Jan 2027, 01:30",
    mode: "Hourly stay",
    guests: "1 guest",
  });
});

test("invalid window or guest count does not produce a misleading summary", () => {
  const valid = { startsAt: 1000, endsAt: 2000 };
  const guests = { mode: "nightly" as const, guests: 1 };
  for (const window of [{ startsAt: NaN, endsAt: 2000 }, { startsAt: 2, endsAt: 1 }, { startsAt: 1000, endsAt: 1000 }, { startsAt: 1, endsAt: Infinity }]) {
    assert.equal(stayQuoteWindow(window, guests), null);
  }
  for (const count of [0, -1, 1.5, NaN]) {
    assert.equal(stayQuoteWindow(valid, { ...guests, guests: count }), null);
  }
});
