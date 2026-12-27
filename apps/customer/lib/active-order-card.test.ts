import assert from "node:assert/strict";
import test from "node:test";
import type { OrderRow } from "@peebee/shared";
import {activeOrderCard} from "./active-order-card";
import { scheduledCarNotice, scheduledCarRecovery } from "./car-scheduled-notice";
import {publishActiveOrder,readActiveOrder,subscribeActiveOrder} from "./active-order-store";
const base={id:"o",customer_id:"c",type:"shopping",is_ride:0,restaurant_id:null,store_id:null,stage:"Shop",rider_id:"r",rider_name:"Kato M.",pin_code:"1234",payment_rail:"float",destination_area:"Namate"} as OrderRow;
test("each active order category has a distinct label and real stage copy",()=>{
  assert.equal(activeOrderCard({...base,is_ride:1,type:"parcel",stage:"Deliver"}).title,"Ride · Pickup");
  assert.equal(activeOrderCard({...base,is_ride:1,type:"parcel",stage:"Deliver"}).status,"Kato is coming to you");
  assert.equal(activeOrderCard({...base,is_ride:1,type:"parcel",stage:"Arrived"}).kind,"ride-pickup");
  assert.equal(activeOrderCard({...base,is_ride:1,type:"parcel",stage:"PickedUp"}).title,"Ride · Drop-off");
  assert.equal(activeOrderCard({...base,is_ride:1,stage:"PickedUp"}).status,"On the way to Namate");
  assert.equal(activeOrderCard({...base,type:"parcel",stage:"Deliver"}).status,"Your parcel is on the way");
  assert.equal(activeOrderCard({...base,item_count:8}).status,"Your rider is shopping · 8 items");
  assert.equal(activeOrderCard({...base,store_id:"s",store_name:"City Electronics"}).status,"City Electronics · Packing");
  assert.equal(activeOrderCard({...base,restaurant_id:"f",restaurant_name:"Pearl Kitchen"}).status,"Pearl Kitchen · Preparing");
});
test("missing riders never fabricate identity, enable contact or reveal a PIN",()=>{
  const model=activeOrderCard({...base,rider_id:null,rider_name:null,stage:"Match"});
  assert.equal(model.status,"Finding your rider…");assert.equal(model.pin,null);assert.equal(model.contactAvailable,false);
  assert.equal(activeOrderCard({...base,stage:"Fund"}).pin,null);
  assert.equal(activeOrderCard({...base,stage:"Cancelled"}).contactAvailable,false);
});
test("unpaid matches retain the existing payment action and trip progress advances after pickup",()=>{
  const model=activeOrderCard({...base,stage:"Match",payment_rail:"escrow"});
  assert.equal(model.needsPayment,true);assert.equal(model.href,"/orders/o/pay");assert.equal(model.status,"Payment needed to start");
  const progress=["Shop","Deliver","Arrived","PickedUp","Handover","Settle"].map(stage=>activeOrderCard({...base,is_ride:1,stage}).progress);
  assert.deepEqual([...progress].sort((a,b)=>a-b),progress);
});
test("shared active-order updates do not cross accounts or live/practice scopes",()=>{
  let updates=0;const unsubscribe=subscribeActiveOrder(()=>updates++);
  publishActiveOrder("c:live",base);assert.equal(readActiveOrder("c:live"),base);assert.equal(readActiveOrder("other:live"),undefined);assert.equal(readActiveOrder("c:practice"),undefined);
  publishActiveOrder("c:live",null);assert.equal(readActiveOrder("c:live"),null);assert.equal(updates,2);
  unsubscribe();publishActiveOrder("c:practice",base);assert.equal(updates,2);assert.equal(readActiveOrder("c:live"),undefined);
});

