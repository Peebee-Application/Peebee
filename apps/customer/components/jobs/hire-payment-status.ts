type PaymentMode = "escrow" | "direct";

/** A recorded approval or release is not independent proof of a payment. */
export function hirePaymentStatus(mode: PaymentMode, status: string, heldText: string): string {
  if (mode === "direct") return "Direct payment arrangement. Peebee records progress and its fees, not proof that the worker received payment.";
  if (status === "active" || status === "disputed") return `${heldText} recorded in escrow. Check Wallet or support for settlement confirmation.`;
  return "Escrow contract closed. Check recorded releases and refunds; this status alone does not confirm payment.";
}

export function hireMilestoneAction(mode: PaymentMode, status: string, amount: string): string {
  if (mode === "direct") return status === "submitted" ? "Approve submitted step" : "Record step approval";
  return status === "submitted" ? `Approve and release ${amount}` : `Release ${amount} now`;
}

export function hireMilestoneDue(mode: PaymentMode): string {
  return mode === "direct" ? "scheduled automatic approval" : "scheduled automatic release";
}
