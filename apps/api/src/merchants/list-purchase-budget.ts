// Report recorded goods principal only. This is not wallet balance or withdrawal evidence.
type Row = Record<string, unknown>;
export function summarizeListPurchaseBudget(budget: Row | undefined, purchases: readonly Row[]) {
  const funded = Number(budget?.principal_funded ?? 0);
  const allocated = Number(budget?.principal_allocated ?? 0);
  const refunded = Number(budget?.principal_refunded ?? 0);
  const reserved = purchases.filter(row => row.status === "awaiting_confirmation").reduce((sum, row) => sum + Number(row.amount), 0);
  return { funded, allocated, refunded, reserved, remaining: Math.max(0, funded - allocated - refunded - reserved) };
}