test("scheduled Car notices distinguish Uganda pickup requests from confirmed driver arrival", () => {
  const booking = { scheduledFor: "2027-01-07T21:30:00.000Z", serviceGroup: "standard", vehicleKind: "passenger" };
  const expectedTime = new Intl.DateTimeFormat("en-UG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Kampala" }).format(new Date(booking.scheduledFor));
  const unassigned = scheduledCarNotice(booking, "Match", false, new Date("2027-01-07T21:00:00Z"));
  assert.equal(unassigned?.label, `Requested pickup: ${expectedTime} (EAT)`);
  assert.match(expectedTime, /8 Jan 2027/); // UTC evening is the next calendar day in Uganda.
  assert.match(unassigned?.detail ?? "", /Driver not assigned yet/);
  const assigned = scheduledCarNotice(booking, "Match", true, new Date("2027-01-07T21:00:00Z"));
  assert.equal(assigned?.label, unassigned?.label);
  assert.match(assigned?.detail ?? "", /not a confirmed arrival estimate/);
  assert.equal(scheduledCarNotice(booking, "PickedUp", true)?.detail, null);
  assert.equal(scheduledCarNotice(booking, "Settle", true)?.detail, null);
  assert.equal(scheduledCarNotice(booking, "Cancelled", true), null);
  assert.equal(scheduledCarNotice({ ...booking, scheduledFor: null }, "Match", false), null);
  assert.equal(scheduledCarNotice({ ...booking, scheduledFor: "invalid" }, "Match", false), null);
  for (const other of [{ serviceGroup: "luxury" }, { serviceGroup: "ambulance" }, { vehicleKind: "cargo" }]) {
    const special = scheduledCarNotice({ ...booking, ...other }, "Match", false);
    assert.match(special?.label ?? "", /^Scheduled pickup:/);
    assert.equal(special?.detail, null);
  }
});

test("scheduled watch discloses provisional ETA, grace delay, unavailable signal, overdue pickup and recorded arrival", () => {
  const now = new Date("2027-01-07T10:00:00Z");
  const booking = { scheduledFor: "2027-01-07T10:05:00Z", serviceGroup: "standard", vehicleKind: "passenger" };
  const watch = (status: "within_grace" | "provisional" | "no_signal" | "late_risk", etaMinutes: number | null) =>
    ({ ...booking, pickupWatch: { status, etaMinutes, missed: false, checkedAt: now.toISOString() } });
  assert.match(scheduledCarNotice(watch("within_grace", 9), "Match", true, now)?.detail ?? "", /after the requested time.*not traffic-aware/);
  assert.match(scheduledCarNotice(watch("provisional", 2), "Deliver", true, now)?.detail ?? "", /not guaranteed.*straight-line estimate/);
  assert.match(scheduledCarNotice(watch("late_risk", 30), "Shop", true, now)?.detail ?? "", /may be late/);
  assert.match(scheduledCarNotice(watch("no_signal", null), "Match", true, now)?.detail ?? "", /location is unavailable/);
  const late = new Date("2027-01-07T10:06:00Z");
  assert.match(scheduledCarNotice(booking, "Match", false, late)?.detail ?? "", /time has passed; no driver is assigned/);
  assert.match(scheduledCarNotice(watch("provisional", 2), "Match", true, late)?.detail ?? "", /arrival is not recorded/);
  assert.match(scheduledCarNotice(booking, "Arrived", true, late)?.detail ?? "", /arrival is recorded/);
  assert.equal(scheduledCarNotice(booking, "PickedUp", true, late)?.detail, null);
});


test("scheduled primary recovery reflects assigned, delayed and rematch lifecycle without promising arrival", () => {
  const booking = { scheduledFor: "2027-01-07T10:05:00Z", serviceGroup: "standard", vehicleKind: "passenger" };
  const future = new Date("2027-01-07T10:00:00Z");
  const late = new Date("2027-01-07T10:06:00Z");
  assert.equal(scheduledCarRecovery(booking, "Shop", "driver", future)?.title, "Driver assigned");
  assert.match(scheduledCarRecovery(booking, "Shop", "driver", future)?.detail ?? "", /not a confirmed arrival/);
  assert.equal(scheduledCarRecovery(booking, "Shop", "driver", late)?.title, "Requested pickup time passed");
  assert.equal(scheduledCarRecovery(booking, "Match", null, late)?.canChangeDriver, false);
  for (const stage of ["Match", "Shop", "Substitute", "Approve"]) assert.equal(scheduledCarRecovery(booking, stage, "driver", future)?.canChangeDriver, true);
  for (const stage of ["Create", "Fund", "Deliver"]) assert.equal(scheduledCarRecovery(booking, stage, "driver", late)?.canChangeDriver, false);
  for (const stage of ["Arrived", "PickedUp", "Handover", "Settle", "Cancelled"]) assert.equal(scheduledCarRecovery(booking, stage, "driver", late), null);
  for (const special of [{ serviceGroup: "luxury" }, { serviceGroup: "ambulance" }, { vehicleKind: "cargo" }, { scheduledFor: null }]) assert.equal(scheduledCarRecovery({...booking, ...special}, "Shop", "driver", future), null);
});
