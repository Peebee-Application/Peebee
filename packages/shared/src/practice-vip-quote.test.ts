import assert from "node:assert/strict";
import test from "node:test";
import { createPracticeFetch, startPracticeMode } from "./practice-runtime.js";

test("VIP Practice keeps review, booking recovery and private read inside the isolated session", async () => {
  const store = new Map<string, string>();
  const old = Object.getOwnPropertyDescriptor(globalThis, "window");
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
    const request = createPracticeFetch("customer", async () => { throw new Error("Practice reached the network"); }, { settings: {}, user: {} });
    const input = {
      categoryId: "practice-luxury-sedan", pickupLat: 0.0612, pickupLng: 32.4637,
      destinationLat: 0.045, destinationLng: 32.48, hireHours: 2,
      vipRequirements: { passengers: 2, luggage: 1, wheelchairAccessible: false,
        extras: [{ kind: "child_seat", quantity: 1 }] },
    };
    const post = (path: string, data: object) => request(`http://localhost/v1${path}`, { method: "POST", body: JSON.stringify(data) });
    assert.deepEqual(await (await request("http://localhost/v1/car/vip/bookings")).json(), { bookings: [] });
    const quoteResponse = await post("/car/vip/quote", input);
    assert.equal(quoteResponse.status, 200);
    const quote = await quoteResponse.json() as { quoteId: string; fare: number; tripAmount: number; hireAmount: number; extras: Array<{ unitPrice: number }> };
    assert.equal(quote.fare, quote.tripAmount + quote.hireAmount + quote.extras[0].unitPrice);
    assert.equal((await post("/car/bookings", { ...input, vipQuoteId: quote.quoteId, vipExpectedFare: quote.fare + 1 })).status, 409);
    const booked = await post("/car/bookings", { ...input, vipQuoteId: quote.quoteId, vipExpectedFare: quote.fare });
    assert.equal(booked.status, 201);
    const order = (await booked.json() as { order: { id: string } }).order;
    const list = await (await request("http://localhost/v1/car/vip/bookings")).json() as { bookings: Array<{ order_id: string }> };
    assert.equal(list.bookings[0].order_id, order.id);
    const info = await (await request(`http://localhost/v1/car/bookings/${order.id}/info`)).json() as { hire: { startedAt: string | null } };
    assert.equal(info.hire.startedAt, null);
  } finally {
    if (old) Object.defineProperty(globalThis, "window", old);
    else Reflect.deleteProperty(globalThis, "window");
  }
});
