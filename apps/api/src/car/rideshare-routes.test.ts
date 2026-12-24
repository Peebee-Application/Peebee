import assert from "node:assert/strict";
import { test } from "node:test";
import { rideshareScheduleLabel } from "@peebee/shared";
import { daysToMask, maskToDays, routeTripTimes } from "./rideshare-routes.js";

test("weekday masks round-trip Monday-first", () => {
  assert.equal(daysToMask([0, 1, 2, 3, 4]), 31);
  assert.deepEqual(maskToDays(31), [0, 1, 2, 3, 4]);
  assert.deepEqual(maskToDays(daysToMask([6, 5, 5])), [5, 6]);
});

test("schedule labels read like the route page", () => {
  assert.equal(rideshareScheduleLabel([0, 1, 2, 3, 4]), "Weekdays");
  assert.equal(rideshareScheduleLabel([0, 1, 2, 3, 4, 5]), "Mon–Sat");
  assert.equal(rideshareScheduleLabel([0, 1, 2, 3, 4, 5, 6]), "Daily");
  assert.equal(rideshareScheduleLabel([5]), "Sat");
});

test("a weekday route becomes trips on weekdays only, in Kampala time", () => {
  // Thursday 24 Dec 2026, 02:00 UTC = 05:00 in Kampala.
  const now = new Date("2026-12-24T02:00:00Z");
  const times = routeTripTimes({ days_mask: daysToMask([0, 1, 2, 3, 4]), depart_time: "06:30" }, now, 0, 7);
  assert.deepEqual(times.map((t) => t.day), ["2026-12-24", "2026-12-25", "2026-12-28", "2026-12-29", "2026-12-30"]);
  assert.equal(times[0]!.at.toISOString(), "2026-12-24T03:30:00.000Z");
});

test("trips inside the booking cutoff are not created", () => {
  const now = new Date("2026-12-24T03:00:00Z");
  const times = routeTripTimes({ days_mask: daysToMask([3]), depart_time: "06:30" }, now, 60, 7);
  assert.equal(times.length, 0);
});
