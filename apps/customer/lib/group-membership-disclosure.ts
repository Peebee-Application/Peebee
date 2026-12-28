export function groupTermLabel(days: number): string {
  return Number.isSafeInteger(days) && days > 0 ? `${days} days` : "Period unavailable";
}
export function commonGroupTerm(plans: readonly {days: number}[], allowed: readonly number[]): number | null {
  const first = plans[0]?.days;
  return first !== undefined && allowed.includes(first) && plans.every(p => p.days === first) ? first : null;
}
export function setGroupTerm<T extends {days: number}>(plans: readonly T[], days: number): T[] {
  return plans.map(p => ({...p, days}));
}
export function groupReceiptHistoryLabel(count: number): string {
  return count >= 100 ? "Latest 100 receipts shown. Older receipts may not be included." : "Recent receipts (up to 100).";
}
export function groupRefundLabel(status: string): string {
  if (status === "requested") return "Requested · awaiting owner consent";
  if (status === "consented") return "Owner consent recorded · refund not completed";
  if (status === "refunded") return "Refund recorded";
  return "Refund status needs review";
}
