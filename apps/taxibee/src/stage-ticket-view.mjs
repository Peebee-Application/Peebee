/** Describe recorded trip state separately from payment and settlement evidence. */
export function stageTicketView(booking) {
  const closed = booking.status === 'cancelled' || booking.status === 'no_show' || booking.paymentStatus === 'cancelled';
  const boardingReady = !closed && booking.status === 'booked' && !!booking.ticketCode
    && !booking.openTicket?.expired && ['paid','pay_driver'].includes(booking.paymentStatus);
  const journey = closed
    ? booking.outcome?.kind === 'taxi_removed' ? 'Taxi removed — booking cancelled'
      : booking.status === 'no_show' ? 'Passenger marked absent' : 'Booking cancelled'
    : booking.status === 'completed' ? 'Transport completed'
    : booking.status === 'boarded' ? 'Passenger boarded — transport not yet recorded complete'
    : booking.openTicket?.expired ? 'Open ticket expired'
    : boardingReady ? 'Reserved — ready for boarding' : 'Reserved — not ready for boarding';
  const receiptRecorded = !!booking.receiptRef;
  const payment = closed ? 'Booking closed — see recorded outcome'
    : receiptRecorded ? 'Settlement receipt recorded'
    : booking.paymentStatus === 'paid' ? 'Paid in app — no settlement receipt shown'
    : booking.paymentStatus === 'pay_driver' ? booking.status === 'booked' ? 'Cash due at stage' : 'Cash booking — no settlement receipt shown'
    : 'Payment required';
  return {boardingReady, journey, payment, receiptRecorded, amountLabel:'Booked amount', closed};
}
export function stageOutcomeText(outcome, money) {
  if (!outcome) return 'No cancellation or refund outcome recorded on this ticket.';
  return `Recorded outcome: ${money(outcome.fee)} retained; ${money(outcome.refunded)} wallet refund recorded.`;
}
