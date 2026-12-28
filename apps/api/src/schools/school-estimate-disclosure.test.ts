import test from "node:test";
import assert from "node:assert/strict";
import { schoolEstimateBreakdownRows } from "@peebee/shared/school-estimate-disclosure";

const estimate = { studentCount: 100, billableStudents: 80, baseUgx: 25000, studentUgx: 80000, totalUgx: 105000, periodDays: 30 };

test("the unadjusted estimate components add to the recorded total", () => {
  const rows = schoolEstimateBreakdownRows(estimate)!;
  assert.equal(rows.length, 2);
  assert.equal(rows.reduce((sum, row) => sum + row.amountUgx, 0), estimate.totalUgx);
});

test("minimum increases and caps reduce the quote transparently", () => {
  const minimum = { ...estimate, totalUgx: 120000 };
  const cap = { ...estimate, totalUgx: 60000 };
  assert.deepEqual(schoolEstimateBreakdownRows(minimum, { minimumUgx: 120000, maximumUgx: null })?.at(-1), { label: "Minimum adjustment", amountUgx: 15000 });
  assert.deepEqual(schoolEstimateBreakdownRows(cap, { minimumUgx: 0, maximumUgx: 60000 })?.at(-1), { label: "Cap adjustment", amountUgx: -45000 });
  for (const quote of [minimum, cap]) assert.equal(schoolEstimateBreakdownRows(quote)!.reduce((sum, row) => sum + row.amountUgx, 0), quote.totalUgx);
});

test("unknown estimate adjustments are labelled generically and malformed or unsafe components are unavailable", () => {
  assert.deepEqual(schoolEstimateBreakdownRows({ ...estimate, totalUgx: 60000 })?.at(-1), { label: "Quoted adjustment", amountUgx: -45000 });
  for (const quote of [{ ...estimate, totalUgx: -1 }, { ...estimate, baseUgx: NaN }, { ...estimate, baseUgx: Number.MAX_SAFE_INTEGER }, { ...estimate, billableStudents: 1.5 }]) {
    assert.equal(schoolEstimateBreakdownRows(quote), null);
  }
});
