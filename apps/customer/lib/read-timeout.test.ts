import assert from "node:assert/strict";
import test from "node:test";
import { createReadTimeoutFetch } from "./read-timeout";
import { createStaleFetch } from "./stale-fetch";
import { resetStaleState, useMemoryStaleBackend, rememberResponse, staleSnapshot } from "./stale-cache";

const hanging = (async (_input, init) => new Promise<Response>((_resolve, reject) => {
  const signal = init?.signal;
  if (signal?.aborted) reject(signal.reason);
  else signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
})) as typeof fetch;

test("a stalled GET is aborted and caller cancellation is preserved", async () => {
  const fetchRead = createReadTimeoutFetch(hanging, () => 10);
  await assert.rejects(fetchRead("https://api.example/v1/settings"), { name: "TimeoutError" });
  const caller = new AbortController();
  const pending = fetchRead(new Request("https://api.example/v1/settings", { signal: caller.signal }));
  caller.abort();
  await assert.rejects(pending, { name: "AbortError" });
});

test("the deadline covers a JSON body that stalls after headers", async () => {
  const base = (async (_input, init) => new Response(new ReadableStream({
    start(controller) { init?.signal?.addEventListener("abort", () => controller.error(init.signal!.reason), { once: true }); },
  }), { headers: { "content-type": "application/json" } })) as typeof fetch;
  await assert.rejects(createReadTimeoutFetch(base, () => 10)("https://api.example/v1/wallet"), { name: "TimeoutError" });
});

test("a timed-out settings read uses the existing explicitly marked saved-copy path", async () => {
  resetStaleState(); useMemoryStaleBackend();
  const url = new URL("https://api.example/v1/settings");
  await rememberResponse("public", null, url, Response.json({ settings: { clientReadTimeoutSeconds: 8 } }));
  const response = await createStaleFetch(createReadTimeoutFetch(hanging, () => 10))(url);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-peebee-stale"), "1");
  assert.equal(staleSnapshot().public, true);
});

test("writes are passed through once with their original signal; successful and empty reads still work", async () => {
  const original = { method: "POST", body: "{}", signal: new AbortController().signal };
  let seen: RequestInit | undefined, calls = 0;
  const base = (async (_input, init) => { calls++; seen = init; return Response.json({ ok: true }); }) as typeof fetch;
  const fetchRead = createReadTimeoutFetch(base, () => 10);
  await fetchRead("https://api.example/v1/orders", original);
  assert.equal(calls, 1); assert.equal(seen, original);
  assert.deepEqual(await (await fetchRead("https://api.example/v1/settings")).json(), { ok: true });
  const empty = createReadTimeoutFetch((async () => new Response(null, { status: 204, headers: { "content-type": "application/json" } })) as typeof fetch, () => 10);
  assert.equal((await empty("https://api.example/v1/settings")).status, 204);
});
