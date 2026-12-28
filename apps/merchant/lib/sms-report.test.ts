import test from "node:test";
import assert from "node:assert/strict";
import { smsReportStatus, smsRecordedCost } from "./sms-report";
// Ordinary presentation checks, no external messages or provider access.
test("merchant SMS presentation preserves recorded zero and separates provider acceptance from delivery", () => {
  assert.equal(smsRecordedCost(0), "UGX 0");
  assert.equal(smsRecordedCost(35), "UGX 35");
  assert.equal(smsRecordedCost(undefined), "Cost not reported");
  assert.match(smsReportStatus("delivered").label, /delivery unverified/);
  assert.match(smsReportStatus("sent").label, /delivery unverified/);
  assert.equal(smsReportStatus("simulated").label, "Simulated — not sent");
  assert.equal(smsReportStatus("failed").tone, "error");
});
