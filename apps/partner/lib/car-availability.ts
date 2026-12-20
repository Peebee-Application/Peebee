import type { CarMe, CarOwnerRides } from "@peebee/shared";

type Vehicle = CarMe["assignedVehicles"][number];

export function resolveDriverVehicle(vehicles: readonly Vehicle[], choice: string) {
  const selected = vehicles.find((v) => v.id === choice);
  if (selected) return { vehicle: selected, reason: null };
  if (choice) return { vehicle: null, reason: "That car is no longer assigned to you. Choose an available car in Driving before going online." };
  if (vehicles.length === 1) return { vehicle: vehicles[0], reason: null };
  return {
    vehicle: null,
    reason: vehicles.length ? "Choose which car to drive in Driving before going online." : "No approved car is assigned to you yet, so you can't go online.",
  };
}

export function waitingOwnerRides(rides: readonly Pick<CarOwnerRides["rides"][number], "stage" | "status">[]): number {
  return rides.filter((ride) => ride.status === "requested" && (ride.stage === "Create" || ride.stage === "Match")).length;
}

/** Only a response for the most recent refresh of this owner may replace the snapshot. */
export function ownerSnapshotRefresher(load: () => Promise<CarOwnerRides>, publish: (count: number) => void) {
  let latest = 0;
  return {
    async refresh() {
      const request = ++latest;
      try {
        const result = await load();
        if (request === latest) publish(waitingOwnerRides(result.rides));
      } catch {
        // Unknown isn't zero. Retain the last successful snapshot.
      }
    },
    invalidate() { latest++; },
  };
}
