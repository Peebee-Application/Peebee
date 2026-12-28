import test from "node:test";
import assert from "node:assert/strict";
import { scheduledPickupWatch } from "./scheduled.js";

const now = new Date("2027-01-07T10:00:00Z");
const settings = { enabled: true, maxAdvanceHours: 72, minLeadMinutes: 30, openMinutes: 60, watchMinutes: 30, noSignalMinutes: 10, avgSpeedKmh: 20 };
const baseline = { now, scheduledFor: "2027-01-07T10:05:00Z", stage: "Match", assigned: true, distanceKm: 3, lastPingAgeMinutes: 1, settings };
test("normal scheduled pickup distinguishes provisional ETA, grace lateness and risk", () => {
  assert.equal(scheduledPickupWatch(baseline)?.status, "within_grace");
  assert.equal(scheduledPickupWatch(baseline)?.etaMinutes, 9);
  assert.equal(scheduledPickupWatch({ ...baseline, distanceKm: 1 })?.status, "provisional");
  assert.equal(scheduledPickupWatch({ ...baseline, distanceKm: 5 })?.status, "late_risk");
  assert.equal(scheduledPickupWatch({ ...baseline, scheduledFor: "2027-01-07T09:59:00Z" })?.status, "overdue");
});
test("watch respects admin timing, location freshness and recorded arrival", () => {
  const stale = scheduledPickupWatch({ ...baseline, lastPingAgeMinutes: 11 });
  assert.equal(stale?.status, "no_signal");
  assert.equal(stale?.etaMinutes, null);
  assert.equal(scheduledPickupWatch({ ...baseline, distanceKm: null })?.status, "no_signal");
  assert.equal(scheduledPickupWatch({ ...baseline, scheduledFor: "2027-01-07T10:45:00Z" })?.status, "awaiting_watch");
  assert.equal(scheduledPickupWatch({ ...baseline, assigned: false })?.status, "unassigned");
  assert.equal(scheduledPickupWatch({ ...baseline, settings: { ...settings, enabled: false } })?.status, "awaiting_watch");
  assert.equal(scheduledPickupWatch({ ...baseline, stage: "Arrived" })?.status, "arrival_recorded");
  assert.equal(scheduledPickupWatch({ ...baseline, stage: "PickedUp" }), null);
  assert.equal(scheduledPickupWatch({ ...baseline, stage: "Cancelled" }), null);
});
