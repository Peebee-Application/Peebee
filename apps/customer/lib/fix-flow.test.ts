import assert from "node:assert/strict";
import test from "node:test";
import {
  answersReady,
  dayId,
  fixDays,
  fixScheduledLabel,
  fixSlotById,
  fixTimeBand,
  placeReady,
  whenReady,
} from "./fix-flow";

test("fix draft: slot ids resolve to local times, bands, and <=80-char en-UG labels", () => {
  const day = dayId(new Date(2026, 11, 3, 22, 15));
  assert.equal(day, "2026-12-03");
  const slot = fixSlotById("2026-12-03T14:00");
  assert.ok(slot);
  assert.equal(slot.hour, 14);
  assert.equal(fixTimeBand(slot), "afternoon");
  assert.equal(fixTimeBand(null), "asap");
  const label = fixScheduledLabel(slot.startsAt);
  assert.ok(label.length <= 80);
  assert.match(label, /14:00/);
  assert.equal(fixSlotById("bad"), null);
});

test("fix draft: days respect maxAdvanceDays cap and questions/pin/lead-time are enforced", () => {
  const now = new Date("2026-12-03T09:00:00");
  assert.equal(fixDays(now, 30).length, 6);
  assert.equal(fixDays(now, 2).length, 3);
  assert.equal(fixDays(now, 0).length, 1);

  assert.equal(answersReady(["q1", "q2"], { q1: "leak" }), false);
  assert.equal(answersReady(["q1", "q2"], { q1: "leak", q2: "kitchen" }), true);
  assert.equal(placeReady({ address: "Kisaasi", lat: 0.3, lng: 32.5 }), true);
  assert.equal(placeReady({ address: "Kisaasi", lat: null, lng: null }), false);

  assert.equal(whenReady({ when: "asap", slotId: null }, now, 30, 30), true);
  assert.equal(whenReady({ when: "later", slotId: null }, now, 30, 30), false);
  // 9:00 is now -> fails 30m lead
  assert.equal(whenReady({ when: "later", slotId: "2026-12-03T09:00" }, now, 30, 30), false);
  // 10:00 is 60m ahead -> passes 30m lead, fails 60m lead
  assert.equal(whenReady({ when: "later", slotId: "2026-12-03T10:00" }, now, 30, 30), true);
  assert.equal(whenReady({ when: "later", slotId: "2026-12-03T10:00" }, now, 60, 30), false);
  // Beyond maxAdvanceDays -> rejected
  assert.equal(whenReady({ when: "later", slotId: "2026-12-10T10:00" }, now, 30, 3), false);
  assert.equal(whenReady({ when: "later", slotId: "2026-12-05T10:00" }, now, 30, 3), true);
});
