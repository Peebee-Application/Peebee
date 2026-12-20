import assert from "node:assert/strict";
import test from "node:test";
import type { RestaurantMenu } from "@peebee/shared";
import { createNearbyMenuLookup } from "./food-nearby-menu";

test("Eat quick-add never invents a dish; a failed menu lookup can recover with required choices", async () => {
  let calls = 0;
  const dish = { id: "dish", available: 1, price: 7000, options: [{ name: "Size", required: 1, choices: [{ id: "small", price_delta: 500 }] }] };
  const lookup = createNearbyMenuLookup(async () => {
    if (++calls === 1) throw new Error("Synthetic connection interruption");
    return { categories: [], uncategorizedItems: [dish] } as unknown as RestaurantMenu;
  });
  const item = { id: "dish", restaurantId: "venue" };
  assert.deepEqual(await Promise.all([lookup(item), lookup(item)]), [null, null]);
  assert.equal(calls, 1);
  assert.deepEqual(await lookup(item), dish);
  assert.equal(calls, 2);
  assert.equal(await lookup({ ...item, id: "removed" }), null);
});
