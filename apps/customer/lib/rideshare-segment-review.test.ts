import assert from "node:assert/strict";
import test from "node:test";
import type { RideshareDriverTrip, RideshareRouteDetail } from "@peebee/shared";
import { defaultRideshareSegment, rideshareOfferKey, rideshareOfferMatches, rideshareHoldNextStep, ridesharePointChoices, rideshareRouteMatches, rideshareSeatLimit, rideshareSegment, validRideshareSeatCount } from "./rideshare-segment-review";

const trip:RideshareDriverTrip={
  tripId:"fixture-trip",routeId:null,departAt:"2026-12-28T03:30:00Z",schedule:null,
  driverId:"fixture-driver",driverName:"Practice Driver",driverPhoto:null,rating:null,vehicleName:"Practice Car",vehiclePhoto:null,plate:null,
  seatsLeft:3,seatsTotal:4,seatPrice:6000,pickup:"Entebbe",dropoff:"Kampala",durationMin:60,
  stops:[
    {id:"origin",label:"Entebbe",lat:0.05,lng:32.46,order:0},
    {id:"kajjansi",label:"Kajjansi",lat:0.21,lng:32.55,order:1},
    {id:"kibuye",label:"Kibuye",lat:0.29,lng:32.58,order:2},
    {id:"dest",label:"Kampala",lat:0.31,lng:32.58,order:3},
  ],
};

test("selected trip defaults to its requested intermediate segment and only permits directional stops",()=>{
  const segment=defaultRideshareSegment(trip,"Kajjansi","Kibuye");
  assert.equal(segment?.pickup.id,"kajjansi");
  assert.equal(segment?.dropoff.id,"kibuye");
  assert.equal(segment?.fullRoute,false);
  assert.deepEqual(ridesharePointChoices(trip,"pickup","Kibuye"),["Entebbe","Kajjansi"]);
  assert.deepEqual(ridesharePointChoices(trip,"dropoff","Kibuye"),["Kampala"]);
  assert.equal(rideshareSegment(trip,"Kibuye","Kajjansi"),null);
  assert.equal(rideshareSegment(trip,"Kajjansi","Kajjansi"),null);
});

test("changing driver cannot silently carry unsupported stops; legacy trip offers endpoints only",()=>{
  const other={...trip,tripId:"fixture-other",stops:trip.stops!.filter(s=>s.id!=="kajjansi")};
  assert.equal(defaultRideshareSegment(other,"Kajjansi","Kibuye"),null);
  assert.equal(rideshareSegment(other,"Kajjansi","Kampala"),null);
  const legacy={...trip,stops:undefined};
  assert.equal(defaultRideshareSegment(legacy,"Entebbe","Kampala")?.fullRoute,true);
  assert.deepEqual(ridesharePointChoices(legacy,"pickup","Kampala"),["Entebbe"]);
  assert.equal(rideshareSegment(legacy,"Kibuye","Kampala"),null);
});

test("offer stays consistent across review only with the same driver, time, stops, price and an available quantity",()=>{
  assert.equal(rideshareSeatLimit(trip,2),2);
  assert.equal(validRideshareSeatCount(3,2),false);
  assert.equal(rideshareSeatLimit({...trip,seatsLeft:0},4),0);
  assert.equal(validRideshareSeatCount(1,0),false);
  assert.equal(rideshareOfferMatches(trip,{...trip,seatsLeft:2},"Kajjansi","Kampala",2,3),true);
  assert.equal(rideshareOfferMatches(trip,{...trip,seatsLeft:1},"Kajjansi","Kampala",2,3),false);
  assert.equal(rideshareOfferMatches(trip,{...trip,seatPrice:6500},"Kajjansi","Kampala",2,3),false);
  assert.equal(rideshareOfferMatches(trip,{...trip,departAt:"2026-12-28T05:30:00Z"},"Kajjansi","Kampala",2,3),false);
  assert.notEqual(rideshareOfferKey(trip,rideshareSegment(trip,"Kajjansi","Kampala"),2),rideshareOfferKey(trip,rideshareSegment(trip,"Kibuye","Kampala"),2));
});

test("previous route or day results cannot validate the current selection",()=>{
  const detail:RideshareRouteDetail={from:"Entebbe",to:"Kampala",date:"2026-12-28",drivers:1,trips:[trip],pickups:["Entebbe"],dropoffs:["Kampala"],following:false,notifyOn:null,nextTrip:null};
  assert.equal(rideshareRouteMatches(detail,"entebbe","kampala","2026-12-28"),true);
  assert.equal(rideshareRouteMatches(detail,"Entebbe","Kampala","2026-12-29"),false);
  assert.equal(rideshareRouteMatches(detail,"Kampala","Entebbe","2026-12-28"),false);
});

test("confirmed server order is resumed rather than paid again after an existing hold",()=>{
  const held={stage:"Match",estimated_total:12000,final_total:null};
  assert.equal(rideshareHoldNextStep(held,12000,false),"pay-new");
  assert.equal(rideshareHoldNextStep(held,12000,true),"open-checkout");
  assert.equal(rideshareHoldNextStep(held,13000,false),"open-checkout");
  assert.equal(rideshareHoldNextStep({...held,stage:"Fund"},12000,false),"open-checkout");
  assert.equal(rideshareHoldNextStep({...held,stage:"Shop"},12000,true),"open-order");
  assert.equal(rideshareHoldNextStep({...held,stage:"Cancelled"},12000,true),"open-order");
});
