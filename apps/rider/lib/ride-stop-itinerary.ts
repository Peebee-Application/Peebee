import type { RideStop } from "@peebee/shared";

/** Use the planned stop positions, not array arrival order, for the ride display. */
export function orderedRideItinerary(stops: readonly RideStop[]) {
  const ordered = [...stops].sort((a,b) => a.position - b.position);
  const next = ordered.find((stop) => stop.status !== "done") ?? null;
  const rows = ordered.map((stop) => ({
    stop,
    label: stop.status === "done" ? "Completed" : stop.status === "arrived" ? "At stop" : stop.position === next?.position ? "Next planned stop" : "Upcoming",
  }));
  return { next, rows };
}

/** A confirmation is for the currently arrived stop, not a previous or later stop. */
export function canConfirmStopDeparture(reviewedPosition: number | null, stage: string, next: RideStop | null): boolean {
  return stage === "PickedUp" && reviewedPosition != null && next?.position === reviewedPosition && next.status === "arrived";
}
