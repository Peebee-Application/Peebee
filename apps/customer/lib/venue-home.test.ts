import assert from "node:assert/strict";
import test from "node:test";
import type { MenuItem } from "@peebee/shared";
import { VENUE_COPY, VENUE_TYPES, isVenueType, quickAddDish, quickAddListDish, venueCardPrice } from "./venue-home";

function storageShim() {
  const store = new Map<string, string>();
  return { store, getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } };
}
const g = globalThis as unknown as { sessionStorage: ReturnType<typeof storageShim>; localStorage: ReturnType<typeof storageShim>; window: unknown };
g.sessionStorage = storageShim(); g.localStorage = storageShim();
g.window = { dispatchEvent() { return true; }, addEventListener() {}, removeEventListener() {} };

const item = (id: string, required = false): MenuItem => ({ id, restaurant_id: "r1", category_id: null, name: id, description: null, price: 7000, photo_key: null, available: 1, prep_time_minutes: 10, sort_order: 0, badge: null, created_at: "", updated_at: "", options: required ? [{ id: "o", menu_item_id: id, name: "Size", required: 1, multi_select: 0, sort_order: 0, choices: [] }] : [] });
const venue = { id: "r1", name: "Lake", is_open: 1 };

test("venue copy: singular labels, two-line headlines and a default scene per mode", () => {
  assert.deepEqual(VENUE_TYPES.map((t) => VENUE_COPY[t].label), ["Restaurant", "Kitchen", "Street food", "Bakery"]);
  assert.deepEqual(VENUE_COPY.restaurant.headline, ["Savor Every", "Single Flavor"]);
  for (const t of VENUE_TYPES) { assert.match(VENUE_COPY[t].scene.light, /-light\.webp$/); assert.match(VENUE_COPY[t].scene.dark, /-dark\.webp$/); assert.match(VENUE_COPY[t].listHref, /\?view=all$/); }
  assert.equal(isVenueType("juices"), false);
});

test("card price says From UGX only when a required choice can change it", () => {
  assert.deepEqual(venueCardPrice(item("a")), { prefix: "UGX", amount: "7,000" });
  assert.equal(venueCardPrice(item("b", true)).prefix, "From UGX");
});

test("quick add: straight into the venue cart, otherwise open the dish screen", () => {
  g.sessionStorage.clear();
  assert.equal(quickAddDish("u", venue, item("pilau", true), 12), "open", "required choice");
  assert.equal(quickAddDish("u", { ...venue, is_open: 0 }, item("samosa"), 12), "open", "closed venue");
  assert.equal(quickAddDish("u", venue, item("samosa"), 12), "added");
  assert.equal(quickAddDish("u", venue, item("samosa"), 12), "added");
  const cart = JSON.parse(g.sessionStorage.getItem("peebee-food-cart:u:r1")!);
  assert.equal(cart.lines.length, 1); assert.equal(cart.lines[0].quantity, 2); assert.equal(cart.lines[0].key, "samosa:"); assert.equal(cart.restaurantName, "Lake");
  assert.equal(quickAddDish("u", { ...venue, id: "r2" }, item("rolex"), 12), "open", "another venue already has a fresh cart");
  g.sessionStorage.setItem("peebee-food-cart:u:r1", JSON.stringify({ lines: cart.lines, updatedAt: Date.now() - 13 * 3600_000 }));
  assert.equal(quickAddDish("u", { ...venue, id: "r2" }, item("rolex"), 12), "added", "an expired cart elsewhere does not block");
});

test("Eat list Quick Add opens required choices without adding a default size", () => {
  g.sessionStorage.clear();
  const pilau = item("pilau", true);
  pilau.options[0].choices = [
    { id: "size-small", name: "Small", price_delta: 0, sort_order: 0 },
    { id: "size-large", name: "Large", price_delta: 3000, sort_order: 1 },
  ];
  assert.deepEqual(quickAddListDish("u", venue, pilau, 12), { href: "/restaurants/r1/items/pilau" });
  assert.equal(g.sessionStorage.getItem("peebee-food-cart:u:r1"), null);
  assert.deepEqual(quickAddListDish("u", venue, item("samosa"), 12), { lineKey: "samosa:" });
  const cart = JSON.parse(g.sessionStorage.getItem("peebee-food-cart:u:r1")!);
  assert.deepEqual(cart.lines.map((line: { key: string; unitPrice: number }) => [line.key, line.unitPrice]), [["samosa:", 7000]]);
});
