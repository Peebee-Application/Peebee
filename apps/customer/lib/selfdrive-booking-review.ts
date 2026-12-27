export class RentalReviewError extends Error {}

export type RentalPeriod = "hourly" | "half_day" | "full_day";

type ReviewVehicle = {
  id: string;
  dailyPrice: number;
  deposit: number;
  hourlyPrice?: number;
  halfDayPrice?: number;
  hourlyEnabled?: boolean;
  halfDayEnabled?: boolean;
  fullDayEnabled?: boolean;
  quoteVersion?: string;
};

type ReviewedProfile = {
  status: string;
  isSimulated?: boolean;
  hasPermitPhoto?: boolean;
  permitVerified?: boolean;
  permitExpiry?: string | null;
  dateOfBirth?: string | null;
};

/** A reviewed identity alone is not a completed live-mode driving permit profile. */
export function renterDocumentsReady(profile: ReviewedProfile | null): boolean {
  return profile?.status === "approved" && (
    profile.isSimulated === true ||
    (profile.hasPermitPhoto === true && profile.permitVerified === true && !!profile.permitExpiry && !!profile.dateOfBirth)
  );
}

export type RentalReview = {
  vehicleId: string;
  startsAt: string;
  endsAt: string;
  periodType: RentalPeriod;
  rent: number;
  deposit: number;
  expectedTotal: number;
  quoteVersion?: string;
  termsVersion?: string;
  minRenterAge: number;
  simulation: boolean;
};

/** Capture the listing's current version and terms on entry to payment, not on payment click. */
export function createRentalReview(
  vehicle: ReviewVehicle,
  input: { startsAt: string; endsAt: string; periodType: RentalPeriod },
  policy: { termsVersion?: string; minRenterAge?: number; simulation?: boolean },
): RentalReview {
  const hours = (Date.parse(input.endsAt) - Date.parse(input.startsAt)) / 3_600_000;
  const { periodType } = input;
  const enabled = periodType === "hourly" ? vehicle.hourlyEnabled : periodType === "half_day" ? vehicle.halfDayEnabled : vehicle.fullDayEnabled;
  if (enabled === false) throw new RentalReviewError("This car no longer offers the selected rental period. Choose another period.");
  if (!Number.isInteger(hours) || hours <= 0 || (periodType === "hourly" && hours > 24) ||
    (periodType === "half_day" && hours !== 6) || (periodType === "full_day" && hours % 24 !== 0)) {
    throw new RentalReviewError("Review a valid whole-hour, six-hour half-day or full-day rental period.");
  }
  const simulation = policy.simulation === true;
  // Practice mode has its own local catalogue with no server versions. Never use that exception for live data.
  const minRenterAge = policy.minRenterAge ?? (simulation ? 23 : NaN);
  if ((!simulation && (!vehicle.quoteVersion || !policy.termsVersion)) || !Number.isInteger(minRenterAge) || minRenterAge < 18) {
    throw new RentalReviewError("The current rental quote or terms are unavailable. Refresh the booking details before continuing.");
  }
  const hourly = vehicle.hourlyPrice ?? Math.round(vehicle.dailyPrice * 1.2 / 24);
  const rent = periodType === "hourly" ? hourly * hours : periodType === "half_day"
    ? (vehicle.halfDayPrice ?? Math.round(vehicle.dailyPrice * 0.6)) : vehicle.dailyPrice * hours / 24;
  const { deposit } = vehicle;
  const expectedTotal = rent + deposit;
  if (![rent, deposit, expectedTotal].every((value) => Number.isSafeInteger(value) && value >= 0) || rent <= 0) {
    throw new RentalReviewError("The rental total is unavailable. Refresh the booking details before continuing.");
  }
  return {
    vehicleId: vehicle.id, ...input, rent, deposit, expectedTotal, minRenterAge, simulation,
    quoteVersion: vehicle.quoteVersion, termsVersion: policy.termsVersion,
  };
}

/** Use only the amount and versions the renter has actually reviewed. */
export function reviewedRentalRequest(
  review: RentalReview,
  acceptance: { licenceNumber: string; licenceExpiry: string; termsAccepted: boolean; ageConfirmed: boolean },
  requestIdempotencyKey: string,
) {
  if (!acceptance.termsAccepted || !acceptance.ageConfirmed) {
    throw new RentalReviewError("Confirm the rental terms and age requirement before payment.");
  }
  const { vehicleId, startsAt, endsAt, periodType, expectedTotal, quoteVersion, termsVersion } = review;
  return {
    vehicleId, startsAt, endsAt, periodType, expectedTotal, quoteVersion, termsVersion,
    licenceNumber: acceptance.licenceNumber.trim(), licenceExpiry: acceptance.licenceExpiry,
    termsAccepted: acceptance.termsAccepted, ageConfirmed: acceptance.ageConfirmed,
    requestIdempotencyKey,
  };
}
