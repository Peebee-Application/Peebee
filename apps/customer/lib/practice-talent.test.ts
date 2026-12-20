import assert from "node:assert/strict";
import test from "node:test";
import { practiceTalentRequest } from "@peebee/shared/practice-talent";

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

test("practice profiles ignore old unlocks and active hires; unlock attempts cannot reveal numbers", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  } } });
  try {
    const call = (id: string, method = "GET", suffix = "") => practiceTalentRequest(`/v1/talent/workers/${id}${suffix}`, method, {}, new URLSearchParams());
    await call("pw_moses").json();
    const state = JSON.parse(storage.get("peebee_practice_talent_v1")!);
    state.unlocked.push("pw_moses");
    storage.set("peebee_practice_talent_v1", JSON.stringify(state));
    for (const id of ["pw_moses", "pw_david"]) {
      // David already has a running hire in the sample state.
      const profile = await call(id).json();
      assert.equal(profile.worker.phone, null);
      assert.equal(profile.phoneLocked, true);
      const unlock = call(id, "POST", "/unlock-contact");
      assert.equal(unlock.status, 403);
      const body = await unlock.json();
      assert.equal(body.error, "profile_contact_private");
      assert.equal(body.phone, undefined);
    }
    const after = JSON.parse(storage.get("peebee_practice_talent_v1")!);
    assert.deepEqual(after.unlocked, ["pw_moses"]);
    assert.equal(after.wallet, state.wallet);
  } finally {
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("Practice Hire retains both dates and fills only after all requested workers are hired", async (t) => {
  const memory = new Map<string, string>();
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => memory.set(key, value),
  } } });
  t.after(() => original ? Object.defineProperty(globalThis, "window", original) : Reflect.deleteProperty(globalThis, "window"));
  const call = (path: string, body?: object) => practiceTalentRequest(`/v1/talent${path}`, body ? "POST" : "GET", body ?? {}, new URLSearchParams());
  const input = { type: "hiring", categoryId: "tcat_cleaning", title: "Synthetic hiring plan", description: "Private Practice fixture only.", budgetMaxUgx: 100_000,
    workersNeeded: 2, startsAt: "2030-12-31", plannedEndDay: "2031-03-30", deadline: "2030-12-29" };
  assert.equal((await call("/jobs", { ...input, startsAt: "2031-02-31" }).json()).error, "invalid_date");
  const post = await call("/jobs", input);
  assert.equal(post.status, 201);
  const { job } = await post.json();
  assert.equal(job.startsAt, "2030-12-30T21:00:00.000Z");
  assert.equal(job.plannedEndDay, "2031-03-30");
  const { applicants } = await call(`/jobs/${job.id}/applications`).json();
  assert.equal(applicants.length, 2);
  const hire = (i: number) => call(`/applications/${applicants[i].id}/hire`, {});
  assert.equal(hire(0).status, 200);
  assert.equal((await call(`/jobs/${job.id}`).json()).job.status, "open");
  assert.equal((await hire(0).json()).repeated, true);
  assert.equal(hire(1).status, 200);
  assert.equal((await call(`/jobs/${job.id}`).json()).job.status, "filled");
});
