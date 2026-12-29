import assert from "node:assert/strict";
import test from "node:test";
import { merchantPaymentPresentation } from "./payment-state";

test("list purchase hold is not available or paid", () => {
  const p = merchantPaymentPresentation({status:"held",delivery_pending:true,risk_state:"passed"});
  assert.equal(p.label,"Funds held · awaiting customer receipt");
  assert.match(p.detail,/not available for withdrawal/);
  assert.equal(p.tone,"pending");
});
test("risk review remains distinct from delivery hold", () => {
  const p = merchantPaymentPresentation({status:"held",delivery_pending:false,risk_state:"held"});
  assert.equal(p.label,"Funds held");
  assert.match(p.detail,/Additional review/);
});
test("available merchant balance is not an external payout", () => {
  assert.match(merchantPaymentPresentation({status:"available"}).detail,/not an external payout/);
});
test("settlement statuses do not invent an external receipt", () => {
  assert.equal(merchantPaymentPresentation({status:"settlement_pending"}).tone,"pending");
  assert.equal(merchantPaymentPresentation({status:"paid"}).label,"Payout recorded");
});
test("failure or dispute cannot be masked by an old delivery flag", () => {
  for (const status of ["declined","expired","reversed","disputed","failed","unknown"]) {
    const p=merchantPaymentPresentation({status,delivery_pending:true});
    assert.equal(p.tone,"attention");
    assert.doesNotMatch(p.label,/awaiting customer receipt/);
  }
});
