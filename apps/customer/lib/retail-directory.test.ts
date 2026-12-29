import assert from "node:assert/strict";
import { test } from "node:test";
import { retailDirectoryStatus } from "./retail-directory";

const state = { query: "", matched: 24, loaded: 24, total: 49, hasMore: true, demo: false };
test("an empty loaded-page search must permit browsing remaining stores", () => {
  const view = retailDirectoryStatus({ ...state, query: "shop 49", matched: 0 });
  assert.equal(view.count, "0 matching · 24 of 49 loaded");
  assert.equal(view.emptyTitle, "No matches in the loaded stores yet.");
  assert.equal(view.canLoadMore, true);
});
test("an exhausted directory can report no matches", () => {
  const view = retailDirectoryStatus({ ...state, query: "missing", matched: 0, loaded: 49, hasMore: false });
  assert.equal(view.emptyTitle, "No stores match your search.");
  assert.equal(view.canLoadMore, false);
});
test("partial search distinguishes matched and loaded counts", () => {
  assert.equal(retailDirectoryStatus({ ...state, query: "a", matched: 3 }).count, "3 matching · 24 of 49 loaded");
});
test("demo empty state never claims verified merchant data", () => {
  assert.equal(retailDirectoryStatus({ ...state, demo: true, matched: 0, loaded: 0, total: 0, hasMore: false }).emptyTitle, "No preview stores in this selection.");
});
test("ordinary one-store directory count", () => {
  assert.equal(retailDirectoryStatus({ ...state, loaded: 1, matched: 1, total: 1, hasMore: false }).count, "1 of 1 store");
});
