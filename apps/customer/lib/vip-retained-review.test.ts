import assert from "node:assert/strict";
import test from "node:test";
import type { ChauffeurHire } from "@peebee/shared";
import { vipRecordedServiceTime, vipRetainedAdjustmentReview, vipRetainedStatus } from "./vip-retained-review";

const hire: ChauffeurHire = {
  hours: 2, startedAt: "2026-12-27T20:00:00Z", endsAt: "2026-12-27T22:00:00Z",
  remainingSeconds: 3600, driverConfirmedAt: null,
};
const proposal: NonNullable<ChauffeurHire["adjustment"]> = {
  id: "fixture-extension", kind: "extension", status: "proposed",
  duration_minutes: 60, amount: 40000, proposed_end_at: "2026-12-27T23:00:00Z", reason: "Additional service",
};

test("a service window crossing local midnight shows Uganda date and time", () => {
  assert.match(vipRecordedServiceTime(hire.endsAt)!, /28/);
  assert.match(vipRecordedServiceTime(hire.endsAt)!, /EAT$/);
  assert.equal(vipRecordedServiceTime("not a date"), null);
});

test("an extension review distinguishes recorded and proposed end", () => {
  const result = vipRetainedAdjustmentReview({ ...hire, adjustment: proposal })!;
  assert.equal(result.currentEnd, vipRecordedServiceTime(hire.endsAt));
  assert.equal(result.proposedEnd, vipRecordedServiceTime(proposal.proposed_end_at));
  assert.notEqual(result.proposedEnd, result.currentEnd);
  assert.match(result.note, /not the current service window/);
});

test("an agreed early end still undergoing review does not imply approved refund", () => {
  const result = vipRetainedAdjustmentReview({ ...hire, adjustment: {
    ...proposal, kind: "early_end", status: "review", proposed_end_at: "2026-12-27T21:00:00Z",
  } })!;
  assert.match(result.note, /early end and any refund are not confirmed/);
});

test("a service dispute is not shown as a proposed new end", () => {
  const result = vipRetainedAdjustmentReview({ ...hire, adjustment: { ...proposal, kind: "dispute", status: "review" } })!;
  assert.equal(result.proposedEnd, null);
  assert.match(result.note, /not a completed resolution/);
});

test("elapsed, paused and recorded completion are distinct service states", () => {
  assert.match(vipRetainedStatus({ ...hire, remainingSeconds: 0 }), /Awaiting completion confirmation/);
  assert.match(vipRetainedStatus({ ...hire, pausedUntil: "2026-12-27T21:10:00Z" }), /Agreed break until/);
  assert.match(vipRetainedStatus({ ...hire, remainingSeconds: 0, driverConfirmedAt: "2026-12-27T22:03:00Z" }), /completion recorded/);
  assert.match(vipRetainedStatus(hire), /60 min remaining/);
});
