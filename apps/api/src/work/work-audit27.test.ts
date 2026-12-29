import assert from "node:assert/strict";
import test from "node:test";
import { splitHeldWithBonus } from "./service.js";

test("Audit 27 WRK-DA03: splitHeldWithBonus supports bonus_first refund priority for urgent-service disputes while preserving conservation", () => {
  // Held = 120,000 (100,000 base labour @ 15% commission + 20,000 urgent bonus @ 0% commission).
  // Refund = 20,000 (exact urgent bonus amount).
  const baseFirst = splitHeldWithBonus(120_000, 15, 20_000, 0, 20_000, "base_first");
  // Legacy base_first: surviving 100,000 -> 20,000 bonus (0%) + 80,000 base (15% = 12,000).
  assert.deepEqual(baseFirst, { refund: 20_000, commission: 12_000, payout: 88_000 });
  assert.equal(baseFirst.refund + baseFirst.commission + baseFirst.payout, 120_000);

  const bonusFirst = splitHeldWithBonus(120_000, 15, 20_000, 0, 20_000, "bonus_first");
  // bonus_first: refund reverses the 20,000 urgent bonus first -> surviving 100,000 is all base labour (15% = 15,000).
  assert.deepEqual(bonusFirst, { refund: 20_000, commission: 15_000, payout: 85_000 });
  assert.equal(bonusFirst.refund + bonusFirst.commission + bonusFirst.payout, 120_000);

  // Partial refund larger than urgent bonus (30,000): zeroes bonus (20,000) and takes 10,000 from base (90,000 @ 15% = 13,500).
  const partialOver = splitHeldWithBonus(120_000, 15, 20_000, 0, 30_000, "bonus_first");
  assert.deepEqual(partialOver, { refund: 30_000, commission: 13_500, payout: 76_500 });
  assert.equal(partialOver.refund + partialOver.commission + partialOver.payout, 120_000);
});
