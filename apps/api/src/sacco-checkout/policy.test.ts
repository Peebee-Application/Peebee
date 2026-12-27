import test from "node:test";
import assert from "node:assert/strict";
import { effectiveMode, permits, supportedModes } from "./policy.js";

test("group policy can narrow the global ceiling and can inherit",()=>{
  assert.equal(effectiveMode("cash","digital"),"off");
  assert.equal(effectiveMode("both",null),"both");
  assert.equal(effectiveMode(null,null),null);
});
test("checkout modes restrict new contributions",()=>{
  assert.equal(permits("cash","digital"),false);
  assert.equal(permits("digital","cash"),false);
  for(const rail of ["cash","digital"] as const){
    assert.equal(permits("both",rail),true);
    assert.equal(permits(null,rail),true);
  }
});
test("Rider digital settlement cannot be enabled by a setting",()=>{
  assert.deepEqual(supportedModes("stage"),["off","cash"]);
});
