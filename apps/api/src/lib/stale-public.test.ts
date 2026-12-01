import assert from "node:assert/strict";
import test from "node:test";
import { Hono } from "hono";
import { STALE_HEADER, publicStaleRule, publicStaleStorageKey } from "@peebee/shared";
import { createMemoryStaleStore, publicStaleMiddleware } from "./stale-public.js";

function appFor(store: ReturnType<typeof createMemoryStaleStore>, now: () => number) {
  const app = new Hono();
  app.onError((err, c) => c.json({ error: "internal_error", message: err.message }, 500));
  const pending: Promise<unknown>[] = [];
  app.use("*", publicStaleMiddleware({
    store,
    now,
    refreshMs: 1_000,
    isPractice: async (authorization) => authorization === "Bearer practice",
  }));
  app.get("/v1/settings", (c) => c.json({
    settings: { homeTemplates: { enabled: true }, ...(c.req.header("x-admin") ? { routingServerUrl: "https://secret.example/key" } : {}) },
  }));
  app.get("/v1/marketplace/spotlight", (c) => {
    if (c.req.header("x-fail") === "1") return c.json({ error: "internal_error" }, 500);
    if (c.req.header("x-down") === "1") throw new Error("D1 is down");
    return c.json({ spotlight: [{ id: "bread" }] });
  });
  app.get("/v1/marketplace/stores", (c) => c.json({ stores: [{ id: "near", lat: c.req.query("lat") }] }));
  app.get("/v1/spotlight/feed", (c) => c.json({ posts: [{ id: "p", liked: c.req.header("Authorization") ? true : false }] }));
  app.get("/v1/public/causes/:slug", (c) => {
    if (c.req.header("x-owner")) {
      c.header("Cache-Control", "private, no-store");
      return c.json({ cause: { slug: c.req.param("slug"), draft: true } });
    }
    c.header("Cache-Control", "public, max-age=15");
    return c.json({ cause: { slug: c.req.param("slug"), draft: false } });
  });
  app.get("/v1/wallet", (c) => c.json({ balance: 10 }));
  app.get("/v1/restaurants/me", () => { throw new Error("D1 is down"); });
  app.get("/v1/guest/config", (c) => c.json({ enabled: c.req.query("off") !== "1" }, c.req.query("off") === "1" ? 503 : 200));
  return {
    pending,
    fetch(path: string, init?: RequestInit) {
      return app.fetch(new Request(`https://api.peebee.online${path}`, init), {}, {
        waitUntil(promise: Promise<unknown>) { pending.push(promise); },
        passThroughOnException() {},
      } as never);
    },
  };
}

async function settle(pending: Promise<unknown>[]) {
  await Promise.all(pending);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await Promise.all(pending);
  pending.length = 0;
}

test("a public 500 or a thrown database error serves the last good copy", async () => {
  let clock = 1_000;
  const store = createMemoryStaleStore();
  const app = appFor(store, () => clock);
  const fresh = await app.fetch("/v1/marketplace/spotlight");
  assert.equal(fresh.status, 200);
  assert.equal(fresh.headers.get(STALE_HEADER), null);
  await settle(app.pending);
  assert.equal(store.puts, 1);

  const failed = await app.fetch("/v1/marketplace/spotlight", { headers: { "x-fail": "1" } });
  assert.equal(failed.status, 200);
  assert.equal(failed.headers.get(STALE_HEADER), "1");
  assert.deepEqual(await failed.json(), { spotlight: [{ id: "bread" }] });

  const thrown = await app.fetch("/v1/marketplace/spotlight", { headers: { "x-down": "1" } });
  assert.equal(thrown.status, 200);
  assert.equal(thrown.headers.get(STALE_HEADER), "1");
});

test("successful public reads refresh on a timer and skip personal, practice, and private copies", async () => {
  let clock = 5_000;
  const store = createMemoryStaleStore();
  const app = appFor(store, () => clock);
  await app.fetch("/v1/settings");
  await settle(app.pending);
  assert.equal(store.puts, 1);
  clock += 100;
  await app.fetch("/v1/settings");
  await settle(app.pending);
  assert.equal(store.puts, 1, "a second read inside the window does not write again");

  const admin = await app.fetch("/v1/settings", { headers: { "x-admin": "1" } });
  assert.equal((await admin.json() as { settings: { routingServerUrl?: string } }).settings.routingServerUrl, "https://secret.example/key");
  clock += 2_000;
  await app.fetch("/v1/settings", { headers: { "x-admin": "1", Authorization: "Bearer staff" } });
  await settle(app.pending);
  const saved = await store.get(await publicStaleStorageKey("/v1/settings", new URLSearchParams()));
  assert.equal(saved?.body.includes("routingServerUrl"), false);

  await app.fetch("/v1/wallet");
  await app.fetch("/v1/spotlight/feed", { headers: { Authorization: "Bearer customer" } });
  await app.fetch("/v1/settings", { headers: { Authorization: "Bearer practice" } });
  await app.fetch("/v1/public/causes/school", { headers: { "x-owner": "1", Authorization: "Bearer owner" } });
  await settle(app.pending);
  const before = store.puts;
  clock += 2_000;
  await app.fetch("/v1/marketplace/stores?lat=0.321&lng=32.581");
  await app.fetch("/v1/marketplace/stores?lat=0.324&lng=32.584");
  await settle(app.pending);
  assert.equal(store.puts, before + 1, "nearby points within about a kilometre share one copy");

  assert.equal(publicStaleRule("/v1/restaurants/me", new URLSearchParams()), null);
  assert.equal(publicStaleRule("/v1/wallet", new URLSearchParams()), null);
  assert.equal(publicStaleRule("/v1/auth/me", new URLSearchParams()), null);
  const denied = await app.fetch("/v1/restaurants/me");
  assert.equal(denied.status, 500);
  const guestOff = await app.fetch("/v1/guest/config?off=1");
  assert.equal(guestOff.status, 503, "a deliberate unavailable response stays unavailable");
});
