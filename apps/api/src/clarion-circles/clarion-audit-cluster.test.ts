import assert from "node:assert/strict";
import test from "node:test";
import { allocateShareout } from "./finance.js";
import { kampalaProjectDate } from "../clarion-projects/routes.js";

test("Audit 21 CIRC-DA01: allocateShareout uses deterministic largest-remainder instead of dumping residuals on the last member", () => {
  // Exact Audit 21 CIRC-DA01 example: 6 equal holders splitting UGX 1,001.
  // Previously produced [166, 166, 166, 166, 166, 171]; largest-remainder distributes 1 UGX each to 5 holders.
  const holdings = ["m1", "m2", "m3", "m4", "m5", "m6"].map((userId) => ({ userId, shares: 1 }));
  const payouts = allocateShareout(1001, holdings);
  assert.deepEqual(
    payouts.map((p) => p.amount),
    [167, 167, 167, 167, 167, 166],
  );
  assert.equal(payouts.reduce((a, p) => a + p.amount, 0), 1001);
  assert.ok(Math.max(...payouts.map((p) => p.amount)) - Math.min(...payouts.map((p) => p.amount)) <= 1);
});

test("Audit 19 PROJ-DA05: kampalaProjectDate advances to next calendar day at 21:00 UTC (00:00 EAT)", () => {
  assert.equal(kampalaProjectDate(Date.parse("2026-12-29T20:59:59Z")), "2026-12-29");
  assert.equal(kampalaProjectDate(Date.parse("2026-12-29T21:00:00Z")), "2026-12-30");
});
