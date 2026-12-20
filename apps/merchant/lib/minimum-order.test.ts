import assert from "node:assert/strict";
import test from "node:test";
import { parseMinimumOrderAmount } from "./minimum-order.js";

test("minimum order accepts whole UGX and explicit zero without rewriting invalid input", () => {
  for (const [raw, expected] of [["5000", 5000], [" 5,000 ", 5000], ["0", 0], ["12,345,678", 12345678]] as const) {
    assert.equal(parseMinimumOrderAmount(raw), expected, raw);
  }
  for (const raw of ["", " ", "-5000", "5.50", "5e3", "5,0", "UGX 5000", "9007199254740992"]) {
    assert.equal(parseMinimumOrderAmount(raw), null, raw);
  }
});
