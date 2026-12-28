/** Nearby vehicle counts inform request availability, not clinical acceptance. */
export function ambulanceAvailabilityMessage(nearby: number | "failed" | null | undefined): string {
  if (nearby === "failed") return "Availability couldn’t be verified. You can retry the check.";
  if (nearby == null) return "Checking for a vehicle near your pickup…";
  if (nearby <= 0) return "No matching vehicle is reported available for this pickup.";
  return "A matching vehicle is reported nearby. A crew has not accepted your request; the crew, equipment and service availability are not confirmed. Review payment only after a crew accepts.";
}
