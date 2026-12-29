import assert from "node:assert/strict";
import test from "node:test";
import { computeAvailability, withinHours, type AvailabilitySettings } from "./availability.js";

const overnight: AvailabilitySettings = {
  hoursEnabled: true,
  openHour: 20,
  closeHour: 6,
  days: ["mon", "tue", "wed", "thu", "fri"],
  utcOffset: 3,
  offlineMode: "leave_message",
  needsStaff: true,
};

// 2026-11-02 is Monday (UTC+3 Kampala = UTC + 3h).
test("Audit 32 PRV-04: withinHours handles overnight shifts across midnight and equal hours", () => {
  // Monday 19:59 EAT (16:59 UTC) -> closed
  assert.equal(withinHours(overnight, new Date("2026-11-02T16:59:00Z")), false);
  // Monday 20:00 EAT (17:00 UTC) -> open
  assert.equal(withinHours(overnight, new Date("2026-11-02T17:00:00Z")), true);
  // Tuesday 02:30 EAT (Monday 23:30 UTC) -> still Monday's overnight shift -> open
  assert.equal(withinHours(overnight, new Date("2026-11-02T23:30:00Z")), true);
  // Saturday 05:59 EAT (Saturday 02:59 UTC) -> still Friday's overnight shift -> open
  assert.equal(withinHours(overnight, new Date("2026-11-07T02:59:00Z")), true);
  // Saturday 06:00 EAT (Saturday 03:00 UTC) -> closed
  assert.equal(withinHours(overnight, new Date("2026-11-07T03:00:00Z")), false);
  // Sunday 02:00 EAT (Saturday 23:00 UTC) -> Saturday is not a working day -> closed
  assert.equal(withinHours(overnight, new Date("2026-11-07T23:00:00Z")), false);
  // Equal open/close hours -> closed
  assert.equal(withinHours({ ...overnight, openHour: 8, closeHour: 8 }, new Date("2026-11-02T08:00:00Z")), false);

  // Unknown staff presence during overnight shift still falls back to leave_message
  const unknown = computeAvailability(overnight, new Date("2026-11-02T23:30:00Z"), null, true);
  assert.equal(unknown.state, "offline");
  assert.equal(unknown.offer, "message");
  assert.equal(unknown.agentsOnline, null);
});
