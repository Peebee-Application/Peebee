/** Closed order status takes priority over any last recorded logistics stage. */
export function laundryClosedStatus(status: string): { title: string; detail: string } | null {
  switch (status) {
    case "cancelled": return { title: "Laundry order cancelled", detail: "Live tracking has ended. Check your Wallet or contact support for the payment outcome." };
    case "expired": return { title: "Laundry order expired", detail: "Live tracking has ended. Check your Wallet or contact support for the payment outcome." };
    case "refunded": return { title: "Laundry order marked refunded", detail: "Live tracking has ended. Check your Wallet for the recorded refund." };
    default: return null;
  }
}
