import assert from "node:assert/strict";
import test from "node:test";
import { canCancelSearch, searchCancelMoneyNote, searchSheetOutcome } from "./ride-search-cancel";

test("cancel is offered only while the search has no driver", () => {
  assert.equal(canCancelSearch({ stage: "Create", rider_id: null }, true), true);
  assert.equal(canCancelSearch({ stage: "Match", rider_id: null }, true), true);
  assert.equal(canCancelSearch({ stage: "Fund", rider_id: null }, true), true);
  assert.equal(canCancelSearch({ stage: "Match", rider_id: "rider" }, true), false, "a driver was assigned");
  assert.equal(canCancelSearch({ stage: "Shop", rider_id: null }, true), false);
  assert.equal(canCancelSearch({ stage: "Cancelled", rider_id: null }, true), false);
  assert.equal(canCancelSearch({ stage: "Create", rider_id: null }, false), false, "server says it cannot be cancelled now");
  assert.equal(canCancelSearch({ stage: "Create", rider_id: null }), true, "older servers without time fees");
});

test("back chevron asks first; keeping the search leaves without cancelling", () => {
  assert.equal(searchSheetOutcome("leave", "keep"), "leave");
  assert.equal(searchSheetOutcome("cancel", "keep"), "stay");
  assert.equal(searchSheetOutcome("leave", "cancel"), "cancel");
  assert.equal(searchSheetOutcome("cancel", "cancel"), "cancel");
});

test("money note matches payment state", () => {
  assert.match(searchCancelMoneyNote(true, false), /Peebee wallet/);
  assert.match(searchCancelMoneyNote(false, true), /processing/);
  assert.match(searchCancelMoneyNote(false, false), /nothing to refund/);
});
