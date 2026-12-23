import assert from "node:assert/strict";
import test from "node:test";
import { createPracticeFetch, practiceWalletBalance } from "@peebee/shared";

test("Rideshare Practice preserves the route, date and seats, and wallet retries cannot debit twice", async (t) => {
  const memory = new Map<string, string>();
  const storage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => { memory.set(key, value); },
    removeItem: (key: string) => { memory.delete(key); },
  };
  const old = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: storage, sessionStorage: storage, location: { origin: "http://localhost" } } });
  t.after(() => {
    if (old) Object.defineProperty(globalThis, "window", old);
    else Reflect.deleteProperty(globalThis, "window");
  });
  const date = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const request = createPracticeFetch("customer", async () => { throw Error("External network forbidden"); }, { settings: {}, user: {} });
  const get = (path: string) => request(`http://localhost/v1${path}`);
  const post = (path: string, body: object) => request(`http://localhost/v1${path}`, { method: "POST", body: JSON.stringify(body) });
  const path = `/car/carpool/trips?nearLat=0.32&nearLng=32.59&nearLabel=QA%20Pickup&date=${date}`;
  const list = async () => (await (await get(path)).json()).trips;
  const [trip] = await list();
  assert.equal(trip.seatsLeft, 3);
  const bookingPath = `/car/carpool/trips/${trip.id}/seats`;
  const input = { seats: 2, nearLabel: "QA Pickup", expectedSeatPrice: trip.seatPrice };
  const before = practiceWalletBalance();
  const booking = await post(bookingPath, input);
  assert.equal(booking.status, 201, await booking.clone().text());
  const { order } = await booking.json();
  assert.equal(order.pickup_address, "Near QA Pickup");
  assert.equal(order.estimated_total, trip.seatPrice * 2);
  assert.equal((await list()).find((r: { id: string }) => r.id === trip.id).seatsLeft, 1);
  const holds = (await (await get("/car/carpool/my-seats")).json()).holds;
  assert.equal(holds[0].orderId, order.id);
  assert.equal(holds[0].departAt, trip.departAt);
  assert.equal(holds[0].seats, 2);
  assert.equal((await post(bookingPath, input)).status, 200);
  assert.equal(practiceWalletBalance(), before, "reservation is not charged");
  const fund = () => post(`/orders/${order.id}/fund`, { paymentMethod: "wallet" });
  assert.equal((await fund()).status, 200);
  assert.equal((await fund()).status, 200);
  assert.equal(practiceWalletBalance(), before - trip.seatPrice * 2);
  const paid = (await (await get("/car/carpool/my-seats")).json()).holds[0];
  assert.equal(paid.status, "paid");
  assert.equal(paid.orderId, order.id);
  assert.equal(paid.amount, trip.seatPrice * 2);
  const cancel = () => post(`/orders/${order.id}/customer-cancel`, {});
  assert.equal((await cancel()).status, 200);
  assert.equal((await cancel()).status, 200);
  assert.equal(practiceWalletBalance(), before);
  assert.equal((await list()).find((r: { id: string }) => r.id === trip.id).seatsLeft, 3);
  assert.equal((await post(bookingPath, input)).status, 201);
  const now = Date.now();
  t.mock.method(Date, "now", () => now + 16 * 60_000);
  assert.equal((await (await get("/car/carpool/my-seats")).json()).holds.length, 0);
  assert.equal((await list()).find((r: { id: string }) => r.id === trip.id).seatsLeft, 3);
  assert.equal((await fund()).status, 409, "expired holds cannot be paid");
  assert.equal(practiceWalletBalance(), before);
});
