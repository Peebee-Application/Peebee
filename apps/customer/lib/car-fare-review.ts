export type StandardCarOption = {
  size: "normal" | "large";
  tier: "convenient" | "comfort";
  fare: number;
  roundedFrom?: number | null;
  scheduledAdjustment?: number;
  nearby: number;
};

type Coordinates = {
  pickupLat?: number | null;
  pickupLng?: number | null;
  destinationLat?: number | null;
  destinationLng?: number | null;
};

export type CarFareContext = {
  key: string;
  route: { pickupLat: number; pickupLng: number; destinationLat: number; destinationLng: number; scheduledFor?: string };
};

export type CarFareResult = {
  key: string;
  options: StandardCarOption[];
  error?: string;
};

/** Now and each selected future pickup are different fare review contexts. */
export function carFareContext(coordinates: Coordinates, pickupAt: string | null): CarFareContext | null {
  const { pickupLat, pickupLng, destinationLat, destinationLng } = coordinates;
  if (pickupLat == null || pickupLng == null || destinationLat == null || destinationLng == null ||
      ![pickupLat, pickupLng, destinationLat, destinationLng].every(Number.isFinite)) return null;
  const time = pickupAt === null ? null : Date.parse(pickupAt);
  if (time !== null && !Number.isFinite(time)) return null;
  const scheduledFor = time === null ? undefined : new Date(Math.floor(time / 1000) * 1000).toISOString();
  return {
    key: JSON.stringify([pickupLat, pickupLng, destinationLat, destinationLng, scheduledFor ?? null]),
    route: { pickupLat, pickupLng, destinationLat, destinationLng, ...(scheduledFor ? { scheduledFor } : {}) },
  };
}

/** An older immediate-only response must not be presented as a scheduled fare. */
export function reviewCarFare(context: CarFareContext, response: { scheduledFor?: string | null; options: StandardCarOption[] }): CarFareResult {
  if ((context.route.scheduledFor ?? null) !== (response.scheduledFor ?? null) ||
      (context.route.scheduledFor && response.options.some((option) => !Number.isSafeInteger(option.scheduledAdjustment)))) {
    return { key: context.key, options: [], error: "The scheduled car fare is unavailable. Refresh the price before booking." };
  }
  return { key: context.key, options: response.options };
}

/** A quote for a previous route or pickup time no longer belongs to the board. */
export function matchingCarFare(result: CarFareResult | null, context: CarFareContext | null): CarFareResult | null {
  return !!context && result?.key === context.key ? result : null;
}

export function canAutoBookReviewedCar(initialFare: number | undefined, refreshedFare: number | null | undefined, unchangedSelection: boolean): boolean {
  return unchangedSelection && initialFare != null && refreshedFare != null && initialFare === refreshedFare && refreshedFare > 0;
}
