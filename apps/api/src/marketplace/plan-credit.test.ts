import assert from "node:assert/strict";
import {test} from "node:test";
import {unusedPaidCredit} from "./plan-credit.js";
const day=86_400_000, anchor=Date.UTC(2026,0,1);
const row=(start:number,end:number,paid:number,cycle="monthly")=>({starts_at:new Date(anchor+start*day).toISOString(),expires_at:new Date(anchor+end*day).toISOString(),amount_paid:paid,billing_cycle:cycle});
test("accepted paid intervals retain distinct unused cash value",()=>{
 const periods=[row(0,30,30000),row(30,60,60000)];
 assert.deepEqual(unusedPaidCredit(periods,anchor+15*day),{credit:75000,days:45});
 assert.deepEqual(unusedPaidCredit(periods,anchor+35*day),{credit:50000,days:25});
 assert.deepEqual(unusedPaidCredit(periods,anchor-1*day),{credit:90000,days:61});
 assert.deepEqual(unusedPaidCredit(periods,anchor+60*day),{credit:0,days:0});
 assert.equal(unusedPaidCredit([row(0,30,0),row(30,60,60000)],anchor+15*day).credit,60000);
 assert.equal(unusedPaidCredit([row(0,365,365000,"yearly")],anchor+1*day).credit,364000);
 assert.equal(unusedPaidCredit([row(0,30,30000)],anchor+15*day).credit,15000);
});
test("ambiguous historical intervals retain legacy estimate, capped at recorded cash",()=>{
 const overlaps=[row(0,30,30000),row(0,60,60000)];
 assert.equal(unusedPaidCredit(overlaps,anchor+15*day).credit,67500);
 assert.equal(unusedPaidCredit(overlaps,anchor-1*day).credit,90000);
 assert.equal(unusedPaidCredit([{...row(0,30,30000),starts_at:"unknown"}],anchor+15*day).credit,0);
 assert.equal(unusedPaidCredit(overlaps,NaN).credit,0);
});
