import assert from "node:assert/strict";
import test from "node:test";
import { formatRelayWhen, relayReleaseLabel } from "./relay-timeline";

test("shows the same Uganda time for UTC database and explicit ISO timestamps", () => {
  const expected = "28 Dec 2026, 01:30 EAT";
  for (const value of ["2026-12-27 22:30:00", "2026-12-27T22:30:00", "2026-12-27T22:30:00Z", "2026-12-28T01:30:00+03:00"]) {
    assert.equal(formatRelayWhen(value), expected);
  }
});

test("missing or malformed timestamps are not invented", () => {
  for (const value of [null, undefined, "", "not a date", "2026-12-28"]) assert.equal(formatRelayWhen(value), "Time unavailable");
});

test("station labels distinguish recorded customer, rider and unknown release recipient", () => {
  assert.equal(relayReleaseLabel("customer"), "Collection by customer recorded");
  assert.equal(relayReleaseLabel("rider"), "Release to rider recorded");
  assert.equal(relayReleaseLabel(null), "Release recorded; recipient not recorded");
  assert.equal(relayReleaseLabel(undefined), "Release recorded; recipient not recorded");
});
