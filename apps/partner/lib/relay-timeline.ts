/** Relay events are recorded in UTC; always display them in Uganda business time. */
export function formatRelayWhen(value: string | null | undefined): string {
  if (!value) return "Time unavailable";
  const source = value.trim().replace(" ", "T");
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/i.test(source)) return "Time unavailable";
  const explicitZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(source);
  // D1 UTC timestamps can omit the zone; don't interpret them in the browser's time zone.
  const instant = new Date(explicitZone ? source : `${source}Z`);
  if (!Number.isFinite(instant.getTime())) return "Time unavailable";
  return `${new Intl.DateTimeFormat("en-GB", {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
    hourCycle: "h23", timeZone: "Africa/Kampala",
  }).format(instant)} EAT`;
}

/** Describe only what the station's recorded release identifies. */
export function relayReleaseLabel(releasedTo: "customer" | "rider" | null | undefined): string {
  if (releasedTo === "customer") return "Collection by customer recorded";
  if (releasedTo === "rider") return "Release to rider recorded";
  return "Release recorded; recipient not recorded";
}
