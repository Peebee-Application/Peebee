/** Pure VIP-DA02 rail classifier: distinguishes wallet-only auto-refund from external/mixed-funded bookings needing Finance rail reconciliation. */
export function classifyVipRefundDestination(providers: readonly string[]): {
  eligibleForPrimaryWalletRefund: boolean;
  refundDestination: "primary_wallet" | "manual_rail_reconciliation";
  fundingSources: string[];
} {
  const fundingSources = [...new Set(providers.map((p) => p.trim().toLowerCase()).filter(Boolean))];
  const walletOnly = fundingSources.length > 0 && fundingSources.every((p) => p === "wallet");
  return {
    eligibleForPrimaryWalletRefund: walletOnly,
    refundDestination: walletOnly ? "primary_wallet" : "manual_rail_reconciliation",
    fundingSources,
  };
}
