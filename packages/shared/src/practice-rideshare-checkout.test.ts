import assert from "node:assert/strict";
import test from "node:test";
import { kampalaCarpoolDate } from "./carpool-time.js";
import { createPracticeFetch, startPracticeMode } from "./practice-runtime.js";
import type { RideshareRouteDetail } from "./rideshare-routes.js";

test("a reviewed route-based Practice seat booking uses the normal order, wallet and seat status after simulated payment", async () => {
  const store = new Map<string, string>();
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
      removeItem: (key: string) => { store.delete(key); },
    },
    location: { origin: "http://localhost" },
  } });
  try {
    startPracticeMode("customer");
    const request = createPracticeFetch("customer", async () => { throw new Error("Practice must not reach the network"); }, { settings: {}, user: {} });
    const read = async (path: string) => (await request("http://localhost/v1" + path)).json();
    const post = (path: string, body: object) => request("http://localhost/v1" + path, { method: "POST", body: JSON.stringify(body) });
    let detail: RideshareRouteDetail | undefined;
    let trip: RideshareRouteDetail["trips"][number] | undefined;
    let routePath = "";
    for (let offset = 1; offset <= 7 && !trip; offset++) {
      const date = kampalaCarpoolDate(new Date(Date.now() + offset * 86_400_000));
      routePath = "/car/rideshare/route?" + new URLSearchParams({ from: "Entebbe", to: "Kampala", date });
      detail = await read(routePath);
      trip = detail?.trips.find(candidate => candidate.driverId === "rsp-daniel");
    }
    assert.ok(trip);
    const balanceBefore = (await read("/wallet")).balance;
    const reviewed = trip.seatPrice * 2;
    const booking = await post("/car/carpool/trips/" + trip.tripId + "/seats", {
      seats: 2, expectedSeatPrice: trip.seatPrice, pickupLabel: trip.pickup, nearLabel: trip.pickup, dropoffLabel: trip.dropoff,
    });
    assert.equal(booking.status, 201);
    const { order } = await booking.json();
    assert.equal(order.stage, "Match");
    assert.equal(order.estimated_total, reviewed);
    assert.equal(order.final_total, reviewed);
    assert.equal(order.rider_name, trip.driverName);
    assert.equal(order.pickup_address, trip.pickup);
    assert.equal(order.destination_address, trip.dropoff);
    assert.ok(order.pin_code);
    assert.equal((await read("/wallet")).balance, balanceBefore, "a hold is not payment");
    const pending = (await read("/car/carpool/my-seats?orderId=" + order.id)).holds[0];
    assert.equal(pending.status, "awaiting_payment");
    assert.equal(pending.amount, reviewed);
    const funded = await post("/orders/" + order.id + "/fund", { paymentMethod: "wallet", useWallet: true, acceptedAmount: reviewed });
    assert.equal(funded.status, 200);
    assert.equal((await funded.json()).funded, true);
    const paid = (await read("/car/carpool/my-seats?orderId=" + order.id)).holds[0];
    assert.equal(paid.status, "paid");
    assert.equal(paid.seats, 2);
    assert.equal((await read("/orders/" + order.id)).order.stage, "Fund");
    const wallet = await read("/wallet");
    assert.equal(wallet.balance, balanceBefore - reviewed);
    assert.equal(wallet.ledger.filter((entry: { type: string; amount: number }) => entry.type === "order_payment" && entry.amount === -reviewed).length, 1);
    const remaining: RideshareRouteDetail = await read(routePath);
    assert.equal(remaining.trips.find(candidate => candidate.tripId === trip!.tripId)?.seatsLeft, trip.seatsLeft - 2);
  } finally {
    if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
    else Reflect.deleteProperty(globalThis, "window");
  }
});
