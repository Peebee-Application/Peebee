import test from 'node:test';
import assert from 'node:assert/strict';
import { scheduledTicketView, unlinkedScheduledTickets } from './scheduled-ticket-view.mjs';
const now = Date.parse('2026-12-27T12:00:00Z');
const ticket = { id:'test-slot', state:'reserved', departureState:'published', departsAt:'2026-12-27T13:00:00Z', ticketCode:'TEST' };

test('scheduled ticket actions follow the recorded stage and payment status', () => {
  const unpaid = scheduledTicketView(ticket, now);
  assert.equal(unpaid.canPay, true);
  assert.equal(unpaid.showReference, false);
  const pending = scheduledTicketView({...ticket, pending:1}, now);
  assert.equal(pending.canPay, false);
  assert.equal(pending.canCancel, false);
  const paid = scheduledTicketView({...ticket, paid:1}, now);
  assert.equal(paid.canCalendar, true);
  assert.equal(paid.showReference, true);
  assert.equal(paid.canPay, false);
  assert.equal(scheduledTicketView(ticket, now+7200000).canPay, false);
});

test('converted and cancelled departures do not show reservation actions or invent refunds', () => {
  const converted = {...ticket,state:'converted',bookingId:'booking-1',queueId:'queue-1',paid:1};
  assert.equal(scheduledTicketView(converted, now).converted, true);
  assert.equal(scheduledTicketView(converted, now).canCancel, false);
  const cancelled = scheduledTicketView({...ticket,state:'cancelled',paid:1},now);
  assert.match(cancelled.paymentLabel,/check refund outcome/);
  assert.equal(cancelled.showReference,false);
  assert.equal(scheduledTicketView({...ticket,departureState:'cancelled'},now).canPay,false);
  assert.deepEqual(unlinkedScheduledTickets([ticket,converted],[{id:'booking-1'}]),[ticket]);
  assert.deepEqual(unlinkedScheduledTickets([converted],[]),[converted]);
});
