import assert from "node:assert/strict";
import test from "node:test";
import { classifyVipRefundDestination } from "./vip-refund-policy.js";

test("Audit 05 VIP-DA02: classifyVipRefundDestination separates wallet-only from mobile-money and mixed funding", () => {
  assert.deepEqual(classifyVipRefundDestination(["wallet"]), {
    eligibleForPrimaryWalletRefund: true,
    refundDestination: "primary_wallet",
    fundingSources: ["wallet"],
  });

  assert.deepEqual(classifyVipRefundDestination(["mtn_momo"]), {
    eligibleForPrimaryWalletRefund: false,
    refundDestination: "manual_rail_reconciliation",
    fundingSources: ["mtn_momo"],
  });

  assert.deepEqual(classifyVipRefundDestination(["wallet", "airtel_money"]), {
    eligibleForPrimaryWalletRefund: false,
    refundDestination: "manual_rail_reconciliation",
    fundingSources: ["wallet", "airtel_money"],
  });

  assert.deepEqual(classifyVipRefundDestination([]), {
    eligibleForPrimaryWalletRefund: false,
    refundDestination: "manual_rail_reconciliation",
    fundingSources: [],
  });
});
