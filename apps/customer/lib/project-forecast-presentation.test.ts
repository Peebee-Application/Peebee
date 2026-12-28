import test from "node:test";
import assert from "node:assert/strict";
import { projectForecastLines } from "./project-forecast-presentation";
const base={budgetCapUgx:100000,committedUgx:20000,spentUgx:90000};
test("signed variance is visible, including old-server response",()=>{
  for(const f of [base,{...base,budgetVarianceUgx:-10000}]) {
    assert.ok(projectForecastLines(f).includes("Over authorized budget: UGX 10,000"));
    assert.match(projectForecastLines(f).join(" "),/not available cash/);
  }
});
test("inconsistent server variance cannot present a balance",()=>{
  assert.ok(projectForecastLines({...base,budgetVarianceUgx:0}).includes("Budget variance unavailable."));
});
test("reported expenses are not labelled as paid or audited",()=>{
  const lines=projectForecastLines({budgetCapUgx:null,committedUgx:null,spentUgx:12000,spendingBasis:"reported_expenses"});
  assert.deepEqual(lines,["Reported expenses: UGX 12,000","Reported amount, not independently verified or paid."]);
});
test("no financial values means no finance disclosure",()=>assert.deepEqual(projectForecastLines({budgetCapUgx:null,committedUgx:null,spentUgx:null}),[]));

test("invalid ledger cap does not relabel recorded spending as external reported expenses",()=>assert.deepEqual(projectForecastLines({budgetCapUgx:null,committedUgx:20000,spentUgx:90000,spendingBasis:"sandbox_ledger"}),["Budget variance unavailable."]));
