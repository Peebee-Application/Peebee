import type { DriverDeals } from "@peebee/shared";
import { dealRequestOutcome } from "../lib/deal-history";
import { agreementStartedLabel, describeTerms } from "../lib/terms";

export function DealApplicationHistory({ records }: { records: DriverDeals["requests"] }) {
  return (
    <section className="home-card space-y-3" aria-label="Recent application decisions">
      <h2 className="text-xl font-bold text-ink">Recent application decisions</h2>
      <p className="text-sm text-ink-500">Recent applications returned by Peebee. Accepted requests may no longer be active; your current connections show the active agreements.</p>
      {records.length === 0 ? <p className="text-base text-ink-500">No recent decisions returned.</p> : records.map((r) => (
        <article key={r.id} className="space-y-1 border-t border-[var(--border-faint)] pt-3">
          <p className="text-lg font-semibold text-ink">{r.car} · owner {r.ownerName}</p>
          <p className="text-base font-semibold text-ink">{dealRequestOutcome(r.status)}</p>
          {agreementStartedLabel(r.createdAt) && <p className="text-sm text-ink-500">Application submitted: {agreementStartedLabel(r.createdAt)}</p>}
          <p className="text-sm text-ink-500">Submitted terms: {describeTerms(r.terms)}</p>
        </article>
      ))}
    </section>
  );
}
