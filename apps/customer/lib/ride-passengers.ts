import type { RidePassenger } from "@peebee/shared";

/** Validate a proposed passenger without storing or sending anything. */
export function prepareRidePassenger(name: string, phone: string): RidePassenger | null {
  const cleanName = name.trim();
  const cleanPhone = phone.trim();
  const digits = cleanPhone.replace(/\D/g, "");
  return cleanName && digits.length >= 9 && digits.length <= 15
    ? { name: cleanName, phone: cleanPhone } : null;
}

/** The booker must explicitly review permission before a delegated selection.
 * This is a booker acknowledgement, not independent passenger verification. */
export function confirmRidePassenger(person: RidePassenger, acknowledged: boolean): RidePassenger | null {
  return acknowledged ? prepareRidePassenger(person.name, person.phone) : null;
}

export function canSharePassengerTrip(stage: string, hasToken: boolean): boolean {
  return hasToken && stage !== "Settle" && stage !== "Cancelled";
}

/** A passenger tracking page reports the server's stated stage without
 * implying that a match or funding request means the driver has departed. */
export function passengerTripStatus(stage: string, hasDriver: boolean): string {
  switch (stage) {
    case "Create": return "Looking for a driver";
    case "Match": return hasDriver ? "Driver matched · booking confirmation pending" : "Looking for a driver";
    case "Fund": return "Booking confirmation pending";
    case "Shop": return hasDriver ? "Ride confirmed · driver preparing for pickup" : "Looking for a driver";
    case "Deliver": return "Driver heading to pickup";
    case "Arrived": return "Driver at pickup";
    case "PickedUp": return "Trip in progress";
    case "Handover": return "Arrival confirmed in the booking app";
    case "Settle": return "Trip complete";
    case "Cancelled": return "Trip cancelled";
    default: return "Checking trip status";
  }
}
