import React from "react";
import type { SchoolSubscriptionEstimate } from "./school-subscriptions";
import { schoolEstimateBreakdownRows, type PlanBounds } from "./school-estimate-disclosure";

function ugx(value: number) {
  return `${value < 0 ? "−" : ""}UGX ${Math.abs(value).toLocaleString("en-UG")}`;
}

/** Read-only breakdown; the parent keeps its existing estimate total and controls. */
export function SchoolEstimateBreakdown({ estimate, bounds }: { estimate: SchoolSubscriptionEstimate; bounds?: PlanBounds }) {
  const rows = schoolEstimateBreakdownRows(estimate, bounds);
  if (!rows) return <p className="text-sm text-ink-500">Estimate breakdown unavailable.</p>;
  return <dl aria-label="Platform subscription estimate breakdown" className="rounded-xl border border-[var(--border-faint)] p-3 space-y-1 text-sm">
    {rows.map(row => <div key={row.label} className="flex justify-between gap-3"><dt className="min-w-0">{row.label}</dt><dd className="shrink-0 tabular-nums">{ugx(row.amountUgx)}</dd></div>)}
    <div className="flex justify-between gap-3 border-t border-[var(--border-faint)] pt-1 font-semibold"><dt>Total estimate</dt><dd className="shrink-0 tabular-nums">{ugx(estimate.totalUgx)}</dd></div>
  </dl>;
}
