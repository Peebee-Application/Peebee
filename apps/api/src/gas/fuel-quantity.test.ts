import assert from "node:assert/strict";
import { test } from "node:test";
import { estimatedFuelLitres } from "./fuel-quantity.js";
test("amount-based fuel litres retain millilitre precision without changing amount", () => {
  assert.equal(estimatedFuelLitres(10000,5450),1.835);
  assert.equal(estimatedFuelLitres(10000,5200),1.923);
  for (const price of [5150,5200,5450,5850,12000,15000]) for (const amount of [5000,10000,15000,20000,50000]) {
    const result=estimatedFuelLitres(amount,price);
    assert.ok(Math.abs(result*price-amount)<=price/2000+1e-7);
  }
  for (const bad of [0,-1,NaN,Infinity,1.25]) {
    assert.equal(estimatedFuelLitres(10000,bad),0);
    assert.equal(estimatedFuelLitres(bad,5450),0);
  }
});
