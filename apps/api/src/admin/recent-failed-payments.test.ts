import assert from "node:assert/strict";
import test from "node:test";
import { lateFlagsByPayment, latePaymentFlag } from "./recent-failed-payments.js";

test("late flag follows the newest provider operation for each payment", () => {
  assert.equal(latePaymentFlag("late_credited", "successful"), "credited");
  assert.equal(latePaymentFlag("timed_out", "unknown"), "watching");
  assert.equal(latePaymentFlag("timed_out", "pending"), "watching");
  assert.equal(latePaymentFlag("timed_out", "failed"), null);
  assert.equal(latePaymentFlag("timed_out", "successful"), null);
  assert.equal(latePaymentFlag("provider_confirmed_failed", "failed"), null);

  const flags = lateFlagsByPayment([
    { business_id: "p1", failure_code: "timed_out", status: "unknown", created_at: "2026-01-01 00:00:00" },
    { business_id: "p1", failure_code: "late_credited", status: "successful", created_at: "2026-01-02 00:00:00" },
    { business_id: "p2", failure_code: "timed_out", status: "pending", created_at: "2026-01-01 00:00:00" },
  ]);
  assert.equal(flags.get("p1"), "credited");
  assert.equal(flags.get("p2"), "watching");
  assert.equal(flags.has("p3"), false);
});
