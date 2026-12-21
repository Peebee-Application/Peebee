import assert from "node:assert/strict";
import { test } from "node:test";
import { startLearnCatalogRequest } from "./learn-catalog-request.js";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}

test("only the current Learn search can publish results or finish loading", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const old = deferred<string>();
  const current = deferred<string>();
  const events: string[] = [];
  const load = (p: Promise<string>, tag: string) => startLearnCatalogRequest({
    delayMs: 180, load: () => p, onStart: () => events.push("start " + tag),
    onSuccess: (data) => events.push(data), onError: () => events.push("error " + tag),
    onFinish: () => events.push("finish " + tag),
  });
  const cancel = load(old.promise, "old");
  t.mock.timers.tick(180);
  cancel();
  load(current.promise, "new");
  t.mock.timers.tick(180);
  current.resolve("new results");
  await Promise.resolve();
  old.resolve("stale results");
  await Promise.resolve();
  assert.deepEqual(events, ["start old", "start new", "new results", "finish new"]);
});

test("a superseded error is ignored and a current error can be retried", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const old = deferred<string>();
  const current = deferred<string>();
  const messages: string[] = [];
  const request = (p: Promise<string>) => startLearnCatalogRequest({
    delayMs: 150, load: () => p, onStart: () => {},
    onSuccess: (data) => messages.push(data),
    onError: (error) => messages.push((error as Error).message),
    onFinish: () => {},
  });
  const cancel = request(old.promise);
  t.mock.timers.tick(150);
  cancel();
  request(current.promise);
  t.mock.timers.tick(150);
  old.reject(new Error("old error"));
  current.reject(new Error("retryable error"));
  await Promise.resolve();
  request(Promise.resolve("recovered"));
  t.mock.timers.tick(150);
  await Promise.resolve();
  assert.deepEqual(messages, ["retryable error", "recovered"]);
});
