import assert from "node:assert/strict";
import { test } from "node:test";
import { createJobListLoader } from "./job-lists.ts";

test("Mine appears even when Open hangs or fails", async () => {
  const state = new Map();
  const loader = createJobListLoader((key, patch) => state.set(key, { ...state.get(key), ...patch }));
  let rejectOpen;
  const load = loader.load([
    ["open", () => new Promise((_, reject) => { rejectOpen = reject; })],
    ["mine", async () => ["assigned"]],
  ]);
  await Promise.resolve();
  assert.deepEqual(state.get("mine"), { items: ["assigned"], error: null, loading: false });
  assert.equal(state.get("open").loading, true);
  rejectOpen(new Error("Offline"));
  await load;
  assert.equal(state.get("open").error.message, "Offline");
  assert.deepEqual(state.get("mine").items, ["assigned"]);
});

test("a superseded or unmounted refresh cannot replace current lists", async () => {
  const items = [];
  const loader = createJobListLoader((_, patch) => { if (patch.items) items.push(patch.items); });
  let old;
  const prior = loader.load([["open", () => new Promise((resolve) => { old = resolve; })]]);
  await loader.load([["open", async () => []]]);
  old(["old-online-job"]);
  await prior;
  let late;
  const loading = loader.load([["mine", () => new Promise((resolve) => { late = resolve; })]]);
  loader.invalidate();
  late(["old-workspace"]);
  await loading;
  assert.deepEqual(items, [[]]);
});
