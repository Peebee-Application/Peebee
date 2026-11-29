import test from 'node:test';
import assert from 'node:assert/strict';
import {ticketViewId,ticketViewToken,verifyTicketView} from './ticket-capability.js';
test('ticket view capability cannot be forged, moved to another booking or reused for a different recipient',async()=>{
 const previous=process.env.JWT_SECRET;process.env.JWT_SECRET='capability-test-secret-not-production';
 try{
  const token=await ticketViewToken('txpb_own','TXP-ABC123','+256700000004');
  assert.equal(ticketViewId(token),'txpb_own');
  assert.equal(await verifyTicketView(token,'txpb_own','TXP-ABC123','+256 700 000 004'),true);
  assert.equal(await verifyTicketView(token,'txpb_other','TXP-ABC123','+256700000004'),false);
  assert.equal(await verifyTicketView(token,'txpb_own','TXP-OTHER1','+256700000004'),false);
  assert.equal(await verifyTicketView(token,'txpb_own','TXP-ABC123','+257700000004'),false);
  assert.equal(await verifyTicketView(token.slice(0,-3)+'xxx','txpb_own','TXP-ABC123','+256700000004'),false);
  for(const value of ['TXP-ABC123','ABC123','v2.a.b','v1.@@@.x','x'.repeat(1000)])assert.equal(ticketViewId(value),null);
  process.env.JWT_SECRET='rotated-test-signing-key';assert.equal(await verifyTicketView(token,'txpb_own','TXP-ABC123','+256700000004'),false);
 }finally{if(previous===undefined)delete process.env.JWT_SECRET;else process.env.JWT_SECRET=previous}
});
