import type { OrderTimeFees } from "@peebee/shared";

/** Display only recorded separate wallet charges, not quoted/due amounts or inferred payment evidence. */
export function rideTimeFeeRecords(fees: OrderTimeFees | undefined) {
  return (fees?.charged ?? []).filter((record) =>
    (record.kind === "waiting" || record.kind === "cancellation") &&
    Number.isSafeInteger(record.amount) && record.amount > 0,
  ).map((record) => ({
    id: record.id,
    label: record.kind === "waiting" ? "Waiting fee" : "Cancellation fee",
    amount: record.amount,
    note: record.note,
  }));
}
