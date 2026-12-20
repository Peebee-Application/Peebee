import assert from "node:assert/strict";
import test from "node:test";
import { practiceTalentRequest } from "../../../../packages/shared/src/practice-talent.js";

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
