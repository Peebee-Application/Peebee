import type { TaxipressBooking, TaxipressLuggageType } from "@peebee/shared";

/** Separate a priced item (including a genuinely free item) from an unresolved stage assessment. */
export function summarizeLuggageQuote(
  enabled: boolean,
  offeredTypes: readonly TaxipressLuggageType[],
  prices: Partial<Record<TaxipressLuggageType, number | null>>,
  luggage: Partial<Record<TaxipressLuggageType, number>>,
) {
  let pricedAmount = 0;
  let selectedCount = 0;
  let assessmentCount = 0;
  if (enabled) for (const type of offeredTypes) {
    const qty = Math.max(0, Math.round(luggage[type] ?? 0));
    selectedCount += qty;
    const price = prices[type];
    if (price == null) assessmentCount += qty;
    else pricedAmount += price * qty;
  }
  return { pricedAmount, selectedCount, assessmentCount };
}

/** Use saved booking amounts, never today's luggage prices, for a historical ticket. */
export function bookedFareBreakdown(booking: Pick<TaxipressBooking, "amount" | "details" | "seatChoiceFee">) {
  const luggage = booking.details?.luggageAmount;
  const seatChoice = booking.seatChoiceFee ?? 0;
  if (luggage == null || ![booking.amount, luggage, seatChoice].every((n) => Number.isSafeInteger(n) && n >= 0)
      || luggage + seatChoice > booking.amount) return null;
  return { passengerFare: booking.amount - luggage - seatChoice, luggage, seatChoice };
}

/** Transport state alone is not evidence that cash was collected or a settlement receipt exists. */
export function ticketPayment(booking: Pick<TaxipressBooking, "status" | "paymentStatus" | "receiptRef">): {
  label: string; stamp: { label: string; tone: "cancelled" | "paid" | "pending" };
} {
  if (booking.paymentStatus === "cancelled" || booking.status === "cancelled" || booking.status === "no_show")
    return { label: "Cancelled", stamp: { label: "CANCELLED", tone: "cancelled" } };
  if (booking.receiptRef && (booking.status === "boarded" || booking.status === "completed"))
    return { label: "Settlement receipt recorded", stamp: { label: "SETTLED", tone: "paid" } };
  if (booking.paymentStatus === "paid") return { label: "Paid in app", stamp: { label: "PAID", tone: "paid" } };
  if (booking.paymentStatus === "pay_driver") return {
    label: booking.status === "booked" ? "Pay the driver" : "Cash payment — no settlement receipt",
    stamp: { label: "CASH", tone: "pending" },
  };
  return { label: "Payment due", stamp: { label: "PENDING", tone: "pending" } };
}

/** Clearly show even a full retention, where the wallet refund is zero. */
export function cancellationQuote({ fee, refund }: TaxipressBooking["cancel"]): string {
  const ugx = (amount: number) => `UGX ${amount.toLocaleString("en-UG")}`;
  if (fee > 0) return refund > 0
    ? `Current cancellation estimate: ${ugx(fee)} retained; ${ugx(refund)} to your wallet.`
    : `Current cancellation estimate: ${ugx(fee)} retained; no wallet refund.`;
  if (refund > 0) return `Current cancellation estimate: ${ugx(refund)} to your wallet, no cancellation fee.`;
  return "Cancel this booking and give the seats back? No wallet refund is quoted.";
}

/** A ticket belongs to its booking account, but its traveller may be someone else. */
export function taxipressTicketAudience(booking: Pick<TaxipressBooking, "sharedWithMe" | "details">): "recipient" | "booker" | "traveller" {
  if (booking.sharedWithMe) return "recipient";
  return booking.details?.forSomeoneElse ? "booker" : "traveller";
}

export function taxipressTicketBoardingReady(booking: Pick<TaxipressBooking, "status" | "paymentStatus" | "ticketCode" | "openTicket">): boolean {
  return booking.status === "booked" && !!booking.ticketCode && !booking.openTicket?.expired
    && (booking.paymentStatus === "paid" || booking.paymentStatus === "pay_driver");
}

/** Only a ready, share-enabled booking account ticket has a handoff action. */
export function taxipressTicketHandoffReady(booking: TaxipressBooking): boolean {
  return !booking.sharedWithMe && !!booking.publicViewToken && taxipressTicketBoardingReady(booking);
}

export function taxipressBoardingInstruction(booking: Pick<TaxipressBooking, "sharedWithMe" | "details">): string {
  return taxipressTicketAudience(booking) === "booker"
    ? "The travelling passenger shows this ticket to the driver when boarding."
    : "Show this ticket to the driver when you board.";
}

export function taxipressTravelMessage(booking: Pick<TaxipressBooking, "status" | "sharedWithMe" | "details">): string {
  if (taxipressTicketAudience(booking) === "booker")
    return booking.status === "completed" ? "The passenger's trip is complete." : "The passenger has boarded.";
  return booking.status === "completed" ? "Trip complete. Thank you for travelling with Taxipress." : "You're on board. Have a good trip.";
}
