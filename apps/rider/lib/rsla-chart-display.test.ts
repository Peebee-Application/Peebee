import assert from "node:assert/strict";
import test from "node:test";
import { rslaReportMonth, rslaBarPercent } from "./rsla-chart-display";

test("accessible month labels preserve year and do not reinterpret malformed dates", () => {
  assert.equal(rslaReportMonth("2026-12", true), "Dec 2026");
  assert.equal(rslaReportMonth("2027-01", true), "Jan 2027");
  assert.equal(rslaReportMonth("2027-01"), "Jan");
  assert.equal(rslaReportMonth("2027-13", true), "Unknown month");
  assert.equal(rslaReportMonth("2027-1", true), "Unknown month");
});

test("zero recorded amounts have no bar and positive amounts retain their proportional height", () => {
  assert.equal(rslaBarPercent(0, 1000), 0);
  assert.equal(rslaBarPercent(10, 1000), 1);
  assert.equal(rslaBarPercent(250, 1000), 25);
  assert.equal(rslaBarPercent(1000, 1000), 100);
});

test("invalid chart inputs do not create invalid or misleading visual bars", () => {
  assert.equal(rslaBarPercent(-5, 100), 0);
  assert.equal(rslaBarPercent(NaN, 100), 0);
  assert.equal(rslaBarPercent(10, 0), 0);
  assert.equal(rslaBarPercent(200, 100), 100);
});
