/** A recorded purchase/merchant balance state is not evidence of external payout. */
export function merchantPaymentPresentation(payment: {
  status: string;
  delivery_pending?: boolean;
  risk_state?: string;
}) {
  const { status, delivery_pending, risk_state } = payment;
  switch (status) {
    case "awaiting_confirmation":
      return { label: "Awaiting confirmation", detail: "Confirmation is not a payout.", tone: "pending" } as const;
    case "held":
      return {
        label: delivery_pending ? "Funds held · awaiting customer receipt" : "Funds held",
        detail: risk_state && risk_state !== "passed"
          ? "Funds are not available for withdrawal. Additional review remains recorded."
          : "Funds are not available for withdrawal.",
        tone: "pending",
      } as const;
    case "available":
      return { label: "Available in merchant balance", detail: "Available balance is not an external payout.", tone: "recorded" } as const;
    case "settlement_pending":
      return { label: "Payout pending", detail: "Awaiting settlement confirmation.", tone: "pending" } as const;
    case "paid":
      return { label: "Payout recorded", detail: "Check the settlement receipt for external payment confirmation.", tone: "recorded" } as const;
    case "declined":
      return { label: "Declined", detail: "No completed payment is recorded.", tone: "attention" } as const;
    case "expired":
      return { label: "Expired", detail: "This request is no longer active.", tone: "attention" } as const;
    case "reversed":
      return { label: "Reversal recorded", detail: "Check reconciliation for the final balance.", tone: "attention" } as const;
    case "disputed":
      return { label: "Disputed", detail: "The payment is under review.", tone: "attention" } as const;
    case "failed":
      return { label: "Unsuccessful", detail: "Check the transaction record before retrying.", tone: "attention" } as const;
    default:
      return { label: "Status unconfirmed", detail: "Check the transaction record.", tone: "attention" } as const;
  }
}
