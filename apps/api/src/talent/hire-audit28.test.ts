import assert from "node:assert/strict";
import test from "node:test";
import { allocate } from "./monetization.js";

test("Audit 28 HIRE-DA01: allocate uses deterministic largest-remainder and never produces negative milestone fees", () => {
  // Previously allocate(3, [1,1,1,1,1,1]) produced [1,1,1,1,1,-2] (negative final milestone fee!).
  const six = allocate(3, [1, 1, 1, 1, 1, 1]);
  assert.deepEqual(six, [1, 1, 1, 0, 0, 0]);
  assert.equal(six.reduce((a, b) => a + b, 0), 3);
  assert.ok(six.every((x) => x >= 0));

  // Illustrative HIRE-DA01 contract: UGX 5,000 fee across 3 unequal milestones [50000, 30000, 20000].
  const unequal = allocate(5000, [50000, 30000, 20000]);
  assert.deepEqual(unequal, [2500, 1500, 1000]);

  // Exact conservation & boundedness across tricky prime totals and weights.
  for (const total of [0, 1, 2, 3, 7, 100, 999, 5003]) {
    for (const weights of [
      [1, 1, 1],
      [1, 1, 1, 1, 1, 1],
      [10, 20, 30, 40],
      [333, 333, 334],
      [1, 999, 1],
    ]) {
      const res = allocate(total, weights);
      assert.equal(res.length, weights.length);
      assert.equal(res.reduce((a, b) => a + b, 0), total);
      const sum = weights.reduce((a, b) => a + b, 0);
      for (let i = 0; i < weights.length; i++) {
        const exact = (total * weights[i]) / sum;
        assert.ok(res[i] >= Math.floor(exact) && res[i] <= Math.ceil(exact), `bounded at i=${i}`);
        assert.ok(res[i] >= 0);
      }
    }
  }
});
