import assert from "node:assert/strict";
import test from "node:test";
import { matchesSpaceDiscoveryFilters, isSpacePriceFilter } from "./space-discovery-filters";

const fields = { minimum_months: ["1", "3", "6", "12"], pricing_currency: ["UGX", "USD"], deposit: "number", seats: "positive", projector: "number", power_tier: ["grid_only", "standby_generator"] };
const data = { minimum_months: "6", pricing_currency: "UGX", deposit: "200000", seats: "10", projector: "0", power_tier: "grid_only" };

test("numeric-looking select options match exactly, not as a minimum", () => {
  assert.ok(matchesSpaceDiscoveryFilters(data, { minimum_months: "6", power_tier: "grid_only" }, fields));
  assert.equal(matchesSpaceDiscoveryFilters(data, { minimum_months: "3" }, fields), false);
  assert.equal(matchesSpaceDiscoveryFilters(data, { power_tier: "standby_generator" }, fields), false);
});

test("capacity is a minimum but listed price filters are maxima in the selected currency", () => {
  assert.ok(matchesSpaceDiscoveryFilters(data, { seats: "8", pricing_currency: "UGX", deposit: "250000" }, fields));
  assert.equal(matchesSpaceDiscoveryFilters(data, { seats: "11" }, fields), false);
  assert.equal(matchesSpaceDiscoveryFilters(data, { pricing_currency: "UGX", deposit: "190000" }, fields), false);
  assert.equal(matchesSpaceDiscoveryFilters(data, { pricing_currency: "USD", deposit: "250000" }, fields), false);
  assert.equal(matchesSpaceDiscoveryFilters(data, { deposit: "250000" }, fields), false);
  assert.ok(isSpacePriceFilter("deposit"));
});

test("zero recorded fees remain searchable and missing or invalid values are not free", () => {
  assert.ok(matchesSpaceDiscoveryFilters(data, { pricing_currency: "UGX", projector: "0" }, fields));
  for (const projector of ["", "NaN", "-1", " "]) {
    assert.equal(matchesSpaceDiscoveryFilters({ ...data, projector }, { pricing_currency: "UGX", projector: "0" }, fields), false);
  }
  assert.equal(matchesSpaceDiscoveryFilters(data, { seats: "-1" }, fields), false);
  assert.ok(matchesSpaceDiscoveryFilters(data, {}, fields));
});
