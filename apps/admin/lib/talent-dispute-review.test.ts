import test from "node:test";
import assert from "node:assert/strict";
import { canDecideTalentDispute } from "./talent-dispute-review";

test("no decision before current dispute evidence loads, after stale loads, or without permission", () => {
  const selected = { contractId: "A", outcome: "release" } as const;
  const row = { contractId: "A", status: "disputed", held: 50_000 };
  assert.equal(canDecideTalentDispute(true, selected, null, 0), false);
  assert.equal(canDecideTalentDispute(true, selected, { ...row, contractId: "B" }, 0), false);
  assert.equal(canDecideTalentDispute(true, selected, { ...row, status: "active" }, 0), false);
  assert.equal(canDecideTalentDispute(false, selected, row, 0), false);
  assert.equal(canDecideTalentDispute(true, selected, row, 0), true);
});

test("split must use a whole amount less than the fresh held balance", () => {
  const selected = { contractId: "A", outcome: "split" } as const;
  const row = { contractId: "A", status: "disputed", held: "50000" };
  for (const n of [0, -2, 0.5, 50_000, 60_000, Infinity]) assert.equal(canDecideTalentDispute(true, selected, row, n), false);
  assert.equal(canDecideTalentDispute(true, selected, row, 15_000), true);
});
