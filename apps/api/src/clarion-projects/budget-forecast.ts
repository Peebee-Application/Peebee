/** Planning variance only: not a wallet balance, payout, or permission to spend. */
export function projectBudgetForecast(cap: number, committed: number, spent: number) {
  if (![cap, committed, spent].every(v => Number.isSafeInteger(v) && v >= 0)) {
    return { budgetVarianceUgx: null, remainingBudgetUgx: null, overBudgetUgx: null };
  }
  const variance = cap - committed - spent;
  if (!Number.isSafeInteger(variance)) {
    return { budgetVarianceUgx: null, remainingBudgetUgx: null, overBudgetUgx: null };
  }
  return { budgetVarianceUgx: variance, remainingBudgetUgx: Math.max(0, variance), overBudgetUgx: Math.max(0, -variance) };
}
