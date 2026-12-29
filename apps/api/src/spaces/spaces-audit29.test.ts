import assert from "node:assert/strict";
import test from "node:test";
import { extensionUnitHours } from "./extension-duration.js";

test("Audit 29 SPC-DA04: office half-day/day extensions preserve originally booked duration even after config changes", () => {
  const startsMs = Date.parse("2026-12-29T08:00:00+03:00");
  // Originally booked 1 half-day = 4 hours (08:00 to 12:00). Later Admin changes halfDayHours to 6.
  const endsMs = startsMs + 4 * 3_600_000;
  const hours = extensionUnitHours({
    unit: "half_day",
    cluster: "offices",
    startsMs,
    endsMs,
    bookedUnits: 1,
    extraMinutes: 0,
    fallbackHalfDayHours: 6,
    fallbackDayHours: 10,
  });
  assert.equal(hours, 4, "must retain booked 4h half-day instead of mutable 6h config");

  // Originally booked 2 office days @ 8h/day = 16h; Admin later changes dayHours to 10.
  const officeDayHours = extensionUnitHours({
    unit: "day",
    cluster: "offices",
    startsMs,
    endsMs: startsMs + 16 * 3_600_000,
    bookedUnits: 2,
    extraMinutes: 0,
    fallbackHalfDayHours: 6,
    fallbackDayHours: 10,
  });
  assert.equal(officeDayHours, 8);
});
