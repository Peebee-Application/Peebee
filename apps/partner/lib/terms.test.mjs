import assert from "node:assert/strict";
import { test } from "node:test";
import { agreementStartedLabel, describeTerms, rentPeriodDisclosure } from "./terms.ts";

test("rent terms disclose each started period and the full first charge", () => {
  for (const [period, interval, amount] of [["day", "24-hour", 10000], ["week", "168-hour", 70000]]) {
    const terms = describeTerms({ feeType: "rent", rentAmount: amount, rentPeriod: period, ownerSharePercent: null });
    assert.ok(terms.includes(interval));
    assert.ok(terms.includes(amount.toLocaleString("en-UG")));
    assert.match(terms, /started .* period from agreement start/);
    assert.match(terms, /including the first period/);
    assert.match(terms, /not prorated/);
    assert.match(terms, /paid by the driver to the owner/);
    assert.ok(terms.includes(rentPeriodDisclosure(period)));
  }
});

test("unknown amounts, periods or shares are not presented as free agreements", () => {
  assert.match(describeTerms({ feeType: "rent", rentAmount: null, rentPeriod: "day" }), /unavailable/);
  assert.match(describeTerms({ feeType: "rent", rentAmount: 5000, rentPeriod: null }), /unavailable/);
  assert.match(describeTerms({ feeType: "share", ownerSharePercent: null }), /unavailable/);
  assert.match(describeTerms({ feeType: "share", ownerSharePercent: 0 }), /Owner gets 0%, driver 100%/);
  assert.match(describeTerms({ feeType: "share", ownerSharePercent: 60 }), /Owner gets 60%, driver 40%/);
  assert.equal(describeTerms(null), "Standard Peebee split");
});

test("agreement starts use the recorded timestamp, not browser timezone or guessed dates", () => {
  assert.match(agreementStartedLabel("2026-12-27T22:30:00Z"), /28 Dec 2026.*01:30 EAT/);
  assert.equal(agreementStartedLabel(null), null);
  assert.equal(agreementStartedLabel("not-a-date"), null);
});
