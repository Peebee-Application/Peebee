import assert from "node:assert/strict";
import test from "node:test";
import { answersReady, dayId, placeReady, scheduledInstant, scheduledLabel, whenReady } from "./fix-flow";

test("fix draft: a day id is local, and a band lands on that afternoon", () => {
  const day = dayId(new Date(2026, 11, 3, 22, 15));
  assert.equal(day, "2026-12-03");
  const at = scheduledInstant(day, "afternoon");
  assert.equal(at.getHours(), 13);
  assert.match(scheduledLabel(day, "afternoon"), /3 Dec, afternoon|Dec 3, afternoon/);
});

test("fix draft: questions, a pinned place and a future band are required", () => {
  assert.equal(answersReady(["q1", "q2"], { q1: "leak" }), false);
  assert.equal(answersReady(["q1", "q2"], { q1: "leak", q2: "kitchen" }), true);
  assert.equal(placeReady({ address: "Kisaasi", lat: 0.3, lng: 32.5 }), true);
  assert.equal(placeReady({ address: "Kisaasi", lat: null, lng: null }), false);
  const now = new Date(2026, 11, 2, 9, 0);
  assert.equal(whenReady({ when: "asap", day: "", band: "" }, now), true);
  assert.equal(whenReady({ when: "later", day: "2026-12-01", band: "morning" }, now), false);
  assert.equal(whenReady({ when: "later", day: "2026-12-03", band: "afternoon" }, now), true);
});
