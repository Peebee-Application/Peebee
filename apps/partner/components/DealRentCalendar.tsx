import type { DealRentCalendar as Calendar } from "@peebee/shared";
import { agreementStartedLabel } from "../lib/terms";

const ugx = (n: number) => `UGX ${n.toLocaleString("en-UG")}`;

/** Explain the reported rent without presenting an estimate as a payment receipt. */
export function DealRentCalendar({ calendar }: { calendar: Calendar | null | undefined }) {
  if (!calendar) return <p className="text-sm text-ink-500">A rent calendar is not available for this agreement.</p>;
  return (
    <details className="rounded-xl border border-[var(--border-faint)] p-3 text-sm text-ink">
      <summary className="min-h-8 cursor-pointer font-semibold">Rent calendar · {calendar.periodsAssessed} {calendar.period === "day" ? "day" : "week"}{calendar.periodsAssessed === 1 ? "" : "s"} assessed</summary>
      <dl className="mt-2 grid grid-cols-1 gap-y-2">
        <div><dt className="text-ink-500">Agreement started</dt><dd>{agreementStartedLabel(calendar.startedAt)}</dd></div>
        <div><dt className="text-ink-500">Current assessed period ends</dt><dd>{agreementStartedLabel(calendar.currentPeriodEndsAt)}</dd></div>
        <div><dt className="text-ink-500">Gross rent assessed through this period</dt><dd className="font-semibold tabular-nums">{ugx(calendar.assessedRentUgx)}</dd></div>
        <div><dt className="text-ink-500">Calculated at</dt><dd>{agreementStartedLabel(calendar.asOf)}</dd></div>
      </dl>
      <p className="mt-2 text-ink-500">Based on the active agreement and full started periods. This is not a record of payments received or a final settlement statement. Future periods depend on the agreement continuing.</p>
    </details>
  );
}
