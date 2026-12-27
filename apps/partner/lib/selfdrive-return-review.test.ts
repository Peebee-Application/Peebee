import assert from "node:assert/strict";
import { test } from "node:test";
import { reviewedReturnInput } from "./selfdrive-return-review";

const input = { disputed: false, reason: "", claim: "", deposit: 100000, pin: "123456", physicalReturn: true };
test("clean return requires explicit physical custody, PIN and no damage claim", () => {
  assert.deepEqual(reviewedReturnInput(input), { claim: 0, options: { returnPin: "123456", keysReturned: true } });
  assert.equal(reviewedReturnInput({...input, physicalReturn: false}), null);
  assert.equal(reviewedReturnInput({...input, claim: "1000"}), null);
  assert.equal(reviewedReturnInput({...input, pin: ""}), null);
});
test("dispute carries an actual reason and separate physical custody decision", () => {
  const dispute = {...input, disputed: true, reason: "Renter disagrees with condition reading", claim: "2000", physicalReturn: false};
  assert.deepEqual(reviewedReturnInput(dispute), { claim: 2000, options: { disputed: true, disputeReason: dispute.reason, keysReturned: false } });
  assert.equal(reviewedReturnInput({...dispute, reason: ""}), null);
  assert.equal(reviewedReturnInput({...dispute, claim: "200000"}), null);
  assert.equal(reviewedReturnInput({...dispute, physicalReturn: true})?.options.keysReturned, true);
});
