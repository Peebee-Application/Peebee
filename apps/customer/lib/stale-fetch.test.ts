import assert from "node:assert/strict";
import test from "node:test";
import { SAVED_COPY_MESSAGE, STALE_HEADER } from "@peebee/shared";
import { clearPersonalStale, currentUserId, resetStaleState, staleSnapshot, useMemoryStaleBackend } from "./stale-cache";
import { createStaleFetch } from "./stale-fetch";

function installUser(id: string | null) {
  const values = new Map<string, string>();
  if (id) values.set("peebee_customer_user", JSON.stringify({ id, name: "Amina" }));
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
      key: (index: number) => [...values.keys()][index] ?? null,
      get length() { return values.size; },
    },
  });
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage, location: { origin: "https://app.peebee.online" } } });
}

test("public and personal reads fall back after a 500, and a wallet change stays read-only", async () => {
  resetStaleState();
  useMemoryStaleBackend();
  installUser("user-a");
  assert.equal(currentUserId(), "user-a");
  const seen: string[] = [];
  let settings = 0;
  const base = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    seen.push(url.pathname);
    if (url.pathname === "/v1/settings") {
      settings += 1;
      if (settings === 1) return new Response(JSON.stringify({ settings: { homeTemplates: { enabled: true } } }), { status: 200, headers: { "content-type": "application/json" } });
      return new Response(JSON.stringify({ error: "internal_error" }), { status: 500, headers: { "content-type": "application/json" } });
    }
    if (url.pathname === "/v1/wallet") {
      if (seen.filter((path) => path === "/v1/wallet").length === 1) {
        return new Response(JSON.stringify({ balance: 4200 }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response("down", { status: 500 });
    }
    return new Response(JSON.stringify({ error: "internal_error" }), { status: 500, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  const fetchImpl = createStaleFetch(base);

  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
  const first = await fetchImpl("https://api.peebee.online/v1/settings");
  assert.equal((await first.json() as { settings: { homeTemplates: { enabled: boolean } } }).settings.homeTemplates.enabled, true);
  await flush();
  assert.equal(staleSnapshot().public, false);
  const second = await fetchImpl("https://api.peebee.online/v1/settings");
  assert.equal(second.status, 200);
  assert.equal(second.headers.get(STALE_HEADER), "1");
  assert.equal(staleSnapshot().public, true);

  await fetchImpl("https://api.peebee.online/v1/wallet");
  await flush();
  const wallet = await fetchImpl("https://api.peebee.online/v1/wallet");
  assert.equal((await wallet.json() as { balance: number }).balance, 4200);
  assert.equal(staleSnapshot().personal, true);
  const send = await fetchImpl("https://api.peebee.online/v1/wallet/transfer", { method: "POST", body: "{}" });
  assert.equal(send.status, 503);
  assert.equal((await send.json() as { message: string }).message, SAVED_COPY_MESSAGE);

  installUser("user-b");
  const other = await fetchImpl("https://api.peebee.online/v1/wallet");
  assert.equal(other.status, 500, "another account does not receive the saved wallet");
  const shared = await fetchImpl("https://api.peebee.online/v1/settings");
  assert.equal(shared.status, 200, "home designs stay available after switching account");

  await clearPersonalStale("user-a");
  installUser("user-a");
  const gone = await fetchImpl("https://api.peebee.online/v1/wallet");
  assert.equal(gone.status, 500);
});
