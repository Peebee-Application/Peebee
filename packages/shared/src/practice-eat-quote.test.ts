import assert from "node:assert/strict";
import test from "node:test";
import { demoFoodMenu } from "./demo-food.js";
import { PRACTICE_ENTEBBE, PRACTICE_FOOD_RESTAURANTS } from "./practice-entebbe.js";
import { createPracticeFetch } from "./practice-runtime.js";

test("Eat Practice quotes the same fees for a single or combined delivery, without external requests", async () => {
  const store = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  };
  const old = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage, location: { origin: "http://localhost" } } });
  try {
    const request = createPracticeFetch("customer", async () => { throw new Error("No network allowed"); }, { settings: {}, user: {} });
    const a = PRACTICE_FOOD_RESTAURANTS.find((venue) => venue.id === "demo-food-lakeview")!;
    const b = PRACTICE_FOOD_RESTAURANTS.find((venue) => venue.id === "demo-food-brick-oven")!;
    const to = { lat: PRACTICE_ENTEBBE.lat, lng: PRACTICE_ENTEBBE.lng };
    const quote = (id: string, extra = "") => request(`http://localhost/v1/restaurants/${id}/delivery-quote?lat=${to.lat}&lng=${to.lng}${extra}`);
    const place = async (id: string, bundleWithOrderId?: string) => {
      const menu = demoFoodMenu(id)!;
      const dish = [...menu.categories.flatMap((category) => category.items), ...menu.uncategorizedItems].find((item) => !item.options?.length)!;
      assert.ok(dish, "fixture must have a dish without choices");
      const response = await request(`http://localhost/v1/restaurants/${id}/order`, { method: "POST", body: JSON.stringify({
        items: [{ menuItemId: dish.id, quantity: 1 }], destinationLat: to.lat, destinationLng: to.lng, bundleWithOrderId,
      }) });
      assert.equal(response.status, 201);
      return { order: (await response.json()).order, price: dish.price };
    };
    const single = await (await quote(a.id)).json();
    const combined = await (await quote(b.id, `&alsoFrom=${a.id}`)).json();
    assert.equal(combined.shared.firstPickup.fee, single.deliveryFee);
    assert.equal(combined.deliveryFee, combined.shared.firstPickup.fee + combined.shared.addedStop.fee);
    const first = await place(a.id);
    assert.equal(first.order.delivery_fee, single.deliveryFee);
    const joined = await (await quote(b.id, `&bundleWith=${first.order.id}`)).json();
    assert.deepEqual(joined.shared, combined.shared);
    const second = await place(b.id, first.order.id);
    assert.equal(second.order.delivery_fee, combined.deliveryFee);
    assert.equal(second.order.estimated_total, first.price + second.price + combined.deliveryFee);
    assert.equal((await request(`http://localhost/v1/restaurants/${b.id}/delivery-quote?alsoFrom=${a.id}`)).status, 409);
  } finally {
    if (old) Object.defineProperty(globalThis, "window", old);
    else Reflect.deleteProperty(globalThis, "window");
  }
});
