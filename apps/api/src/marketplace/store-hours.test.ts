import test from "node:test";
import assert from "node:assert/strict";
import { formatDeliveryEta, groupOpeningHours, parseOpeningHours, storeOpenState } from "@peebee/shared";

const week = { days: [
  { open: "08:00", close: "20:00" }, { open: "08:00", close: "20:00" }, { open: "08:00", close: "20:00" },
  { open: "08:00", close: "20:00" }, { open: "08:00", close: "20:00" }, { open: "08:00", close: "20:00" },
  { open: "10:00", close: "18:00" },
] };
// 2026-12-07 is a Monday. 09:00 UTC = 12:00 noon in Kampala.
const mondayNoon = new Date("2026-12-07T09:00:00Z");

test("bad or empty hours read as not set, so the sheet hides them", () => {
  assert.equal(parseOpeningHours(null), null);
  assert.equal(parseOpeningHours(""), null);
  assert.equal(parseOpeningHours("{nope"), null);
  assert.equal(parseOpeningHours({ days: [null, null, null, null, null, null, null] }), null);
  assert.equal(parseOpeningHours({ days: [{ open: "8am", close: "20:00" }, null, null, null, null, null, null] }), null);
  assert.deepEqual(parseOpeningHours(JSON.stringify(week)), week);
});

test("open state uses Kampala time and says when it closes or opens", () => {
  assert.deepEqual(storeOpenState(week, mondayNoon), { open: true, closesAt: "8:00 PM" });
  // 06:00 Kampala Monday
  assert.deepEqual(storeOpenState(week, new Date("2026-12-07T03:00:00Z")), { open: false, opensAt: "8:00 AM", opensDay: null });
  // 21:00 Kampala Saturday -> Sunday 10:00
  assert.deepEqual(storeOpenState(week, new Date("2026-12-12T18:00:00Z")), { open: false, opensAt: "10:00 AM", opensDay: "tomorrow" });
  const late = { days: [{ open: "18:00", close: "02:00" }, null, null, null, null, null, null] };
  // 01:00 Kampala Tuesday: still open from Monday night
  assert.deepEqual(storeOpenState(late, new Date("2026-12-07T22:00:00Z")), { open: true, closesAt: "2:00 AM" });
});

test("same hours on neighbouring days share a row and today is marked", () => {
  assert.deepEqual(groupOpeningHours(week, mondayNoon), [
    { label: "Mon – Sat", hours: "8:00 AM – 8:00 PM", today: true },
    { label: "Sunday", hours: "10:00 AM – 6:00 PM", today: false },
  ]);
});

test("delivery time only shows what the merchant set", () => {
  assert.equal(formatDeliveryEta(null, null), null);
  assert.equal(formatDeliveryEta(25, 35), "25–35 min");
  assert.equal(formatDeliveryEta(30, 30), "30 min");
  assert.equal(formatDeliveryEta(0, null), null);
});
