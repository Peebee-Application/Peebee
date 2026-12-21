export function canDecideTalentDispute(
  canManage: boolean,
  selected: { contractId: string; outcome: "release" | "refund" | "split" } | null,
  loaded: { contractId: string; status: unknown; held: unknown } | null,
  refundUgx: number,
): boolean {
  if (!canManage || !selected || !loaded || loaded.contractId !== selected.contractId || loaded.status !== "disputed") return false;
  if (selected.outcome !== "split") return true;
  const held = Number(loaded.held);
  return Number.isSafeInteger(held) && Number.isSafeInteger(refundUgx) && refundUgx > 0 && refundUgx < held;
}
