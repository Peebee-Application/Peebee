import type { RentalInspection } from "@peebee/shared";
const REQUIRED_SLOTS = ["front", "rear", "left", "right", "interior", "odometer", "fuel"];

export function completeInspection(inspection: RentalInspection): boolean {
  return REQUIRED_SLOTS.every((slot) => inspection.photos.some((photo) => photo.slot === slot));
}

export function reviewedInspection(inspections: RentalInspection[], phase: "pickup" | "return", rentalId: string): RentalInspection | null {
  return [...inspections].reverse().find((inspection) => inspection.rental_id === rentalId && inspection.phase === phase && completeInspection(inspection)) ?? null;
}

export function loadedReview(inspection: RentalInspection | null | undefined, urls: Record<string, string>): boolean {
  return Boolean(inspection && inspection.version != null && inspection.odometer_km != null && inspection.fuel_level_percent != null &&
    REQUIRED_SLOTS.every((slot) => inspection.photos.some((photo) => photo.slot === slot && Boolean(photo.url && urls[photo.url]))));
}

export function currentPin(pin: { expiresAt?: string; inspectionId?: string }, inspectionId: string | null | undefined, now: number): boolean {
  return Boolean(pin.expiresAt && Date.parse(pin.expiresAt) > now && pin.inspectionId === inspectionId);
}
