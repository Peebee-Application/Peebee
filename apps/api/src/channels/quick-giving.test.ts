import assert from "node:assert/strict";
import test from "node:test";
import { checkQuickGivingPick, DEFAULT_QUICK_GIVING, givingAmountsFor, parseQuickGivingList, publicQuickGiving, sanitizeQuickGiving } from "@peebee/shared";

test("quick giving defaults: five amounts on, max 5 per call", () => {
  const pub = publicQuickGiving(sanitizeQuickGiving(undefined));
  assert.deepEqual(pub, { amounts: [5000, 10000, 25000, 50000, 100000], maxPerCall: 5 });
  assert.equal(DEFAULT_QUICK_GIVING.amounts.find((a) => a.amountUgx === 250000)?.active, false);
});

test("sanitize: whole UGX, no repeats, sorted, limits and max clamped", () => {
  const cfg = sanitizeQuickGiving({ maxPerCall: 99, amounts: [{ amountUgx: 20000.4, active: true }, { amountUgx: 1000, active: false }, { amountUgx: 20000, active: false }, { amountUgx: 10, active: true }, { amountUgx: "x" }] });
  assert.equal(cfg.maxPerCall, 10);
  assert.deepEqual(cfg.amounts, [{ amountUgx: 1000, active: false }, { amountUgx: 20000, active: true }]);
  assert.equal(sanitizeQuickGiving({ maxPerCall: 0, amounts: [] }).maxPerCall, 1);
  assert.deepEqual(sanitizeQuickGiving({ amounts: [] }).amounts, []);
});

test("creator pick must come from the switched-on list and fit the max", () => {
  const pub = { amounts: [5000, 10000, 25000, 50000, 100000], maxPerCall: 3 };
  assert.equal(checkQuickGivingPick([5000, 25000], pub), null);
  assert.match(checkQuickGivingPick([5000, 10000, 25000, 50000], pub) ?? "", /up to 3/);
  assert.match(checkQuickGivingPick([7000], pub) ?? "", /from the list/);
  assert.deepEqual(parseQuickGivingList("[25000,5000,5000]"), [5000, 25000]);
  assert.deepEqual(parseQuickGivingList("not json"), []);
  assert.deepEqual(parseQuickGivingList(null), []);
});

test("give screens show the creator's pick, else Admin's amounts, within donation limits", () => {
  const pub = { amounts: [5000, 10000, 25000, 50000, 100000, 250000], maxPerCall: 5 };
  assert.deepEqual(givingAmountsFor([10000, 50000], pub), [10000, 50000]);
  assert.deepEqual(givingAmountsFor([], pub), [5000, 10000, 25000, 50000, 100000]);
  // An amount Admin later switched off drops out; nothing left falls back to Admin's list.
  assert.deepEqual(givingAmountsFor([7000], pub), [5000, 10000, 25000, 50000, 100000]);
  assert.deepEqual(givingAmountsFor(null, pub, { minUgx: 10000, maxUgx: 50000 }), [10000, 25000, 50000]);
  assert.deepEqual(givingAmountsFor(undefined, null), [5000, 10000, 25000, 50000, 100000]);
});
