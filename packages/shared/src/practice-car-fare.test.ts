import assert from "node:assert/strict";
import test from "node:test";
import { createPracticeFetch } from "./practice-runtime.js";

test("the isolated Practice standard Car review returns its requested pickup and simulated total", async () => {
  const request = createPracticeFetch("customer", async () => { throw new Error("No network allowed"); }, { settings: {}, user: {} });
  const trip = { pickupLat: 0.3, pickupLng: 32.58, destinationLat: 0.33, destinationLng: 32.58 };
  const scheduledFor = new Date(Math.floor((Date.now() + 3 * 3600_000) / 60_000) * 60_000).toISOString();
  const query = new URLSearchParams(Object.entries({ ...trip, scheduledFor }).map(([key, value]) => [key, String(value)]));
  const response = await request(`http://localhost/v1/car/service-options?${query}`);
  assert.equal(response.status, 200);
  const quote = await response.json();
  assert.equal(quote.scheduledFor, scheduledFor);
  const selected = quote.options.find((option: any) => option.size === "normal" && option.tier === "convenient");
  assert.equal(selected.scheduledAdjustment, 0, "Practice has no configured additional schedule adjustment");
  const booking = await request("http://localhost/v1/car/bookings", {
    method: "POST", body: JSON.stringify({ ...trip, serviceTier: "convenient", vehicleSize: "normal", scheduledFor, tierExpectedFare: selected.fare }),
  });
  assert.equal(booking.status, 201);
  assert.equal((await booking.json()).order.estimated_total, selected.fare);
});
