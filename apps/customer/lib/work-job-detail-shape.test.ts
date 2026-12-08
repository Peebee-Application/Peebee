import assert from "node:assert/strict";
import { test } from "node:test";
import { hasWorkJob } from "./work-job-detail-shape";

test("a job detail response with a job is renderable", () => {
  assert.equal(hasWorkJob({ job: { id: "wjob_1", service: { type: "fix" } }, actions: [], offers: [], timeline: [] }), true);
});

test("a not-found body delivered as 200 is treated as a missing job", () => {
  assert.equal(hasWorkJob({ error: "not_found", message: "Job not found" }), false);
  assert.equal(hasWorkJob({ job: null }), false);
  assert.equal(hasWorkJob({ job: {} }), false);
  assert.equal(hasWorkJob(null), false);
  assert.equal(hasWorkJob(undefined), false);
});
