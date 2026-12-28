import assert from "node:assert/strict";
import { test } from "node:test";
import type { RentalInspection, RentalInspectionSlot } from "@peebee/shared";
import { completeInspection, reviewedInspection, loadedReview, currentPin } from "./selfdrive-inspection-review";

const slots: RentalInspectionSlot[] = ["front", "rear", "left", "right", "interior", "odometer", "fuel"];
const inspection: RentalInspection = {
  id: "i-1", rental_id: "r-1", phase: "return", inspector_id: "owner-a", inspector_role: "owner", version: 2,
  odometer_km: 0, fuel_level_percent: 0, notes: "Recorded", completed_at: "2026-12-28T09:00:00Z",
  photos: slots.map((slot) => ({ id: slot, slot, photo_key: slot, note: null, device_timestamp: null, url: `/photo/${slot}` })),
};
const loaded = Object.fromEntries(inspection.photos.map((p) => [p.url, `blob:${p.id}`]));

test("review chooses current complete inspection for selected phase and rental", () => {
  const incomplete = {...inspection, id: "newer", photos: inspection.photos.slice(0, 6)};
  assert.equal(completeInspection(incomplete), false);
  assert.equal(reviewedInspection([inspection, incomplete], "return", "r-1")?.id, inspection.id);
  assert.equal(reviewedInspection([inspection], "pickup", "r-1"), null);
  assert.equal(reviewedInspection([inspection], "return", "r-other"), null);
});

test("visual review requires every required photo, real readings and revision", () => {
  assert.equal(loadedReview(inspection, loaded), true);
  assert.equal(loadedReview({...inspection, fuel_level_percent: null}, loaded), false);
  assert.equal(loadedReview({...inspection, version: undefined}, loaded), false);
  assert.equal(loadedReview(inspection, {...loaded, "/photo/rear": ""}), false);
});

test("PIN display stops after expiry or when the inspection identity changes", () => {
  const pin = { inspectionId: inspection.id, expiresAt: "2026-12-28T09:30:00Z" };
  assert.equal(currentPin(pin, inspection.id, Date.parse("2026-12-28T09:15:00Z")), true);
  assert.equal(currentPin(pin, inspection.id, Date.parse(pin.expiresAt)), false);
  assert.equal(currentPin(pin, "new", Date.parse("2026-12-28T09:15:00Z")), false);
});
