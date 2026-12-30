import type { InterestMode } from "./config.js";

export interface PassbookScheduleSummary {
  principalUgx: number;
  annualInterestBps: number;
  interestMode: InterestMode;
  tenorDays: number;
  graceDays: number;
  installmentCount: number;
  disbursedDate: string;
  graceEndDate: string;
  maturityDate: string;
  elapsedDays: number;
  inGracePeriod: boolean;
  accruedInterestUgx: number;
  fullTermInterestUgx: number;
  totalDueIfSettledTodayUgx: number;
  totalFullTermDueUgx: number;
  confirmedRepaidUgx: number;
  pendingRepaidUgx: number;
  unplannedDeductionsUgx: number;
  effectiveWorkingCapitalUgx: number;
  remainingBalanceUgx: number;
  installments: Array<{
    index: number;
    dueDate: string;
    principalUgx: number;
    interestUgx: number;
    totalUgx: number;
  }>;
}

const MS_PER_DAY = 86_400_000;

export function addDaysIso(isoDate: string, days: number): string {
  const base = Date.parse(`${isoDate}T00:00:00Z`);
  if (!Number.isFinite(base)) return isoDate;
  return new Date(base + days * MS_PER_DAY).toISOString().slice(0, 10);
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.max(0, Math.floor((b - a) / MS_PER_DAY));
}

export function calculateInterestUgx(
  principalUgx: number,
  annualInterestBps: number,
  days: number,
  mode: InterestMode,
): number {
  if (principalUgx <= 0 || annualInterestBps <= 0) return 0;
  if (mode === "flat_one_time") {
    return Math.round((principalUgx * annualInterestBps) / 10_000);
  }
  const effectiveDays = Math.max(0, days);
  return Math.round((principalUgx * annualInterestBps * effectiveDays) / (10_000 * 365));
}

export function buildPassbookSummary(input: {
  principalUgx: number;
  annualInterestBps: number;
  interestMode: InterestMode;
  tenorDays: number;
  graceDays: number;
  installmentCount: number;
  disbursedDate: string;
  asOfDate: string;
  confirmedRepaidUgx: number;
  pendingRepaidUgx: number;
  unplannedDeductionsUgx: number;
}): PassbookScheduleSummary {
  const elapsedRaw = diffDaysIso(input.disbursedDate, input.asOfDate);
  const elapsedDays = Math.min(elapsedRaw, input.tenorDays);
  const graceEndDate = addDaysIso(input.disbursedDate, input.graceDays);
  const maturityDate = addDaysIso(input.disbursedDate, input.tenorDays);
  const inGracePeriod = elapsedRaw < input.graceDays;

  const fullTermInterestUgx = calculateInterestUgx(
    input.principalUgx,
    input.annualInterestBps,
    input.tenorDays,
    input.interestMode,
  );
  const accruedInterestUgx =
    input.interestMode === "simple_prorated_days"
      ? calculateInterestUgx(input.principalUgx, input.annualInterestBps, elapsedDays, input.interestMode)
      : fullTermInterestUgx;

  const totalDueIfSettledTodayUgx = input.principalUgx + accruedInterestUgx;
  const totalFullTermDueUgx = input.principalUgx + fullTermInterestUgx;
  const remainingBalanceUgx = Math.max(0, totalDueIfSettledTodayUgx - input.confirmedRepaidUgx);
  const effectiveWorkingCapitalUgx = Math.max(0, input.principalUgx - input.unplannedDeductionsUgx);

  const count = Math.max(1, Math.min(60, input.installmentCount));
  const repayWindowDays = Math.max(1, input.tenorDays - input.graceDays);
  const basePrincipal = Math.floor(input.principalUgx / count);
  const baseInterest = Math.floor(fullTermInterestUgx / count);
  let pRem = input.principalUgx - basePrincipal * count;
  let iRem = fullTermInterestUgx - baseInterest * count;

  const installments: PassbookScheduleSummary["installments"] = [];
  for (let idx = 1; idx <= count; idx++) {
    const offsetDays = input.graceDays + Math.round((repayWindowDays * idx) / count);
    const p = basePrincipal + (idx === count ? pRem : 0);
    const i = baseInterest + (idx === count ? iRem : 0);
    installments.push({
      index: idx,
      dueDate: addDaysIso(input.disbursedDate, offsetDays),
      principalUgx: p,
      interestUgx: i,
      totalUgx: p + i,
    });
  }

  return {
    principalUgx: input.principalUgx,
    annualInterestBps: input.annualInterestBps,
    interestMode: input.interestMode,
    tenorDays: input.tenorDays,
    graceDays: input.graceDays,
    installmentCount: count,
    disbursedDate: input.disbursedDate,
    graceEndDate,
    maturityDate,
    elapsedDays: elapsedRaw,
    inGracePeriod,
    accruedInterestUgx,
    fullTermInterestUgx,
    totalDueIfSettledTodayUgx,
    totalFullTermDueUgx,
    confirmedRepaidUgx: input.confirmedRepaidUgx,
    pendingRepaidUgx: input.pendingRepaidUgx,
    unplannedDeductionsUgx: input.unplannedDeductionsUgx,
    effectiveWorkingCapitalUgx,
    remainingBalanceUgx,
    installments,
  };
}
