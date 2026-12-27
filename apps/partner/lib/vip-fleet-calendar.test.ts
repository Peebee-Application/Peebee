import assert from "node:assert/strict";
import test from "node:test";
import { openVipReservations, vipMaintenanceReview, vipReservationLabel, vipVerificationLabel, vipCalendarFailureMessage, type VipReservation } from "./vip-fleet-calendar";

const now = Date.parse("2026-12-27T20:00:00Z");
const reserved: VipReservation = {
  order_id: "fixture-reservation", reserve_from: "2026-12-28T06:00:00Z", reserve_until: "2026-12-28T09:00:00Z", stage: "Match",
};
test("inventory remains locked for open reservations whose reserved time already passed", () => {
  const later = Date.parse("2026-12-28T12:00:00Z");
  assert.equal(openVipReservations([reserved, { ...reserved, stage: "Settle" }, { ...reserved, stage: "Cancelled" }]).length, 1);
  assert.equal(vipReservationLabel(reserved, later), "Time window passed · reservation still open");
  assert.equal(vipReservationLabel({ ...reserved, stage: "Arrived" }, now), "Arrival recorded · awaiting closure");
  assert.equal(vipReservationLabel({ ...reserved, stage: "Deliver" }, now), "Service in progress");
});

test("reported inventory verification expiry distinguishes pending, expired and current", () => {
  assert.equal(vipVerificationLabel(null, now), "pending");
  assert.equal(vipVerificationLabel("2026-12-27T19:59:59Z", now), "expired");
  assert.equal(vipVerificationLabel("2026-12-28T00:00:00Z", now), "current");
});

test("maintenance intervals use EAT, require valid ordered times and permit adjacent non-overlapping slots", () => {
  const draft = { startsAt: "2026-12-28T12:00", endsAt: "2026-12-28T13:00", reason: " Routine service " };
  assert.deepEqual(vipMaintenanceReview(draft, [reserved], now), {
    input: { startsAt: "2026-12-28T09:00:00.000Z", endsAt: "2026-12-28T10:00:00.000Z", reason: "Routine service" }, issue: null,
  });
  assert.equal(vipMaintenanceReview({ ...draft, endsAt: "2026-12-28T11:00" }, [], now).input, null);
  assert.equal(vipMaintenanceReview({ ...draft, startsAt: "2027-02-30T10:00" }, [], now).input, null);
  assert.equal(vipMaintenanceReview({ ...draft, startsAt: "2026-12-28T10:00" }, [reserved], now).input, null);
  assert.equal(vipMaintenanceReview(draft, [{ ...reserved, stage: "Deliver" }], now).input, null);
  assert.ok(vipMaintenanceReview({ ...draft, startsAt: "2026-12-28T10:00" }, [{ ...reserved, stage: "Settle" }], now).input);
});

test("loaded duplicate maintenance is shown as existing, and refresh errors preserve confirmed-vs-unknown outcomes", () => {
  const draft = { startsAt: "2026-12-28T12:00", endsAt: "2026-12-28T13:00", reason: "Routine service" };
  const known = [{ starts_at: "2026-12-28T09:00:00Z", ends_at: "2026-12-28T10:00:00Z", reason: "Routine service" }];
  assert.equal(vipMaintenanceReview(draft, [], now, known).input, null);
  assert.match(vipCalendarFailureMessage("write-confirmed", "Refresh failed"), /^Saved successfully/);
  assert.match(vipCalendarFailureMessage("write-unconfirmed", "Request failed"), /Request was not confirmed/);
  assert.equal(vipCalendarFailureMessage("read", "Refresh failed"), "Refresh failed");
});
