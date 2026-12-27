type PickupWatch = {
  status: "unassigned" | "awaiting_watch" | "no_signal" | "overdue" | "late_risk" | "within_grace" | "provisional" | "arrival_recorded";
  checkedAt: string;
  missed: boolean;
  etaMinutes: number | null;
};

/** The booking time is a requested pickup in Uganda, not a measured driver ETA. */
export function scheduledCarNotice(
  booking: { scheduledFor: string | null; serviceGroup?: string; vehicleKind?: string | null; pickupWatch?: PickupWatch },
  stage: string,
  hasDriver: boolean,
  now = new Date(),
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

  const watch = booking.pickupWatch;
  const missed = date < now;
  const eta = watch?.etaMinutes == null ? "" : ` Approx. ${Math.max(1, Math.ceil(watch.etaMinutes))} min from the recorded position; straight-line estimate, not traffic-aware.`;
  let detail = !beforePickup ? null : hasDriver
    ? "Driver assigned. The requested time is not a confirmed arrival estimate."
    : "Driver not assigned yet. Availability and pickup time are not guaranteed.";
  if (stage === "Arrived" && hasDriver) {
    detail = "Driver arrival is recorded in the app. Confirm the vehicle and driver at pickup.";
  } else if (beforePickup) {
    if (!hasDriver) detail = missed ? "Requested pickup time has passed; no driver is assigned. Review your booking or contact support." : detail;
    else if (watch?.status === "no_signal") detail = `${missed ? "Requested pickup time has passed. " : ""}Driver location is unavailable; arrival time cannot be estimated.`;
    else if (missed) detail = `Requested pickup time has passed; arrival is not recorded.${eta}`;
    else if (watch?.status === "late_risk") detail = `Driver may be late.${eta}`;
    else if (watch?.status === "within_grace") detail = `Driver is estimated to arrive after the requested time, within the monitoring grace.${eta}`;
    else if (watch?.status === "provisional") detail = `Driver appears on track, but arrival is not guaranteed.${eta}`;
    else if (watch?.status === "awaiting_watch") detail = "Driver assigned. Monitoring estimate not yet available.";
    if (watch && detail && watch.status !== "arrival_recorded" && watch.status !== "unassigned" && watch.status !== "awaiting_watch" && Number.isFinite(Date.parse(watch.checkedAt))) {
      detail += ` Checked ${new Date(watch.checkedAt).toLocaleTimeString("en-UG", { timeStyle: "short", timeZone: "Africa/Kampala" })} EAT.`;
    }
  }
  return {
    label: `Requested pickup: ${when} (EAT)`,
    detail,
  };
}
