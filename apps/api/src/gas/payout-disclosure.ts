/**
 * FUEL-DA03: Station withdrawals are admin-recorded manual outcomes (or sandbox simulations),
 * never independently verified external bank/Mobile Money transfers.
 */
export function gasWithdrawalDisclosure(row: {
  environment?: unknown;
  status?: unknown;
  provider_ref?: unknown;
}): {
  settlementBasis: "sandbox_simulated" | "manual_admin_record";
  externalProofVerified: false;
  payoutDisclosure: string;
} {
  const isSandbox = String(row.environment ?? "live") === "sandbox" || row.provider_ref === "sandbox-simulated";
  if (isSandbox) {
    return {
      settlementBasis: "sandbox_simulated",
      externalProofVerified: false,
      payoutDisclosure: "Simulated sandbox payout; no real money moved.",
    };
  }
  return {
    settlementBasis: "manual_admin_record",
    externalProofVerified: false,
    payoutDisclosure: "Admin-recorded manual payout status; not independently verified by an automated bank or Mobile Money rail.",
  };
}
