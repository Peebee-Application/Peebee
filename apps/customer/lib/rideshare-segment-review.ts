import type { RideshareDriverTrip, RideshareRouteDetail, RideshareStop } from "@peebee/shared";

type Stop = Pick<RideshareStop, "label" | "order"> & { id?: string };
export type RideShareSegment = { pickup: Stop; dropoff: Stop; fullRoute: boolean };
const norm = (label: string | null | undefined) => (label ?? "").trim().toLowerCase();

/** Use only the selected trip's ordered stops. Legacy responses have endpoint labels, not intermediate timing. */
function tripStops(trip: RideshareDriverTrip): Stop[] {
  if (trip.stops && trip.stops.length >= 2) return [...trip.stops].sort((a,b) => a.order-b.order);
  return norm(trip.pickup) && norm(trip.dropoff) && norm(trip.pickup) !== norm(trip.dropoff)
    ? [{ label:trip.pickup, order:0 }, { label:trip.dropoff, order:1 }] : [];
}

export function rideshareSegment(trip: RideshareDriverTrip | null, pickup: string | null, dropoff: string | null): RideShareSegment | null {
  if (!trip) return null;
  const stops=tripStops(trip);
  const from=stops.find(s=>norm(s.label)===norm(pickup));
  const to=stops.find(s=>norm(s.label)===norm(dropoff));
  if (!from || !to || from.order>=to.order) return null;
  return { pickup:from, dropoff:to, fullRoute:from===stops[0]&&to===stops.at(-1) };
}

export function defaultRideshareSegment(trip: RideshareDriverTrip | null, from: string | null, to: string | null): RideShareSegment | null {
  if (!trip) return null;
  // With ordered stops available, use the route's requested segment, never silently broaden it.
  if (trip.stops && trip.stops.length>=2) return rideshareSegment(trip,from,to);
  // Older fixture/legacy responses expose only explicit endpoints for this trip.
  return rideshareSegment(trip,trip.pickup,trip.dropoff);
}

export function ridesharePointChoices(trip: RideshareDriverTrip | null, point:"pickup"|"dropoff", opposite:string|null): string[] {
  if (!trip) return [];
  const stops=tripStops(trip);
  const other=stops.find(s=>norm(s.label)===norm(opposite));
  return stops.filter((s,i)=>point==="pickup"
    ? i<stops.length-1&&(!other||s.order<other.order)
    : i>0&&(!other||s.order>other.order)).map(s=>s.label);
}

export function rideshareSeatLimit(trip:RideshareDriverTrip|null, limit?:number):number {
  if(!trip)return 0;
  return Math.max(0,Math.min(trip.seatsLeft,trip.seatsTotal,limit??trip.seatsLeft));
}

export function validRideshareSeatCount(seats:number, limit:number):boolean {
  return Number.isInteger(seats)&&seats>=1&&seats<=limit;
}

export function rideshareRouteMatches(detail:RideshareRouteDetail|null,from:string|null,to:string|null,date:string):boolean {
  return !!detail&&norm(detail.from)===norm(from)&&norm(detail.to)===norm(to)&&detail.date===date;
}

/** Include the material offer reviewed by the customer, not changing current availability or held status. */
export function rideshareOfferKey(trip:RideshareDriverTrip|null,segment:RideShareSegment|null,seats:number):string|null {
  if(!trip||!segment||!Number.isInteger(seats)||seats<1)return null;
  return JSON.stringify([trip.tripId,trip.driverId,trip.vehicleName,trip.plate,trip.departAt,trip.seatPrice,seats,
    segment.pickup.id??null,segment.pickup.label,segment.dropoff.id??null,segment.dropoff.label]);
}

export function rideshareOfferMatches(reviewed:RideshareDriverTrip|null,current:RideshareDriverTrip|null,pickup:string|null,dropoff:string|null,seats:number,limit?:number):boolean {
  const reviewedKey=rideshareOfferKey(reviewed,rideshareSegment(reviewed,pickup,dropoff),seats);
  return reviewedKey!==null&&reviewedKey===rideshareOfferKey(current,rideshareSegment(current,pickup,dropoff),seats)
    &&validRideshareSeatCount(seats,rideshareSeatLimit(current,limit));
}

/** Only a newly created hold matching the reviewed amount proceeds through the existing chosen payment rail. */
export function rideshareHoldNextStep(order:{stage:string;estimated_total:number|null;final_total:number|null}, reviewedTotal:number, repeated:boolean):"pay-new"|"open-checkout"|"open-order" {
  if (!["Create","Match","Fund"].includes(order.stage)) return "open-order";
  if (repeated||order.stage==="Fund"||(order.final_total??order.estimated_total)!==reviewedTotal) return "open-checkout";
  return "pay-new";
}
