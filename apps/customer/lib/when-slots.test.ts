import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDaySlots,
  clusterOfDate,
  clusterOfHour,
  dayKey,
  hourlySlots,
  slotOpen,
  slotPillLabel,
  slotWhenLabel,
  whenDays,
} from "./when-slots";

test("when-slots: buildDaySlots supports custom open hours and slot lengths", () => {
  const laundry = buildDaySlots("2026-12-03", { startHour: 8, endHour: 17, slotMinutes: 90 });
  assert.equal(laundry.length, 6);
  assert.equal(laundry[0].id, "2026-12-03T08:00");
  assert.equal(laundry[0].label, "8:00 – 9:30");
  assert.equal(laundry[1].id, "2026-12-03T09:30");
  assert.equal(laundry[1].label, "9:30 – 11:00");
  assert.equal(laundry[5].id, "2026-12-03T15:30");
  assert.equal(laundry[5].label, "15:30 – 17:00");
  assert.equal(clusterOfDate(laundry[1].startsAt), "morning");
  assert.equal(clusterOfDate(laundry[5].startsAt), "afternoon");
});

test("when-slots: default hourlySlots, clusters, days, and labels", () => {
  const slots = hourlySlots("2026-12-03");
  assert.equal(slots.length, 12);
  assert.equal(clusterOfHour(8), "morning");
  assert.equal(clusterOfHour(12), "afternoon");
  assert.equal(clusterOfHour(16), "evening");

  const now = new Date("2026-12-03T09:00:00");
  assert.equal(slotOpen(slots[1], now, 30), false);
  assert.equal(slotOpen(slots[2], now, 30), true);
  assert.equal(slotOpen(slots[2], now, 60), false);

  const days = whenDays(now, 10, 6);
  assert.equal(days.length, 6);
  assert.equal(dayKey(days[0]), "2026-12-03");
  assert.equal(slotWhenLabel(new Date("2026-12-03T10:30:00"), now), "Today · 10:30");
  assert.equal(slotWhenLabel(new Date("2026-12-04T10:30:00"), now), slotPillLabel(new Date("2026-12-04T10:30:00")));
});
