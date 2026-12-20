import assert from "node:assert/strict";
import test from "node:test";
import { PRACTICE_ENTEBBE, PRACTICE_PRODUCTS } from "./practice-entebbe.js";
import { createPracticeFetch } from "./practice-runtime.js";

test("Buy Practice prices the selected variants and recalculates a two-store bag after removal", async () => {
  const request = createPracticeFetch("customer", async () => { throw new Error("No network allowed"); }, { settings: {}, user: {} });
  const [milk] = PRACTICE_PRODUCTS.pe_lakeside_mart!;
  const size = milk!.variants.find((variant) => variant.price === 3500)!;
  const [matooke] = PRACTICE_PRODUCTS.pe_central_market!;
  const a = { storeId: milk!.store_id, productId: milk!.id, variantId: size.id, quantity: 2, price: 1 };
  const b = { storeId: matooke!.store_id, productId: matooke!.id, quantity: 1, price: 1 };
  const post = async (suffix: string, items: object[]) => request(`http://localhost/v1/marketplace/checkout${suffix}`, {
    method: "POST",
    body: JSON.stringify({ items, destinationLat: PRACTICE_ENTEBBE.lat, destinationLng: PRACTICE_ENTEBBE.lng }),
  });
  const response = await post("/quote", [a, b]);
  assert.equal(response.status, 200);
  const both = await response.json();
  assert.equal(both.itemsTotal, 7000 + matooke!.price);
  assert.equal(both.stores.length, 2);
  assert.equal(both.deliveryFee, both.stores.reduce((sum: number, row: { deliveryFee: number }) => sum + row.deliveryFee, 0));
  const only = await (await post("/quote", [a])).json();
  assert.equal(only.stores.length, 1);
  assert.equal(only.itemsTotal, 7000);
  assert.ok(only.deliveryFee <= both.deliveryFee);
  assert.equal(both.trip.legs.length, 2);
  assert.equal(only.trip.legs.length, 1);
  const simulated = await post("", [a]);
  assert.equal(simulated.status, 201);
  assert.equal((await simulated.json()).order.estimated_total, only.total);
  assert.equal((await post("/quote", [{ ...a, variantId: "unknown" }])).status, 409);
});
