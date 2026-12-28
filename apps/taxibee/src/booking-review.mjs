// Pure presentation rules shared by the live booking review and local fixtures.
const phone = value => typeof value === 'string' && /^[+0-9 ()-]{7,20}$/.test(value.trim()) && value.replace(/\D/g, '').length >= 7;

export function delegatedReviewIssue(state, enabled, acknowledged) {
  if (!state.isBookingForSomeoneElse) return null;
  if (!enabled) return 'Booking for someone else is switched off.';
  if (String(state.otherTravelerName || '').trim().length < 2 || !phone(state.otherTravelerPhone)) {
    return 'Enter the passenger’s name and phone on the booking screen.';
  }
  if (String(state.emergencyContact || '').trim() && !phone(state.emergencyContact)) {
    return 'Enter a valid passenger emergency contact, or leave it blank.';
  }
  return acknowledged ? null : 'Review the passenger details and confirm their permission before booking.';
}

export function cancellationReviewText(terms, money) {
  if (!terms.allowed) return terms.reason || 'This booking cannot be cancelled now.';
  return [
    'Current cancellation estimate:',
    terms.fee > 0 ? `Fee retained: ${money(terms.fee)}.` : 'No cancellation fee.',
    terms.refund > 0 ? `Wallet refund: ${money(terms.refund)}.` : 'No wallet refund.',
    'The final amount follows Peebee’s current terms at cancellation.',
  ].join(' ');
}

export function sameCancellationReview(a, b) {
  return a.allowed && b.allowed && a.fee === b.fee && a.refund === b.refund;
}
