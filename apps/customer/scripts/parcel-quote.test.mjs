import assert from "node:assert/strict";
import test from "node:test";
import { matchingParcelQuote } from "../lib/parcel-quote.ts";

const previous = { key: "previous route", relay: { total: 8000 }, boda: { fee: 4500 } };

test("clearing either route pin drops the old direct and relay fares", () => {
  assert.equal(matchingParcelQuote(null, previous), null);
  assert.equal(matchingParcelQuote("new route", previous), null);
});

test("a pinned route uses only its own quote", () => {
  assert.equal(matchingParcelQuote("previous route", previous), previous);
  assert.equal(matchingParcelQuote("previous route", null), null);
});

test("a failed quote remains retryable only for its own route", () => {
  const failure = { key: "previous route", failed: true };
  assert.equal(matchingParcelQuote("previous route", failure), failure);
  assert.equal(matchingParcelQuote("replacement route", failure), null);
});
