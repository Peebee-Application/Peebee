/**
 * SPC-DA04: Derives the extension unit duration from the accepted booking's
 * original booked window so later Admin changes to halfDayHours/dayHours cannot
 * silently grant longer/shorter extensions at the old accepted rate.
 */
export function extensionUnitHours(input: {
  unit: string;
  cluster: string;
  startsMs: number;
  endsMs: number;
  bookedUnits: number;
  extraMinutes: number;
  fallbackHalfDayHours: number;
  fallbackDayHours: number;
}): number {
  if (input.unit === "week") return 168;
  if (input.unit === "hour") return 1;
  if (input.unit === "half_day" || (input.unit === "day" && input.cluster === "offices")) {
    const baseMs = input.endsMs - input.startsMs - input.extraMinutes * 60_000;
    if (input.bookedUnits > 0 && baseMs > 0 && baseMs % (input.bookedUnits * 3_600_000) === 0) {
      const derived = baseMs / (input.bookedUnits * 3_600_000);
      if (Number.isInteger(derived) && derived > 0 && derived <= 24) return derived;
    }
    return input.unit === "half_day" ? input.fallbackHalfDayHours : input.fallbackDayHours;
  }
  return 24;
}
