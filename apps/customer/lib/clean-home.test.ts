import assert from "node:assert/strict";
import { test } from "node:test";
import {
  categoryPrice, CLEAN_BOOK, cleanBookHref, cleanDays, cleanMatchingNeedsPin, clusterOfHour, dayKey, hourlySlots, readBookPrefill, slotOpen, slotPillLabel, tilePriceLabel,
} from "./clean-home";

const svc = (category: string, pricingMode: "fixed" | "quote", unitPriceUgx: number, calloutFeeUgx = 0) => ({ category, pricingMode, unitPriceUgx, calloutFeeUgx });

test("tile price is the cheapest fixed price in the category, Quote when all are quoted, null when empty", () => {
  const list = [svc("house", "fixed", 60000), svc("house", "fixed", 35000), svc("house", "quote", 0, 10000), svc("household", "quote", 0, 10000), svc("car", "fixed", 25000)];
  assert.equal(tilePriceLabel(categoryPrice(list, "house")!), "From 35,000");
  assert.equal(tilePriceLabel(categoryPrice(list, "car")!), "From 25,000");
  assert.equal(tilePriceLabel(categoryPrice(list, "household")!), "Quote");
  assert.equal(categoryPrice(list, "office"), null);
  assert.equal(tilePriceLabel({ kind: "from", ugx: 1250000 }), "From 1,250,000");
});

test("clusters follow the laundry split: morning before 12, afternoon 12-16, evening after", () => {
  assert.equal(clusterOfHour(8), "morning");
  assert.equal(clusterOfHour(11), "morning");
  assert.equal(clusterOfHour(12), "afternoon");
  assert.equal(clusterOfHour(15), "afternoon");
  assert.equal(clusterOfHour(16), "evening");
  assert.equal(clusterOfHour(19), "evening");
});

test("hourly slots run 8:00 to 20:00 and ids match a datetime-local value", () => {
  const slots = hourlySlots("2026-12-03");
  assert.equal(slots.length, 12);
  assert.equal(slots[0].id, "2026-12-03T08:00");
  assert.equal(slots[0].label, "8:00 – 9:00");
  assert.equal(slots[11].id, "2026-12-03T19:00");
  assert.equal(slots[1].startsAt.getHours(), 9);
});

test("a slot is open only beyond the minimum lead time", () => {
  const now = new Date("2026-12-03T09:00:00");
  const day = hourlySlots("2026-12-03");
  assert.equal(slotOpen(day[1], now, 60), false); // 9:00 is now
  assert.equal(slotOpen(day[2], now, 60), false); // 10:00 is exactly the lead time
  assert.equal(slotOpen(day[3], now, 60), true);
});

test("days start today and respect the booking horizon", () => {
  const now = new Date("2026-12-03T09:30:00");
  const days = cleanDays(now, 14);
  assert.equal(days.length, 6);
  assert.equal(dayKey(days[0]), "2026-12-03");
  assert.equal(dayKey(days[5]), "2026-12-08");
  assert.equal(cleanDays(now, 2).length, 3);
  assert.equal(cleanDays(now, 0).length, 1);
});

test("the pill reads like 'Thu 3 · 9:00'", () => {
  assert.equal(slotPillLabel(new Date("2026-12-03T09:00:00")), "Thu 3 · 9:00");
  assert.equal(slotPillLabel(new Date("2026-12-04T14:30:00")), "Fri 4 · 14:30");
});

test("booking href carries category, place and time, and round-trips through the prefill reader", () => {
  assert.equal(cleanBookHref(), CLEAN_BOOK);
  const href = cleanBookHref({ category: "car", address: "Plot 12 Ntinda Road", area: "Ntinda", lat: 0.3476, lng: 32.6156, at: "2026-12-03T09:00" });
  const [path, query] = href.split("?");
  assert.equal(path, CLEAN_BOOK);
  assert.deepEqual(readBookPrefill(`?${query}`), { category: "car", address: "Plot 12 Ntinda Road", area: "Ntinda", coords: { lat: 0.3476, lng: 32.6156 } });
  const q = new URLSearchParams(query);
  assert.equal(q.get("when"), "later");
  assert.equal(q.get("at"), "2026-12-03T09:00");
});

test("a place without coordinates and a plain Now carry no time or map point", () => {
  const href = cleanBookHref({ category: "house", address: "Kololo", lat: null, lng: null, at: null });
  const q = new URLSearchParams(href.split("?")[1]);
  assert.equal(q.get("lat"), null);
  assert.equal(q.get("when"), null);
  assert.equal(q.get("at"), null);
});

test("the prefill reader ignores junk", () => {
  assert.deepEqual(readBookPrefill("?category=../../etc&lat=abc&lng=1&address=%20%20"), {});
  assert.deepEqual(readBookPrefill("?lat=99&lng=10"), {});
  assert.equal(readBookPrefill("?address=" + "x".repeat(500)).address?.length, 200);
});

test("only First to accept blocks review without the current Clean pin", () => {
  const saved = readBookPrefill("?address=Saved+place&lat=0.3136&lng=32.5811");
  assert.equal(cleanMatchingNeedsPin("broadcast", saved.coords ?? null), false);
  // The form clears the previous coordinates when the customer types a different address.
  assert.equal(cleanMatchingNeedsPin("broadcast", null), true);
  assert.equal(cleanMatchingNeedsPin("broadcast", { lat: 0.31, lng: NaN }), true);
  assert.equal(cleanMatchingNeedsPin("broadcast", { lat: 91, lng: 32.5 }), true);
  assert.equal(cleanMatchingNeedsPin("customer_picks", null), false);
  assert.equal(cleanMatchingNeedsPin("admin_assigns", null), false);
  assert.equal(cleanMatchingNeedsPin("broadcast", { lat: 0.352, lng: 32.61 }), false);
});
