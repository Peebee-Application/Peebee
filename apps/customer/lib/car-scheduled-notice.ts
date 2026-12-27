/** The booking time is a requested pickup in Uganda, not a measured driver ETA. */
export function scheduledCarNotice(
  booking: { scheduledFor: string | null; serviceGroup?: string; vehicleKind?: string | null },
  stage: string,
  hasDriver: boolean,
): { label: string; detail: string | null } | null {
  if (!booking.scheduledFor || stage === "Cancelled") return null;
  const date = new Date(booking.scheduledFor);
  if (!Number.isFinite(date.getTime())) return null;

  // Leave special-service wording and time formatting to those service flows.
  if (booking.vehicleKind === "cargo" || booking.serviceGroup === "luxury" || booking.serviceGroup === "ambulance") {
    return {
      label: `Scheduled pickup: ${date.toLocaleString("en-UG", { dateStyle: "medium", timeStyle: "short" })}`,
      detail: null,
    };
  }

  const when = new Intl.DateTimeFormat("en-UG", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Kampala",
  }).format(date);
  const beforePickup = ["Create", "Match", "Shop", "Substitute", "Approve", "Fund", "Deliver"].includes(stage);

  return {
    label: `Requested pickup: ${when} (EAT)`,
    detail: !beforePickup ? null : hasDriver
      ? "Driver assigned. The requested time is not a confirmed arrival estimate."
      : "Driver not assigned yet. Availability and pickup time are not guaranteed.",
  };
}
