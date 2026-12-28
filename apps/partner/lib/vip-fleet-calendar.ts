export type VipReservation = { order_id: string; reserve_from: string; reserve_until: string; stage: string };
type MaintenanceDraft = { startsAt: string; endsAt: string; reason: string };
type VipBlackout = { starts_at: string; ends_at: string; reason: string };

const closed = new Set(["Cancelled", "Settle"]);
const inService = new Set(["Deliver", "Arrived", "PickedUp", "Handover"]);

/** A reservation remains unresolved until the server reports closure, not simply until time elapses. */
export function openVipReservations(rows: VipReservation[]) {
  return rows.filter((row) => !closed.has(row.stage));
}

export function vipReservationLabel(row: VipReservation, now: number): string {
  if (row.stage === "Cancelled") return "Cancelled";
  if (row.stage === "Settle") return "Closed";
  if (Date.parse(row.reserve_until) <= now) return "Time window passed · reservation still open";
  if (row.stage === "Arrived") return "Arrival recorded · awaiting closure";
  if (inService.has(row.stage)) return "Service in progress";
  return "Open reservation · awaiting service";
}

export function vipVerificationLabel(expiry: string | null | undefined, now: number): "pending" | "expired" | "current" {
  const end = expiry ? Date.parse(expiry) : NaN;
  if (!Number.isFinite(end)) return "pending";
  return end < now ? "expired" : "current";
}

function eatDateTime(value: string): number {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value)) return NaN;
  const ms = Date.parse(`${value}+03:00`);
  // Reject dates which the Date parser silently normalizes.
  return Number.isFinite(ms) && new Date(ms + 3 * 3600000).toISOString().slice(0, 16) === value ? ms : NaN;
}

/** UI preview of existing calendar restrictions; the server remains authoritative. */
export function vipMaintenanceReview(draft: MaintenanceDraft, reservations: VipReservation[], now: number, blackouts: VipBlackout[] = []):
  { input: { startsAt: string; endsAt: string; reason: string }; issue: null } | { input: null; issue: string } {
  const start = eatDateTime(draft.startsAt);
  const end = eatDateTime(draft.endsAt);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return { input: null, issue: "Choose valid start and end times in EAT." };
  if (end <= start || end <= now) return { input: null, issue: "The maintenance end must be after the start and still in the future." };
  const reason = draft.reason.trim();
  if (!reason || reason.length > 200) return { input: null, issue: "Enter a maintenance reason (up to 200 characters)." };
  if (blackouts.some((b) => Date.parse(b.starts_at) === start && Date.parse(b.ends_at) === end && b.reason.trim() === reason)) {
    return { input: null, issue: "A matching maintenance blackout is already in the saved calendar." };
  }
  const blocked = openVipReservations(reservations).some((r) => inService.has(r.stage) ||
    (Date.parse(r.reserve_from) < end && Date.parse(r.reserve_until) > start));
  if (blocked) return { input: null, issue: "This interval overlaps an open reservation or a service in progress. Contact operations before changing the vehicle calendar." };
  return { input: { startsAt: new Date(start).toISOString(), endsAt: new Date(end).toISOString(), reason }, issue: null };
}


/** Separate a confirmed save followed by failed reload from a request whose result is unknown. */
export function vipCalendarFailureMessage(stage: "read" | "write-unconfirmed" | "write-confirmed", message: string): string {
  switch (stage) {
    case "write-confirmed": return "Saved successfully, but the latest calendar could not be loaded. Reload before making another change.";
    case "write-unconfirmed": return `${message} Request was not confirmed. Reload saved inventory and calendar before trying again.`;
    case "read": return message;
  }
}
