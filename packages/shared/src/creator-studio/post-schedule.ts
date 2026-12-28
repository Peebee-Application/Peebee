const EAST_AFRICA_TIME = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Kampala",
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** A scheduled post is not published until its stored status changes. */
export function postScheduleDetail(scheduledAt: string | null, now = Date.now()): string {
  if (!scheduledAt) return "Schedule time unavailable; publication not confirmed.";
  const normalised = scheduledAt.trim().replace(" ", "T");
  const at = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(normalised) ? normalised : normalised + "Z");
  if (!Number.isFinite(at)) return "Schedule time unavailable; publication not confirmed.";
  const label = EAST_AFRICA_TIME.format(at) + " EAT";
  return at <= now
    ? `Scheduled for ${label}; awaiting publication confirmation.`
    : `Scheduled for ${label}.`;
}
