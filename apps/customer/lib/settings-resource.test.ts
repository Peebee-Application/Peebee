import assert from "node:assert/strict";
import test from "node:test";
import { createSettingsResource } from "./settings-resource";

test("simultaneous settings callers share a request, while later loads revalidate the snapshot", async () => {
  let calls = 0;
  let release!: (value: number) => void;
  const resource = createSettingsResource(() => { calls++; return new Promise<number>(resolve => { release = resolve; }); }, () => "user-a:live");
  const first = resource.load(), second = resource.load();
  assert.equal(first, second);
  await Promise.resolve();
  assert.equal(calls, 1);
  release(1); await first;
  assert.equal(resource.getSnapshot(), 1);
  const next = resource.load();
  assert.equal(resource.getSnapshot(), 1, "old settings remain renderable during refresh");
  await Promise.resolve(); release(2); await next;
  assert.equal(calls, 2);
  assert.equal(resource.getSnapshot(), 2);
});

test("late responses cannot publish into another account or practice session; failed reads can retry", async () => {
  let scope = "a:live", notifications = 0;
  let release!: (value: string) => void;
  let fail = false;
  const resource = createSettingsResource(() => fail ? Promise.reject(new Error("offline")) : new Promise<string>(resolve => { release = resolve; }), () => scope);
  const unsubscribe = resource.subscribe(() => notifications++);
  const old = resource.load(); await Promise.resolve();
  scope = "b:live"; release("old"); await old;
  assert.equal(resource.getSnapshot(), null);
  assert.equal(notifications, 0);
  const live = resource.load(); await Promise.resolve(); release("new"); await live;
  assert.equal(notifications, 1);
  scope = "b:practice";
  assert.equal(resource.getSnapshot(), null);
  fail = true; await assert.rejects(resource.load(), /offline/);
  fail = false;
  const retry = resource.load(); await Promise.resolve(); release("practice"); await retry;
  assert.equal(resource.getSnapshot(), "practice");
  unsubscribe();
});
