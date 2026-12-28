import test from "node:test";
import assert from "node:assert/strict";
import { postScheduleDetail } from "./post-schedule.js";

const due = Date.parse("2026-12-29T06:00:00Z");
test("SQL UTC, ISO UTC and equivalent offsets have the same Kampala display", () => {
  const expected = postScheduleDetail("2026-12-29 06:00:00", due - 1);
  assert.equal(postScheduleDetail("2026-12-29T06:00:00Z", due - 1), expected);
  assert.equal(postScheduleDetail("2026-12-29T09:00:00+03:00", due - 1), expected);
  assert.match(expected, /09:00 EAT/);
  assert.doesNotMatch(expected, /Invalid|live|published/i);
});
test("a due or past scheduled post still awaits publication confirmation", () => {
  assert.match(postScheduleDetail("2026-12-29T06:00:00Z", due), /awaiting publication confirmation/);
  assert.match(postScheduleDetail("2026-12-29T06:00:00Z", due + 60000), /awaiting publication confirmation/);
  assert.doesNotMatch(postScheduleDetail("2026-12-29T06:00:00Z", due - 1), /awaiting/);
});
test("missing or invalid schedules never imply publication", () => {
  for (const value of [null, "", "not a timestamp"])
    assert.equal(postScheduleDetail(value, due), "Schedule time unavailable; publication not confirmed.");
});
