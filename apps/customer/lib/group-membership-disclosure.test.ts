import assert from "node:assert/strict";
import test from "node:test";
import {groupTermLabel,commonGroupTerm,setGroupTerm,groupReceiptHistoryLabel,groupRefundLabel} from "./group-membership-disclosure";
test("terms use exact days, not calendar conversions", () => {
  assert.deepEqual([30,90,365].map(groupTermLabel),["30 days","90 days","365 days"]);
  assert.equal(groupTermLabel(NaN),"Period unavailable");
});
test("inconsistent or disallowed drafts cannot silently save", () => {
  assert.equal(commonGroupTerm([{days:30},{days:90}],[30,90,365]),null);
  assert.equal(commonGroupTerm([{days:365},{days:365}],[30,90]),null);
  assert.equal(commonGroupTerm([],[30,90]),null);
});
test("choosing a common duration preserves tier prices and enabled states", () => {
  const plans=[{days:30,price:10000,enabled:true},{days:90,price:25000,enabled:false}];
  const next=setGroupTerm(plans,90);
  assert.equal(commonGroupTerm(next,[30,90,365]),90);
  assert.deepEqual(next,[{days:90,price:10000,enabled:true},{days:90,price:25000,enabled:false}]);
  assert.equal(plans[0].days,30);
});
test("capped receipt history and consent do not claim completeness", () => {
  assert.match(groupReceiptHistoryLabel(100),/Older receipts may not be included/);
  assert.match(groupReceiptHistoryLabel(15),/Recent/);
  assert.match(groupRefundLabel("consented"),/not completed/);
  assert.match(groupRefundLabel("requested"),/awaiting/);
  assert.match(groupRefundLabel("refunded"),/recorded/);
  assert.match(groupRefundLabel("unknown"),/review/);
});
