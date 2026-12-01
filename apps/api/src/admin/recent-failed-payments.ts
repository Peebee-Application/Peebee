/** Same answer as the old per-payment subquery: the newest provider operation
 * for that payment, and only the two late-watch states the overview shows. */
export type LatePaymentFlag = "watching" | "credited" | null;

export function latePaymentFlag(failureCode: unknown, status: unknown): LatePaymentFlag {
  if (failureCode === "late_credited") return "credited";
  if (failureCode === "timed_out" && status !== "successful" && status !== "failed") return "watching";
  return null;
}

/** Newest operation per payment. `created_at` is an ISO-like timestamp, so
 * lexicographic order matches chronological order. */
export function lateFlagsByPayment(ops: readonly Record<string, unknown>[]): Map<string, LatePaymentFlag> {
  const sorted = [...ops].sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")));
  const flags = new Map<string, LatePaymentFlag>();
  for (const op of sorted) {
    const id = String(op.business_id);
    if (flags.has(id)) continue;
    flags.set(id, latePaymentFlag(op.failure_code, op.status));
  }
  return flags;
}
