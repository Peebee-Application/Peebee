type Input = {
  budgetCapUgx: number | null;
  committedUgx: number | null;
  spentUgx: number | null;
  budgetVarianceUgx?: number | null;
  spendingBasis?: "sandbox_ledger" | "reported_expenses" | null;
};
const money = (n: number) => "UGX " + n.toLocaleString("en-UG");
const valid = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
/** Explain recorded planning figures without describing them as cash or verified external settlement. */
export function projectForecastLines(f: Input): string[] {
  if (valid(f.budgetCapUgx)) {
    const lines = ["Budget cap: " + money(f.budgetCapUgx)];
    if (!valid(f.committedUgx) || !valid(f.spentUgx)) return [...lines, "Budget variance unavailable."];
    lines.push("Committed: " + money(f.committedUgx), "Recorded sandbox spending: " + money(f.spentUgx));
    const computed = f.budgetCapUgx - f.committedUgx - f.spentUgx;
    const variance = f.budgetVarianceUgx === undefined ? computed : f.budgetVarianceUgx;
    if (variance === null || !Number.isSafeInteger(variance) || variance !== computed) return [...lines, "Budget variance unavailable."];
    lines.push(variance < 0 ? "Over authorized budget: " + money(-variance) : "Remaining authorized budget: " + money(variance));
    lines.push("Planning figures, not available cash or external payment confirmation.");
    return lines;
  }
  if (f.spendingBasis === "sandbox_ledger") return ["Budget variance unavailable."];
  if (valid(f.spentUgx)) return ["Reported expenses: " + money(f.spentUgx), "Reported amount, not independently verified or paid."];
  return [];
}
