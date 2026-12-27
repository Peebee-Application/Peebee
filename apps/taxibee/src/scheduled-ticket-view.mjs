/** Presentation only: departure and collection records are separate evidence. */
export function scheduledTicketView(ticket, now = Date.now()) {
  const state = String(ticket.state || 'unknown');
  const paid = Number(ticket.paid) === 1;
  const pending = Number(ticket.pending) === 1;
  const raw = String(ticket.departsAt || '');
  const departure = Date.parse(raw.replace(' ', 'T') + (raw.endsWith('Z') ? '' : 'Z'));
  const future = Number.isFinite(departure) && departure > now;
  const upcoming = state === 'reserved' && ticket.departureState === 'published' && !ticket.queueId && future;
  const converted = state === 'converted' && !!ticket.bookingId && !!ticket.queueId;
  return {
    converted,
    bookingLabel: converted ? 'Checked in at stage — open your boarding ticket'
      : state === 'cancelled' ? 'Cancelled'
      : state === 'reserved' && ticket.departureState === 'cancelled' ? 'Departure cancelled — check for an updated outcome'
      : state === 'reserved' && !future ? 'Departure time reached — refresh for stage status'
      : state === 'reserved' ? 'Reserved' : 'Check current booking status',
    paymentLabel: state === 'cancelled' ? (paid ? 'Collection recorded; check refund outcome' : pending ? 'Collection confirmation pending' : 'No confirmed collection')
      : paid ? 'Payment received' : pending ? 'Provider confirmation pending' : 'Payment required',
    canPay: upcoming && !paid && !pending,
    canCancel: upcoming && !pending,
    canCalendar: upcoming && paid,
    showReference: upcoming && paid && !!ticket.ticketCode,
  };
}

export function unlinkedScheduledTickets(scheduled, stageBookings) {
  const ids = new Set(stageBookings.map(b => b.id));
  return scheduled.filter(t => !(t.state === 'converted' && t.bookingId && ids.has(t.bookingId)));
}
