import test from "node:test";
import assert from "node:assert/strict";
import { canUseVideoDraft, videoPreparationDetail, watchVideoPreparation } from "./video-preparation.js";

function clock() {
  const work: Array<() => void> = [];
  return {
    work,
    schedule(fn: () => void, delay: number) {
      assert.equal(delay, 3000);
      work.push(fn);
      return () => { const index = work.indexOf(fn); if (index >= 0) work.splice(index, 1); };
    },
    run() { const fn = work.shift(); assert.ok(fn); fn(); },
  };
}
const tick = () => new Promise<void>(resolve => setImmediate(resolve));
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { resolve, promise };
}
test("processing polls are serial and a ready result stops checking", async () => {
  const c = clock(), first = deferred<{status: "processing"}>(), observed: string[] = [];
  let reads = 0;
  const stop = watchVideoPreparation<{status: "processing" | "ready"}>(
    () => ++reads === 1 ? first.promise : Promise.resolve({ status: "ready" as const }),
    asset => observed.push(asset.status), () => {}, c.schedule,
  );
  c.run();
  assert.equal(reads, 1);
  assert.equal(c.work.length, 0);
  first.resolve({ status: "processing" }); await tick();
  assert.deepEqual(observed, ["processing"]);
  assert.equal(c.work.length, 1);
  c.run(); await tick();
  assert.deepEqual(observed, ["processing", "ready"]);
  assert.equal(c.work.length, 0);
  stop();
});
test("changing the selected asset discards an outstanding response", async () => {
  const c = clock(), result = deferred<{status: "ready"}>(), observed: string[] = [];
  const stop = watchVideoPreparation(() => result.promise, asset => observed.push(asset.status), () => {}, c.schedule);
  c.run();
  stop();
  result.resolve({ status: "ready" }); await tick();
  assert.deepEqual(observed, []);
  assert.equal(c.work.length, 0);
});
test("a temporary check failure remains unconfirmed; a deleted status is terminal", async () => {
  const c = clock(), updates: string[] = [], issues: boolean[] = [];
  let reads = 0;
  const stop = watchVideoPreparation(
    () => ++reads === 1 ? Promise.reject(new Error("offline")) : Promise.resolve({ status: "deleted" as const }),
    asset => updates.push(asset.status), value => issues.push(value), c.schedule,
  );
  c.run(); await tick();
  assert.deepEqual(issues, [true]); assert.equal(c.work.length, 1);
  c.run(); await tick();
  assert.deepEqual(updates, ["deleted"]); assert.deepEqual(issues, [true, false]);
  assert.equal(c.work.length, 0); stop();
});
test("status and duration labels do not present deleted or unconfirmed media as ready", () => {
  const a = { status: "ready" as const, durationSeconds: 59.9, error: null };
  assert.equal(videoPreparationDetail(a, null, false), "Media ready · 1:00");
  assert.equal(videoPreparationDetail({ ...a, status: "deleted" }, null, false), "This video is no longer available. Choose another video.");
  assert.match(videoPreparationDetail({ ...a, status: "processing" }, null, true), /Could not confirm/);
  assert.equal(videoPreparationDetail({ ...a, status: "uploading" }, 1.3, false), "Uploading… 100%");
  assert.equal(canUseVideoDraft("deleted"), false);
  assert.equal(canUseVideoDraft("failed"), false);
  assert.equal(canUseVideoDraft("processing"), true);
});
