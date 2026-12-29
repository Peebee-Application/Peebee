import assert from "node:assert/strict";
import test from "node:test";
import { ageYearsOnDate, cheaperPeriodAlternative, parseCalendarDate } from "./selfdrive-rules.js";

test("SD-DA05: parseCalendarDate computes Kampala EAT end-of-day (20:59:59 UTC = 23:59:59 EAT)", () => {
  const d = parseCalendarDate("2026-12-29");
  assert.ok(d);
  assert.equal(d.endOfDayUtc.toISOString(), "2026-12-29T23:59:59.000Z");
  assert.equal(d.endOfDayKampala.toISOString(), "2026-12-29T20:59:59.000Z");
  assert.equal(parseCalendarDate("2026-02-30"), null);
});

test("SD-DA05: ageYearsOnDate transitions at Kampala EAT midnight rather than UTC midnight", () => {
  // 2026-12-28 22:00 UTC is 2026-12-29 01:00 EAT -> renter born 2003-12-29 is already 23 in Kampala
  const justAfterKampalaMidnight = new Date("2026-12-28T22:00:00.000Z");
  assert.equal(ageYearsOnDate("2003-12-29", justAfterKampalaMidnight), 23);

  // 2026-12-28 20:59 UTC is 2026-12-28 23:59 EAT -> renter born 2003-12-29 is still 22 in Kampala
  const justBeforeKampalaMidnight = new Date("2026-12-28T20:59:00.000Z");
  assert.equal(ageYearsOnDate("2003-12-29", justBeforeKampalaMidnight), 22);
});

test("SD-DA03/SD-DA05: cheaperPeriodAlternative surfaces cheaper eligible full-day option without altering contract", () => {
  // 24h hourly on UGX 100,000/day = UGX 120,000 vs full_day = UGX 100,000 (savings UGX 20,000)
  const alt = cheaperPeriodAlternative({
    periodType: "hourly",
    hours: 24,
    dailyPrice: 100_000,
    currentRent: 120_000,
    allowedPeriods: ["hourly", "half_day", "full_day"],
  });
  assert.deepEqual(alt, { periodType: "full_day", rent: 100_000, savings: 20_000 });

  // 6h hourly on UGX 100,000/day = UGX 30,000 is cheaper than half_day (60,000) -> no cheaper alternative
  const noAlt = cheaperPeriodAlternative({
    periodType: "hourly",
    hours: 6,
    dailyPrice: 100_000,
    currentRent: 30_000,
    allowedPeriods: ["hourly", "half_day", "full_day"],
  });
  assert.equal(noAlt, null);

  // If full_day is not allowed by listing/settings, do not suggest it
  const restricted = cheaperPeriodAlternative({
    periodType: "hourly",
    hours: 24,
    dailyPrice: 100_000,
    currentRent: 120_000,
    allowedPeriods: ["hourly"],
  });
  assert.equal(restricted, null);
});
