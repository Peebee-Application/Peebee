import assert from "node:assert/strict";
import test from "node:test";
import { donationCountLabel } from "./fundraiser-count";

test("a count of two recorded donations does not imply two different people", () => {
  assert.equal(donationCountLabel(2), "2 donations");
});
test("zero, one and multiple donations are labelled as events", () => {
  assert.equal(donationCountLabel(0), "0 donations");
  assert.equal(donationCountLabel(1), "1 donation");
  assert.equal(donationCountLabel(1000), "1,000 donations");
});
test("unknown or invalid counter is not displayed as a real figure", () => {
  for (const n of [NaN, Infinity, -1, 1.5]) assert.equal(donationCountLabel(n), "Donation count unavailable");
});
