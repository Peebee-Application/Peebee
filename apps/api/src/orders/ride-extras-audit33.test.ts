import assert from "node:assert/strict";
import test from "node:test";
import { fareBandDisclosure } from "./ride-extras.js";

test("Audit 33 RIDE-DA02: fareBandDisclosure exposes effective rounded percentages alongside nominal config", () => {
  // Exact illustrative case from Audit 33 RIDE-DA02: quote 2,500 at 70-150% rounds to 2,000-4,000 (80-160%).
  const d = fareBandDisclosure(2500, { offerMinPercent: 70, offerMaxPercent: 150 });
  assert.deepEqual(d, {
    min: 2000,
    max: 4000,
    nominalMinPercent: 70,
    nominalMaxPercent: 150,
    effectiveMinPercent: 80,
    effectiveMaxPercent: 160,
    roundingStep: 500,
    roundedRange: true,
  });

  // Exact multiple of 500 preserves nominal percentages.
  const exact = fareBandDisclosure(10000, { offerMinPercent: 70, offerMaxPercent: 150 });
  assert.equal(exact.effectiveMinPercent, 70);
  assert.equal(exact.effectiveMaxPercent, 150);
  assert.equal(exact.roundedRange, true);
});
