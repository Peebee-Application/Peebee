import type { OrderTimeFees } from "@peebee/shared";
import { formatUgx } from "../../lib/order-display";
import { rideTimeFeeRecords } from "../../lib/ride-time-fee-records";

/** Charges are separate from the fare, and the record does not prove any resulting wallet debt has been repaid. */
export function RideTimeFeeRecords({ fees }: { fees?: OrderTimeFees }) {
  const records = rideTimeFeeRecords(fees);
  if (records.length === 0) return null;
  return (
    <section className="space-y-2 text-left" aria-label="Separate recorded wallet fees">
      <h2 className="text-sm font-bold text-ink">Separate recorded wallet fees</h2>
      <ul className="space-y-2 text-sm">
        {records.map((record) => (
          <li key={record.id}>
            <div className="flex items-baseline justify-between gap-3">
              <span>{record.label}</span>
              <span className="shrink-0 font-semibold tabular-nums">{formatUgx(record.amount)}</span>
            </div>
            {record.note && <p className="text-xs text-ink-500">{record.note}</p>}
          </li>
        ))}
      </ul>
      <p className="text-xs text-ink-500">These entries are separate from the trip fare. Check your wallet activity and balance for any amount still owed.</p>
    </section>
  );
}
