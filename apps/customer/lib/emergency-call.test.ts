import assert from "node:assert/strict";
import test from "node:test";
import { requestEmergencyDial } from "./emergency-call";

test("Practice cannot invoke even an injected dialler adapter", () => {
  const calls: string[] = [];
  const dial = (target: string) => calls.push(target);
  assert.equal(requestEmergencyDial("01234", true, dial), false);
  assert.deepEqual(calls, []);
  assert.equal(requestEmergencyDial("", false, dial), false);
  assert.equal(requestEmergencyDial("not a dial string", false, dial), false);
  assert.deepEqual(calls, []);
  assert.equal(requestEmergencyDial("01234", false, dial), true);
  assert.deepEqual(calls, ["tel:01234"]);
  // The final timer callback checks Practice again, so a queued hold can't dial
  // when Practice is active at the time the callback runs.
  assert.equal(requestEmergencyDial("01234", true, dial), false);
  assert.equal(calls.length, 1);
});
