import test from "node:test";
import assert from "node:assert/strict";
import { petitionGoalNotice } from "./petition-goal-status";
test("current count and historical milestones do not imply submission", () => {
  assert.match(petitionGoalNotice("target_reached", 10, 10, true)!, /does not submit/);
  assert.match(petitionGoalNotice("collecting", 8, 10, true)!, /below the goal/);
  assert.match(petitionGoalNotice("target_reached", 8, 10, false)!, /below the goal/);
  assert.equal(petitionGoalNotice("collecting", 8, 10, false), null);
  assert.equal(petitionGoalNotice("collecting", 10, null, true), null);
  assert.equal(petitionGoalNotice("submitted", 10, 10, true), null);
});
