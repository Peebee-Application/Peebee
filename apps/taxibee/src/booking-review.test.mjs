import test from 'node:test';
import assert from 'node:assert/strict';
import { cancellationReviewText, sameCancellationReview, delegatedReviewIssue } from './booking-review.mjs';

test('manual and saved passenger details require explicit checkout review', () => {
  const valid = { isBookingForSomeoneElse: true, otherTravelerName: 'Sample Passenger', otherTravelerPhone: '+256 700 123 456', emergencyContact: '' };
  assert.match(delegatedReviewIssue(valid, true, false), /permission/);
  assert.equal(delegatedReviewIssue(valid, true, true), null);
  assert.match(delegatedReviewIssue(valid, false, true), /switched off/);
  assert.match(delegatedReviewIssue({...valid, otherTravelerName: ''}, true, true), /name and phone/);
  assert.match(delegatedReviewIssue({...valid, emergencyContact: '--- ----'}, true, true), /emergency contact/);
  assert.equal(delegatedReviewIssue({...valid, isBookingForSomeoneElse:false}, false, false), null);
});

test('cancellation review clearly discloses full retention and a changed quote', () => {
  const free = {allowed:true, fee:0, refund:5000};
  const retained = {allowed:true, fee:5000, refund:0};
  assert.match(cancellationReviewText(retained, n => 'UGX '+n), /Fee retained: UGX 5000.*No wallet refund/);
  assert.match(cancellationReviewText(free, n => 'UGX '+n), /No cancellation fee.*Wallet refund: UGX 5000/);
  assert.equal(sameCancellationReview(free, {...free}), true);
  assert.equal(sameCancellationReview(free, retained), false);
  assert.equal(sameCancellationReview(free, {...free,allowed:false}), false);
});
