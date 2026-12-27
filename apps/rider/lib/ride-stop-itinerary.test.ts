import assert from "node:assert/strict";
import test from "node:test";
import type { RideStop } from "@peebee/shared";
import { orderedRideItinerary, canConfirmStopDeparture } from "./ride-stop-itinerary.js";

const stop = (position: number, status: RideStop["status"]): RideStop => ({ position, status, area:`Stop ${position}`,address:null,lat:0.2,lng:32,arrivedAt:null,departedAt:null });

test("rider itinerary preserves planned order and distinguishes recorded completion from the next stop", () => {
  const one = stop(1,"done"), two = stop(2,"arrived"), three = stop(3,"pending");
  const result = orderedRideItinerary([three,one,two]);
  assert.equal(result.next?.position,2);
  assert.deepEqual(result.rows.map(({stop,label})=>[stop.position,label]), [[1,"Completed"],[2,"At stop"],[3,"Upcoming"]]);
  assert.equal(orderedRideItinerary([one,three]).rows[1].label,"Next planned stop");
  assert.equal(orderedRideItinerary([one]).next,null);
});

test("departure review applies only to the currently arrived stop during a ride", () => {
  const two = stop(2,"arrived");
  assert.equal(canConfirmStopDeparture(2,"PickedUp",two),true);
  assert.equal(canConfirmStopDeparture(1,"PickedUp",two),false);
  assert.equal(canConfirmStopDeparture(2,"PickedUp",stop(2,"pending")),false);
  assert.equal(canConfirmStopDeparture(2,"Arrived",two),false);
  assert.equal(canConfirmStopDeparture(2,"PickedUp",null),false);
});
