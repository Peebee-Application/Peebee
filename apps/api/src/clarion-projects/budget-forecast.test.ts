import test from "node:test";
import assert from "node:assert/strict";
import { projectBudgetForecast } from "./budget-forecast.js";
test("recorded authorization cap retains positive and negative variance", () => {
  assert.deepEqual(projectBudgetForecast(100000,20000,60000),{budgetVarianceUgx:20000,remainingBudgetUgx:20000,overBudgetUgx:0});
  assert.deepEqual(projectBudgetForecast(100000,20000,80000),{budgetVarianceUgx:0,remainingBudgetUgx:0,overBudgetUgx:0});
  assert.deepEqual(projectBudgetForecast(100000,20000,90000),{budgetVarianceUgx:-10000,remainingBudgetUgx:0,overBudgetUgx:10000});
});
test("invalid or unsafe figures cannot become an invented budget availability", () => {
  for(const values of [[NaN,0,0],[100,-1,0],[100,1.5,0],[0,Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER]]) {
    assert.deepEqual(projectBudgetForecast(values[0]!,values[1]!,values[2]!),{budgetVarianceUgx:null,remainingBudgetUgx:null,overBudgetUgx:null});
  }
});
