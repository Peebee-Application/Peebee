import type { SchoolSubscriptionEstimate, SchoolSubscriptionPlan } from "./school-subscriptions.js";

export type PlanBounds = Pick<SchoolSubscriptionPlan, "minimumUgx" | "maximumUgx">;
type Row = { label: string; amountUgx: number };

/** Explain the stored/quoted estimate without changing the plan, charge, or entitlement. */
export function schoolEstimateBreakdownRows(estimate: SchoolSubscriptionEstimate, bounds?: PlanBounds): Row[] | null {
  const values = [estimate.baseUgx, estimate.studentUgx, estimate.totalUgx, estimate.billableStudents];
  if (values.some(value => !Number.isSafeInteger(value) || value < 0)) return null;
  const subtotal = estimate.baseUgx + estimate.studentUgx;
  if (!Number.isSafeInteger(subtotal)) return null;
  const rows: Row[] = [
    { label: "Institution estimate", amountUgx: estimate.baseUgx },
    { label: `Student estimate (${estimate.billableStudents.toLocaleString("en-UG")} billable)`, amountUgx: estimate.studentUgx },
  ];
  const adjustment = estimate.totalUgx - subtotal;
  if (adjustment !== 0) {
    const label = adjustment > 0 && bounds?.minimumUgx === estimate.totalUgx
      ? "Minimum adjustment"
      : adjustment < 0 && bounds?.maximumUgx === estimate.totalUgx
        ? "Cap adjustment"
        : "Quoted adjustment";
    rows.push({ label, amountUgx: adjustment });
  }
  return rows;
}

