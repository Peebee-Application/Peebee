import type { DealRentCalendar } from "@peebee/shared";
import type { DealTerms } from "./service.js";

const PERIOD_MS = { day: 86_400_000, week: 604_800_000 } as const;

/**
 * Read-only calendar projection of the currently assessed rent, supplied by
 * the existing billing function. This is not a second billing implementation
 * or a collection ledger: it explains the started periods already assessed.
 */
export function dealRentCalendar(
  deal: DealTerms | null,
  startedAt: Date,
  assessedRent: number,
  asOf: Date,
): DealRentCalendar | null {
  if (deal?.feeType !== "rent" || (deal.rentPeriod !== "day" && deal.rentPeriod !== "week")
      || deal.rentAmount == null || !Number.isSafeInteger(deal.rentAmount) || deal.rentAmount <= 0) return null;
  const start = startedAt.getTime();
  const now = asOf.getTime();
  if (!Number.isFinite(start) || !Number.isFinite(now) || start > now || !Number.isSafeInteger(assessedRent)) return null;
  const periods = assessedRent / deal.rentAmount;
  if (!Number.isSafeInteger(periods) || periods < 1) return null;
  const currentPeriodEndsAt = new Date(start + periods * PERIOD_MS[deal.rentPeriod]);
  if (!Number.isFinite(currentPeriodEndsAt.getTime()) || currentPeriodEndsAt.getTime() < now
      || (periods > 1 && now <= currentPeriodEndsAt.getTime() - PERIOD_MS[deal.rentPeriod])) return null;
  return {
    startedAt: startedAt.toISOString(),
    asOf: asOf.toISOString(),
    period: deal.rentPeriod,
    periodsAssessed: periods,
    assessedRentUgx: assessedRent,
    currentPeriodEndsAt: currentPeriodEndsAt.toISOString(),
  };
}
