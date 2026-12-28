import test from 'node:test';
import assert from 'node:assert/strict';
import { stageTicketView, stageOutcomeText } from './stage-ticket-view.mjs';

test('boarding, completed transport and settlement receipts are separate evidence', () => {
  const cash={status:'booked',paymentStatus:'pay_driver',ticketCode:'TEST'};
  assert.equal(stageTicketView(cash).boardingReady,true);
  assert.equal(stageTicketView(cash).amountLabel,'Booked amount');
  assert.match(stageTicketView(cash).payment,/Cash due/);
  const boarded={...cash,status:'boarded',receiptRef:'R-1'};
  assert.equal(stageTicketView(boarded).boardingReady,false);
  assert.match(stageTicketView(boarded).journey,/boarded.*not yet recorded complete/);
  assert.match(stageTicketView(boarded).payment,/Settlement receipt recorded/);
  const complete={...cash,status:'completed'};
  assert.equal(stageTicketView(complete).journey,'Transport completed');
  assert.match(stageTicketView(complete).payment,/no settlement receipt/);
});

test('expired and ended bookings retain historical outcome without readiness claim', () => {
  const paid={status:'booked',paymentStatus:'paid',ticketCode:'TEST'};
  assert.equal(stageTicketView({...paid,openTicket:{expired:true}}).boardingReady,false);
  assert.equal(stageTicketView({...paid,status:'cancelled',outcome:{kind:'taxi_removed'}}).journey,'Taxi removed — booking cancelled');
  assert.equal(stageTicketView({...paid,status:'no_show'}).boardingReady,false);
  assert.match(stageOutcomeText({fee:5000,refunded:0},n=>`UGX ${n}`),/UGX 5000 retained; UGX 0 wallet refund recorded/);
  assert.match(stageOutcomeText(null,String),/No cancellation or refund outcome recorded/);
});
