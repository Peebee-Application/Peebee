import assert from "node:assert/strict";
import test from "node:test";
import { practiceTalentRequest } from "../../../../packages/shared/src/practice-talent.js";

test("Practice Work uses available and rate-unit filters and repeats one posted job", async (t) => {
  const memory = new Map<string, string>();
  const old = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => memory.set(key, value),
  } } });
  t.after(() => old ? Object.defineProperty(globalThis, "window", old) : Reflect.deleteProperty(globalThis, "window"));
  const request = (path: string, query = "", data?: object) => practiceTalentRequest(`/v1/talent${path}`, data ? "POST" : "GET", data ?? {}, new URLSearchParams(query));
  const any = await (await request("/workers")).json();
  const only = await (await request("/workers", "availableNow=1")).json();
  assert.ok(any.total > only.total);
  assert.ok(only.workers.every((w: { availability: string }) => w.availability === "available"));
  const rated = await (await request("/workers", "rateType=job&maxRate=9000")).json();
  assert.deepEqual(rated.workers.map((w: { id: string }) => w.id), ["pw_peter"]);
  const post = { type: "gig", categoryId: "tcat_repairs", title: "Practice work", description: "Synthetic work", budgetMaxUgx: 20_000, workersNeeded: 3,
    area: "Ntinda", lat: 0.3476, lng: 32.6126, autoInviteTop: true, idempotencyKey: "same-work-post" };
  const a = await (await request("/jobs", "", post)).json();
  const b = await (await request("/jobs", "", post)).json();
  assert.equal(a.autoInvited, 1);
  assert.equal(b.autoInvited, 1);
  assert.equal(a.job.id, b.job.id);
  assert.equal(b.repeated, true);
});
