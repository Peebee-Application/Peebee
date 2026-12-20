import assert from "node:assert/strict";
import test from "node:test";
import { laundryPaymentRoute, startLaundryFunding, updateLaundryFunding, type LaundryFunding } from "./laundry-payment";

function fixture() {
  let record: LaundryFunding | null = null;
  let collected = 0;
  const ops = {
    read: () => record,
    save: (value: LaundryFunding | null) => { record = value; },
    balance: async () => 10_000,
    start: async (amount: number) => {
      assert.equal(amount, 30_000);
      collected++;
      return { topupId: "sample-topup" };
    },
    isRejected: () => false,
  };
  return { ops, count: () => collected };
}

test("top up the reviewed shortfall once, then retry the original Laundry booking from Wallet", async () => {
  const { ops, count } = fixture();
  const pending = (await startLaundryFunding(40_000, 30_000, ops)).funding!;
  assert.deepEqual(pending, { phase: "pending", amount: 30_000, id: "sample-topup" });
  assert.equal(laundryPaymentRoute(null, pending, true), "wait");
  assert.equal((await startLaundryFunding(40_000, 30_000, ops)).funding, pending);
  const credited = updateLaundryFunding(pending, "successful")!;
  ops.save(credited);
  assert.equal(laundryPaymentRoute(null, credited, true), "wallet");
  const booking = { key: "same-sample-booking", amount: 40_000 };
  // A timeout after the booking request leaves its original key.
  assert.equal(laundryPaymentRoute(booking, credited, true), "reconcile-booking");
  assert.equal(laundryPaymentRoute(booking, null, true), "reconcile-booking");
  assert.equal((await startLaundryFunding(45_000, 35_000, ops)).funding, credited);
  assert.equal(count(), 1);
});

test("an uncertain top-up response blocks new collection without a provider reference", async () => {
  const { ops } = fixture();
  let calls = 0;
  ops.start = async () => { calls++; throw Error("Mock response lost"); };
  const { funding } = await startLaundryFunding(40_000, 30_000, ops);
  assert.deepEqual(funding, { phase: "unknown", amount: 30_000 });
  assert.equal(laundryPaymentRoute(null, funding, true), "wait");
  assert.equal((await startLaundryFunding(40_000, 30_000, ops)).funding, funding);
  assert.equal(calls, 1);
});

test("reject a changed shortfall before dispatch; only a confirmed failure allows another try", async () => {
  const { ops, count } = fixture();
  await assert.rejects(() => startLaundryFunding(40_000, 25_000, ops), /balance changed/);
  assert.equal(count(), 0);
  const { funding } = await startLaundryFunding(40_000, 30_000, ops);
  assert.equal(updateLaundryFunding(funding!, "unknown"), funding);
  const failed = updateLaundryFunding(funding!, "failed");
  assert.equal(failed, null);
  ops.save(failed);
  assert.equal(laundryPaymentRoute(null, failed, true), "fund");
  await startLaundryFunding(40_000, 30_000, ops);
  assert.equal(count(), 2);
});

test("don't dispatch if the attempt cannot be saved", async () => {
  const { ops, count } = fixture();
  await assert.rejects(() => startLaundryFunding(40_000, 30_000, { ...ops, save: () => { throw Error("Storage unavailable"); } }), /Storage unavailable/);
  assert.equal(count(), 0);
});
