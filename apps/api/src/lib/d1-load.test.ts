import assert from "node:assert/strict";
import test from "node:test";
import { d1BackoffActive, isD1Overloaded, noteD1Overload, resetD1LoadForTests, runSweepChain, selectSweepLane } from "./d1-load.js";

const OVERLOAD = "D1_ERROR: D1 DB is overloaded. Too many resources consumed within a 10 second window.";

test("overload is recognised on the error or its cause", () => {
  assert.equal(isD1Overloaded(new Error(OVERLOAD)), true);
  const wrapped = new Error("query failed");
  wrapped.cause = new Error("Too many resources consumed within a 10 second window");
  assert.equal(isD1Overloaded(wrapped), true);
  assert.equal(isD1Overloaded(new Error("no such table: payments")), false);
  assert.equal(isD1Overloaded("overloaded"), true);
});

test("rotating sweeps take turns and payment sweeps stay on every tick", () => {
  const jobs = [
    { name: "payments", lane: "every" as const },
    { name: "topups", lane: "every" as const },
    ...Array.from({ length: 8 }, (_, index) => ({ name: `r${index}`, lane: "rotating" as const })),
  ];
  const seen = new Map<string, number>();
  for (let tick = 0; tick < 4; tick += 1) {
    const names = selectSweepLane(jobs, tick).map((job) => job.name);
    assert.deepEqual(names.slice(0, 2), ["payments", "topups"]);
    assert.equal(names.length, 4);
    for (const name of names.slice(2)) seen.set(name, (seen.get(name) ?? 0) + 1);
  }
  for (let index = 0; index < 8; index += 1) assert.equal(seen.get(`r${index}`), 1);
  assert.deepEqual(selectSweepLane(jobs, 4).map((job) => job.name), selectSweepLane(jobs, 0).map((job) => job.name));
});

test("an overloaded sweep stops the chain, and the next chain waits until the backoff is cleared", async () => {
  resetD1LoadForTests();
  try {
    const ran: string[] = [];
    const first = await runSweepChain([
      { name: "a", run: async () => { ran.push("a"); } },
      { name: "b", run: async () => { ran.push("b"); throw new Error(OVERLOAD); } },
      { name: "c", run: async () => { ran.push("c"); } },
    ]);
    assert.equal(first, "overloaded");
    assert.deepEqual(ran, ["a", "b"]);
    assert.equal(await runSweepChain([{ name: "d", run: async () => { ran.push("d"); } }]), "backed-off");
    assert.deepEqual(ran, ["a", "b"]);
    resetD1LoadForTests();
    const start = 1_000_000;
    noteD1Overload(start);
    assert.equal(d1BackoffActive(start + 59_000), true);
    assert.equal(d1BackoffActive(start + 60_000), false);
    resetD1LoadForTests();
    assert.equal(await runSweepChain([{ name: "d", run: async () => { ran.push("d"); } }]), "ok");
    assert.deepEqual(ran, ["a", "b", "d"]);
  } finally {
    resetD1LoadForTests();
  }
});
