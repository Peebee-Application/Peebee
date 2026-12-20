import assert from "node:assert/strict";
import { test } from "node:test";
import { ownerSnapshotRefresher, resolveDriverVehicle, waitingOwnerRides } from "./car-availability.ts";

const car = (id) => ({ id, plate: id, make: null, model: null, category_name: "Car" });
const ride = (status, stage) => ({
  id: "ride", order_id: "order", status, stage, plate: null, driver_name: null, pickup_address: null,
  destination_address: null, estimated_total: null, owner_amount: null, driver_amount: null, platform_amount: null,
});
const snapshot = (...rides) => ({ rides, totalEarned: 0 });
const request = ride("requested", "Match");

test("going online uses the explicitly selected car when two are assigned", () => {
  assert.equal(resolveDriverVehicle([car("recent"), car("chosen")], "chosen").vehicle?.id, "chosen");
  assert.match(resolveDriverVehicle([car("recent"), car("chosen")], "").reason ?? "", /Choose which car/);
  assert.equal(resolveDriverVehicle([car("recent")], "").vehicle?.id, "recent");
  assert.match(resolveDriverVehicle([car("recent")], "removed").reason ?? "", /no longer assigned/);
});

test("owner badge counts matching requests, not committed or completed rides", () => {
  assert.equal(waitingOwnerRides([request, ride("requested", "Shop"), ride("accepted", "Match"), ride("completed", "Settle")]), 1);
});

test("new owner snapshots replace repeated values and remove a cleared badge", async () => {
  const loads = [snapshot(request), snapshot(request), snapshot(request), snapshot()];
  const seen = [];
  const owner = ownerSnapshotRefresher(async () => loads.shift(), (count) => seen.push(count));
  for (let i = 0; i < 4; i++) await owner.refresh();
  assert.deepEqual(seen, [1, 1, 1, 0]);
});

test("out-of-order or invalidated owner responses cannot revive the badge", async () => {
  const pending = [];
  const seen = [];
  const owner = ownerSnapshotRefresher(() => new Promise((resolve) => pending.push(resolve)), (count) => seen.push(count));
  const older = owner.refresh();
  const newer = owner.refresh();
  pending[1](snapshot());
  await newer;
  pending[0](snapshot(request));
  await older;
  const signedOut = owner.refresh();
  owner.invalidate();
  pending[2](snapshot(request));
  await signedOut;
  assert.deepEqual(seen, [0]);
});
