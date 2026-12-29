import assert from "node:assert/strict";
import test from "node:test";
import { gasWithdrawalDisclosure } from "./payout-disclosure.js";

test("Audit 15 FUEL-DA03: live withdrawals disclose manual admin recording and never claim external proof", () => {
  const completed = gasWithdrawalDisclosure({ environment: "live", status: "completed", provider_ref: "MTN-123" });
  assert.equal(completed.settlementBasis, "manual_admin_record");
  assert.equal(completed.externalProofVerified, false);
  assert.match(completed.payoutDisclosure, /manual/i);

  const pending = gasWithdrawalDisclosure({ environment: "live", status: "pending" });
  assert.equal(pending.settlementBasis, "manual_admin_record");
  assert.equal(pending.externalProofVerified, false);

  const sandbox = gasWithdrawalDisclosure({ environment: "sandbox", status: "completed", provider_ref: "sandbox-simulated" });
  assert.equal(sandbox.settlementBasis, "sandbox_simulated");
  assert.equal(sandbox.externalProofVerified, false);
  assert.match(sandbox.payoutDisclosure, /no real money/i);
});
